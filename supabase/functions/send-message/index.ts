// POST { job_id, text } -> stores the message in the sender's language and translated
// into the other person's language with DeepL. Both sides see both versions.
import { adminClient, cors, currentProfile, json, notify, userClient } from "../_shared/clients.ts";

// DeepL wants a region for some target languages
const DEEPL_TARGET: Record<string, string> = { en: "EN-GB", pt: "PT-PT", zh: "ZH-HANS" };
const DEEPL_SUPPORTED = new Set(["ar","bg","cs","da","de","el","en","es","et","fi","fr","hu","id","it","ja","ko","lt","lv","nb","nl","pl","pt","ro","ru","sk","sl","sv","tr","uk","zh"]);

async function preferredLanguage(db: ReturnType<typeof adminClient>, userId: number, fallback: string) {
  const { data } = await db.from("user_languages").select("language_code, level").eq("user_id", userId);
  const order = ["native", "fluent", "basic"];
  const best = (data ?? []).sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level))[0];
  return (best?.language_code ?? fallback).trim();
}

async function translate(text: string, from: string, to: string) {
  const key = (Deno.env.get("DEEPL_API_KEY") ?? Deno.env.get("DEEPL"));
  if (from === to || !key || !DEEPL_SUPPORTED.has(to)) return { text, language: from, source: from };
  const host = key.endsWith(":fx") ? "api-free.deepl.com" : "api.deepl.com";
  const res = await fetch(`https://${host}/v2/translate`, {
    method: "POST",
    headers: { Authorization: `DeepL-Auth-Key ${key}`, "Content-Type": "application/json" },
    // No source language: DeepL detects it, so a quick reply typed in English on an
    // Estonian account is still read correctly
    body: JSON.stringify({ text: [text], target_lang: DEEPL_TARGET[to] ?? to.toUpperCase() }),
  });
  if (!res.ok) return { text, language: from, source: from };
  const out = await res.json();
  const source = String(out.translations[0].detected_source_language || from).toLowerCase().slice(0, 2);
  return { text: out.translations[0].text as string, language: to, source };
}

/** Health check for the database scheduler token: is DeepL set up and answering? Never returns the key. */
async function deeplCheck() {
  const key = (Deno.env.get("DEEPL_API_KEY") ?? Deno.env.get("DEEPL"));
  if (!key) return { key_set: false };
  const host = key.endsWith(":fx") ? "api-free.deepl.com" : "api.deepl.com";
  const res = await fetch(`https://${host}/v2/translate`, {
    method: "POST",
    headers: { Authorization: `DeepL-Auth-Key ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ text: ["Hello, can you come on Tuesday to fix the tap?"], source_lang: "EN", target_lang: "ET" }),
  });
  const body = res.ok ? await res.json() : await res.text();
  return { key_set: true, plan: host.startsWith("api-free") ? "free" : "pro", deepl_status: res.status,
           translation: res.ok ? body.translations[0].text : String(body).slice(0, 200) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const cronToken = req.headers.get("x-cron-secret");
  if (cronToken) {
    const ok = (await adminClient().rpc("cron_secret_ok", { token: cronToken })).data === true;
    if (!ok) return json({ error: "Not allowed" }, 403);
    // Probe: what would a message become? Nothing is saved.
    const probe = await req.json().catch(() => ({}));
    if (probe.text) return json(await translate(String(probe.text), String(probe.from || "en"), String(probe.to || "et")));
    return json(await deeplCheck());
  }
  const me = await currentProfile(req);
  if (!me) return json({ error: "Log in first" }, 401);
  const { data: acct } = await adminClient().from("users").select("suspended_at").eq("id", me.id).single();
  if (acct?.suspended_at) return json({ error: "Your account is suspended. Contact Kodu support." }, 403);
  const { job_id, text } = await req.json();
  if (!job_id || !text?.trim()) return json({ error: "job_id and text are required" }, 400);

  // Reading the job through the user's own client proves they are part of it
  const { data: job } = await userClient(req).from("jobs")
    .select("id, title, expat_id, provider_id, written_language").eq("id", job_id).maybeSingle();
  if (!job || (job.expat_id !== me.id && job.provider_id !== me.id)) return json({ error: "Not your job" }, 403);
  if (!job.provider_id) return json({ error: "No provider on this job yet" }, 409);

  const db = adminClient();
  const otherId = job.expat_id === me.id ? job.provider_id : job.expat_id;
  const from = await preferredLanguage(db, me.id, job.written_language);
  const to = await preferredLanguage(db, otherId, "et");
  const t = await translate(text.trim(), from, to);
  // DeepL may guess a language Kodu does not list (a short "hi" can look Dutch): then the
  // sender's own language is recorded, as the database only accepts listed languages
  const { data: known } = await db.from("languages").select("code");
  const listed = new Set((known ?? []).map((l) => String(l.code).trim()));
  if (!listed.has(t.source)) t.source = listed.has(from) ? from : "en";
  if (!listed.has(t.language)) t.language = t.source;

  const { data: msg, error } = await db.from("messages").insert({
    job_id, sender_id: me.id, original_text: text.trim(), original_language: t.source,
    translated_text: t.text, translated_language: t.language,
  }).select().single();
  if (error) return json({ error: error.message }, 500);

  const { data: other } = await db.from("users").select("email").eq("id", otherId).single();
  await notify(other?.email, `New message about "${job.title}"`, `${me.full_name}: ${t.text}\n\nReply in the Kodu app.`);
  return json(msg);
});
