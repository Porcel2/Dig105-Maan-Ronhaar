// Stripe calls this when a payment succeeds or fails. Set its URL in Stripe:
// https://<project>.supabase.co/functions/v1/stripe-webhook  (events: payment_intent.succeeded, payment_intent.payment_failed)
import Stripe from "npm:stripe@17";
import { adminClient, json, notify } from "../_shared/clients.ts";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!);

Deno.serve(async (req) => {
  const signature = req.headers.get("Stripe-Signature") ?? "";
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(await req.text(), signature, Deno.env.get("STRIPE_WEBHOOK_SECRET")!);
  } catch {
    return json({ error: "Bad signature" }, 400);
  }
  const db = adminClient();
  const intent = event.data.object as Stripe.PaymentIntent;

  if (event.type === "payment_intent.succeeded") {
    const method = intent.payment_method_types?.includes("card") ? "card" : "bank_link";
    const { data: pay } = await db.from("payments")
      .update({ status: "held", paid_at: new Date().toISOString(), method })
      .eq("stripe_payment_intent", intent.id).select("job_id").single();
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
