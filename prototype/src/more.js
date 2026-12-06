/* Kodu: profile, privacy, support and sharing screens (these buttons used to lead nowhere).
 *
 *   langpick    your language: chat is translated into it and providers are matched by it
 *   homeinfo    home address and landlord details (expat)
 *   paymethods  the default way to pay at checkout (expat)
 *   verifyme    what is verified on your account, and your phone number (expat)
 *   kprivacy    download a copy of your data, or ask for your account to be deleted
 *   support     a chat with Kodu support, answered by an admin on the admin page
 *   reports     "Report" on a provider or chat goes to the same admin inbox
 *   sharing     real links: share a provider profile (?p=<id>) and invite a tradesperson (?join=provider)
 *   provider    "Set my availability" and "Preview my profile" after registration; Call opens the chat
 *
 * In a demo session (sample account, no backend) everything works in this browser only. */
(() => {
  const api = window.KoduAPI || {};
  const sb = api.client || null;
  const meNow = () => (window.KoduLive && window.KoduLive.me) || null;
  const live = () => !!(sb && meNow());
  const SITE = "https://kodu-neon.vercel.app/";
  const LEVEL_TO_DB = { Native: "native", C2: "fluent", C1: "fluent", B2: "basic", B1: "basic", A2: "basic", A1: "basic" };
  const isProv = () => S.role === "provider";
  const ROW = "width:100%;gap:12px;padding:12px 0;border:none;border-bottom:1px solid #EDE8DF;background:none;font:inherit;font-size:16px;text-align:left";
  const fail = (what, error) => { console.warn("[kodu more] " + what, error); toast(error && error.message ? error.message : "Could not " + what, "err"); };

  // ---------- screens ----------
  Object.assign(SCREENS, {
    langpick: () => {
      const cur = isProv() ? pNative() : myLang();
      return `${bar()}${head("Language", "The language of the app, and the language you read and write messages in.")}
${window.KoduI18n ? `<h3 style="font-size:17px;margin:4px 0 2px">App language</h3><p class="muted" style="font-size:13px;margin:0 0 8px">Menus, buttons, labels and help.</p><div class="card" data-notr style="padding:4px 16px;margin-bottom:16px">${window.KoduI18n.list()}</div>` : ""}
<h3 style="font-size:17px;margin:4px 0 2px">Your language for messages</h3><p class="muted" style="font-size:13px;margin:0 0 8px">Kodu translates messages, requests and quotes into it, and shows you people who speak it first.</p>
<div class="card" style="padding:4px 16px">${Object.keys(LNAME).map((c) => `<button class="row between" data-lang-pick="${c}" style="${ROW}"><span>${LNAME[c]}</span>${c === cur ? `<span class="pill ok">Your language</span>` : ""}</button>`).join("")}</div>
`;
    },

    homeinfo: () => `${bar()}${head("Home", "Used for bookings, so providers know where to go. Only the district is shown before you book.")}
<form class="col" data-form="homeinfo">
<label class="f"><span class="l">Address</span><div class="in"><input name="address" placeholder="Street, number, flat, district" value="${esc(S.address || "")}" autocomplete="street-address"></div></label>
<label class="row" style="gap:10px;font-size:15px;margin-top:6px"><input type="checkbox" name="landlord" ${S.landlord ? "checked" : ""}> My landlord arranges repairs</label>
<label class="f"><span class="l">Landlord or agency name</span><div class="in"><input name="llName" value="${esc(S.llName || "")}" placeholder="Optional"></div></label>
<label class="f"><span class="l">Landlord email</span><div class="in"><input name="llEmail" type="email" value="${esc(S.llEmail || "")}" placeholder="Optional"></div></label>
<p class="muted" style="font-size:13px">If you add your landlord, Kodu can send them a copy of the quote and invoice.</p>
<div class="foot"><button class="btn p" type="submit">Save</button></div></form>`,

    paymethods: () => {
      const cur = S.payMethod || "Visa";
      const opts = [["Visa", "Card ending 4421", "VISA"], ["Apple Pay", "On this phone", "APPL"], ["Revolut", "Revolut Pay", "REV"]];
      return `${bar()}${head("Payment methods", "Choose what is selected first when you pay. You can change it at checkout.")}
<div class="card" style="padding:4px 16px">${opts.map(([t, s, b]) => `<button class="row" data-paydef="${t}" style="${ROW}"><span class="eic" style="width:48px;height:32px;border-radius:8px;font-size:11px;font-weight:700">${b}</span><span style="flex:1"><b style="display:block;font-size:15px">${t}</b><span class="muted" style="font-size:13px">${s}</span></span><span class="radio ${cur === t ? "on" : ""}"></span></button>`).join("")}</div>
<div class="card" style="background:var(--mint);border:none;margin-top:10px;font-size:14px">Card details are typed straight into the payment provider's form at checkout; Kodu never sees or stores your card number. In this prototype every payment is a test payment and no card is charged.</div>`;
    },

    verifyme: () => {
      const m = meNow();
      const email = (m && m.email) || S.email || "";
      return `${bar()}${head("Verification", "What Kodu has checked on your account. Providers see that you are verified, never your details.")}
<div class="card" style="padding:4px 16px">
<div class="row between" style="padding:12px 0;border-bottom:1px solid #EDE8DF"><span><b style="display:block;font-size:15px">Email</b><span class="muted" style="font-size:13px">${esc(email || "Not added")}</span></span><span class="pill ${email ? "ok" : "gray"}">${email ? "Confirmed" : "Missing"}</span></div>
<div class="row between" style="padding:12px 0"><span><b style="display:block;font-size:15px">Phone</b><span class="muted" style="font-size:13px">${esc(S.phone || "Not added")}</span></span><span class="pill ${S.phone ? "ok" : "gray"}">${S.phone ? "Added" : "Optional"}</span></div></div>
<form class="col" data-form="verifyme" style="margin-top:12px">
<label class="f"><span class="l">Phone number</span><div class="in"><input name="phone" type="tel" inputmode="tel" placeholder="+372 5123 4567" value="${esc(S.phone || "")}" autocomplete="tel"></div></label>
<p class="muted" style="font-size:13px">Your number is only shared with a provider on the day of a booked visit. Customers do not need an ID check; providers do.</p>
<div class="foot"><button class="btn p" type="submit">Save phone number</button></div></form>`;
    },

    kprivacy: () => `${bar()}${head("Privacy and data", "Your data belongs to you. Download it or ask us to delete it at any time.")}
<div class="card" style="padding:4px 16px">
<button class="row" data-act="dlData" style="${ROW}"><span class="eic" style="width:40px;height:40px;border-radius:12px">${ico("eye", "#16201D", 20)}</span><span style="flex:1"><b style="display:block;font-size:15px">Download my data</b><span class="muted" style="font-size:13px">Profile, languages, jobs, messages and payments as a file</span></span></button>
<button class="row" data-legal="privacy" style="${ROW};border-bottom:none"><span class="eic" style="width:40px;height:40px;border-radius:12px">${ico("shield", "#16201D", 20)}</span><span style="flex:1"><b style="display:block;font-size:15px">Privacy notice</b><span class="muted" style="font-size:13px">What we collect and why</span></span></button></div>
<form class="col" data-form="kdelete" style="margin-top:14px">
<h3 style="font-size:17px">Delete my account</h3>
<p class="muted" style="font-size:14px">Open bookings and money held in escrow are settled first. We delete everything else within 30 days and email you when it is done.</p>
<label class="f"><span class="l">Anything we should know? (optional)</span><textarea class="ta" name="delreason" style="min-height:70px">${esc(S.delReason || "")}</textarea></label>
<div class="foot"><button class="btn s" type="submit" style="border-color:var(--terra);color:var(--terra-ink)">Ask to delete my account</button></div></form>`,

    support: () => {
      const msgs = (S.supportMsgs || []).map((m) => `<div style="align-self:${m.mine ? "flex-end" : "flex-start"};max-width:82%;background:${m.mine ? "var(--green)" : "#fff"};color:${m.mine ? "#fff" : "var(--ink)"};border:${m.mine ? "none" : "1px solid var(--line)"};border-radius:18px;padding:10px 14px;font-size:15px">${m.kind && m.kind !== "support" ? `<b style="display:block;font-size:12px;opacity:.8">${m.kind === "report" ? "Report" : "Deletion request"}${m.about ? ": " + esc(m.about) : ""}</b>` : ""}${esc(m.text)}<span style="display:block;font-size:11px;opacity:.7;margin-top:4px">${esc(m.when || "")}</span></div>`).join("");
      return `${bar()}${head("Kodu support", "A real person answers, usually within a few hours. Write in any language.")}
<div class="col" style="gap:8px;margin:6px 0 12px">${msgs || `<p class="muted center" style="font-size:14px;margin:18px 0">Ask about a booking, a payment or anything else.</p>`}</div>
<form class="row" data-form="supportmsg" style="gap:8px;position:sticky;bottom:0;background:var(--bg);padding:8px 0"><div class="in" style="flex:1;border-radius:22px;height:44px"><input name="smsg" placeholder="Write a message" autocomplete="off"></div><button class="ib" type="submit" style="background:var(--green);border:none" aria-label="Send">${ico("send", "#fff", 20)}</button></form>`;
    },
  });

  // ---------- helpers ----------
  const stamp = (iso) => { const d = iso ? new Date(iso) : new Date(); return d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); };
  const clean = (v) => String(v || "").replace(/</g, "‹").replace(/>/g, "›").replace(/"/g, "”");

  async function shareLink(url, title, text) {
    try {
      if (navigator.share) { await navigator.share({ title, text, url }); return; }
    } catch (e) { if (e && e.name === "AbortError") return; }
    try { await navigator.clipboard.writeText(url); toast("Link copied: " + url.replace("https://", "")); }
    catch (e) { window.prompt("Copy this link", url); }
  }

  async function saveLanguages() {
    if (!live()) return;
    const r = await api.setLanguages(Object.entries(S.langs).map(([code, lvl]) => ({ code, level: LEVEL_TO_DB[lvl] || "basic" })));
    if (r && r.error) fail("save your language", r.error);
  }

  async function loadSupport() {
    const m = meNow();
    if (!live()) return;
    const { data, error } = await sb.from("support_messages").select("id, from_admin, kind, about, body, created_at").eq("user_id", m.id).order("created_at");
    if (error) return fail("load support messages", error);
    S.supportMsgs = data.map((x) => ({ id: x.id, mine: !x.from_admin, kind: x.kind, about: clean(x.about), text: clean(x.body), when: stamp(x.created_at) }));
    save();
    if (route === "support") render();
  }

  let supportChannel = null;
  function listenSupport() {
    const m = meNow();
    if (!live() || supportChannel) return;
    supportChannel = sb.channel("support-" + m.id)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "support_messages", filter: "user_id=eq." + m.id }, (p) => {
        const x = p.new;
        if ((S.supportMsgs || []).some((y) => y.id === x.id)) return;
        (S.supportMsgs = S.supportMsgs || []).push({ id: x.id, mine: !x.from_admin, kind: x.kind, about: clean(x.about), text: clean(x.body), when: stamp(x.created_at) });
        save();
        if (x.from_admin) toast("Kodu support replied");
        if (route === "support") render();
      }).subscribe();
  }

  async function sendSupport(kind, body, about) {
    const m = meNow();
    if (!live()) {
      (S.supportMsgs = S.supportMsgs || []).push({ mine: true, kind, about, text: body, when: stamp() });
      S.supportMsgs.push({ mine: false, kind: "support", text: "Thanks! You are using the demo account, so this stays on this phone. Create an account to reach the Kodu team.", when: stamp() });
      save();
      return true;
    }
    const { data, error } = await sb.from("support_messages").insert({ user_id: m.id, kind, body: body.slice(0, 2000), about: about ? about.slice(0, 200) : null }).select("id, created_at").single();
    if (error) { fail("send that", error); return false; }
    (S.supportMsgs = S.supportMsgs || []).push({ id: data.id, mine: true, kind, about: clean(about), text: clean(body), when: stamp(data.created_at) });
    save();
    return true;
  }

  async function downloadData() {
    const out = {
      exported_at: new Date().toISOString(),
      note: "Your Kodu data. In this prototype, payments are test payments.",
      profile: { name: S.name, email: S.email, phone: S.phone || null, role: S.role, languages: S.langs, address: S.address || null, landlord: S.landlord ? { name: S.llName || null, email: S.llEmail || null } : null },
    };
    if (live()) {
      const m = meNow();
      const [u, l, j, s] = await Promise.all([
        sb.from("users").select("id, full_name, city, district, role, login_method, created_at").eq("id", m.id).maybeSingle(),
        sb.from("user_languages").select("language_code, level").eq("user_id", m.id),
        api.myJobs(),
        sb.from("support_messages").select("kind, about, body, from_admin, created_at").eq("user_id", m.id).order("created_at"),
      ]);
      out.account = u.data; out.languages = l.data;
      out.jobs = j.data || [];
      out.support = s.data || [];
      out.messages = [];
      for (const job of out.jobs) { const r = await api.messages(job.id); if (r.data) out.messages.push(...r.data); }
    } else {
      out.jobs = S.jobs2 || S.pjobs || [];
    }
    const blob = new Blob([JSON.stringify(out, null, 2)], { type: "application/json" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "kodu-my-data.json" });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast("Your data is downloading");
  }

  // ---------- clicks (capture phase, before the screens' own handlers) ----------
  window.addEventListener("click", async (e) => {
    const t = e.target.closest && e.target.closest("[data-lang-pick],[data-paydef],[data-act]");
    if (!t) return;
    const d = t.dataset, stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };

    if (d.langPick) {
      stop();
      const c = d.langPick;
      const rest = Object.entries(S.langs || {}).filter(([k]) => k !== c).map(([k, l]) => [k, l === "Native" ? "C2" : l]);
      S.langs = Object.fromEntries([[c, "Native"], ...rest]);
      save(); goBack(); toast("Your language is now " + LNAME[c]);
      await saveLanguages();
      return;
    }
    if (d.paydef) { stop(); S.payMethod = d.paydef; save(); render(); toast(d.paydef + " is now selected first"); return; }

    switch (d.act) {
      case "dlData": stop(); try { await downloadData(); } catch (x) { fail("prepare your data", x); } return;
      case "invite": stop(); return shareLink(SITE + "?join=provider", "Join Kodu", "I use Kodu to find tradespeople in Tallinn. Join as a provider and get customers who write in their own language; Kodu translates.");
      case "share": {
        stop();
        const p = find(S.view);
        return shareLink(SITE + "?p=" + encodeURIComponent(S.view), p ? p.name + " on Kodu" : "Kodu", p ? `${p.name}, ${p.trade} in ${p.area}. Speaks ${p.langs.map(([c]) => LNAME[c] || c).join(", ")}.` : "");
      }
      case "pcall": {
        stop();
        const j = (S.pjobs || []).find((x) => x.id === S.preqId);
        if (!j) return;
        S.pview = j.eid; save(); go("pchat");
        toast("Calls are not part of the prototype, so this opens the translated chat");
        return;
      }
      case "ppreview": {
        stop();
        const name = pName();
        const prev = {
          id: "preview", name, ini: name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase(), bg: "#BFE3D6",
          photo: S.photo, trade: pTrade(), cat: S.trade || "Handyman", city: "Tallinn", area: (S.areaD && S.areaD[0]) || "Tallinn",
          pricing: S.pricing || "hour", jobPrice: Number(S.jobPrice) || 50, rate: Number(S.rate) || 40,
          langs: Object.entries(S.langs || {}), badges: ["Verified ID"], rating: 0, reviews: 0, rel: 80, reply: "1 h",
          bio: S.bio || "Tell customers about your work in Profile, About you.", tags: (S.menu || []).map((m) => m.name).slice(0, 5), revs: [],
          slots: { Tue: ["10:00"], Wed: ["09:00"], Thu: ["14:00"] },
        };
        const i = P.findIndex((x) => x.id === "preview");
        if (i >= 0) P[i] = prev; else P.push(prev);
        if (typeof ensure === "function") ensure(); // the profile screen reads expat side lists
        S.view = "preview"; S.previewing = true; save(); go("profile");
        return;
      }
      case "sendReport": {
        const tgt = S.reportTarget || {};
        const ta = document.querySelector("textarea[name=rptext]");
        const body = (S.rp || "Report") + (ta && ta.value.trim() ? ": " + ta.value.trim() : "");
        // A report becomes a complaint about that person, which the reporter can follow in Complaints
        if (window.KoduComplaints) {
          const reason = S.rp || "Something else", details = ta && ta.value.trim() ? ta.value.trim() : "";
          const target = { name: tgt.name, pid: tgt.kind === "chat" || tgt.kind === "profile" || !tgt.kind ? S.view : null };
          setTimeout(() => window.KoduComplaints.fromReport(reason, details || body, target), 0);
          return;
        }
        setTimeout(() => sendSupport("report", body, tgt.name || "content").then((ok) => { if (ok && live()) toast("Report sent to the Kodu team"); }), 0);
        return;
      }
    }
  }, true);

  // Forms
  window.addEventListener("submit", async (e) => {
    const f = e.target.closest && e.target.closest("form[data-form]");
    if (!f) return;
    const k = f.dataset.form;
    if (!["homeinfo", "verifyme", "kdelete", "supportmsg"].includes(k)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const val = (n) => { const el = f.querySelector(`[name="${n}"]`); return el ? (el.type === "checkbox" ? el.checked : el.value.trim()) : ""; };

    if (k === "homeinfo") {
      Object.assign(S, { address: val("address"), landlord: val("landlord"), llName: val("llName"), llEmail: val("llEmail") });
      save(); goBack(); toast("Home saved");
      const district = (S.address.split(",")[2] || S.address.split(",")[1] || "").trim();
      if (live() && district) { const r = await api.updateProfile({ district: district.slice(0, 60) }); if (r && r.error) fail("save your district", r.error); }
      return;
    }
    if (k === "verifyme") {
      const phone = val("phone");
      if (phone && !/^\+?[0-9 ()-]{6,20}$/.test(phone)) { toast("That does not look like a phone number", "err"); return; }
      S.phone = phone; save(); render(); toast(phone ? "Phone number saved" : "Phone number removed");
      if (live()) { const r = await api.updateProfile({ phone: phone || null }); if (r && r.error) fail("save your phone number", r.error); }
      return;
    }
    if (k === "kdelete") {
      if (!window.confirm("Ask Kodu to delete your account and data?")) return;
      const reason = val("delreason");
      if (await sendSupport("deletion", reason || "Please delete my account and data.", null)) {
        S.delReason = ""; save(); go("support");
        toast(live() ? "Request sent. We will confirm by email within 30 days" : "Demo account: nothing to delete");
      }
      return;
    }
    if (k === "supportmsg") {
      const text = val("smsg");
      if (!text) return;
      if (await sendSupport("support", text, null)) render();
      const box = document.querySelector('input[name="smsg"]'); if (box) box.focus();
    }
  }, true);

  // ---------- arriving from a shared link ----------
  function openLink() {
    const q = new URLSearchParams(location.search);
    const p = q.get("p"), join = q.get("join");
    if (!p && !join) return;
    window.history.replaceState(null, "", location.pathname);
    if (join === "provider" && !S.loggedIn) { S.role = "provider"; save(); go("account"); toast("Welcome! Create your provider account"); return; }
    if (p) {
      let tries = 0;
      const show = () => {
        if (typeof find === "function" && find(p)) {
          if (S.role !== "expat") { S.role = "expat"; save(); }
          if (typeof ensure === "function") ensure();
          S.view = p; save(); go("profile");
        } else if (++tries < 20) setTimeout(show, 300); // providers from the database load a moment later
        else toast("That provider is not on Kodu any more", "err");
      };
      show();
    }
  }

  // Preview banner on the provider's own profile preview
  let queued = false;
  new MutationObserver(() => {
    if (queued) return; queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (route === "profile" && S.view === "preview" && !document.getElementById("kodu-preview")) {
        const scr = document.querySelector(".screen");
        if (scr) scr.insertAdjacentHTML("afterbegin", `<div id="kodu-preview" class="card" style="background:var(--terra);color:#fff;border:none;margin-bottom:10px;font-size:14px"><b>Preview.</b> This is how customers see your profile once Kodu approves you.</div>`);
      }
      if (route === "profile" && S.view && !/^u\d/.test(S.view) && S.view !== "preview" && !document.getElementById("kodu-sample")) {
        const scr = document.querySelector(".screen");
        if (scr) scr.insertAdjacentHTML("afterbegin", `<p id="kodu-sample" class="muted" style="font-size:12px;margin:0 0 6px;text-align:center">Sample provider for the prototype: replies are automatic. Providers who register in the app answer themselves.</p>`);
      }
      if (route !== "profile" && S.previewing) { S.previewing = false; const i = P.findIndex((x) => x.id === "preview"); if (i >= 0) P.splice(i, 1); if (S.view === "preview") S.view = ""; save(); }
    });
  }).observe(document.body, { childList: true, subtree: true });

  // Installable app: register the service worker on the live site (not when opened as a file)
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("/sw.js").catch(() => {});

  // Start: support thread for signed in users, then any shared link
  const boot = () => { if (live()) { loadSupport(); listenSupport(); } };
  setTimeout(boot, 2500); setInterval(() => { if (live() && !supportChannel) boot(); }, 5000);
  setTimeout(openLink, 600);
})();
