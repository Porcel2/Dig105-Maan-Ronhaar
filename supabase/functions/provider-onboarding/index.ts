// POST { return_url } -> link to Stripe's own page where a provider adds bank details for payouts.
// Kodu never sees the provider's bank account number.
import Stripe from "npm:stripe@17";
import { adminClient, cors, currentProfile, json } from "../_shared/clients.ts";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const me = await currentProfile(req);
  if (!me || me.role !== "provider") return json({ error: "Providers only" }, 403);
  const { return_url } = await req.json();
  const db = adminClient();
  const { data: prof } = await db.from("provider_profiles").select("stripe_account_id").eq("user_id", me.id).single();
  if (!prof) return json({ error: "Create your provider profile first" }, 409);

  let account = prof.stripe_account_id;
  if (!account) {
    const created = await stripe.accounts.create({
      type: "express", country: "EE", email: me.email,
      capabilities: { transfers: { requested: true } },
    });
    account = created.id;
    await db.from("provider_profiles").update({ stripe_account_id: account }).eq("user_id", me.id);
  }
  const link = await stripe.accountLinks.create({
    account, type: "account_onboarding", refresh_url: return_url, return_url,
  });
  return json({ url: link.url });
});
