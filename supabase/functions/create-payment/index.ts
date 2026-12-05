// POST { job_id } -> Stripe client secret. The expat pays the job price plus Kodu's 10% fee.
// Money stays on Kodu's Stripe balance (escrow) until release-payment sends it to the provider.
// Also used for top ups: approved change orders not yet paid are charged as a new payment.
// TEST MODE: while STRIPE_SECRET_KEY is not set, no card is charged. The payment is recorded as
// held straight away (no Stripe ids) so the whole booking flow can be demonstrated. For a request
// with no accepted quote in the database, test mode uses the amount the app shows ({ amount }).
import Stripe from "npm:stripe@17";
import { adminClient, cents, cors, currentProfile, json, KODU_FEE, round2 } from "../_shared/clients.ts";

const STRIPE_KEY = Deno.env.get("STRIPE_SECRET_KEY");
const stripe = STRIPE_KEY ? new Stripe(STRIPE_KEY) : null;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const me = await currentProfile(req);
  if (!me) return json({ error: "Log in first" }, 401);
  const { job_id, amount, payment_intent } = await req.json();
  const db = adminClient();

  // Called again after Stripe's card form succeeds: check the payment with Stripe and mark the money as held.
  // (The stripe-webhook function does the same when Stripe calls it; whichever comes first wins.)
  if (payment_intent && stripe) {
    const { data: pay } = await db.from("payments").select("id, job_id, status").eq("stripe_payment_intent", payment_intent).maybeSingle();
    const { data: j } = await db.from("jobs").select("id, expat_id, status").eq("id", pay?.job_id ?? -1).maybeSingle();
    if (!pay || !j || j.expat_id !== me.id) return json({ error: "Payment not found" }, 404);
    const pi = await stripe.paymentIntents.retrieve(payment_intent);
    if (pi.status !== "succeeded") return json({ status: pi.status });
    if (pay.status === "pending") {
      await db.from("payments").update({ status: "held", paid_at: new Date().toISOString(), method: "card" }).eq("id", pay.id);
      if (["requested", "quoted"].includes(j.status)) await db.from("jobs").update({ status: "booked" }).eq("id", j.id);
    }
    return json({ status: "held" });
  }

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
    if (q) base = Number(q.labour_price) + Number(q.materials_deposit);
    else if (!stripe && Number(amount) > 0 && Number(amount) <= 5000) base = round2(Number(amount) / (1 + KODU_FEE));
    else return json({ error: "Accept a quote first" }, 409);
  }
  const { data: cos } = await db.from("change_orders").select("extra_amount").eq("job_id", job_id).eq("status", "approved");
  const total = base + (cos ?? []).reduce((a, c) => a + Number(c.extra_amount), 0);

  // Subtract what was already paid, so a change order only charges the difference
  const { data: paid } = await db.from("payments").select("amount, kodu_fee").eq("job_id", job_id).in("status", ["held", "released"]);
  const alreadyPaid = (paid ?? []).reduce((a, p) => a + Number(p.amount) - Number(p.kodu_fee), 0);
  const subtotal = round2(total - alreadyPaid);
  if (subtotal <= 0) return json({ error: "Nothing left to pay" }, 409);
  const fee = round2(subtotal * KODU_FEE);

  if (!stripe) {
    const now = new Date().toISOString();
    await db.from("payments").insert({ job_id, amount: round2(subtotal + fee), kodu_fee: fee, status: "held", method: "card", paid_at: now });
    if (["requested", "quoted"].includes(job.status)) await db.from("jobs").update({ status: "booked" }).eq("id", job_id);
    return json({ test_mode: true, amount: round2(subtotal + fee), kodu_fee: fee });
  }

  // Reuse an unfinished payment for the same amount instead of opening a second one
  const { data: open } = await db.from("payments").select("id, amount, stripe_payment_intent").eq("job_id", job_id).eq("status", "pending");
  for (const o of open ?? []) {
    if (!o.stripe_payment_intent) continue;
    const pi = await stripe.paymentIntents.retrieve(o.stripe_payment_intent).catch(() => null);
    if (pi && Number(o.amount) === round2(subtotal + fee) && ["requires_payment_method", "requires_confirmation", "requires_action"].includes(pi.status))
      return json({ client_secret: pi.client_secret, amount: Number(o.amount), kodu_fee: fee });
    if (pi && pi.status !== "succeeded" && pi.status !== "processing") {
      await stripe.paymentIntents.cancel(o.stripe_payment_intent).catch(() => {});
      await db.from("payments").delete().eq("id", o.id);
    }
  }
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
