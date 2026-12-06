// Shared helpers for Kodu server functions.
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

/** Client acting as the logged in user: every query obeys the security rules. */
export function userClient(req: Request): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
}

/** Client with full access, for writes the app itself may not make (payments, translated messages). */
export function adminClient(): SupabaseClient {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
}

/** The Kodu profile of the caller, or null when not logged in. */
export async function currentProfile(req: Request) {
  const { data } = await userClient(req).rpc("my_profile").maybeSingle();
  return data as { id: number; role: string; full_name: string; email: string } | null;
}

/** Sends an email through Resend when RESEND_API_KEY is set; otherwise does nothing. */
export async function notify(to: string | null | undefined, subject: string, text: string) {
  const key = Deno.env.get("RESEND_API_KEY");
  if (!key || !to || to.endsWith("@demo.kodu.ee")) return;
  await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: Deno.env.get("EMAIL_FROM") ?? "Kodu <onboarding@resend.dev>", to, subject, text }),
  }).catch(() => {});
}

/** True only for an admin whose session passed the second sign in step (checked by the database). */
export async function isAdmin(req: Request) {
  const { data } = await userClient(req).rpc("is_admin");
  return data === true;
}

export const KODU_FEE = 0.10;
export const cents = (eur: number) => Math.round(eur * 100);
export const round2 = (x: number) => Math.round(x * 100) / 100;
