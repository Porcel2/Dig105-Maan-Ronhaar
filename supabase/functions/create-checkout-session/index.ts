// Stripe Checkout (hosted page) for paying a job into Kodu's escrow.
// POST { job_id }      -> { url } of a Stripe hosted Checkout page for the job price plus Kodu's 10% fee.
// POST { session_id }  -> { status } after the customer comes back: checks the session with Stripe and
//                         marks the money as held (the stripe-webhook function does the same; first one wins).
// Money stays on Kodu's balance until release-payment transfers the provider's share (separate charges and transfers).
import Stripe from "npm:stripe@23";
import { adminClient, cents, cors, currentProfile, json, KODU_FEE, round2 } from "../_shared/clients.ts";

const KEY = Deno.env.get("STRIPE_SECRET_KEY");
const stripe = KEY ? new Stripe(KEY) : null; // API version left to the SDK's default
const APP = Deno.env.get("APP_URL") ?? "https://kodu-neon.vercel.app";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (!stripe) return json({ error: "Stripe is not set up yet", test_mode: true }, 409);
  const me = await currentProfile(req);
  if (!me) return json({ error: "Log in first" }, 401);
  const { job_id, session_id } = await req.json().catch(() => ({}));
  const db = adminClient();

  // Back from Checkout: confirm with Stripe
  if (session_id) {
    const session = await stripe.checkout.sessions.retrieve(session_id);
    const paymentId = Number(session.metadata?.payment_id);
    const { data: pay } = await db.from("payments").select("id, job_id, status").eq("id", paymentId).maybeSingle();
    const { data: j } = await db.from("jobs").select("id, expat_id, status").eq("id", pay?.job_id ?? -1).maybeSingle();
    if (!pay || !j || j.expat_id !== me.id) return json({ error: "Payment not found" }, 404);
    if (session.payment_status !== "paid") return json({ status: session.payment_status });
    if (pay.status === "pending") {
      await db.from("payments").update({ status: "held", paid_at: new Date().toISOString(), method: "card",
        stripe_payment_intent: typeof session.payment_intent === "string" ? session.payment_intent : null }).eq("id", pay.id);
      if (["requested", "quoted"].includes(j.status)) await db.from("jobs").update({ status: "booked" }).eq("id", j.id);
    }
    return json({ status: "held", job_id: j.id, amount: session.amount_total ? session.amount_total / 100 : null });
  }

  const { data: job } = await db.from("jobs").select("id, title, expat_id, provider_id, service_id, status").eq("id", job_id).single();
  if (!job || job.expat_id !== me.id) return json({ error: "Only the expat on this job can pay" }, 403);
  if (!job.provider_id) return json({ error: "Choose a provider first" }, 409);

  // Price: fixed menu item or the accepted quote, plus approved change orders, minus what is already paid
  let base = 0;
  if (job.service_id) {
    const { data: s } = await db.from("services").select("fixed_price").eq("id", job.service_id).single();
    base = Number(s?.fixed_price ?? 0);
  } else {
    const { data: q } = await db.from("quotes").select("labour_price, materials_deposit").eq("job_id", job.id).eq("status", "accepted").maybeSingle();
    if (!q) return json({ error: "Accept a quote first" }, 409);
    base = Number(q.labour_price) + Number(q.materials_deposit);
  }
  const { data: cos } = await db.from("change_orders").select("extra_amount").eq("job_id", job.id).eq("status", "approved");
  const total = base + (cos ?? []).reduce((a, c) => a + Number(c.extra_amount), 0);
  const { data: paid } = await db.from("payments").select("amount, kodu_fee").eq("job_id", job.id).in("status", ["held", "released"]);
  const subtotal = round2(total - (paid ?? []).reduce((a, p) => a + Number(p.amount) - Number(p.kodu_fee), 0));
  if (subtotal <= 0) return json({ error: "Nothing left to pay" }, 409);
  const fee = round2(subtotal * KODU_FEE);

  // Drop an earlier unfinished attempt for this job
  await db.from("payments").delete().eq("job_id", job.id).eq("status", "pending");
  const { data: pay, error } = await db.from("payments")
    .insert({ job_id: job.id, amount: round2(subtotal + fee), kodu_fee: fee, status: "pending" }).select("id").single();
  if (error || !pay) return json({ error: "Could not start the payment" }, 500);

  const session = await stripe.checkout.sessions.create({
    // Set in Stripe Checkout Studio
    ui_mode: "hosted_page",
    billing_address_collection: "auto",
    phone_number_collection: { enabled: false },
    automatic_tax: { enabled: false },
    allow_promotion_codes: false,
    submit_type: "auto",
    integration_identifier: "hosted_web_0001",
    origin_context: "web",
    // Kodu's own values
    mode: "payment",
    customer_email: me.email,
    client_reference_id: String(job.id),
    line_items: [
      { quantity: 1, price_data: { currency: "eur", unit_amount: cents(subtotal), product_data: { name: `Kodu job: ${job.title}` } } },
      { quantity: 1, price_data: { currency: "eur", unit_amount: cents(fee), product_data: { name: "Kodu service fee (10%)" } } },
    ],
    payment_intent_data: {
      transfer_group: `job_${job.id}`,
      description: `Kodu: ${job.title}`,
      metadata: { job_id: String(job.id), payment_id: String(pay.id), kodu_fee: String(fee) },
    },
    metadata: { job_id: String(job.id), payment_id: String(pay.id) },
    success_url: `${APP}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${APP}/?checkout=cancel&job=${job.id}`,
  } as Stripe.Checkout.SessionCreateParams);
  return json({ url: session.url, amount: round2(subtotal + fee), kodu_fee: fee });
});
