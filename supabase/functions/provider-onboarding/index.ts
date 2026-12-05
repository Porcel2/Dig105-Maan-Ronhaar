// POST { return_url } -> { url } of Stripe's own onboarding page, where the provider adds their bank details.
// POST { status_only: true } -> { configured, connected, payouts_enabled } without creating anything.
// Kodu never sees the provider's bank account number.
// Stripe Accounts v2, marketplace recipient: Kodu pays the Stripe fees and covers losses, the provider gets the
// Express dashboard and only the stripe_balance.stripe_transfers capability (they receive money, never take card payments).
import Stripe from "npm:stripe@23";
import { adminClient, cors, currentProfile, json } from "../_shared/clients.ts";

const KEY = Deno.env.get("STRIPE_SECRET_KEY");
const stripe = KEY ? new Stripe(KEY) : null;

// deno-lint-ignore no-explicit-any
const transfersStatus = (acc: any) => acc?.configuration?.recipient?.capabilities?.stripe_balance?.stripe_transfers?.status ?? null;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const me = await currentProfile(req);
  if (!me || me.role !== "provider") return json({ error: "Providers only" }, 403);
  const { return_url, status_only } = await req.json().catch(() => ({}));
  const db = adminClient();
  const { data: prof } = await db.from("provider_profiles").select("stripe_account_id, business_name").eq("user_id", me.id).single();
  if (!prof) return json({ error: "Create your provider profile first" }, 409);

  if (status_only) {
    if (!stripe || !prof.stripe_account_id) return json({ configured: !!stripe, connected: false, payouts_enabled: false });
    const acc = await stripe.v2.core.accounts.retrieve(prof.stripe_account_id, { include: ["configuration.recipient"] }).catch(() => null);
    return json({ configured: true, connected: !!acc, payouts_enabled: transfersStatus(acc) === "active", status: transfersStatus(acc) });
  }
  if (!stripe) return json({ error: "Payouts are not switched on yet: Kodu is still in test mode" }, 409);

  try {
    let account = prof.stripe_account_id;
    if (!account) {
      const { data: u } = await db.from("users").select("city").eq("id", me.id).single();
      const country = ["Valencia", "Alicante", "Madrid", "Barcelona"].includes(u?.city ?? "") ? "es" : "ee";
      const created = await stripe.v2.core.accounts.create({
        contact_email: me.email,
        display_name: prof.business_name || me.full_name,
        identity: { country, entity_type: "individual" },
        dashboard: "express",
        defaults: { responsibilities: { fees_collector: "application", losses_collector: "application" } },
        configuration: { recipient: { capabilities: { stripe_balance: { stripe_transfers: { requested: true } } } } },
        metadata: { kodu_user_id: String(me.id) },
      });
      account = created.id;
      await db.from("provider_profiles").update({ stripe_account_id: account }).eq("user_id", me.id);
    }
    const back = return_url || "https://kodu-neon.vercel.app/?payouts=1";
    const link = await stripe.v2.core.accountLinks.create({
      account,
      use_case: { type: "account_onboarding", account_onboarding: { configurations: ["recipient"], refresh_url: back, return_url: back } },
    });
    return json({ url: link.url });
  } catch (e) {
    console.error(e);
    const msg = String((e as Error)?.message ?? e);
    if (/responsibilit|liabilit|platform profile|acknowledge/i.test(msg))
      return json({ error: "Kodu's Stripe account still needs the platform responsibilities accepted in the Stripe Dashboard (Settings, Connect, Platform profile)" }, 409);
    return json({ error: "Stripe could not set up payouts: " + msg.slice(0, 200) }, 502);
  }
});
