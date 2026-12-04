// POST { job_id } -> Stripe client secret. The expat pays the job price plus Kodu's 10% fee.
// Money stays on Kodu's Stripe balance (escrow) until release-payment sends it to the provider.
// Also used for top ups: approved change orders not yet paid are charged as a new payment.
import Stripe from "npm:stripe@17";
import { adminClient, cents, cors, currentProfile, json, KODU_FEE, round2 } from "../_shared/clients.ts";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const me = await currentProfile(req);
  if (!me) return json({ error: "Log in first" }, 401);
  const { job_id } = await req.json();
  const db = adminClient();

  const { data: job } = await db.from("jobs").select("id, title, expat_id, provider_id, service_id, status").eq("id", job_id).single();
  if (!job || job.expat_id !== me.id) return json({ error: "Only the expat on this job can pay" }, 403);
  if (!job.provider_id) return json({ error: "Choose a provider first" }, 409);

  // Price: fixed menu item, or the accepted quote (labour plus materials deposit)
  let base = 0;
  if (job.service_id) {
    const { data: s } = await db.from("services").select("fixed_price").eq("id", job.service_id).single();
    base = Number(s?.fixed_price ?? 0);
  } else {
    const { data: q } = await db.from("quotes").select("labour_price, materials_deposit")
      .eq("job_id", job_id).eq("status", "accepted").maybeSingle();
    if (!q) return json({ error: "Accept a quote first" }, 409);
    base = Number(q.labour_price) + Number(q.materials_deposit);
  }
  const { data: cos } = await db.from("change_orders").select("extra_amount").eq("job_id", job_id).eq("status", "approved");
  const total = base + (cos ?? []).reduce((a, c) => a + Number(c.extra_amount), 0);

  // Subtract what was already paid, so a change order only charges the difference
  const { data: paid } = await db.from("payments").select("amount, kodu_fee").eq("job_id", job_id).in("status", ["held", "released"]);
  const alreadyPaid = (paid ?? []).reduce((a, p) => a + Number(p.amount) - Number(p.kodu_fee), 0);
  const subtotal = round2(total - alreadyPaid);
  if (subtotal <= 0) return json({ error: "Nothing left to pay" }, 409);
  const fee = round2(subtotal * KODU_FEE);

  const intent = await stripe.paymentIntents.create({
    amount: cents(subtotal + fee), currency: "eur",
    automatic_payment_methods: { enabled: true },
    transfer_group: `job_${job_id}`,
    metadata: { job_id: String(job_id), kodu_fee: String(fee) },
    description: `Kodu: ${job.title}`,
  });
  await db.from("payments").insert({
    job_id, amount: round2(subtotal + fee), kodu_fee: fee, status: "pending", stripe_payment_intent: intent.id,
  });
  return json({ client_secret: intent.client_secret, amount: round2(subtotal + fee), kodu_fee: fee });
});
