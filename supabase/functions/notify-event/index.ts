// Email alerts for new requests and new quotes.
// Called by the database (triggers on jobs and quotes) with its x-cron-secret header, never by the app.
// Emails go out only when RESEND_API_KEY is set; without it this function does nothing.
import { adminClient, json, notify } from "../_shared/clients.ts";

const APP = "https://kodu-neon.vercel.app";

Deno.serve(async (req) => {
  const db = adminClient();
  const token = req.headers.get("x-cron-secret");
  if (!token || (await db.rpc("cron_secret_ok", { token })).data !== true) return json({ error: "not allowed" }, 403);
  const { kind, id } = await req.json().catch(() => ({}));
  if (!Deno.env.get("RESEND_API_KEY")) return json({ ok: true, sent: 0, note: "RESEND_API_KEY not set" });

  if (kind === "request") {
    const { data: job } = await db.from("jobs").select("id, title, district, provider_id, category_id, status").eq("id", id).maybeSingle();
    if (!job || job.status !== "requested") return json({ ok: true, sent: 0 });
    let ids: number[] = [];
    if (job.provider_id) ids = [job.provider_id];
    else {
      // An open request: tell the verified providers who offer this kind of work
      const { data: svc } = await db.from("services").select("provider_id, provider_profiles!inner(verification_status)")
        .eq("category_id", job.category_id).eq("provider_profiles.verification_status", "verified").limit(200);
      ids = [...new Set((svc ?? []).map((s) => s.provider_id))].slice(0, 25);
    }
    if (!ids.length) return json({ ok: true, sent: 0 });
    const { data: people } = await db.from("users").select("email").in("id", ids);
    for (const p of people ?? []) {
      await notify(p.email, `New request in ${job.district}: ${job.title}`,
        `A customer in ${job.district} needs help: "${job.title}".\n\nOpen Kodu to read the request in your language and send a quote: ${APP}`);
    }
    return json({ ok: true, sent: people?.length ?? 0 });
  }

  if (kind === "quote") {
    const { data: q } = await db.from("quotes").select("labour_price, materials_deposit, jobs(title, expat_id), provider_profiles(business_name)").eq("id", id).maybeSingle();
    if (!q || !q.jobs) return json({ ok: true, sent: 0 });
    const { data: u } = await db.from("users").select("email").eq("id", q.jobs.expat_id).maybeSingle();
    const total = Number(q.labour_price) + Number(q.materials_deposit);
    await notify(u?.email, `New quote: ${q.jobs.title}`,
      `${q.provider_profiles?.business_name ?? "A provider"} sent you a quote of €${total.toFixed(2)} for "${q.jobs.title}".\n\nNothing is charged until you accept. Open Kodu to compare and book: ${APP}`);
    return json({ ok: true, sent: u?.email ? 1 : 0 });
  }
  return json({ error: "unknown kind" }, 400);
});
