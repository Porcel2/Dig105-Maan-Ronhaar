/* Kodu live mode: connects the existing prototype screens to the real backend (Supabase).
 *
 * The screens keep working exactly as before. When KoduAPI.live is true this file adds:
 *   providers   the provider list (search, profiles) is refreshed from the database, and
 *               newly registered, verified providers appear in search
 *   accounts    log in checks the real account; finishing registration creates one
 *               (never for the built in sample emails used by the Skip buttons)
 *   requests    sending a request or instant booking saves a job in the database
 *   chat        messages on a saved job go through the send-message function (DeepL
 *               translation) and replies arrive live
 *   providers   a signed in provider sees real requests for them and open requests,
 *               and quotes and change orders they send are saved
 *   payments    paying puts the money in escrow (create-payment; a test payment while
 *               Stripe is not connected), confirming the job releases it, reviews are saved,
 *               and approving a change order tops up the escrow
 *   problems    reporting a problem marks the job disputed (the money stays held) and tells
 *               the provider in the chat; cancelling is saved too
 *   sync        an expat's jobs, real quotes and chat history load on any device; both sides
 *               check for news every 30 seconds; registered providers get no scripted replies
 *   passwords   "Forgot password?" sends a real reset email
 *   google      "Google" / "Continue with Google" signs in with Google; new users then fill in
 *               languages (and trade and documents for providers) before their profile is saved
 *   photos      every photo tile shows the real picture (shrunk in the browser before upload) and
 *               opens full size; both sides see a job's photos; profile pictures on the profile page
 *   files       photo and document buttons open a real file picker: ID and licence photos go
 *               to private provider storage for the admin check, request photos, problem
 *               report photos and after photos go to the job's private folder
 * Without a backend nothing here runs and the prototype stays in demo mode.
 */

/** Runs a redraw without losing what the person is typing: the focused field's text and cursor,
 *  and the text of every named field, are put back after the screen is drawn again. */
