/* Kodu: the last screens that still showed sample numbers now use the real database.
 *
 *   saved       an expat's saved providers are kept with the account (table saved_providers)
 *   previews    a provider's reviews come from real customers, and replies save to reviews.provider_reply
 *   pinsights   a provider's insights are worked out from real requests, quotes and jobs
 *
 * In a demo session (sample account, no backend) the sample screens stay as they were. */
(() => {
  const api = window.KoduAPI || {};
  const sb = api.client || null;
  if (!sb) return;
  const meNow = () => (window.KoduLive && window.KoduLive.me) || null;
  const liveAs = (role) => { const m = meNow(); return m && m.role === role && S.role === role ? m : null; };
  const SAMPLE_PREVS = PREVS.slice();
  const DAY = 86400000;
  const ago = (t) => { const d = Math.floor((Date.now() - new Date(t)) / DAY); return d < 1 ? "today" : d === 1 ? "yesterday" : d < 14 ? d + " days ago" : d < 60 ? Math.round(d / 7) + " weeks ago" : Math.round(d / 30) + " months ago"; };
  const short = (n) => { const w = String(n || "Customer").trim().split(/\s+/); return w[0] + (w[1] ? " " + w[1][0] + "." : ""); };
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const rerender = (...screens) => { if (typeof route !== "undefined" && screens.includes(route)) (window.keepTyping || ((f) => f()))(render); };
  let who = null;

  // ---------- saved providers (expat) ----------
  let savedSnap = null;
  async function loadSaved(m) {
    const { data, error } = await sb.from("saved_providers").select("provider_id");
    if (error) return console.warn("[kodu real] saved", error);
    const db = data.map((r) => "u" + r.provider_id);
    const local = (S.saved || []).filter((id) => !String(id).startsWith("u"));
    S.saved = [...new Set([...local, ...db])];
    savedSnap = db.slice();
    save(); rerender("saved", "profile", "ehome");
  }
  async function syncSaved(m) {
    if (!savedSnap) return;
    const now = (S.saved || []).filter((id) => /^u\d+$/.test(id));
    const add = now.filter((id) => !savedSnap.includes(id)), del = savedSnap.filter((id) => !now.includes(id));
    if (!add.length && !del.length) return;
    savedSnap = now.slice();
    for (const id of add) { const { error } = await sb.from("saved_providers").insert({ user_id: m.id, provider_id: +id.slice(1) }); if (error && error.code !== "23505") console.warn("[kodu real] save", error); }
    for (const id of del) { const { error } = await sb.from("saved_providers").delete().eq("user_id", m.id).eq("provider_id", +id.slice(1)); if (error) console.warn("[kodu real] unsave", error); }
  }

  // ---------- reviews (provider) ----------
  let revs = null, replySnap = {};
  async function loadReviews(m) {
    const { data, error } = await sb.from("reviews")
      .select("id, rating, comment, provider_reply, created_at, jobs!inner(provider_id, written_language, users!jobs_expat_id_fkey(full_name))")
      .eq("jobs.provider_id", m.id).order("created_at", { ascending: false }).limit(100);
    if (error) return console.warn("[kodu real] reviews", error);
    revs = data.map((r) => ({ id: r.id, rating: r.rating, text: r.comment || "", reply: r.provider_reply || "", when: ago(r.created_at),
      name: short(r.jobs.users && r.jobs.users.full_name), lang: LNAME[String(r.jobs.written_language || "en").trim().toUpperCase()] || "English" }));
    S.revReplies = {}; replySnap = {};
    revs.forEach((r, i) => { if (r.reply) { S.revReplies[i] = { text: r.reply, when: "posted" }; replySnap[i] = r.reply; } });
    S.reviews = revs.length;
    S.rating = revs.length ? revs.reduce((a, r) => a + r.rating, 0) / revs.length : 0;
    save(); rerender("previews", "phome", "pme");
  }
  async function syncReplies() {
    if (!revs) return;
    for (const [k, v] of Object.entries(S.revReplies || {})) {
      const i = +k, r = revs[i];
      if (!r || !v || !v.text || replySnap[i] === v.text) continue;
      replySnap[i] = v.text;
      const { error } = await sb.from("reviews").update({ provider_reply: v.text }).eq("id", r.id);
      if (error) { console.warn("[kodu real] reply", error); toast("Your reply could not be saved, please try again", "err"); delete replySnap[i]; }
    }
  }
  const origReviews = SCREENS.previews;
  SCREENS.previews = () => {
    if (!liveAs("provider") || !revs) { PREVS.splice(0, PREVS.length, ...SAMPLE_PREVS); return origReviews(); }
    PREVS.splice(0, PREVS.length, ...revs.map((r) => [r.name, r.lang, r.text || "No written comment.", r.rating, r.when]));
    let html = origReviews();
    const count = [5, 4, 3, 2, 1].map((s) => [s, revs.filter((r) => r.rating === s).length]), top = Math.max(1, ...count.map((c) => c[1]));
    const bars = `<span class="col" style="flex:1;gap:5px">${count.map(([s, n]) => `<span class="row" style="gap:8px;font-size:12px"><span style="width:10px">${s}</span><span class="ibar" style="flex:1"><span style="width:${(n / top) * 100}%"></span></span><span class="muted" style="width:24px;text-align:right">${n}</span></span>`).join("")}</span>`;
    const a = html.indexOf('<span class="col" style="flex:1;gap:5px">'), b = a < 0 ? -1 : html.indexOf("</div>", a);
    if (a > -1 && b > -1) html = html.slice(0, a) + bars + html.slice(b);
    html = html.replace(/(font-size:38px;line-height:1">)[^<]*/, "$1" + (revs.length ? S.rating.toFixed(1) : "New"));
    if (!revs.length) { const c = html.indexOf("</div>", a) + 6; html = html.slice(0, c) + `<div class="note">${ico("star", "#16201D", 16)}<span>No reviews yet. Customers can review you after they confirm a finished job, and their reviews appear here for you to reply to.</span></div>` + html.slice(c); }
    return html;
  };

  // ---------- insights (provider) ----------
  let ins = null;
  async function loadInsights(m) {
    const since = new Date(Date.now() - 30 * DAY).toISOString();
    const [mine, quotes, svc] = await Promise.all([
      sb.from("jobs").select("id, expat_id, district, title, status, created_at, category_id").eq("provider_id", m.id).limit(500),
      sb.from("quotes").select("job_id, status, sent_at, jobs(created_at)").eq("provider_id", m.id).limit(500),
      sb.from("services").select("category_id").eq("provider_id", m.id).limit(50),
    ]);
    if (mine.error || quotes.error) return console.warn("[kodu real] insights", mine.error || quotes.error);
    const cats = [...new Set([...(svc.data || []).map((s) => s.category_id), ...mine.data.map((j) => j.category_id)])];
    let open = { data: [] };
    if (cats.length) open = await sb.from("jobs").select("id, district, title, created_at").in("category_id", cats).gte("created_at", since).limit(500);
    const demandJobs = [...(open.data || []), ...mine.data.filter((j) => j.created_at >= since)];
    const seen = new Set(), demand = demandJobs.filter((j) => !seen.has(j.id) && seen.add(j.id));
    ins = { jobs: mine.data, quotes: quotes.data, demand };
    rerender("pinsights");
  }
  const tally = (list, key) => { const t = {}; list.forEach((x) => { const k = key(x); if (k) t[k] = (t[k] || 0) + 1; }); return Object.entries(t).sort((a, b) => b[1] - a[1]); };
  const meter = (label, n, max, extra, alt) => `<div class="col" style="gap:4px"><span class="row between" style="font-size:14px"><span>${esc(label)}${extra || ""}</span><b>${n}%</b></span><span class="ibar${alt ? " alt" : ""}"><span style="width:${max ? (n / max) * 100 : 0}%"></span></span></div>`;
  const origInsights = SCREENS.pinsights;
  SCREENS.pinsights = () => {
    if (!liveAs("provider")) return origInsights();
    pensure(); svcEnsure();
    const card = (t, body, right) => `<div class="card col" style="gap:10px"><div class="row between"><b style="font-family:Sora,sans-serif;font-size:17px">${t}</b>${right ? `<span class="muted" style="font-size:12px">${right}</span>` : ""}</div>${body}</div>`;
    const empty = (t) => `<span class="muted">${t}</span>`;
    if (!ins) return `${bar()}${head("Insights", "Working out your numbers from your real requests and jobs.")}<div class="note">${ico("sparkle", "#16201D", 16)}<span>Loading…</span></div>`;
    const q = ins.quotes, acc = q.filter((x) => x.status === "accepted").length;
    const waits = q.map((x) => x.jobs && (new Date(x.sent_at) - new Date(x.jobs.created_at)) / 60000).filter((x) => x >= 0).sort((a, b) => a - b);
    const med = waits.length ? waits[Math.floor(waits.length / 2)] : null;
    const medTxt = med == null ? "–" : med < 60 ? Math.max(1, Math.round(med)) + " min" : med < 1440 ? Math.round(med / 60) + " h" : Math.round(med / 1440) + " days";
    const byExpat = tally(ins.jobs, (j) => j.expat_id), repeat = byExpat.filter(([, n]) => n > 1).length;
    const finished = ins.jobs.filter((j) => j.status === "done").length;
    const kpis = [[q.length ? pct(acc, q.length) + "%" : "–", "Quotes accepted", q.length ? `${acc} of ${q.length} quotes` : "No quotes sent yet"],
      [medTxt, "Median reply time", waits.length ? "From request to your quote" : "Send a quote to see this"],
      [String(finished), "Jobs finished", `${ins.jobs.length} jobs in total`],
      [byExpat.length ? pct(repeat, byExpat.length) + "%" : "–", "Repeat customers", repeat ? `${repeat} booked you more than once` : "No repeat bookings yet"]];
    const n = ins.demand.length;
    const areas = tally(ins.demand, (j) => j.district).slice(0, 5).map(([a, c]) => [a, pct(c, n)]);
    const cover = (S.areas || "").toLowerCase();
    const titles = tally(ins.demand, (j) => (j.title || "").trim().toLowerCase().replace(/^./, (c) => c.toUpperCase())).slice(0, 4).map(([a, c]) => [a, pct(c, n)]);
    const heat = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => [d, [0, 0, 0, 0]]);
    ins.demand.forEach((j) => { const t = new Date(j.created_at), h = t.getHours(); heat[(t.getDay() + 6) % 7][1][h < 11 ? 0 : h < 14 ? 1 : h < 18 ? 2 : 3]++; });
    const hmax = Math.max(1, ...heat.flatMap((d) => d[1]));
    let best = null; heat.forEach(([d, v]) => v.forEach((c, k) => { if (c && (!best || c > best[2])) best = [d, ["mornings", "middays", "afternoons", "evenings"][k], c]; }));
    const peers = P.filter((p) => p.cat === pTrade() && p.pricing === "hour" && p.rate && p.dbId && p.dbId !== meNow().id).map((p) => p.rate);
    const r = S.pricing === "job" ? null : pRate();
    let price = "";
    if (r && peers.length) {
      const lo = Math.min(...peers, r), hi = Math.max(...peers, r), avg = Math.round(peers.reduce((a, b) => a + b, 0) / peers.length), span = Math.max(1, hi - lo);
      price = card("Your price against Kodu", `<div class="prange"><span class="pband" style="left:0;right:0"></span><span class="pavg" style="left:${((avg - lo) / span) * 100}%"><small>Average ${money(avg).replace(".00", "")}</small></span><span class="pme" style="left:${((r - lo) / span) * 100}%"><small>You ${money(r).replace(".00", "")}</small></span></div><div class="row between muted" style="font-size:12px"><span>${money(lo).replace(".00", "")} per hour</span><span>${money(hi).replace(".00", "")} per hour</span></div><span class="sub" style="font-size:14px">${r < avg ? `You charge ${pct(avg - r, avg)}% less than the ${peers.length === 1 ? "other" : peers.length + " other"} ${pTrade().toLowerCase()} provider${peers.length === 1 ? "" : "s"} on Kodu.` : r > avg ? `You charge ${pct(r - avg, avg)}% more than the ${peers.length === 1 ? "other" : peers.length + " other"} ${pTrade().toLowerCase()} provider${peers.length === 1 ? "" : "s"} on Kodu.` : "You charge the Kodu average."}</span>`);
    }
    return `${bar()}${head("Insights", "Worked out from your real requests, quotes and jobs over the last 30 days.")}
<div class="kgrid">${kpis.map(([v, l, s]) => `<div class="card col kpi" style="gap:2px"><b class="kv">${v}</b><span style="font-size:13px;font-weight:600">${l}</span><span class="muted" style="font-size:12px">${s}</span></div>`).join("")}</div>
${card("Where the demand is", areas.length ? areas.map(([a, v]) => meter(a, v, areas[0][1], cover.includes(String(a).toLowerCase()) ? ` <span class="pill ok" style="margin-left:4px">You cover</span>` : "")).join("") : empty("No requests in your trade in the last 30 days yet."), n ? `${n} ${pTrade().toLowerCase()} requests` : "")}
${price}
${card("When customers ask", n ? `<div class="heat"><span></span>${["Morning", "Midday", "Afternoon", "Evening"].map((x) => `<small>${x}</small>`).join("")}${heat.map(([d, v]) => `<small>${d}</small>${v.map((c) => `<span class="h${c ? Math.max(1, Math.round((c / hmax) * 4)) : 0}"></span>`).join("")}`).join("")}</div>${best ? `<span class="muted">Most requests come on ${best[0]} ${best[1]}.</span>` : ""}` : empty("This fills in as requests arrive."))}
${card("Most requested jobs", titles.length ? titles.map(([a, v]) => meter(a, v, titles[0][1], "", true)).join("") : empty("This fills in as requests arrive."))}`;
  };

  // ---------- keep everything in step ----------
  async function tick() {
    const m = meNow();
    if (!m) { if (who) { who = null; revs = null; ins = null; savedSnap = null; } return; }
    if (who !== m.id) {
      who = m.id;
      if (m.role === "expat") await loadSaved(m);
      if (m.role === "provider") await Promise.all([loadReviews(m), loadInsights(m)]);
      return;
    }
    if (m.role === "expat") await syncSaved(m);
    if (m.role === "provider") await syncReplies();
  }
  let busy = false;
  setInterval(async () => { if (busy) return; busy = true; try { await tick(); } catch (e) { console.warn("[kodu real]", e); } busy = false; }, 3000);
  // Insights and reviews refresh when the screen is opened again
  document.addEventListener("click", (e) => { const g = e.target.closest("[data-go]"); const m = meNow(); if (!g || !m || m.role !== "provider") return;
    if (g.dataset.go === "pinsights") loadInsights(m); if (g.dataset.go === "previews") loadReviews(m); }, true);
})();
