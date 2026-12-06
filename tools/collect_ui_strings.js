// Collects every piece of interface text from all screens (both roles, every job and chat state)
// into prototype/src/uistrings.js and prototype/uistrings.json, numbers written as #.
// Run after changing screen text:  python3 tools/build.py && node tools/collect_ui_strings.js && python3 tools/build.py
const { chromium } = require('playwright');
const path = require('path'); const fs = require('fs');
const ROOT = path.resolve(__dirname, '..', 'prototype');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({viewport:{width:1280,height:900}});
  await p.route(/supabase\.co|stripe|googleapis|gstatic/, r => r.abort());
  await p.goto('file://' + ROOT + '/index.html'); await p.waitForTimeout(1200);
  const res = await p.evaluate(async () => {
    const out = new Map(); const errs = [];
    const skipVals = new Set();
    const addSkip = v => { if (typeof v === 'string' && v.trim()) skipVals.add(v.trim()); };
    [...P, ...(typeof EXPATS!=='undefined'?EXPATS:[])].forEach(x => { [x.name,x.bio,x.ini,x.addr].forEach(addSkip); (x.revs||[]).forEach(r=>Object.values(r).forEach(addSkip)); });
    const collect = (route) => {
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let n; while ((n = w.nextNode())) {
        const el = n.parentElement; if (!el || el.closest('script,style,.bub,.bub2,.devbar,[data-notr]')) continue;
        const t = n.nodeValue.replace(/\s+/g,' ').trim();
        if (!t || !/[A-Za-z]{2}/.test(t) || skipVals.has(t)) continue;
        if (!out.has(t)) out.set(t, route);
      }
      document.querySelectorAll('input[placeholder],textarea[placeholder]').forEach(i => { const t=i.placeholder.trim(); if (t && !out.has(t)) out.set(t, route+'#ph'); });
      document.querySelectorAll('[aria-label]').forEach(i => { const t=i.getAttribute('aria-label').trim(); if (t && /[A-Za-z]{2}/.test(t) && !out.has(t)) out.set(t, route+'#aria'); });
    };
    const routes = Object.keys(SCREENS);
    for (let role of ['expat','provider','expat1']) {
      const one = role === 'expat1'; role = one ? 'expat' : role;
      S = Object.assign(blank(), JSON.parse(JSON.stringify(SAMPLE[role])), {role, loggedIn:true, email:'x@example.com'}); if (one) S.langs = {EN:'Native'}; save();
      try { role==='expat' ? ensure() : pensure(); } catch(e) {}
      if (role==='expat') { const pid=P[0].id; S.chats=S.chats||{}; S.chats[pid]=S.chats[pid]||{pid,t:Date.now(),unread:0,msgs:[{sys:true,text:'x'},{me:true,text:'Hi'},{text:'Hello',orig:'Tere'}]};
        S.jobs2=['requested','quoted','paid','done','disputed','cancelled','refunded'].map((st,i)=>({id:'tj'+i,pid,title:'Fix a dripping tap',desc:'Kitchen tap',urgency:'This week',photos:1,day:'Mon',slot:'10:00',status:st,hours:1.5,materials:10,matDesc:'parts',fixed:45,deposit:true,providerDone:st==='paid'})); }
      const firstChat = Object.keys(S.chats||{})[0] || P[0].id;
      S.view = firstChat; S.pid = firstChat; S.pview = Object.keys(S.pchats||{})[0] || (EXPATS[0]||{}).id;
      S.jobId = (S.jobs2||[])[0] && S.jobs2[0].id; S.preqId = (S.pjobs||[])[0] && S.pjobs[0].id; S.receiptId = S.jobId;
      for (const r of routes) { try { route = r; render(); collect(r); } catch (e) { errs.push(role+' '+r+': '+e.message); } }
      for (const j of (S.jobs2||[])) for (const r of ['job','pay','paid','rate','dispute','preceipt']) { try { S.jobId=j.id; S.receiptId=j.id; route=r; render(); collect(r); } catch(e){} }
      for (const k of Object.keys(S.chats||{})) { try { S.view=k; route='chat'; render(); collect('chat'); } catch(e){} }
      for (const j of (S.pjobs||[])) for (const r of ['preq','preceipt']) { try { S.preqId=j.id; S.receiptId=j.id; route=r; render(); collect(r); } catch(e){} }
      for (const k of Object.keys(S.pchats||{})) { try { S.pview=k; route='pchat'; render(); collect('pchat'); } catch(e){} }
    }
    S = blank(); save();
    for (const r of ['welcome','landing','role','account','langs','login']) { try { route=r; render(); collect(r);} catch(e){} }
    // Words that are joined onto names and places in cards: trades, categories, language names
    [...P.map((x) => x.trade), ...P.map((x) => x.cat), ...Object.values(LNAME), ...(typeof TRADE !== 'undefined' ? Object.values(TRADE) : [])]
      .forEach((t) => { if (t && !out.has(t)) out.set(t, 'words'); });
    return { strings: [...out.entries()], errs, routes: routes.length };
  });
  const NUM = /(?<![A-Za-z])\d+(?:[.,:]\d+)*/g; const keys = []; const seen = new Set();
  // A sentence that names a language ("Speak Spanish near you") is listed once for every language
  const LANGS = 'Spanish|English|Estonian|Russian|Ukrainian|German|Finnish|Portuguese|French|Italian|Latvian|Polish|Swedish|Arabic|Turkish|Chinese'.split('|'); const LANG_RE = new RegExp('\\b(' + LANGS.join('|') + ')\\b', 'g');
  for (const [raw, where] of [...res.strings]) {
    const t = raw.replace(/\s+/g, ' ').trim();
    if (!LANG_RE.test(t) || LANGS.includes(t)) continue;
    LANG_RE.lastIndex = 0;
    const names = t.match(LANG_RE) || [];
    if (names.length !== 1 || t.length > 160) continue; // two languages in one sentence: only the pairs seen
    for (const a of LANGS) res.strings.push([t.replace(LANG_RE, a), where + ':langs']);
  }
  // Pop up messages (toasts) only appear after an action: take their fixed text from the code
  for (const f of fs.readdirSync(path.join(ROOT, 'src'))) {
    if (!/\.(js|html)$/.test(f) || f === 'uistrings.js') continue;
    const code = fs.readFileSync(path.join(ROOT, 'src', f), 'utf8');
    for (const m of code.matchAll(/toast\(\s*(["'`])((?:(?!\1)[^\\$]|\\.)*?)\1/g)) res.strings.push([m[2].replace(/\\(.)/g, '$1'), 'toast:' + f]);
  }
  // Labels that only show with live data
  for (const s of ['Follow complaint KOD-1001', 'Message from Kodu KOD-1001', 'Message from Kodu', 'New from Kodu', 'Kodu opened this case', 'Kodu wrote to you', 'tap to read and reply', 'Kodu is looking into: Fix a dripping tap', 'A problem was reported on this job. Kodu writes to you here, and only Kodu reads your replies.']) res.strings.push([s, 'manual']);
  for (const [raw] of res.strings) {
    const k = raw.replace(/\s+/g, ' ').trim().replace(NUM, '#');
    if (!/[A-Za-z]{2}/.test(k) || /^([A-Z]{2}|[A-C][12]|kodu)$/.test(k) || k.length > 1500 || seen.has(k)) continue;
    seen.add(k); keys.push(k);
  }
  fs.writeFileSync(path.join(ROOT, 'uistrings.json'), JSON.stringify(keys));
  fs.writeFileSync(path.join(ROOT, 'src', 'uistrings.js'), "/* Every piece of interface text, collected from all screens by tools/collect_ui_strings.js (numbers as #).\n   The app language switch translates exactly these; people's own words are never sent. */\nwindow.UI_KEYS = " + JSON.stringify(keys) + ";\n");
  console.log('keys', keys.length, 'chars', keys.reduce((a, k) => a + k.length, 0));
  const chars = res.strings.reduce((a,[t])=>a+t.length,0);
  console.log('routes', res.routes, 'errors', res.errs.length, res.errs.join(' || '), 'strings', res.strings.length, 'chars', chars);
  await b.close();
})();
