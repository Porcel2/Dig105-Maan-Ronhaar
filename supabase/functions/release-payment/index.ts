// POST { job_id } -> the expat confirms the job is done; held money goes to the provider minus Kodu's fee.
// Also run every hour by the database scheduler with { auto: true } and its x-cron-secret header
// (checked against a secret kept in the database vault): releases jobs 72 h after the visit with no dispute.
import Stripe from "npm:stripe@23";
import { adminClient, cents, cors, currentProfile, isAdmin, json, notify } from "../_shared/clients.ts";

// Test payments (made without Stripe, no payment intent) are released without a bank transfer.
const STRIPE_KEY = Deno.env.get("STRIPE_SECRET_KEY");
const stripe = STRIPE_KEY ? new Stripe(STRIPE_KEY) : null;

async function release(db: ReturnType<typeof adminClient>, jobId: number) {
  const { data: job } = await db.from("jobs").select("id, title, provider_id, status").eq("id", jobId).single();
  if (!job || ["disputed", "cancelled"].includes(job.status)) return { error: "Job is disputed, cancelled or missing" };
  const { data: prov } = await db.from("provider_profiles").select("stripe_account_id").eq("user_id", job.provider_id).single();
  const { data: held } = await db.from("payments").select("id, amount, kodu_fee, stripe_payment_intent").eq("job_id", jobId).eq("status", "held");
  if (!held?.length) return { error: "Nothing is held for this job yet" };
  const needsTransfer = held.some((p) => p.stripe_payment_intent);
  if (needsTransfer && (!stripe || !prov?.stripe_account_id)) return { error: "Provider has not set up payouts yet" };
  if (needsTransfer) {
    // Stripe's advice for marketplaces: check the transfers capability before every transfer
    // deno-lint-ignore no-explicit-any
    const acc: any = await (stripe as any).v2.core.accounts.retrieve(prov!.stripe_account_id, { include: ["configuration.recipient"] }).catch(() => null);
    if (acc?.configuration?.recipient?.capabilities?.stripe_balance?.stripe_transfers?.status !== "active")
      return { error: "The provider's payout account is not ready yet: they need to finish setting up payouts" };
  }
  let total = 0;
  for (const p of held) {
    const payout = Number(p.amount) - Number(p.kodu_fee);
    let transferId: string | null = null;
    if (p.stripe_payment_intent) {
      // source_transaction ties the transfer to the customer's charge, so it works even while those funds are still pending
      const pi = await stripe!.paymentIntents.retrieve(p.stripe_payment_intent);
      const transfer = await stripe!.transfers.create({
        amount: cents(payout), currency: "eur", destination: prov!.stripe_account_id, transfer_group: `job_${jobId}`,
        ...(typeof pi.latest_charge === "string" ? { source_transaction: pi.latest_charge } : {}),
        metadata: { job_id: String(jobId), payment_id: String(p.id) },
      }, { idempotencyKey: `release_${p.id}` });
      transferId = transfer.id;
    }
    await db.from("payments").update({ status: "released", released_at: new Date().toISOString(), stripe_transfer: transferId }).eq("id", p.id);
    total += payout;
  }
  await db.from("jobs").update({ status: "done" }).eq("id", jobId);
  const { data: u } = await db.from("users").select("email").eq("id", job.provider_id).single();
  await notify(u?.email, `Payment released: ${job.title}`, `€${total.toFixed(2)} is on its way to your bank account.`);
  return { released: total };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const db = adminClient();
  const body = await req.json().catch(() => ({}));

  // Scheduled run: only from the database scheduler (or with the service key)
  const cronToken = req.headers.get("x-cron-secret");
  const fromScheduler = cronToken ? (await db.rpc("cron_secret_ok", { token: cronToken })).data === true : false;
  if (body.auto && (fromScheduler || req.headers.get("Authorization") === `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`)) {
    const cutoff = new Date(Date.now() - 72 * 3600 * 1000).toISOString();
    // booked, or "in_progress": the provider has marked the job done and the expat has not answered
    const { data: jobs } = await db.from("jobs").select("id").in("status", ["booked", "in_progress"]).lt("scheduled_for", cutoff);
    const results = [];
    for (const j of jobs ?? []) {
      const { data: held } = await db.from("payments").select("id").eq("job_id", j.id).eq("status", "held").limit(1);
      if (held?.length) results.push({ job: j.id, ...(await release(db, j.id)) });
    }
    return json({ results });
  }

  const me = await currentProfile(req);
  if (!me) return json({ error: "Log in first" }, 401);
  const { data: job } = await db.from("jobs").select("expat_id").eq("id", body.job_id).single();
  if (!job || (job.expat_id !== me.id && !(me.role === "admin" && await isAdmin(req)))) return json({ error: "Only the expat can confirm the job" }, 403);
  const result = await release(db, body.job_id);
  return json(result, "error" in result ? 409 : 200);
});
