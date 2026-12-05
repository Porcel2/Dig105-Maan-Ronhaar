// Stripe calls this when a payment succeeds or fails. Set its URL in Stripe:
// https://<project>.supabase.co/functions/v1/stripe-webhook
// Events: checkout.session.completed, checkout.session.async_payment_succeeded,
//         checkout.session.async_payment_failed, payment_intent.succeeded, payment_intent.payment_failed
import Stripe from "npm:stripe@17";
import { adminClient, json, notify } from "../_shared/clients.ts";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!);

Deno.serve(async (req) => {
  const signature = req.headers.get("Stripe-Signature") ?? "";
  const body = await req.text();
  const secret = Deno.env.get("STRIPE_WEBHOOK_SECRET");
  let event: Stripe.Event;
  try {
    if (secret) {
      // Preferred: check Stripe's signature
      event = await stripe.webhooks.constructEventAsync(body, signature, secret);
    } else {
      // Without a signing secret: never trust the request body, fetch the event from Stripe by its id instead.
      // A forged event id does not exist in Kodu's Stripe account, so this fails for anything Stripe did not send.
      const id = JSON.parse(body)?.id;
      if (typeof id !== "string" || !id.startsWith("evt_")) return json({ error: "Bad event" }, 400);
      event = await stripe.events.retrieve(id);
    }
  } catch {
    return json({ error: "Bad signature" }, 400);
  }
  const db = adminClient();

  // Stripe Checkout (hosted page): money is held once the session is paid
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const session = event.data.object as Stripe.Checkout.Session;
    const paymentId = Number(session.metadata?.payment_id);
    if (session.payment_status === "paid" && paymentId) {
      const { data: pay } = await db.from("payments")
        .update({ status: "held", paid_at: new Date().toISOString(), method: "card",
          stripe_payment_intent: typeof session.payment_intent === "string" ? session.payment_intent : null })
        .eq("id", paymentId).eq("status", "pending").select("job_id").maybeSingle();
      if (pay) {
        const { data: job } = await db.from("jobs").select("id, title, status, provider_id").eq("id", pay.job_id).single();
        if (job && ["requested", "quoted"].includes(job.status)) await db.from("jobs").update({ status: "booked" }).eq("id", job.id);
        const { data: prov } = await db.from("users").select("email").eq("id", job?.provider_id).single();
        await notify(prov?.email, `Booked and paid: ${job?.title}`, "The money is held safely by Kodu and released to you when the job is confirmed.");
      }
    }
    return json({ received: true });
  }
  if (event.type === "checkout.session.async_payment_failed" || event.type === "checkout.session.expired") {
    const session = event.data.object as Stripe.Checkout.Session;
    const paymentId = Number(session.metadata?.payment_id);
    if (paymentId) await db.from("payments").delete().eq("id", paymentId).eq("status", "pending");
    return json({ received: true });
  }

  const intent = event.data.object as Stripe.PaymentIntent;

  if (event.type === "payment_intent.succeeded") {
    const method = intent.payment_method_types?.includes("card") ? "card" : "bank_link";
    const { data: pay } = await db.from("payments")
      .update({ status: "held", paid_at: new Date().toISOString(), method })
      .eq("stripe_payment_intent", intent.id).eq("status", "pending").select("job_id").maybeSingle();
    if (pay) {
      const { data: job } = await db.from("jobs").select("id, title, status, provider_id").eq("id", pay.job_id).single();
      if (job && ["requested", "quoted"].includes(job.status)) await db.from("jobs").update({ status: "booked" }).eq("id", job.id);
      const { data: prov } = await db.from("users").select("email").eq("id", job?.provider_id).single();
      await notify(prov?.email, `Booked and paid: ${job?.title}`, "The money is held safely by Kodu and released to you when the job is confirmed.");
    }
  }
  if (event.type === "payment_intent.payment_failed") {
    await db.from("payments").delete().eq("stripe_payment_intent", intent.id).eq("status", "pending");
  }
  return json({ received: true });
});