window.keepTyping = function (draw) {
  const a = document.activeElement;
  const focused = a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA") && a.name ? { name: a.name, form: a.form && a.form.dataset.form, start: a.selectionStart, end: a.selectionEnd } : null;
  const typed = [...document.querySelectorAll("input[name], textarea[name]")]
    .filter((el) => el.type !== "checkbox" && el.type !== "radio" && el.type !== "file" && el.value)
    .map((el) => ({ name: el.name, form: el.form && el.form.dataset.form, value: el.value }));
  draw();
  const find = (x) => document.querySelector((x.form ? `form[data-form="${x.form}"] ` : "") + `[name="${x.name}"]`);
  typed.forEach((x) => { const el = find(x); if (el && !el.value) el.value = x.value; });
  if (focused) { const el = find(focused); if (el) { el.focus(); try { el.setSelectionRange(focused.start, focused.end); } catch (e) {} } }
};
(function () {
  const api = window.KoduAPI;
  if (!api || !api.live) return;
  const sb = api.client;

  const TO_DB = { Native: "native", C1: "fluent", B2: "fluent", B1: "basic", A2: "basic" };
  const FROM_DB = { native: "Native", fluent: "C1", basic: "B1" };
  const TRADE = { Plumbing: "Plumber", Electrical: "Electrician", Painting: "Painter", Cleaning: "Cleaner", Handyman: "Handyman", Moving: "Mover" };
  const SAMPLE_EMAILS = Object.values(SAMPLE).map((x) => (x.email || "").toLowerCase()).filter(Boolean);
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  // Text written by other people is shown by screens that insert HTML directly, so anything
  // from the database is made markup free on the way in: < > and " are swapped for look alikes.
  const clean = (v) => (typeof v === "string" ? v.replace(/</g, "\u2039").replace(/>/g, "\u203a").replace(/"/g, "\u201d") : v);

  let me = null;
  const cats = {}, catName = {};
  const svcByProv = {};
  const subscribed = new Set();
  const state = { me: null, providers: 0, error: null };
  window.KoduLive = state;

  // ---------- small helpers ----------
  const tick = (fn) => setTimeout(fn, 0);
  const err = (where, e) => { console.warn("[kodu live]", where, e); state.error = where + ": " + (e && e.message || e); };
  const isSample = (email) => SAMPLE_EMAILS.includes(String(email || "").trim().toLowerCase());
  function nextDate(day, slot) {
    const target = DAYS.indexOf(day), d = new Date();
    if (target >= 0) { let add = (target - d.getDay() + 7) % 7; if (add === 0) add = 7; d.setDate(d.getDate() + add); }
    const [h, m] = String(slot || "10:00").split(":").map(Number);
    d.setHours(h || 10, m || 0, 0, 0);
    return d;
  }
  function badge() {
    let el = document.getElementById("koduLive");
    if (!el) {
      el = document.createElement("div");
      el.id = "koduLive";
      el.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:9999;background:#0E5A4C;color:#fff;font:600 12px/1 'DM Sans',system-ui,sans-serif;padding:8px 12px;border-radius:20px;box-shadow:0 2px 10px rgba(0,0,0,.18);pointer-events:none";
      document.body.appendChild(el);
    }
    el.textContent = me ? "● Live · " + me.full_name : "● Live database";
  }
  // Background redraws keep whatever the person is typing (chat box, forms)
  const rerender = () => { try { keepTyping(render); } catch (e) { /* screen not ready */ } };

  // ---------- providers ----------
  async function loadReference() {
    const { data } = await api.categories();
    (data || []).forEach((c) => { cats[c.name] = c.id; catName[c.id] = c.name; });
  }

  /** A provider's saved weekly hours ({Mon: ["09:00", ...]}) as the booking slots expats can pick */
  function slotsFrom(av) {
    if (!av || typeof av !== "object") return null;
    const out = {};
    for (const [d, times] of Object.entries(av)) {
      if (!DAYS.includes(d) || !Array.isArray(times)) continue;
      const t = times.filter((x) => /^\d{2}:\d{2}$/.test(x)).slice(0, 12);
      if (t.length) out[d] = t;
    }
    if (!Object.keys(out).length) return null;
    // The screens expect every day of the week, an empty list meaning a day off
    DAYS.forEach((d) => { if (!out[d]) out[d] = []; });
    return out;
  }

  // ---------- provider profile edits after registration ----------
  // The provider's own profile loads from the database once per account on this device; after
  // that, changes to the price list, "About you", rate, pricing type and hours are saved back.
  let provSynced = null;
  const provSnapshot = () => JSON.stringify({
    bio: S.bio || "", rate: Number(S.rate) || null, pricing: S.pricing === "job" ? "job" : "hour", avail: S.avail || null,
    menu: Array.isArray(S.menu) ? S.menu.map((m) => [String(m.name).slice(0, 120), Number(m.price) || 0, Number(m.mins) || 60]) : null,
  });

  async function loadMyProviderProfile() {
    if (!me || me.role !== "provider") return;
    const [{ data: prof }, { data: svcs }] = await Promise.all([
      sb.from("provider_profiles").select("bio, hourly_rate, pricing, availability").eq("user_id", me.id).maybeSingle(),
      sb.from("services").select("id, title, fixed_price, duration_min").eq("provider_id", me.id).order("id"),
    ]);
    if (!prof) return; // profile not created yet (registration still running)
    if (S.profileFor !== me.id) {
      if (prof.bio) S.bio = clean(prof.bio);
      if (prof.hourly_rate) S.rate = String(Number(prof.hourly_rate));
      if (prof.pricing) S.pricing = prof.pricing;
      if (slotsFrom(prof.availability)) S.avail = slotsFrom(prof.availability);
      if (svcs && svcs.length) S.menu = svcs.map((x) => ({ name: clean(x.title), price: Number(x.fixed_price), mins: x.duration_min || 60, dbId: x.id }));
      S.profileFor = me.id; save(); rerender();
    }
    provSynced = provSnapshot();
  }

  async function syncProviderEdits() {
    if (!me || me.role !== "provider" || provSynced === null || S.googleSignup) return;
    const snap = provSnapshot();
    if (snap === provSynced) return;
    const before = JSON.parse(provSynced), now = JSON.parse(snap);
    provSynced = snap;
    const changes = {};
    if (now.bio !== before.bio) changes.bio = now.bio.slice(0, 1000) || null;
    if (now.rate !== before.rate && now.rate) changes.hourly_rate = now.rate;
    if (now.pricing !== before.pricing) changes.pricing = now.pricing;
    if (JSON.stringify(now.avail) !== JSON.stringify(before.avail)) changes.availability = now.avail;
    if (Object.keys(changes).length) {
      const { error } = await sb.from("provider_profiles").update(changes).eq("user_id", me.id);
      if (error) return err("save profile", error);
    }
    if (now.menu && JSON.stringify(now.menu) !== JSON.stringify(before.menu)) {
      const { data: rows } = await sb.from("services").select("id, title, fixed_price, duration_min, category_id").eq("provider_id", me.id);
      const cat = (rows && rows[0] && rows[0].category_id) || null;
      const byTitle = new Map((rows || []).map((r) => [r.title, r]));
      const keep = new Set(now.menu.map(([t]) => t));
      for (const r of rows || []) if (!keep.has(r.title)) await api.deleteMenuItem(r.id);
      for (const [title, price, mins] of now.menu) {
        const r = byTitle.get(title);
        if (r && Number(r.fixed_price) === price && (r.duration_min || 60) === mins) continue;
        const { error } = await api.saveMenuItem({ ...(r ? { id: r.id } : {}), category_id: r ? r.category_id : cat, title, fixed_price: Math.max(1, price), duration_min: mins });
        if (error) return err("save price list", error);
      }
    }
  }
  setInterval(() => { syncProviderEdits().catch((e) => err("save profile", e)); }, 4000);

  async function loadProviders() {
    const { data, error } = await sb.from("provider_profiles")
      .select("user_id, legacy_id, business_name, bio, avg_rating, review_count, profile_score, pricing, hourly_rate, reply_time, badges, availability," +
              "users!provider_profiles_user_id_fkey!inner(full_name, city, district, avatar_url, user_languages(language_code, level))," +
              "services(id, title, fixed_price, duration_min, category_id)")
      .eq("verification_status", "verified").is("users.suspended_at", null).limit(1000);
    if (error) return err("providers", error);
    data.forEach((r) => {
      svcByProv[r.user_id] = r.services || [];
      let p = r.legacy_id ? find(r.legacy_id) : null;
      if (!p) p = P.find((x) => x.dbId === r.user_id);
      if (p) { p.dbId = r.user_id; if (okImg(r.users.avatar_url)) p.photo = r.users.avatar_url; return; }
      // A provider who registered in the live app: build a card for them
      const cat = catName[(r.services[0] || {}).category_id] || "Handyman";
      const name = clean(r.users.full_name) || "Kodu provider";
      const prices = r.services.map((s) => Number(s.fixed_price));
      P.push({
        id: "u" + r.user_id, dbId: r.user_id, name, photo: okImg(r.users.avatar_url) ? r.users.avatar_url : undefined,
        ini: name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase(),
        bg: "#BFE3D6", trade: TRADE[cat] || cat, cat, city: clean(r.users.city) || "Tallinn", area: clean(r.users.district || r.users.city) || "Tallinn",
        pricing: r.pricing || "hour", jobPrice: prices.length ? Math.min(...prices) : 50,
        langs: (r.users.user_languages || []).map((l) => [l.language_code.trim().toUpperCase(), FROM_DB[l.level] || "B1"]),
        badges: r.badges && r.badges.length ? r.badges : ["Verified ID"], rate: Number(r.hourly_rate) || 40,
        rating: Number(r.avg_rating) || 0, reviews: r.review_count || 0, rel: r.profile_score || 80, reply: r.reply_time || "1 h",
        pinned: (r.badges || []).includes("Featured"),
        bio: clean(r.bio || r.business_name), tags: r.services.map((s) => clean(s.title)).slice(0, 5), revs: [],
        slots: slotsFrom(r.availability) || { Tue: ["10:00", "14:00"], Wed: ["09:00", "13:00"], Thu: ["10:00", "16:00"], Fri: ["09:00", "12:00"] },
      });
    });
    const top = P.filter((p) => p.pinned); if (top.length) P.splice(0, P.length, ...top, ...P.filter((p) => !p.pinned));
    state.providers = data.length;
  }

  // ---------- account ----------
  async function refreshMe() {
    const { data } = await api.me();
    me = data || null;
    state.me = me;
    if (me) {
      const { data: u } = await sb.from("users").select("avatar_url").eq("id", me.id).maybeSingle();
      if (u && okImg(u.avatar_url)) { S.photo = u.avatar_url; save(); }
    }
    badge();
    return me;
  }

  /** Writes what the person entered during registration to their real profile. */
  async function syncProfile() {
    if (!me || !S.pendingSync || S.googleSignup) return; // Google sign ups save at the end of their steps
    try {
      const district = (S.areaD && S.areaD[0]) || ((S.address || "").split(",")[1] || "").trim() || null;
      await api.updateProfile({ full_name: S.name || me.full_name, phone: S.phone || null, city: S.areaCity || "Tallinn", district });
      const langs = Object.entries(S.langs || {}).map(([code, lvl]) => ({ code, level: TO_DB[lvl] || "basic" }));
      if (langs.length) await api.setLanguages(langs);
      if (me.role === "provider") {
        const prof = await sb.from("provider_profiles").select("user_id").eq("user_id", me.id).maybeSingle();
        if (!prof.data) {
          await api.createProviderProfile({
            business_name: S.company || S.name || me.full_name, bio: S.bio || null,
            pricing: S.pricing === "job" ? "job" : "hour", hourly_rate: Number(S.rate) || null, cancellation_policy: "moderate",
          });
          const trade = S.trade || "Handyman", factor = (Number(S.rate) || 40) / 40;
          const own = Array.isArray(S.menu) && S.menu.length ? S.menu.map((m) => [m.name, Number(m.price), Number(m.mins) || 60]) : null;
          for (const [title, price, mins] of own || (MENU_BY_CAT[trade] || MENU_BY_CAT.Handyman)) {
            const fixed = own ? Math.max(1, price) : Math.max(25, Math.round((price * factor) / 5) * 5);
            await api.saveMenuItem({ category_id: cats[trade] || cats.Handyman, title: String(title).slice(0, 120), fixed_price: fixed, duration_min: mins });
          }
        }
      }
      S.pendingSync = false; save();
      toast(me.role === "provider" ? "Profile saved. Kodu checks your documents before you appear in search." : "Profile saved to your Kodu account");
    } catch (e) { err("profile", e); }
  }

  async function createAccount() {
    if (isSample(S.email) || !S.email || !S.password) return; // demo data from the Skip buttons
    const role = S.role === "provider" ? "provider" : "expat";
    const { data, error } = await api.signUp(S.email.trim(), S.password, { role, full_name: S.name });
    if (error) { toast(error.message, "err"); return; }
    S.pendingSync = true; save();
    if (data && data.session) { await refreshMe(); await syncProfile(); }
    else toast("Check " + S.email + " for a link to confirm your account");
  }

  // ---------- expat: requests and chat ----------
  async function saveJob(j) {
    if (!me || me.role !== "expat" || j.dbId) return;
    const p = find(j.pid);
    if (!p || !p.dbId) return;
    const svc = j.fixed ? (svcByProv[p.dbId] || []).find((s) => s.title === j.title) : null;
    const { data, error } = await api.requestJob({
      provider_id: p.dbId, category_id: cats[p.cat] || cats.Handyman, service_id: svc ? svc.id : null,
      title: j.title || "Job request", description: j.desc || null, written_language: (myLang() || "en").toLowerCase(),
      district: ((S.address || "").split(",")[1] || p.area || "Tallinn").trim(),
      scheduled_for: nextDate(j.day, j.slot).toISOString(),
      landlord_email: S.landlord && S.llEmail ? S.llEmail : null,
    });
    if (error) return err("request", error);
    j.dbId = data.id; save();
    listen(data.id, () => S.chats[j.pid], j.pid);
    const photos = waiting.request.splice(0);
    if (photos.length && await uploadToJob(data.id, photos)) toast("Request and " + photos.length + " photo" + (photos.length > 1 ? "s" : "") + " saved");
    else toast("Request saved to your Kodu account");
  }

  /** Live messages from the other person on a saved job */
  // Open chats, per account: job id -> { chatOf, viewKey }. Realtime pushes new messages, and a
  // poll every few seconds catches anything realtime missed, so no message is ever lost.
  const liveChats = new Map();
  const unsubs = [];
  function addIncoming(m, chatOf, viewKey, how) {
    if (!me || m.sender_id === me.id) return false;
    const c = chatOf();
    if (!c || c.msgs.some((x) => x.dbMsg === m.id)) return false;
    c.msgs.push({ text: clean(m.translated_text || m.original_text), orig: clean(m.original_text), when: how, dbMsg: m.id });
    c.t = Date.now();
    const open = (route === "chat" && S.view === viewKey) || (route === "pchat" && S.pview === viewKey);
    if (!open) c.unread = (c.unread || 0) + 1;
    save();
    if (open) rerender(); else toast("New message");
    return true;
  }
  function listen(jobId, chatOf, viewKey) {
    const key = (me ? me.id : 0) + ":" + jobId;
    liveChats.set(jobId, { chatOf, viewKey });
    if (subscribed.has(key)) return;
    subscribed.add(key);
    const uid = me && me.id;
    unsubs.push(api.onMessage(jobId, (m) => { if (me && me.id === uid) addIncoming(m, chatOf, viewKey, "now"); }));
  }
  /** Forget every chat subscription: used when the account changes in this tab */
  function stopListening() {
    unsubs.splice(0).forEach((u) => { try { u(); } catch (x) {} });
    subscribed.clear(); liveChats.clear(); loadedHistory.clear();
  }
  setInterval(async () => {
    if (!me || document.hidden || !["chat", "pchat"].includes(route)) return;
    const viewKey = route === "chat" ? S.view : S.pview;
    for (const [jobId, l] of liveChats) {
      if (l.viewKey !== viewKey) continue;
      const { data } = await api.messages(jobId);
      (data || []).forEach((m) => addIncoming(m, l.chatOf, l.viewKey, "now"));
    }
  }, 4000);

  async function sendLive(jobId, text, local) {
    if (local) { local.sending = true; rerender(); }
    const { data, error } = await api.sendMessage(jobId, text);
    if (local) delete local.sending;
    if (error || !data || !data.id) {
      err("message", error || "no message saved");
      if (local) local.failed = true;
      save(); rerender(); toast("Message not sent. Please try again.", "err");
      return;
    }
    if (local) { local.dbMsg = data.id; delete local.failed; }
    save(); rerender();
  }

  // ---------- provider: real requests and quotes ----------
  async function loadProviderJobs() {
    if (!me || me.role !== "provider") return;
    const { data, error } = await sb.from("jobs")
      .select("id, title, description, district, scheduled_for, status, created_at, provider_id, expat_id, users!jobs_expat_id_fkey(full_name, district, avatar_url, user_languages(language_code, level))")
      .in("status", ["requested", "quoted", "booked", "in_progress", "done", "disputed", "cancelled"]).order("created_at", { ascending: false }).limit(50);
    if (error) return err("provider jobs", error);
    const liveIds = new Set(data.map((r) => r.id));
    S.pjobs = (S.pjobs || []).filter((j) => !j.dbJob || liveIds.has(j.dbJob));
    // A real provider sees only their own jobs and money: the prototype's sample requests and
    // payouts are cleared once, the first time this account loads its jobs on this device.
    if (S.realFor !== me.id) {
      S.pjobs = (S.pjobs || []).filter((j) => j.dbJob);
      S.payouts = [];
      S.pchats = Object.fromEntries(Object.entries(S.pchats || {}).filter(([k]) => k.startsWith("dbe")));
      S.realFor = me.id;
    }
    if (typeof pensure === "function") pensure();
    const PROV_STATUS = { requested: "new", quoted: "quoted", booked: "paid", in_progress: "done", done: "released", disputed: "disputed", cancelled: "cancelled" };
    const firstLoad = !S.pjobsSeen;
    data.forEach((r) => {
      const known = S.pjobs.find((x) => x.dbJob === r.id);
      if (!known) return;
      const next = PROV_STATUS[r.status];
      if (next && next !== known.status && !(known.status === "done" && r.status === "booked")) {
        const who = (EXPATS.find((e) => e.id === known.eid) || {}).name || "The customer";
        const msg = { paid: who.split(" ")[0] + " paid into escrow: you can do the job", released: "Payment released to you: " + known.title,
          disputed: who.split(" ")[0] + " reported a problem, payment on hold", cancelled: known.title + " was cancelled" }[next];
        known.status = next;
        if (msg && !firstLoad) toast(msg);
      }
    });
    S.pjobsSeen = true;
    data.forEach((r) => {
      const id = "db" + r.id;
      if (S.pjobs.some((x) => x.id === id)) return;
      const eid = "dbe" + r.expat_id, u = r.users || {};
      if (!EXPATS.some((e) => e.id === eid)) {
        const langs = (u.user_languages || []).map((l) => [l.language_code.trim().toUpperCase(), FROM_DB[l.level] || "B1"]);
        EXPATS.push({ id: eid, photo: okImg(u.avatar_url) ? u.avatar_url : undefined, name: clean(u.full_name) || "Kodu customer", ini: clean(u.full_name || "K").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase(),
          lang: (langs[0] || ["EN"])[0], langs: langs.length ? langs : [["EN", "C1"]], area: clean(r.district || u.district) || "Tallinn", since: "new", addr: clean(r.district) || "", code: "", floor: "" });
      }
      const when = r.scheduled_for ? new Date(r.scheduled_for) : nextDate("Thu", "10:00");
      S.pjobs.unshift({ id, dbJob: r.id, eid, title: clean(r.title), desc: clean(r.description) || "", photos: 0, day: DAYS[when.getDay()],
        slot: String(when.getHours()).padStart(2, "0") + ":" + String(when.getMinutes()).padStart(2, "0"), date: when.getDate(),
        status: PROV_STATUS[r.status] || "new", urgency: "This week", hours: 1.5,
        materials: 0, matDesc: "", ago: "just now", live: true });
      if (S.pchats && !S.pchats[eid]) S.pchats[eid] = { eid, t: Date.now(), unread: 0, msgs: [{ sys: true, text: "Request from the live app · translated automatically" }] };
      if (r.status === "requested" && S.pjobsSeen && !firstLoad) toast("New request: " + clean(r.title));
      if (r.provider_id === me.id) listen(r.id, () => S.pchats[eid], eid);
    });
    // After a reload the jobs are already saved, but the customer cards and listeners are not
    data.forEach((r) => {
      const eid = "dbe" + r.expat_id, u = r.users || {};
      if (!EXPATS.some((e) => e.id === eid)) {
        const langs = (u.user_languages || []).map((l) => [l.language_code.trim().toUpperCase(), FROM_DB[l.level] || "B1"])
          .sort((a, b) => ["Native", "C2", "C1", "B2", "B1", "A2", "A1"].indexOf(a[1]) - ["Native", "C2", "C1", "B2", "B1", "A2", "A1"].indexOf(b[1]));
        EXPATS.push({ id: eid, photo: okImg(u.avatar_url) ? u.avatar_url : undefined, name: clean(u.full_name) || "Kodu customer", ini: clean(u.full_name || "K").split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase(),
          lang: (langs[0] || ["EN"])[0], langs: langs.length ? langs : [["EN", "C1"]], area: clean(r.district || u.district) || "Tallinn", since: "new", addr: clean(r.district) || "", code: "", floor: "" });
      }
      if (S.pchats && !S.pchats[eid]) S.pchats[eid] = { eid, t: Date.now(), unread: 0, msgs: [{ sys: true, text: "Request from the live app · translated automatically" }] };
      if (r.provider_id === me.id) listen(r.id, () => S.pchats[eid], eid);
    });
    for (const r of data) if (r.provider_id === me.id) await loadHistory(r.id, S.pchats && S.pchats["dbe" + r.expat_id]);
    // Photos the expat attached, and the expat's profile picture for requests already listed
    for (const r of data) {
      const pj = S.pjobs.find((x) => x.dbJob === r.id);
      if (pj) await loadJobPhotos(r.id, pj);
      const ex = EXPATS.find((e) => e.id === "dbe" + r.expat_id);
      if (ex && r.users && okImg(r.users.avatar_url)) ex.photo = r.users.avatar_url;
    }
    save(); rerender();
  }

  // ---------- real providers: no scripted replies ----------
  // Logged in to a real account, nobody answers by script, not even the sample providers.
  // Providers who registered in the live app ("u" ids) are real people: their replies and quotes
  // come from the database, so the prototype's scripted reply is switched off for them.
  const isRealProvider = (pid) => String(pid || "").startsWith("u");
  if (typeof window.providerReplies === "function") {
    const scripted = window.providerReplies;
    window.providerReplies = function (pid) { if (me || isRealProvider(pid)) return; return scripted(pid); };
  }
  // Customers who come from the database ("dbe" ids) are real people too: on the provider side
  // their replies, payments and time changes arrive from the database, never from a script.
  const isRealExpat = (eid) => String(eid || "").startsWith("dbe");
  if (typeof window.customerActs === "function") {
    const scriptedCustomer = window.customerActs;
    window.customerActs = function (eid) { if (me || isRealExpat(eid)) return; return scriptedCustomer(eid); };
  }
  if (typeof window.proposeReply === "function") {
    const scriptedPropose = window.proposeReply;
    window.proposeReply = function (j) { if (me || (j && isRealExpat(j.eid))) return; return scriptedPropose(j); };
  }

  // ---------- expat: jobs, quotes and chat history from the database ----------
  const STATUS_FROM_DB = { requested: "requested", quoted: "quoted", booked: "paid", in_progress: "paid", done: "done", cancelled: "cancelled", disputed: "disputed" };
  const whenOf = (iso) => { const d = iso ? new Date(iso) : new Date(); return { day: DAYS[d.getDay()], slot: String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0") }; };
  const loadedHistory = new Set();

  async function loadHistory(jobId, chat) {
    const key = (me ? me.id : 0) + ":" + jobId;
    if (loadedHistory.has(key) || !chat) return;
    loadedHistory.add(key);
    const { data } = await api.messages(jobId);
    if (!data || !data.length) return;
    const known = new Set(chat.msgs.filter((m) => m.dbMsg).map((m) => m.dbMsg));
    const fresh = data.filter((m) => !known.has(m.id));
    // Messages typed in this browser are already shown; only add what came from elsewhere
    if (chat.msgs.some((m) => m.me && !m.dbMsg)) { fresh.filter((m) => m.sender_id !== me.id).forEach((m) => chat.msgs.push({ text: clean(m.translated_text), orig: clean(m.original_text), when: "earlier", dbMsg: m.id })); }
    else fresh.forEach((m) => chat.msgs.push(m.sender_id === me.id ? { me: true, text: clean(m.original_text), when: "earlier", dbMsg: m.id } : { text: clean(m.translated_text), orig: clean(m.original_text), when: "earlier", dbMsg: m.id }));
    chat.t = Date.now();
  }

  async function syncExpatJobs() {
    if (!me || me.role !== "expat") return;
    const { data, error } = await api.myJobs();
    if (error) return err("my jobs", error);
    if (typeof ensure === "function") ensure();
    let changed = false;
    // Jobs removed from the database (for example by the demo reset) leave this screen too
    const liveIds = new Set(data.map((r) => r.id)), before = (S.jobs2 || []).length;
    S.jobs2 = (S.jobs2 || []).filter((j) => !j.dbId || liveIds.has(j.dbId));
    if (S.jobs2.length !== before) { changed = true; if (S.jobId && !S.jobs2.some((j) => j.id === S.jobId)) S.jobId = null; }
    for (const r of data) {
      const p = P.find((x) => x.dbId === r.provider_id);
      if (!p) continue;
      let j = (S.jobs2 || []).find((x) => x.dbId === r.id);
      const quote = (r.quotes || []).find((q) => q.status === "accepted") || (r.quotes || []).find((q) => q.status === "sent");
      const held = (r.payments || []).filter((x) => ["held", "released"].includes(x.status)).reduce((a, x) => a + Number(x.amount), 0);
      if (!j) {
        const w = whenOf(r.scheduled_for);
        j = { id: "dbj" + r.id, dbId: r.id, pid: p.id, title: clean(r.title), desc: clean(r.description) || "", urgency: "This week", photos: 0, day: w.day, slot: w.slot,
              status: STATUS_FROM_DB[r.status] || "requested", hours: 1.5, materials: 0, matDesc: "", rated: (r.reviews || []).length > 0 };
        if (quote) { j.fixed = Number(quote.labour_price); j.materials = Number(quote.materials_deposit) || 0; j.matDesc = j.materials ? "materials" : "none"; j.deposit = j.materials > 0; }
        if (quote && j.status === "quoted") j.status = "requested"; // let the quote below show its card
        if (r.services) j.fixed = Number(r.services.fixed_price);
        if (held) j.dbPaid = held;
        S.jobs2.push(j); changed = true;
        if (!S.chats[p.id]) S.chats[p.id] = { pid: p.id, t: Date.now(), unread: 0, msgs: [{ sys: true, text: `Chat with ${p.name.split(" ")[0]} · translated automatically` }] };
      }
      // A real quote arrived: show it with the provider's own price
      if (quote && j.status === "requested") {
        j.status = "quoted"; j.fixed = Number(quote.labour_price); j.materials = Number(quote.materials_deposit) || 0;
        j.matDesc = j.materials ? "materials" : "none"; j.deposit = j.materials > 0; j.dbQuote = quote.id;
        const c = S.chats[p.id];
        if (c && !c.msgs.some((m) => m.quote === j.id)) { c.msgs.push({ quote: j.id, when: "now" }); c.unread = (c.unread || 0) + 1; c.t = Date.now(); }
        toast(p.name.split(" ")[0] + " sent a quote"); changed = true;
      }
      if (quote) j.dbQuote = quote.id;
      // The provider marked the job as finished: ask the expat to check and confirm
      if (r.status === "in_progress" && j.status === "paid" && !j.providerDone) {
        j.providerDone = true; changed = true;
        const c = S.chats[p.id];
        if (c) { c.msgs.push({ sys: true, text: p.name.split(" ")[0] + " marked the job as done. Check the work, then confirm to release the payment." }); c.unread = (c.unread || 0) + 1; c.t = Date.now(); }
        toast(p.name.split(" ")[0] + " finished the job: please confirm");
      }
      // A problem settled by Kodu
      if (r.status === "cancelled" && (r.payments || []).some((x) => x.status === "refunded") && j.status !== "refunded") { j.status = "refunded"; changed = true; toast("Kodu refunded you for " + j.title); }
      if (r.status === "done" && j.status === "disputed") { j.status = "done"; changed = true; toast("Kodu settled the problem on " + j.title); }
      // Reported from another device, or reopened by Kodu: follow the database
      if (r.status === "disputed" && j.status === "paid") { j.status = "disputed"; changed = true; }
      if (["booked", "in_progress"].includes(r.status) && j.status === "disputed" && !(j.disputedAt && Date.now() - j.disputedAt < 30000)) { j.status = "paid"; changed = true; }
      // Server side moves the screen cannot know about (released automatically, cancelled elsewhere)
      if (r.status === "done" && j.status === "paid") { j.status = "done"; changed = true; }
      if (r.status === "cancelled" && !["cancelled", "refunded"].includes(j.status)) { j.status = "cancelled"; changed = true; }
      await loadHistory(r.id, S.chats[p.id]);
      if (await loadJobPhotos(r.id, j)) changed = true;
      listen(r.id, () => S.chats[p.id], p.id);
    }
    if (changed) { save(); rerender(); }
  }

  // ---------- photos and documents ----------
  // The screens only tick a photo button. In live mode the button first asks for a real file;
  // files chosen before the account or the job exists wait here and are uploaded afterwards.
  const DOC_TYPE = { Front: "id_card", Back: "id_card", Selfie: "id_card", Licence: "trade_licence" };
  const waiting = { docs: [], request: [] };
  const picker = Object.assign(document.createElement("input"), { type: "file", accept: "image/jpeg,image/png,image/webp,image/heic" });
  picker.style.display = "none";
  document.body.appendChild(picker);
  let replaying = false;

  function pickFile() {
    return new Promise((resolve) => {
      picker.value = "";
      picker.onchange = () => resolve(picker.files[0] || null);
      picker.oncancel = () => resolve(null);
      picker.click();
    });
  }

  async function uploadWaiting() {
    if (!me) return;
    if (me.role === "provider" && waiting.docs.length) {
      const prof = await sb.from("provider_profiles").select("user_id").eq("user_id", me.id).maybeSingle();
      if (!prof.data) return; // profile is created by syncProfile; try again after it
      while (waiting.docs.length) {
        const [type, file] = waiting.docs[0];
        const { error } = await api.uploadDocument(type, file);
        if (error) { err("document", error); return; }
        waiting.docs.shift();
      }
      toast("Documents sent to Kodu for checking");
    }
  }

  async function uploadToJob(jobId, files) {
    for (const f of files) {
      const { error } = await api.uploadJobPhoto(jobId, f);
      if (error) { err("photo", error); return false; }
    }
    return true;
  }

  // Shrinks a photo in the browser before upload (phones take 4000 px pictures) and makes a small
  // preview that is kept with the screen. Not an image (a PDF document)? The original is used.
  function shrink(file, max, previewMax = 360) {
    return new Promise((resolve) => {
      if (!/^image\/(jpeg|png|webp|gif|bmp)$/.test(file.type)) return resolve({ upload: file, preview: null });
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const draw = (m, q) => {
          const k = Math.min(1, m / Math.max(img.naturalWidth, img.naturalHeight));
          const c = document.createElement("canvas");
          c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
          c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
          return c;
        };
        const preview = draw(previewMax).toDataURL("image/jpeg", 0.72);
        draw(max).toBlob((blob) => {
          URL.revokeObjectURL(url);
          const name = (file.name || "photo").replace(/\.[^.]+$/, "") + ".jpg";
          resolve({ upload: blob ? new File([blob], name, { type: "image/jpeg" }) : file, preview });
        }, "image/jpeg", 0.85);
      };
      img.onerror = () => { URL.revokeObjectURL(url); resolve({ upload: file, preview: null }); };
      img.src = url;
    });
  }

  // Previews of picked photos, by tile: "draft:Photo 1", "doc:Front", "dp:<job>:<tile>", "fin:<job>:<tile>"
  const pv = () => (S.pv = S.pv || {});
  const tileKey = (el) => {
    const d = el.dataset;
    if (d.doc) return "doc:" + d.doc;
    if (d.dphoto) return "draft:" + d.dphoto;
    if (d.dp) return "dp:" + S.jobId + ":" + d.dp;
    if (d.fin) return "fin:" + S.preqId + ":" + d.fin;
    return null;
  };

  window.addEventListener("click", (e) => {
    if (replaying) return;
    const el = e.target.closest && e.target.closest("[data-doc],[data-dphoto],[data-dp],[data-fin]");
    if (!el) return;
    const demo = !me && (S.loggedIn || isSample(S.email)); // demo session: photos stay in this browser only
    e.preventDefault(); e.stopImmediatePropagation();
    const tile = tileKey(el);
    // ID documents may be a PDF; everything on a job (requests, problem reports, finished work) is a photo
    const isDoc = el.dataset.doc !== undefined;
    const old = picker.accept; picker.accept = isDoc ? "image/jpeg,image/png,image/webp,image/heic,application/pdf" : "image/jpeg,image/png,image/webp,image/heic";
    pickFile().then(async (picked) => {
      picker.accept = old;
      if (!picked) return;
      const isImage = /^image\//.test(picked.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(picked.name || "");
      if (!isImage && !(isDoc && (picked.type === "application/pdf" || /\.pdf$/i.test(picked.name || "")))) {
        toast(isDoc ? "Please choose a photo or a PDF of the document" : "Please choose a photo (JPG, PNG or HEIC)", "err"); return;
      }
      if (picked.size > (isImage ? 20 : 10) * 1024 * 1024) { toast(isImage ? "Photos can be up to 20 MB" : "PDF files can be up to 10 MB", "err"); return; }
      const { upload: file, preview } = await shrink(picked, 1600);
      if (file.size > 10 * 1024 * 1024) { toast("This file is too large. Please choose one under 10 MB", "err"); return; }
      if (preview && tile) { pv()[tile] = preview; save(); }
      const d = el.dataset;
      // let the screen tick the button as before (find it again in case the screen redrew)
      const key = ["doc", "dphoto", "dp", "fin"].find((k) => d[k] !== undefined);
      const attr = "data-" + key, now = document.querySelector(`[${attr}="${CSS.escape(d[key])}"]`) || el;
      replaying = true; now.click(); replaying = false;
      decorate();
      if (demo) return;
      if (d.doc) { waiting.docs.push([DOC_TYPE[d.doc] || "id_card", file]); await uploadWaiting(); }
      if (d.dphoto) waiting.request.push(file);
      if (d.dp) {
        const j = (S.jobs2 || []).find((x) => x.id === S.jobId);
        if (j && j.dbId && await uploadToJob(j.dbId, [file])) toast("Photo saved with your report");
      }
      if (d.fin) {
        const j = S.pjobs.find((x) => x.id === S.preqId);
        if (j && j.dbJob && await uploadToJob(j.dbJob, [file])) toast(d.fin + " photo saved to the job");
      }
    });
  }, true);

  // A new request takes the photos picked for it, so both sides can see them
  function attachDraftPhotos(j) {
    if (!j) return;
    const urls = ["Photo 1", "Photo 2"].map((k) => pv()["draft:" + k]).filter(Boolean);
    if (urls.length) { j.photoUrls = urls; j.photos = Math.max(j.photos || 0, urls.length); }
    delete pv()["draft:Photo 1"]; delete pv()["draft:Photo 2"];
    save();
  }

  // Photos already uploaded to a job, as links that work for an hour
  async function loadJobPhotos(jobId, target) {
    if (!target || (target.photoUrlsAt && Date.now() - target.photoUrlsAt < 45 * 60 * 1000)) return false;
    const { data: files } = await sb.storage.from("job-photos").list(String(jobId), { limit: 12, sortBy: { column: "created_at", order: "asc" } });
    const paths = (Array.isArray(files) ? files : []).filter((f) => f.name && !f.name.startsWith(".")).map((f) => jobId + "/" + f.name);
    if (!paths.length) return false;
    const { data: signed } = await sb.storage.from("job-photos").createSignedUrls(paths, 3600);
    const urls = (Array.isArray(signed) ? signed : []).map((x) => x.signedUrl).filter((u) => okImg(u));
    if (!urls.length) return false;
    target.photoUrls = urls; target.photoUrlsAt = Date.now(); target.photos = Math.max(target.photos || 0, urls.length);
    return true;
  }

  // Shows the real picture on every photo tile that has one
  function decorate() {
    const store = pv();
    const jobOf = (id) => (S.jobs2 || []).find((x) => x.id === id) || (S.pjobs || []).find((x) => x.id === id);
    document.querySelectorAll("[data-doc],[data-dphoto],[data-dp],[data-fin],[data-jphoto]").forEach((el) => {
      let u = null;
      if (el.dataset.jphoto) {
        const [id, i] = el.dataset.jphoto.split(":"); const j = jobOf(id);
        u = j && j.photoUrls ? j.photoUrls[Number(i)] : null;
      } else {
        const k = tileKey(el); u = k ? store[k] : null;
        if (!el.className.includes("done")) u = null; // tile was cleared by the screen
      }
      if (u && okImg(u)) { el.classList.add("has-img"); el.style.backgroundImage = `url("${u}")`; }
      else if (el.classList.contains("has-img")) { el.classList.remove("has-img"); el.style.backgroundImage = ""; }
    });
  }
  let decoQueued = false;
  new MutationObserver(() => {
    if (decoQueued) return;
    decoQueued = true;
    requestAnimationFrame(() => { decoQueued = false; decorate(); });
  }).observe(document.body, { childList: true, subtree: true });

  // Tap a photo to see it full size
  window.addEventListener("click", (e) => {
    const el = e.target.closest && e.target.closest("[data-jphoto].has-img");
    if (!el) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const big = document.createElement("div");
    big.className = "lightbox"; big.setAttribute("role", "dialog"); big.setAttribute("aria-label", "Photo");
    const img = document.createElement("img");
    img.src = el.style.backgroundImage.slice(5, -2); img.alt = "Job photo";
    big.appendChild(img);
    big.addEventListener("click", () => big.remove());
    document.addEventListener("keydown", function esc(k) { if (k.key === "Escape") { big.remove(); document.removeEventListener("keydown", esc); } });
    document.body.appendChild(big);
  }, true);

  // Profile photo: tap your own avatar on the profile page
  window.addEventListener("click", (e) => {
    const el = e.target.closest && e.target.closest('[data-act="avatar"]');
    if (!el) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const old = picker.accept; picker.accept = "image/*";
    pickFile().then(async (picked) => {
      picker.accept = old;
      if (!picked) return;
      const { upload, preview } = await shrink(picked, 512, 160);
      if (!preview) { toast("Please choose a JPG or PNG photo", "err"); return; }
      if (!me) { S.photo = preview; save(); rerender(); toast("Profile photo updated"); return; }
      const path = `${me.id}/avatar-${Date.now()}.jpg`;
      const up = await sb.storage.from("avatars").upload(path, upload, { contentType: "image/jpeg", upsert: true });
      if (up.error) { toast(up.error.message, "err"); return; }
      const url = sb.storage.from("avatars").getPublicUrl(path).data.publicUrl;
      const { error } = await sb.from("users").update({ avatar_url: url }).eq("id", me.id);
      if (error) { toast(error.message, "err"); return; }
      S.photo = url; save();
      const mine = P.find((x) => x.dbId === me.id); if (mine) mine.photo = url;
      rerender(); toast("Profile photo updated");
    });
  }, true);

  // ---------- hooks on the existing screens ----------
  // Log in: check the real account before the demo handler runs
  window.addEventListener("submit", async (e) => {
    const f = e.target, k = f.dataset && f.dataset.form;
    if (k !== "login") return;
    readForm(f);
    if (isSample(S.email)) return; // demo account: keep the prototype behaviour
    e.preventDefault(); e.stopPropagation();
    if (!validate(["email", "password"])) { render(); return; }
    const { error } = await api.signIn(S.email.trim(), S.password);
    if (error) { toast(error.message, "err"); return; }
    await refreshMe();
    if (me && await profileMissing()) { startSetup(me.role === "provider" ? "Welcome back. Finish your provider profile so customers can find you" : "Welcome back. Add your languages to finish your profile"); return; }
    if (me) { S.role = me.role === "provider" ? "provider" : "expat"; S.name = clean(me.full_name); await loadMyLanguages(); }
    S.loggedIn = true; save(); toast("Logged in as " + S.email);
    go(S.role === "provider" ? "phome" : "ehome");
    await syncProfile(); await loadMyProviderProfile(); await loadProviderJobs(); await syncExpatJobs();
  }, true);

  // Watch the other actions: let the prototype run, then mirror the result
  function watch(type) {
    window.addEventListener(type, (e) => {
      const t = e.target, act = t.closest && t.closest("[data-act]") ? t.closest("[data-act]").dataset.act : null;
      const sv = t.closest && t.closest("[data-sv]") ? t.closest("[data-sv]").dataset.sv : null;
      const ta = document.querySelector("textarea[name=rvtext]");
      const review = { stars: S.rv && S.rv.stars, text: ta ? ta.value.trim() : "" };
      const form = type === "submit" ? t.dataset.form : null;
      const dspText = (document.querySelector("textarea[name=dtext]") || {}).value || (S.dsp && S.dsp.t) || "";
      const was = { loggedIn: S.loggedIn, jobs: (S.jobs2 || []).length, view: S.view, pview: S.pview, preqId: S.preqId };
      tick(async () => {
        if (act === "sendRequest" && (S.jobs2 || []).length > was.jobs) attachDraftPhotos(S.jobs2.find((x) => x.id === S.jobId));
        // Registration finished in this tab: create the real account
        if (!was.loggedIn && S.loggedIn && !me) { await createAccount(); await uploadWaiting(); }
        else if (!was.loggedIn && S.loggedIn && me) { S.googleSignup = false; save(); await syncProfile(); await uploadWaiting(); }
        // Request or instant booking
        if (act === "sendRequest" && (S.jobs2 || []).length > was.jobs) await saveJob(S.jobs2.find((x) => x.id === S.jobId));
        // Expat chat message
        if (form === "msg" && me) {
          const job = (S.jobs2 || []).filter((x) => x.pid === was.view && x.dbId).pop();
          const c = S.chats[was.view], last = c && [...c.msgs].reverse().find((m) => m.me);
          if (job && last) await sendLive(job.dbId, last.text, last);
        }
        // Provider chat message
        if (form === "pmsg" && me) {
          const j = S.pjobs.find((x) => x.eid === was.pview && x.dbJob);
          const c = S.pchats[was.pview], last = c && [...c.msgs].reverse().find((m) => m.me);
          if (j && last) await sendLive(j.dbJob, last.text, last);
        }
        // Provider quote
        if (form === "quote" && me) {
          const j = S.pjobs.find((x) => x.id === was.preqId);
          if (j && j.dbJob) {
            const labour = j.fixed ? Number(j.fixed) : (Number(S.rate) || 40) * (j.hours || 1);
            const { error } = await api.sendQuote(j.dbJob, Math.round(labour * 100) / 100, Number(j.materials) || 0);
            if (error) toast(error.message, "err");
            else {
              const mats = Number(j.materials) || 0, total = Math.round((labour + mats) * 1.1 * 100) / 100;
              await sendLive(j.dbJob, `Quote: ${money(labour)} labour${mats ? " + " + money(mats) + " materials" : ""}. Total with Kodu fee ${money(total)}, held safely until the job is done.`);
              toast("Quote sent");
            }
          }
        }
        // Pay into escrow
        if (act === "payNow" && me && !(window.KODU_CONFIG || {}).stripePublishableKey) { // with Stripe on, stripe.js takes over
          const j = (S.jobs2 || []).find((x) => x.id === S.jobId);
          if (j && j.dbId && !j.dbPaid) {
            const { data: sent } = await sb.from("quotes").select("id, job_id, provider_id").eq("job_id", j.dbId).eq("status", "sent").order("sent_at", { ascending: false }).limit(1);
            if (sent && sent[0]) { const acc = await api.acceptQuote(sent[0]); if (acc.error) { toast(acc.error.message, "err"); return; } }
            const { data, error } = await api.startPayment(j.dbId, quote(j).total);
            if (error) toast(error.message, "err");
            else if (data && data.test_mode) { j.dbPaid = data.amount; save(); toast(money(data.amount) + " held by Kodu · test payment, no card charged"); }
            else if (data && data.client_secret) { j.dbPaid = data.amount; save(); toast("Stripe payment started"); }
          }
        }
        // Job done: release the money
        if (act === "confirmDone" && me) {
          const j = (S.jobs2 || []).find((x) => x.id === S.jobId);
          if (j && j.dbId) { const { error } = await api.confirmJobDone(j.dbId); if (error) toast(error.message, "err"); }
        }
        // Review
        if (act === "sendReview" && me && review.stars) {
          const j = (S.jobs2 || []).find((x) => x.id === S.jobId);
          if (j && j.dbId) { const { error } = await api.leaveReview(j.dbId, review.stars, review.text || null); if (error) err("review", error); }
        }
        // Provider sends a change order
        if (sv === "cosend" && me) {
          const j = S.pjobs.find((x) => x.id === was.preqId);
          if (j && j.dbJob && j.co && !j.co.dbId) {
            const { data, error } = await api.proposeChangeOrder(j.dbJob, j.co.reason, j.co.amt);
            if (error) toast(error.message, "err"); else { j.co.dbId = data.id; save(); }
          }
        }
        // Expat answers a change order
        if ((sv === "coapprove" || sv === "codecline") && me) {
          const j = (S.jobs2 || []).find((x) => x.id === S.jobId);
          if (j && j.dbId) {
            const { data: pending } = await sb.from("change_orders").select("id").eq("job_id", j.dbId).eq("status", "pending");
            for (const co of pending || []) await api.answerChangeOrder(co.id, sv === "coapprove");
            if (sv === "coapprove" && j.dbPaid) {
              const { data } = await api.startPayment(j.dbId, j.dbPaid);
              if (data && data.amount) toast(money(data.amount) + " added to escrow");
            }
          }
        }
        // Provider marks a paid job as finished: the expat is asked to confirm
        if (act === "pdone2" && me && me.role === "provider") {
          const j = S.pjobs.find((x) => x.id === was.preqId);
          if (j && j.dbJob && j.status === "done") {
            const { error } = await sb.from("jobs").update({ status: "in_progress" }).eq("id", j.dbJob);
            if (error) toast(error.message, "err");
            else await sendLive(j.dbJob, "The job is finished. Please check the work and confirm in Kodu to release the payment.");
          }
        }
        // Problem report: freeze the escrow and tell the provider in the chat
        if (act === "sendDispute" && me) {
          const j = (S.jobs2 || []).find((x) => x.id === S.jobId);
          if (j && j.dbId && j.status === "disputed") {
            const { error } = await sb.from("jobs").update({ status: "disputed" }).eq("id", j.dbId);
            if (error) toast(error.message, "err");
            else await sendLive(j.dbId, "Problem reported: " + (j.dispute || "job not finished") + (dspText.trim() ? ". " + dspText.trim() : ""));
          }
        }
        // Cancelled request or booking
        if (act === "cancel" && me) {
          const j = (S.jobs2 || []).find((x) => x.id === S.jobId);
          if (j && j.dbId && j.status === "cancelled") {
            const { error } = await sb.from("jobs").update({ status: "cancelled" }).eq("id", j.dbId);
            if (error) toast(error.message, "err");
          }
        }
        // Log out everywhere
        if (act === "logout" && me) { await api.signOut(); me = null; state.me = null; badge(); }
      });
    }, true);
  }
  watch("click");
  watch("submit");

  // Expat / Provider switch: always the two real test accounts, so a message typed on one side
  // shows up on the other after switching. The sample personas stay behind the demo login only.
  const TEST = { expat: "kodu.customer@example.com", provider: "kodu.provider@example.com" };
  const TEST_PASSWORD = "Kodu2026"; // public test password, printed in the course documents
  async function loadMyLanguages() {
    if (!me) return;
    const { data } = await sb.from("user_languages").select("language_code, level").eq("user_id", me.id);
    const order = ["native", "fluent", "basic"];
    const rows = (data || []).slice().sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level));
    if (rows.length) S.langs = Object.fromEntries(rows.map((r) => [r.language_code.trim().toUpperCase(), FROM_DB[r.level] || "B1"]));
  }
  let switching = false;
  window.addEventListener("click", async (e) => {
    const t = e.target.closest && e.target.closest("[data-switch]");
    if (!t) return;
    const to = t.dataset.switch === "provider" ? "provider" : "expat";
    e.preventDefault(); e.stopImmediatePropagation();
    if (switching) return;
    if (me && (me.role === "provider" ? "provider" : "expat") === to && S.loggedIn) return;
    switching = true;
    try {
      toast("Switching to " + (to === "provider" ? "Mart, the test provider" : "Sofía, the test customer") + "…");
      // This window's login only: the other window stays signed in as the other test account
      try { sessionStorage.setItem("kodu.tabAuth", "1"); } catch (x) {}
      if (me) { await api.signOut("local"); me = null; state.me = null; }
      stopListening();
      const { error } = await api.signIn(TEST[to], TEST_PASSWORD);
      if (error) { toast(error.message, "err"); return; }
      await refreshMe();
      if (!me) { toast("Could not log in to the test account", "err"); return; }
      S = Object.assign(blank(), { role: to, email: TEST[to], loggedIn: true, otpOk: true, name: clean(me.full_name) });
      await loadMyLanguages();
      save(); history = []; badge();
      go(to === "provider" ? "phome" : "ehome");
      await loadMyProviderProfile(); await loadProviderJobs(); await syncExpatJobs();
      save(); rerender();
      toast("Logged in as " + clean(me.full_name));
    } finally { switching = false; }
  }, true);

  // Forgot password: real reset email (not for the sample accounts)
  window.addEventListener("click", async (e) => {
    const el = e.target.closest && e.target.closest('[data-act="forgot"]');
    if (!el) return;
    const f = document.querySelector("form[data-form=login]");
    if (f) readForm(f);
    const email = (S.email || "").trim();
    if (!email || isSample(email)) return; // demo behaviour
    e.preventDefault(); e.stopImmediatePropagation();
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    toast(error ? error.message : "Reset link sent to " + email, error ? "err" : undefined);
  }, true);

  // Google sign in: remember which app (expat or provider) it started from, then go to Google
  window.addEventListener("click", async (e) => {
    const el = e.target.closest && e.target.closest('[data-act="google"]');
    if (!el) return;
    e.preventDefault(); e.stopImmediatePropagation();
    try { localStorage.setItem("kodu.google", JSON.stringify({ role: S.role === "provider" ? "provider" : "expat" })); } catch (x) {}
    save();
    const { error } = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname } });
    if (error) toast(error.message, "err");
  }, true);

  /** Back from Google: log a known user in, or let a new one finish the profile steps */
  /** True when the account still lacks what its screens need: languages, and for a provider the provider profile */
  async function profileMissing() {
    if (!me || me.role === "admin") return false;
    const { data: langs } = await sb.from("user_languages").select("language_code").eq("user_id", me.id).limit(1);
    if (!(langs && langs.length)) return true;
    if (me.role !== "provider") return false;
    const { data: pp } = await sb.from("provider_profiles").select("user_id").eq("user_id", me.id).maybeSingle();
    return !pp;
  }

  /** Sends a signed in user through the remaining profile steps; the profile is saved at the end */
  function startSetup(message) {
    S.role = me.role === "provider" ? "provider" : "expat"; S.email = me.email; S.name = clean(me.full_name);
    S.loggedIn = false; S.pendingSync = true; S.googleSignup = true; S.terms = true; save();
    history = [];
    go(S.role === "provider" ? "trade" : "langs");
    toast(message);
  }

  async function finishGoogle(g) {
    const isNew = await profileMissing();
    if (isNew && g.role === "provider" && me.role === "expat") {
      const { error } = await sb.rpc("become_provider");
      if (error) toast(error.message, "err"); else await refreshMe();
    }
    S.role = me.role === "provider" ? "provider" : "expat"; S.email = me.email; S.name = clean(me.full_name);
    if (isNew) startSetup("Signed in with Google. A few details and you are done");
    else {
      S.loggedIn = true; S.googleSignup = false; save(); history = [];
      go(S.role === "provider" ? "phome" : "ehome");
      toast("Logged in with Google");
    }
  }

  // Coming back from the reset email: choose a new password
  sb.auth.onAuthStateChange(async (event) => {
    if (event !== "PASSWORD_RECOVERY") return;
    setTimeout(async () => {
      const pw = window.prompt("Choose a new Kodu password (at least 8 characters)");
      if (!pw || pw.length < 8) { toast("Password not changed", "err"); return; }
      const { error } = await sb.auth.updateUser({ password: pw });
      toast(error ? error.message : "Password changed, you are logged in", error ? "err" : undefined);
    }, 300);
  });

  // Check for news every 30 seconds while the page is open
  setInterval(() => {
    if (!me || document.hidden) return;
    (me.role === "provider" ? loadProviderJobs() : syncExpatJobs()).catch((e) => err("sync", e));
  }, 30000);

  // ---------- start ----------
  (async () => {
    badge();
    try {
      await loadReference();
      await loadProviders();
      const { data } = await sb.auth.getSession();
      if (data.session) {
        await refreshMe();
        let g = null;
        try { g = JSON.parse(localStorage.getItem("kodu.google") || "null"); localStorage.removeItem("kodu.google"); } catch (x) {}
        if (me && g) await finishGoogle(g);
        else if (me && !S.googleSignup && await profileMissing()) startSetup(me.role === "provider" ? "Finish your provider profile so customers can find you" : "Add your languages to finish your profile");
        else if (me && !S.loggedIn && !S.googleSignup) { S.loggedIn = true; S.role = me.role === "provider" ? "provider" : "expat"; S.name = clean(me.full_name); S.email = me.email; save(); }
        await syncProfile();
        (S.jobs2 || []).filter((j) => j.dbId).forEach((j) => listen(j.dbId, () => S.chats[j.pid], j.pid));
        await loadMyProviderProfile(); await loadProviderJobs(); await syncExpatJobs();
      }
      api.onAuthChange(async (session) => { if (session && !me) { await refreshMe(); await syncProfile(); await uploadWaiting(); } });
      rerender();
    } catch (e) { err("start", e); }
  })();
})();
