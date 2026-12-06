// POST { lang, keys } -> { translations: { key: text } }
// Translates the app's own interface text (menus, buttons, labels) into one of the 16 app
// languages. Only text on the app's published list (uistrings.json) is translated, so nobody
// can spend the DeepL quota on anything else. Results are cached in ui_translations, so each
// piece of text is translated once per language, ever. Numbers are written as # in the list;
// they come back as {0}, {1}... so the app can put the real numbers back in the right place.
import { adminClient, cors, json } from "../_shared/clients.ts";
import { GLOSSARY } from "./glossary.ts";

const SITE = Deno.env.get("APP_URL") ?? "https://kodu-neon.vercel.app";
// App language code -> DeepL target language
const TARGET: Record<string, string> = {
  ET: "ET", RU: "RU", UK: "UK", ES: "ES", DE: "DE", FI: "FI", PT: "PT-PT", FR: "FR",
  IT: "IT", LV: "LV", PL: "PL", SV: "SV", AR: "AR", TR: "TR", ZH: "ZH-HANS",
};
const MAX_KEYS = 150;

// The list is read from the live site and refreshed every 10 minutes, so new screen text
// becomes translatable soon after a deploy
let allowed: Set<string> | null = null, readAt = 0;
async function allowedKeys() {
  if (allowed && Date.now() - readAt < 600000) return allowed;
  const res = await fetch(`${SITE}/uistrings.json`, { headers: { "cache-control": "no-cache" } });
  if (res.ok) { allowed = new Set(await res.json()); readAt = Date.now(); }
  return allowed ?? new Set<string>();
}

const toTags = (k: string) => { let i = 0; return k.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]!)).replace(/#/g, () => `<x i="${i++}"/>`); };
const fromTags = (t: string) => t.replace(/<x i="(\d+)"\s*\/>/g, "{$1}").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

// DeepL sometimes drops the space next to a number: put it back where the English had one
function fixSpacing(key: string, tr: string) {
  const parts = key.split("#");
  for (let i = 0; i < parts.length - 1; i++) {
    const tok = "{" + i + "}";
    let at = tr.indexOf(tok);
    if (at < 0) continue;
    if (/\s$/.test(parts[i]) && at > 0 && /[\p{L}\p{N}.,:]/u.test(tr[at - 1])) { tr = tr.slice(0, at) + " " + tr.slice(at); at++; }
    const end = at + tok.length;
    if (/^\s/.test(parts[i + 1]) && end < tr.length && /[\p{L}\p{N}]/u.test(tr[end])) tr = tr.slice(0, end) + " " + tr.slice(end);
  }
  return tr;
}

async function deepl(texts: string[], target: string) {
  const key = Deno.env.get("DEEPL_API_KEY") ?? Deno.env.get("DEEPL");
  if (!key) throw new Error("DeepL is not set up");
  const host = key.endsWith(":fx") ? "api-free.deepl.com" : "api.deepl.com";
  const res = await fetch(`https://${host}/v2/translate`, {
    method: "POST",
    headers: { Authorization: `DeepL-Auth-Key ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      text: texts.map(toTags), source_lang: "EN", target_lang: target, tag_handling: "xml",
      context: "Short interface text (buttons, menus, labels, help) of Kodu, an app that connects expats in Estonia with local plumbers, electricians and other tradespeople.",
    }),
  });
  if (!res.ok) throw new Error(`DeepL ${res.status}`);
  const out = await res.json();
  return (out.translations as { text: string }[]).map((t) => fromTags(t.text));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const body = await req.json().catch(() => ({}));
  const lang = String(body.lang || "").toUpperCase();
  if (!TARGET[lang]) return json({ error: "Unknown app language" }, 400);
  const list = await allowedKeys();
  const keys = [...new Set((Array.isArray(body.keys) ? body.keys : []).map(String))].filter((k) => list.has(k)).slice(0, MAX_KEYS);
  if (!keys.length) return json({ translations: {} });

  const db = adminClient();
  const { data: have } = await db.from("ui_translations").select("key, text").eq("lang", lang).in("key", keys);
  const translations: Record<string, string> = Object.fromEntries((have ?? []).map((r) => [r.key, r.text]));
  // Hand checked words first: always used, even over an older cached machine translation
  const fixed = keys.filter((k) => GLOSSARY[k] && GLOSSARY[k][lang]);
  if (fixed.length) {
    const rows = fixed.map((key) => ({ lang, key, text: GLOSSARY[key][lang] }));
    await db.from("ui_translations").upsert(rows);
    rows.forEach((r) => { translations[r.key] = r.text; });
  }
  const missing = keys.filter((k) => !(k in translations));
  try {
    for (let i = 0; i < missing.length; i += 50) {
      const part = missing.slice(i, i + 50);
      const done = await deepl(part, TARGET[lang]);
      const rows = part.map((key, j) => ({ lang, key, text: fixSpacing(key, done[j]) }));
      await db.from("ui_translations").upsert(rows, { onConflict: "lang,key", ignoreDuplicates: true });
      rows.forEach((r) => { translations[r.key] = r.text; });
    }
  } catch (e) {
    return json({ translations, error: String((e as Error).message || e) });
  }
  return json({ translations });
});
