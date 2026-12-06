// POST { job_id, decision: "release" | "refund" | "split", provider_share?: 0..1 }  (admins only)
// Settles a job where the expat reported a problem and the money is held.
//   release  the provider is paid in full, the job is done
//   refund   the expat gets everything back, the job is cancelled
//   split    the provider gets provider_share of the price, the expat gets the rest back
// Test payments (no Stripe payment intent) are settled in the database only; Stripe payments are
// refunded and transferred through Stripe when STRIPE_SECRET_KEY is set.
import Stripe from "npm:stripe@17";
import { adminClient, cents, cors, currentProfile, isAdmin, json, notify, round2 } from "../_shared/clients.ts";

const STRIPE_KEY = Deno.env.get("STRIPE_SECRET_KEY");
const stripe = STRIPE_KEY ? new Stripe(STRIPE_KEY) : null;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const me = await currentProfile(req);
  if (!me || me.role !== "admin" || !(await isAdmin(req))) return json({ error: "Admins only, after the second sign in step" }, 403);
  const { job_id, decision, provider_share } = await req.json().catch(() => ({}));
  const share = decision === "release" ? 1 : decision === "refund" ? 0 : Number(provider_share);
  if (!["release", "refund", "split"].includes(decision) || !(share >= 0 && share <= 1)) return json({ error: "Unknown decision" }, 400);

  const db = adminClient();
  const { data: job } = await db.from("jobs").select("id, title, status, provider_id, expat_id").eq("id", job_id).single();
  if (!job) return json({ error: "Job not found" }, 404);
  const { data: held } = await db.from("payments").select("id, amount, kodu_fee, stripe_payment_intent").eq("job_id", job_id).eq("status", "held");
  if (!held?.length) return json({ error: "Nothing is held for this job" }, 409);
  const { data: prov } = await db.from("provider_profiles").select("stripe_account_id").eq("user_id", job.provider_id).maybeSingle();
  if (held.some((p) => p.stripe_payment_intent) && !stripe) return json({ error: "Stripe is not connected" }, 409);

  let paid = 0, refunded = 0;
  const now = new Date().toISOString();
  for (const p of held) {
    const total = Number(p.amount), fee = Number(p.kodu_fee);
    const keepTotal = round2(total * share), keepFee = round2(fee * share);
    const payout = round2(keepTotal - keepFee), back = round2(total - keepTotal);
    if (p.stripe_payment_intent) {
      if (back > 0) await stripe!.refunds.create({ payment_intent: p.stripe_payment_intent, amount: cents(back) });
      if (payout > 0) {
        if (!prov?.stripe_account_id) return json({ error: "Provider has not set up payouts yet" }, 409);
        await stripe!.transfers.create({ amount: cents(payout), currency: "eur", destination: prov.stripe_account_id, transfer_group: `job_${job_id}` });
      }
    }
    if (keepTotal > 0) {
      await db.from("payments").update({ status: "released", amount: keepTotal, kodu_fee: keepFee, released_at: now }).eq("id", p.id);
      if (back > 0) await db.from("payments").insert({ job_id, amount: back, kodu_fee: 0, status: "refunded", method: "card", paid_at: now });
    } else {
      await db.from("payments").update({ status: "refunded", released_at: now }).eq("id", p.id);
    }
    paid += payout; refunded += back;
  }
  await db.from("jobs").update({ status: share > 0 ? "done" : "cancelled" }).eq("id", job_id);

  const { data: people } = await db.from("users").select("id, email").in("id", [job.provider_id, job.expat_id]);
  const mail = (id: number) => people?.find((u) => u.id === id)?.email;
  const summary = decision === "refund" ? `€${refunded.toFixed(2)} refunded to the customer.` : decision === "release" ? `€${paid.toFixed(2)} released to the provider.` : `€${paid.toFixed(2)} to the provider and €${refunded.toFixed(2)} back to the customer.`;
  await notify(mail(job.expat_id), `Kodu decision: ${job.title}`, summary);
  await notify(mail(job.provider_id), `Kodu decision: ${job.title}`, summary);
  await db.from("admin_actions").insert({ admin_id: me.id, action: "settle", target: `job ${job_id}`, detail: summary });
  return json({ decision, paid: round2(paid), refunded: round2(refunded) });
});
