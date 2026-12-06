/* Kodu app language: menus, buttons, labels and help in 16 languages.
 *
 * The screens are written in English. After every redraw this file swaps each piece of
 * interface text for its translation in the chosen app language:
 *   - only text on the app's own list (uistrings.js, collected from every screen) is
 *     translated; what people write (chat, requests, reviews, names) is never touched here,
 *     and chat keeps its own DeepL translation between the two people
 *   - numbers are kept: "3 new requests" is looked up as "# new requests" and the 3 put back
 *   - translations come from the shared cache (ui_translations); text nobody has needed yet
 *     in that language is translated once by the translate-ui function (DeepL) and cached
 *   - the choice is remembered in this browser; English needs nothing
 * Without a backend (demo mode) the app stays in English.
 */
(() => {
  const NAMES = { EN: "English", ET: "Eesti", RU: "Русский", UK: "Українська", ES: "Español", DE: "Deutsch", FI: "Suomi", PT: "Português",
    FR: "Français", IT: "Italiano", LV: "Latviešu", PL: "Polski", SV: "Svenska", AR: "العربية", TR: "Türkçe", ZH: "中文" };
  const KEYS = new Set(window.UI_KEYS || []);
  // Numbers and language names inside a sentence are placeholders (#): "Speak Spanish near you"
  // and "Speak English near you" are one translation, with the language name translated on its own
  const NUM = /(?<![A-Za-z])\d+(?:[.,:]\d+)*|\b(?:Spanish|English|Estonian|Russian|Ukrainian|German|Finnish|Portuguese|French|Italian|Latvian|Polish|Swedish|Arabic|Turkish|Chinese)\b/g;
  const LANG_WORD = /^(?:Spanish|English|Estonian|Russian|Ukrainian|German|Finnish|Portuguese|French|Italian|Latvian|Polish|Swedish|Arabic|Turkish|Chinese)$/;
  const SKIP = "script,style,textarea,.bub,.bub2,[data-notr],.devbar,#uilangsheet";
  const ATTRS = ["placeholder", "aria-label", "title"];
  const RTL = new Set(["AR"]);
  const store = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} };
  const read = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };

  let lang = NAMES[read("kodu.uilang")] ? read("kodu.uilang") : "EN";
  let dict = {};
  const want = new Set();
  const textSrc = new WeakMap();   // text node -> { orig, shown }
  const attrSrc = new WeakMap();   // element -> { attr: { orig, shown } }

  const loadDict = (l) => { try { return JSON.parse(read("kodu.uidict." + l) || "{}"); } catch (e) { return {}; } };
  const saveDict = () => store("kodu.uidict." + lang, JSON.stringify(dict));
  dict = lang === "EN" ? {} : loadDict(lang);

  // DeepL sometimes drops the space next to a number: put it back where the English had one
  function fixSpacing(key, tr) {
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
  function translated(orig) {
    const nums = [];
    const flat = orig.replace(/\s+/g, " ").trim();
    const key = LANG_WORD.test(flat) ? flat : flat.replace(NUM, (m) => { nums.push(m); return "#"; });
    if (!KEYS.has(key)) return null;
    const tr = dict[key];
    if (tr == null) { want.add(key); return null; }
    const lead = orig.match(/^\s*/)[0], trail = orig.match(/\s*$/)[0];
    const word = (v) => (LANG_WORD.test(v) && dict[v] ? dict[v] : v);
    return lead + tr.replace(/\{(\d+)\}/g, (_, i) => (nums[+i] != null ? word(nums[+i]) : "")) + trail;
  }

  function applyText(node) {
    let rec = textSrc.get(node);
    if (!rec || node.nodeValue !== rec.shown) rec = { orig: node.nodeValue, shown: null };
    const next = lang === "EN" ? rec.orig : translated(rec.orig);
    const show = next == null ? rec.orig : next;
    if (node.nodeValue !== show) node.nodeValue = show;
    rec.shown = show; textSrc.set(node, rec);
  }
  function applyAttrs(el) {
    let recs = attrSrc.get(el) || {};
    for (const a of ATTRS) {
      if (!el.hasAttribute(a)) continue;
      const cur = el.getAttribute(a);
      let rec = recs[a];
      if (!rec || cur !== rec.shown) rec = { orig: cur, shown: null };
      const next = lang === "EN" ? rec.orig : translated(rec.orig);
      const show = next == null ? rec.orig : next;
      if (cur !== show) el.setAttribute(a, show);
      rec.shown = show; recs[a] = rec;
    }
    attrSrc.set(el, recs);
  }

  let observer = null, queued = false;
  function applyAll() {
    queued = false;
    if (observer) observer.disconnect();
    try { applyEverything(); } catch (e) { console.warn("[kodu i18n]", e); }
    finally { if (observer) observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS }); }
    if (want.size) fetchMissing();
  }
  function applyEverything() {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (!n.nodeValue.trim() || !n.parentElement || n.parentElement.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    let n; while ((n = walker.nextNode())) { try { applyText(n); } catch (e) { /* one odd node never stops the rest */ } }
    document.querySelectorAll("[placeholder],[aria-label],[title]").forEach((el) => { try { if (!el.closest(SKIP)) applyAttrs(el); } catch (e) {} });
    document.documentElement.lang = lang.toLowerCase();
    // Arabic reads right to left: the whole layout mirrors (rows, text, alignment)
    const dir = RTL.has(lang) ? "rtl" : "ltr";
    if (document.documentElement.dir !== dir) document.documentElement.dir = dir;
    document.querySelectorAll("[data-uilang-current]").forEach((el) => { el.textContent = lang; });
  }
  // A timer, not requestAnimationFrame: animation frames pause while the page is in the background
  const schedule = () => { if (!queued) { queued = true; setTimeout(applyAll, 16); } };

  // ---------- translations from the backend ----------
  const api = () => window.KoduAPI && window.KoduAPI.live && window.KoduAPI.client;
  const cacheLoaded = new Set();
  let fetching = null;
  async function loadCache(l) {
    const sb = api();
    if (!sb || cacheLoaded.has(l)) return;
    cacheLoaded.add(l);
    for (let from = 0; from < 5000; from += 1000) {
      const { data, error } = await sb.from("ui_translations").select("key, text").eq("lang", l).range(from, from + 999);
      if (error || !data) break;
      data.forEach((r) => { dict[r.key] = fixSpacing(r.key, r.text); });
      if (data.length < 1000) break;
    }
    if (l === lang) { saveDict(); schedule(); }
  }
  function fetchMissing() {
    if (fetching || lang === "EN" || !api()) return;
    fetching = (async () => {
      await new Promise((r) => setTimeout(r, 150));
      await loadCache(lang);
      const l = lang;
      const keys = [...want].filter((k) => dict[k] == null);
      want.clear();
      for (let i = 0; i < keys.length && l === lang; i += 150) {
        const { data, error } = await api().functions.invoke("translate-ui", { body: { lang: l, keys: keys.slice(i, i + 150) } });
        if (error || !data) { console.warn("[kodu i18n]", error); break; }
        if (l === lang) Object.entries(data.translations || {}).forEach(([k, t]) => { dict[k] = fixSpacing(k, t); });
      }
      if (l === lang) { saveDict(); }
    })().finally(() => { fetching = null; schedule(); });
  }

  // ---------- choosing the language ----------
  // Switching is all at once: the new language's words are loaded first (from this browser, then
  // the shared cache), and only then is the screen drawn again, so it never shows half English.
  async function setLang(l) {
    if (!NAMES[l]) return;
    closeSheet();
    if (l !== "EN" && !api()) { toast("Translated menus need the live app; this demo stays in English"); return; }
    const next = l === "EN" ? {} : loadDict(l);
    const ready = l === "EN" || Object.keys(next).length >= KEYS.size * 0.95;
    if (!ready) busy(true);
    lang = l; store("kodu.uilang", l); dict = next;
    if (l !== "EN") { cacheLoaded.delete(l); await Promise.race([loadCache(l), new Promise((r) => setTimeout(r, 6000))]); }
    busy(false);
    if (typeof render === "function") { try { render(); } catch (e) {} }
    applyAll();
    if (want.size) fetchMissing();
  }
  function busy(on) {
    let el = document.getElementById("uilangbusy");
    if (!on) { if (el) el.remove(); return; }
    if (el) return;
    el = document.createElement("div");
    el.id = "uilangbusy"; el.setAttribute("data-notr", "");
    el.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(246,242,234,.75);display:flex;align-items:center;justify-content:center;font:600 16px/1.4 system-ui,sans-serif;color:#16201D";
    el.textContent = "…";
    document.body.appendChild(el);
  }
  const list = () => Object.keys(NAMES).map((c) => `<button type="button" data-uilang="${c}" class="row between" style="width:100%;gap:12px;padding:12px 4px;border:none;border-bottom:1px solid #EDE8DF;background:none;font:inherit;font-size:16px;text-align:left;cursor:pointer"><span>${NAMES[c]}</span><span class="muted" style="font-size:13px">${c === lang ? "✓ " : ""}${c}</span></button>`).join("");
  function openSheet() {
    closeSheet();
    const el = document.createElement("div");
    el.id = "uilangsheet";
    el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "App language");
    el.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(22,32,29,.45);display:flex;align-items:center;justify-content:center;padding:16px";
    el.innerHTML = `<div style="background:var(--bg,#F6F2EA);border-radius:24px;max-width:420px;width:100%;max-height:85vh;overflow:auto;padding:20px 20px 8px;box-shadow:0 20px 60px rgba(0,0,0,.25)"><div class="row between" style="margin-bottom:6px"><b style="font-family:Sora,sans-serif;font-size:20px">Language · Keel · Язык</b><button type="button" data-uilang-close class="ib" aria-label="Close" style="width:36px;height:36px">✕</button></div><p class="muted" style="font-size:13px;margin:0 0 8px">Menus and buttons. Chat is always translated for both people.</p>${list()}</div>`;
    el.addEventListener("click", (e) => { if (e.target === el) closeSheet(); });
    document.body.appendChild(el);
  }
  function closeSheet() { const el = document.getElementById("uilangsheet"); if (el) el.remove(); }

  window.addEventListener("click", (e) => {
    const t = e.target.closest && e.target.closest("[data-uilang],[data-uilang-open],[data-uilang-close]");
    if (!t) return;
    e.preventDefault(); e.stopPropagation();
    if (t.hasAttribute("data-uilang-close")) return closeSheet();
    if (t.hasAttribute("data-uilang-open")) return openSheet();
    setLang(t.dataset.uilang);
  }, true);

  // Right to left (Arabic): the page mirrors through dir="rtl"; these rules flip the few parts
  // that are pinned to the left, and let each piece of text (names, chat, prices) take its own
  // direction so English inside an Arabic screen still reads correctly.
  const rtlCss = document.createElement("style");
  rtlCss.textContent = `
[dir=rtl] body *{unicode-bidi:plaintext}
@media (min-width:900px){
[dir=rtl] body:not(.phone-mode) .bnav{left:auto;right:0;border-right:none;border-left:1px solid var(--line)}
[dir=rtl] body:not(.phone-mode) #phone.withnav .screen{padding-left:48px;padding-right:268px}
[dir=rtl] .chatside{border-right:none;border-left:1px solid var(--line)}
}
[dir=rtl] [data-go="back"] svg,[dir=rtl] [aria-label="Back"] svg,[dir=rtl] [aria-label="Send"] svg,[dir=rtl] [aria-label*="Next"] svg,[dir=rtl] [aria-label*="Previous"] svg,[dir=rtl] [aria-label*="Scroll"] svg{transform:scaleX(-1)}
[dir=rtl] input,[dir=rtl] textarea{text-align:right}
[dir=rtl] .devbar{direction:ltr}
`;
  document.head.appendChild(rtlCss);

  window.KoduI18n = { get lang() { return lang; }, names: NAMES, setLang, open: openSheet, list };

  const start = () => {
    // Every redraw of a screen is translated before the browser paints it, so there is no flash of English
    if (typeof window.render === "function" && !window.render.__i18n) {
      const draw = window.render;
      window.render = function () { const r = draw.apply(this, arguments); if (lang !== "EN") { try { applyAll(); } catch (e) {} } return r; };
      window.render.__i18n = true;
    }
    observer = new MutationObserver(schedule);
    schedule();
    // Safety net: look again every 2 seconds, so nothing redrawn in an unusual way stays English
    setInterval(() => { if (lang !== "EN" && !document.hidden) schedule(); }, 2000);
    if (lang !== "EN") setTimeout(() => loadCache(lang), 800); // the backend client starts a moment after the page
  };
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
})();
