/* Kodu complaints: tell Kodu about a problem with a provider, a customer, a job, a payment or
 * the app, and follow it until it is settled.
 *
 *   complaints     your complaints, newest first, each with its reference (KOD-1001) and status
 *   complaintnew   what went wrong (category), which job it is about, a short subject and details
 *   complaint      one complaint: progress (received, in review, settled), your words, the
 *                  conversation with Kodu and Kodu's answer; you can add information while open
 *
 * Entry points: Profile (both sides), "Make a complaint" on a job, and Report on a profile or chat.
 * Live: saved in the complaints tables (only you and Kodu admins can read them); Kodu's replies
 * arrive live. Demo (sample account): kept in this browser only.
 */
(() => {
  const api = window.KoduAPI || {};
  const sb = api.client || null;
  const meNow = () => (window.KoduLive && window.KoduLive.me) || null;
  const live = () => !!(sb && meNow());
  const isProv = () => S.role === "provider";
  const ref = (id) => "KOD-" + id;
  const when = (iso) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const fail = (what, e) => { console.warn("[kodu complaints] " + what, e); toast((e && e.message) || "Could not " + what, "err"); };
  const redraw = () => (window.keepTyping || ((f) => f()))(render);
  let loadedAt = 0;

  const CATS = [
    ["quality", "Poor quality work", "The job was not done properly or caused damage"],
    ["no_show", "Did not show up or very late", "Missed the booked time without warning"],
    ["price", "Charged more than agreed", "The price went up without an approved change"],
    ["payment", "Payment or refund problem", "Money held, released or refunded wrongly"],
    ["behaviour", "Rude or unprofessional", "Insults, pressure or discrimination"],
    ["safety", "Safety concern", "Something felt unsafe or dangerous"],
    ["outside_payment", "Asked to pay outside Kodu", "Cash or bank transfer to skip Kodu"],
    ["fake_profile", "Fake profile or scam", "Not who they say they are"],
    ["app", "Problem with the app", "Something in Kodu did not work"],
    ["other", "Something else", "Anything not listed here"],
  ];
  const CAT = Object.fromEntries(CATS.map(([k, t]) => [k, t]));
  const STATUS = { open: ["Received", "#F2E3C4", "#6B4E12"], in_review: ["In review", "#BFE3D6", "#0E5A4C"], resolved: ["Resolved", "#0E5A4C", "#fff"], rejected: ["Closed", "#E3DDD0", "#16201D"] };
  const pillOf = (st) => { const [t, bg, fg] = STATUS[st] || STATUS.open; return `<span class="pill" style="background:${bg};color:${fg}">${t}</span>`; };

  // Jobs the person can complain about, with the other person on each
  function myJobs() {
    if (isProv()) {
      return (S.pjobs || []).map((j) => {
        const e = (typeof EXPATS !== "undefined" && EXPATS.find((x) => x.id === j.eid)) || {};
        return { key: j.dbJob ? "db" + j.dbJob : j.id, dbJob: j.dbJob || null, title: j.title, who: e.name || "Customer", against: String(j.eid || "").startsWith("dbe") ? Number(String(j.eid).slice(3)) : null };
      });
    }
    return (S.jobs2 || []).map((j) => {
      const p = (typeof find === "function" && find(j.pid)) || {};
      return { key: j.dbId ? "db" + j.dbId : j.id, dbJob: j.dbId || null, title: j.title, who: p.name || "Provider", against: p.dbId || null };
    });
  }

  // A message from Kodu the person has not opened yet
  const adminCount = (c) => (c.updates || []).filter((u) => u.from_admin && u.kind === "message").length;
  const unread = (c) => ["open", "in_review"].includes(c.status) && adminCount(c) > ((S.cSeen || {})[c.id] || 0);
  const markRead = (c) => { S.cSeen = S.cSeen || {}; if (S.cSeen[c.id] !== adminCount(c)) { S.cSeen[c.id] = adminCount(c); save(); } };

  // ---------- screens ----------
  Object.assign(SCREENS, {
    complaints: () => {
      if (live() && Date.now() - loadedAt > 10000) { loadedAt = Date.now(); setTimeout(load, 0); }
      const list = (S.complaints || []).slice().sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      const rows = list.map((c) => {
        const last = (c.updates || []).filter((u) => u.from_admin).slice(-1)[0];
        return `<button class="card col" data-complaint="${c.id}" style="gap:6px;text-align:left;cursor:pointer;font:inherit;width:100%">
<span class="row between" style="width:100%"><span class="muted" style="font-size:12px">${ref(c.id)} · ${when(c.created_at)}</span>${pillOf(c.status)}</span>
<b style="font-size:16px">${esc(c.subject)}</b><span class="muted" style="font-size:13px">${c.opened_by_kodu ? "Message from Kodu" : esc(CAT[c.category] || c.category)}${c.job_title ? " · " + esc(c.job_title) : ""}</span>${unread(c) ? `<span class="pill" style="align-self:flex-start;background:var(--accent,#E0673A);color:#fff">New from Kodu</span>` : ""}
${last ? `<span style="font-size:13px;color:var(--green)">Kodu: ${esc(last.body.slice(0, 90))}${last.body.length > 90 ? "…" : ""}</span>` : ""}</button>`;
      }).join("");
      return `${bar()}${head("Complaints", "Tell Kodu when something went wrong. A person reads every complaint and you can follow it here.")}
${rows || `<div class="empty"><span class="eic">${ico("shield", "#16201D", 30)}</span><b style="font-family:Sora,sans-serif;font-size:18px">No complaints</b><span class="muted">We hope it stays that way.</span></div>`}
<div class="card col" style="gap:6px;background:var(--mint);border:none"><b>How it works</b><span style="font-size:14px">1. You tell us what happened. 2. We look into it, usually within one working day, and may ask both sides. 3. We tell you what we decided and why. Money on a job you complain about stays protected while we check.</span></div>
<div class="foot"><button class="btn p" data-act="newComplaint">Make a complaint</button></div>`;
    },

    complaintnew: () => {
      const d = (S.cDraft = S.cDraft || {});
      const jobs = myJobs();
      return `${bar()}${head("Make a complaint", d.againstName ? "About " + esc(d.againstName) + ". Only Kodu reads this; they do not see your words." : "Only Kodu reads this. The other person does not see your words.")}
<form class="col" data-form="complaintnew" style="gap:14px">
<div class="col" style="gap:2px"><span class="l" style="font-weight:700">What went wrong?</span>${CATS.map(([k, t, s]) => `<button type="button" class="row" data-ccat="${k}" style="gap:10px;background:none;border:none;border-bottom:1px solid #EDE8DF;padding:10px 0;font:inherit;text-align:left;cursor:pointer;width:100%"><span class="radio ${d.category === k ? "on" : ""}"></span><span style="flex:1"><b style="display:block;font-size:15px;font-weight:600">${t}</b><span class="muted" style="font-size:13px">${s}</span></span></button>`).join("")}</div>
${jobs.length ? `<label class="f"><span class="l">Which job is it about?</span><div class="in"><select name="cjob" style="border:none;background:none;font:inherit;width:100%;outline:none">
<option value="">Not about a specific job</option>${jobs.map((j) => `<option value="${esc(j.key)}" ${d.job === j.key ? "selected" : ""}>${esc(j.title)} · ${esc(j.who)}</option>`).join("")}</select></div></label>` : ""}
<label class="f"><span class="l">Short subject</span><div class="in"><input name="csubj" maxlength="140" placeholder="${d.category ? esc(CAT[d.category]) : "For example: Tap still leaking after the visit"}" value="${esc(d.subject || "")}"></div></label>
<label class="f"><span class="l">What happened?</span><textarea class="ta" name="cdet" maxlength="4000" placeholder="When it happened, what was agreed and what went wrong. Write in any language." style="min-height:120px">${esc(d.details || "")}</textarea></label>
<p class="muted" style="font-size:13px">Photos or receipts: add them in the conversation after sending, or mention them here and Kodu will ask for them.</p>
<div class="foot"><button class="btn p" type="submit" ${d.category ? "" : "disabled"}>Send complaint</button></div></form>`;
    },

    complaint: () => {
      const c = (S.complaints || []).find((x) => String(x.id) === String(S.complaintId));
      if (!c) return `${bar()}${head("Complaint", "This complaint could not be found.")}`;
      markRead(c);
      const steps = [["Received", true], ["In review", c.status !== "open"], [c.status === "rejected" ? "Closed" : "Resolved", ["resolved", "rejected"].includes(c.status)]];
      const open = ["open", "in_review"].includes(c.status);
      const convo = (c.updates || []).map((u) => u.kind === "status"
        ? `<div class="muted center" style="font-size:12px;padding:4px 0">${esc(u.body)} · ${when(u.created_at)}</div>`
        : `<div style="align-self:${u.from_admin ? "flex-start" : "flex-end"};max-width:85%;background:${u.from_admin ? "#fff" : "var(--green)"};color:${u.from_admin ? "var(--ink)" : "#fff"};border:${u.from_admin ? "1px solid var(--line)" : "none"};border-radius:18px;padding:10px 14px;font-size:15px">${u.from_admin ? `<b style="display:block;font-size:12px;color:var(--green)">Kodu</b>` : ""}${esc(u.body)}<span style="display:block;font-size:11px;opacity:.7;margin-top:4px">${when(u.created_at)}</span></div>`).join("");
      return `${bar()}<div class="row between"><span class="muted" style="font-size:13px">${ref(c.id)} · ${when(c.created_at)}</span>${pillOf(c.status)}</div>
<h2 style="margin-top:4px">${esc(c.subject)}</h2>
<div class="row" style="gap:6px;align-items:center">${steps.map(([t, done], i) => `${i ? `<span style="flex:1;height:2px;background:${done ? "var(--green)" : "var(--line)"}"></span>` : ""}<span class="row" style="gap:6px;align-items:center;font-size:13px;font-weight:${done ? 700 : 400};color:${done ? "var(--green)" : "var(--muted)"}"><span style="width:10px;height:10px;border-radius:5px;background:${done ? "var(--green)" : "var(--line)"}"></span>${t}</span>`).join("")}</div>
<div class="card col" style="gap:6px"><span class="muted" style="font-size:13px">${c.opened_by_kodu ? "Kodu opened this case" : esc(CAT[c.category] || c.category)}${c.job_title ? " · " + esc(c.job_title) : ""}${c.against_name && !c.opened_by_kodu ? " · about " + esc(c.against_name) : ""}</span><span style="font-size:15px;white-space:pre-wrap">${esc(c.details || "")}</span></div>
${c.resolution ? `<div class="card col" style="gap:6px;background:var(--mint);border:none"><b>Kodu's answer</b><span style="font-size:15px;white-space:pre-wrap">${esc(c.resolution)}</span></div>` : ""}
<div class="col" style="gap:8px">${convo || `<p class="muted center" style="font-size:14px">${c.status === "open" ? "We have your complaint. A person will look at it, usually within one working day." : ""}</p>`}</div>
${open ? `<form class="row" data-form="complaintmsg" style="gap:8px;position:sticky;bottom:0;background:var(--bg);padding:8px 0"><div class="in" style="flex:1;border-radius:22px;height:44px"><input name="cmsg" placeholder="Add information for Kodu" autocomplete="off"></div><button class="ib" type="submit" style="background:var(--green);border:none" aria-label="Send">${ico("send", "#fff", 20)}</button></form>`
        : `<p class="muted" style="font-size:13px">This complaint is closed. If something is still wrong, make a new complaint and mention ${ref(c.id)}.</p>`}`;
    },
  });

  // ---------- entry points on existing screens ----------
  const entry = `<div class="card row" style="gap:12px;align-items:center"><span class="eic" style="width:40px;height:40px;border-radius:12px;flex-shrink:0">${ico("shield", "#16201D", 20)}</span><span style="flex:1"><b style="display:block;font-size:15px">Complaints</b><span class="muted" style="font-size:13px">Something went wrong with a job, a person or a payment</span></span><button class="btn s sm" data-go="complaints">Open</button></div>`;
  const after = (name, extra) => {
    const draw = SCREENS[name];
    if (typeof draw !== "function") return;
    SCREENS[name] = function () { return draw.apply(this, arguments) + extra(); };
  };
  after("me", () => entry);
  after("pme", () => entry);
  // A suspended account sees why, on its home screen
  const before = (name, extra) => {
    const draw = SCREENS[name];
    if (typeof draw !== "function") return;
    SCREENS[name] = function () { return extra() + draw.apply(this, arguments); };
  };
  const suspendedNote = () => {
    const m = meNow();
    return m && m.suspended_at ? `<div class="card col" style="gap:4px;background:#F6D9CE;border:none"><b>Your account is suspended</b><span style="font-size:14px">${esc(m.suspended_reason || "Kodu suspended this account while a complaint is checked.")} You can still read your bookings and contact support, but not send requests or messages.</span></div>` : "";
  };
  const kodoNote = () => {
    const c = (S.complaints || []).find(unread);
    return c ? `<button class="card row" data-complaint="${c.id}" style="gap:12px;align-items:center;background:#F6D9CE;border:none;text-align:left;cursor:pointer;width:100%;font:inherit"><span class="eic" style="width:40px;height:40px;border-radius:12px;flex-shrink:0;background:#fff">${ico("shield", "#16201D", 20)}</span><span style="flex:1"><b style="display:block;font-size:15px">Kodu wrote to you</b><span class="muted" style="font-size:13px">${esc(c.job_title || c.subject)} · tap to read and reply</span></span></button>` : "";
  };
  before("ehome", () => suspendedNote() + kodoNote());
  before("phome", () => suspendedNote() + kodoNote());
  after("job", () => {
    const j = (S.jobs2 || []).find((x) => x.id === S.jobId);
    const c = j && (S.complaints || []).find((x) => String(x.id) === String(j.complaintId) || (j.dbId && x.job_id === j.dbId && ["open", "in_review"].includes(x.status)));
    return c ? `<button class="btn s" data-complaint="${c.id}" style="margin-top:4px">Follow complaint ${ref(c.id)}</button>`
      : `<button class="btn s" data-complain-job style="margin-top:4px">Make a complaint about this job</button>`;
  });
  after("preq", () => {
    const j = (S.pjobs || []).find((x) => x.id === S.preqId);
    const c = j && j.dbJob && (S.complaints || []).find((x) => x.job_id === j.dbJob && ["open", "in_review"].includes(x.status));
    return c ? `<button class="btn s" data-complaint="${c.id}" style="margin-top:4px">${c.opened_by_kodu ? "Message from Kodu" : "Follow complaint"} ${ref(c.id)}</button>`
      : `<button class="btn s" data-complain-job style="margin-top:4px">Make a complaint about this job</button>`;
  });

  // ---------- data ----------
  async function load() {
    if (!live()) return;
    const { data, error } = await sb.from("complaints")
      .select("id, created_at, updated_at, status, priority, category, subject, details, resolution, job_id, against_user_id, opened_by_kodu, jobs(title), complaint_updates(id, from_admin, kind, body, created_at)")
      .order("created_at", { ascending: false });
    if (error) return fail("load your complaints", error);
    const before = JSON.stringify((S.complaints || []).map((c) => [c.id, c.status, (c.updates || []).length]));
    S.complaints = data.map((c) => ({
      ...c, job_title: c.jobs && c.jobs.title, against_name: (S.complaints || []).find((x) => x.id === c.id)?.against_name || null,
      updates: (c.complaint_updates || []).sort((a, b) => new Date(a.created_at) - new Date(b.created_at)),
    }));
    const after = JSON.stringify(S.complaints.map((c) => [c.id, c.status, c.updates.length]));
    save();
    if (before !== after && ["complaints", "complaint", "ehome", "phome", "job", "preq"].includes(route)) redraw();
  }

  let channel = null, channelFor = null;
  function listen() {
    const m = meNow();
    if (!live() || channelFor === m.id) return;
    if (channel) { try { sb.removeChannel(channel); } catch (e) {} }
    channelFor = m.id;
    channel = sb.channel("complaints-" + m.id + "-" + Math.random().toString(36).slice(2, 7))
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "complaint_updates" }, (p) => {
        if (p.new && p.new.from_admin && p.new.kind === "message") toast((S.complaints || []).some((c) => c.id === p.new.complaint_id) ? "Kodu replied to " + ref(p.new.complaint_id) : "Kodu sent you a message");
        load().then(() => { if (["ehome", "phome", "job", "preq"].includes(route)) redraw(); });
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "complaints" }, () => load())
      .subscribe();
  }

  async function create(draft) {
    const jobs = myJobs();
    const job = jobs.find((j) => j.key === draft.job) || null;
    const row = {
      category: draft.category,
      subject: (draft.subject || CAT[draft.category]).slice(0, 140),
      details: draft.details || "",
      job_id: job && job.dbJob ? job.dbJob : null,
      against_user_id: draft.against || (job && job.against) || null,
    };
    if (!live()) {
      const id = 9000 + (S.complaints || []).length + 1;
      (S.complaints = S.complaints || []).unshift({ id, created_at: new Date().toISOString(), status: "open", priority: "normal", resolution: null, ...row,
        job_title: job ? job.title : null, against_name: draft.againstName || (job && job.who) || null, updates: [] });
      save();
      toast("Saved in this demo only. Log in to a real account to send complaints to Kodu.");
      return id;
    }
    const { data, error } = await sb.from("complaints").insert({ ...row, user_id: meNow().id }).select("id").single();
    if (error) { fail("send your complaint", error); return null; }
    await load();
    const c = (S.complaints || []).find((x) => x.id === data.id);
    if (c) { c.against_name = draft.againstName || (job && job.who) || null; save(); }
    toast("Complaint " + ref(data.id) + " sent. Kodu will reply here.");
    return data.id;
  }

  async function addMessage(id, body) {
    const c = (S.complaints || []).find((x) => String(x.id) === String(id));
    if (!c) return;
    if (!live()) {
      c.updates = c.updates || []; c.updates.push({ id: Date.now(), from_admin: false, kind: "message", body, created_at: new Date().toISOString() });
      save(); redraw(); return;
    }
    const { error } = await sb.from("complaint_updates").insert({ complaint_id: Number(id), from_admin: false, kind: "message", body });
    if (error) return fail("send your message", error);
    await load(); redraw();
  }

  // ---------- events ----------
  function startDraft(extra) {
    S.cDraft = Object.assign({ category: "", job: "", subject: "", details: "" }, extra || {});
    save(); go("complaintnew");
  }
  // "Report a problem" on a job: choosing what went wrong is shown at once, even if a redraw is slow
  window.addEventListener("click", (e) => {
    const t = e.target.closest && e.target.closest("[data-dr]");
    if (!t) return;
    S.dsp = S.dsp || {};
    S.dsp.r = t.dataset.dr;
    document.querySelectorAll("[data-dr]").forEach((b) => { const on = b === t; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
  }, true);

  // "Report and hold payment" also opens a complaint about that job, so it shows under
  // Complaints and in the admin panel, and Kodu can answer in the same thread
  const DSP_CAT = { "Did not show up": "no_show", "Job not finished": "quality", "Poor quality": "quality", "Charged more than the quote": "price", "Damage to my home": "quality", "Something else": "other" };
  window.addEventListener("click", (e) => {
    const t = e.target.closest && e.target.closest("[data-act=sendDispute]");
    if (!t || !S.dsp || !S.dsp.r) return;
    const reason = S.dsp.r;
    const text = ((document.querySelector("textarea[name=dtext]") || {}).value || S.dsp.t || "").trim();
    const job = (S.jobs2 || []).find((x) => x.id === S.jobId);
    if (!job) return;
    job.disputedAt = Date.now();
    const key = job.dbId ? "db" + job.dbId : job.id;
    setTimeout(async () => {
      if (job.status !== "disputed") return;
      const id = await create({ category: DSP_CAT[reason] || "other", subject: reason + ": " + job.title, details: text || reason, job: key });
      if (id != null) { job.complaintId = String(id); save(); }
    }, 300);
  }, true);

  window.addEventListener("click", (e) => {
    const t = e.target.closest && e.target.closest("[data-act=newComplaint],[data-ccat],[data-complaint],[data-complain-job]");
    if (!t) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (t.dataset.act === "newComplaint") return startDraft();
    if (t.hasAttribute("data-complain-job")) {
      const key = isProv() ? (S.pjobs || []).filter((j) => j.id === S.preqId).map((j) => (j.dbJob ? "db" + j.dbJob : j.id))[0] : (S.jobs2 || []).filter((j) => j.id === S.jobId).map((j) => (j.dbId ? "db" + j.dbId : j.id))[0];
      return startDraft({ job: key || "" });
    }
    if (t.dataset.ccat) {
      const f = document.querySelector("form[data-form=complaintnew]");
      if (f) { S.cDraft.subject = f.csubj.value; S.cDraft.details = f.cdet.value; if (f.cjob) S.cDraft.job = f.cjob.value; }
      S.cDraft.category = t.dataset.ccat; save(); redraw(); return;
    }
    if (t.dataset.complaint) { S.complaintId = t.dataset.complaint; save(); go("complaint"); load(); }
  }, true);

  window.addEventListener("submit", async (e) => {
    const f = e.target.closest && e.target.closest("form[data-form]");
    if (!f || !["complaintnew", "complaintmsg"].includes(f.dataset.form)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (f.dataset.form === "complaintmsg") {
      const body = f.cmsg.value.trim();
      if (!body) return;
      f.cmsg.value = "";
      return addMessage(S.complaintId, body);
    }
    const d = S.cDraft || {};
    d.subject = f.csubj.value.trim(); d.details = f.cdet.value.trim(); if (f.cjob) d.job = f.cjob.value;
    if (!d.category) return toast("Choose what went wrong", "err");
    if (d.details.length < 10) return toast("Tell us a little more about what happened", "err");
    const btn = f.querySelector("button[type=submit]"); if (btn) btn.disabled = true;
    const id = await create(d);
    if (btn) btn.disabled = false;
    if (id == null) return;
    S.cDraft = null; S.complaintId = String(id); history = [];
    save(); go("complaint");
  }, true);

  // A report on a profile or chat becomes a complaint about that person
  const REPORT_CAT = { "Fake profile or impersonation": "fake_profile", "Offensive or discriminatory content": "behaviour", "Asked to pay outside Kodu": "outside_payment", "Unsafe behaviour": "safety", "Spam or scam": "fake_profile", "Something else": "other" };
  window.KoduComplaints = {
    async fromReport(reason, details, target) {
      const p = target && target.pid && typeof find === "function" ? find(target.pid) : null;
      const id = await create({ category: REPORT_CAT[reason] || "other", subject: reason + (target && target.name ? ": " + target.name : ""), details: details || reason,
        against: p && p.dbId ? p.dbId : null, againstName: (p && p.name) || (target && target.name) || null, job: "" });
      return id;
    },
    load,
  };

  // Keep the list current: at start, when the account changes, and every 15 s on these screens
  setInterval(() => {
    const m = meNow();
    if (!m) return;
    listen();
    if (["complaints", "complaint", "me", "pme", "ehome", "phome", "job", "preq"].includes(route) && !document.hidden) load();
  }, 15000);
  setTimeout(() => { if (meNow()) { listen(); load(); } }, 2500);
})();
