// POST { return_url } -> { url } of Stripe's own onboarding page, where the provider adds their bank details.
// POST { status_only: true } -> { configured, connected, payouts_enabled } without creating anything.
// Kodu never sees the provider's bank account number.
import Stripe from "npm:stripe@17";
import { adminClient, cors, currentProfile, json } from "../_shared/clients.ts";

const KEY = Deno.env.get("STRIPE_SECRET_KEY");
const stripe = KEY ? new Stripe(KEY) : null;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const me = await currentProfile(req);
  if (!me || me.role !== "provider") return json({ error: "Providers only" }, 403);
  const { return_url, status_only } = await req.json().catch(() => ({}));
  const db = adminClient();
  const { data: prof } = await db.from("provider_profiles").select("stripe_account_id").eq("user_id", me.id).single();
  if (!prof) return json({ error: "Create your provider profile first" }, 409);

  if (status_only) {
    if (!stripe || !prof.stripe_account_id) return json({ configured: !!stripe, connected: false, payouts_enabled: false });
    const acc = await stripe.accounts.retrieve(prof.stripe_account_id).catch(() => null);
    return json({ configured: true, connected: !!acc, payouts_enabled: acc?.capabilities?.transfers === "active" && !!acc?.payouts_enabled, details_submitted: !!acc?.details_submitted });
  }
  if (!stripe) return json({ error: "Payouts are not switched on yet: Kodu is still in test mode" }, 409);

  let account = prof.stripe_account_id;
  if (!account) {
    const { data: u } = await db.from("users").select("city").eq("id", me.id).single();
    const country = ["Valencia", "Alicante", "Madrid", "Barcelona"].includes(u?.city ?? "") ? "ES" : "EE";
    // Marketplace recipient: Kodu owns pricing and loss liability, the provider gets the Express dashboard,
    // and only the transfers capability is requested (they receive money, they never take card payments).
    const created = await stripe.accounts.create({
      country, email: me.email,
      controller: { fees: { payer: "application" }, losses: { payments: "application" }, stripe_dashboard: { type: "express" } },
      capabilities: { transfers: { requested: true } },
      ...(country !== "EE" ? { tos_acceptance: { service_agreement: "recipient" } } : {}),
      business_type: "individual",
      metadata: { kodu_user_id: String(me.id) },
    });
    account = created.id;
    await db.from("provider_profiles").update({ stripe_account_id: account }).eq("user_id", me.id);
  }
  const link = await stripe.accountLinks.create({
    account, type: "account_onboarding", refresh_url: return_url, return_url,
  });
  return json({ url: link.url });
});
