/* Kodu: real card payments with Stripe, and provider payouts.
 *
 * Switched on by stripePublishableKey in config.js (a pk_test_ or pk_live_ key, public by design).
 * Without it, or while the server has no Stripe secret key, payments stay in test mode as before.
 *
 *   Expat pays   -> create-checkout-session returns the URL of Stripe's hosted Checkout page
 *                -> back on Kodu, the session is checked with Stripe and the money marked as held
 *                   (the stripe-webhook function does the same). While the server has no Stripe key,
 *                   create-payment's test mode is used instead. The Payment Element sheet below remains
 *                   for in app card payments through create-payment.
 *   Provider     -> "Set up payouts" opens Stripe's onboarding page for their bank details,
 *                   so release-payment can transfer their share when a job is confirmed.
 * Card numbers never touch Kodu: Stripe's form sends them straight to Stripe. */
(() => {
  const cfg = window.KODU_CONFIG || {};
  const api = window.KoduAPI || {};
  const sb = api.client || null;
  const PK = cfg.stripePublishableKey || "";
  if (!sb || !PK) return;
  const meNow = () => (window.KoduLive && window.KoduLive.me) || null;

  let stripeLib = null;
  function loadStripe() {
    if (stripeLib) return Promise.resolve(stripeLib);
    return new Promise((ok, fail) => {
      if (window.Stripe) { stripeLib = window.Stripe(PK); return ok(stripeLib); }
      const s = document.createElement("script");
      s.src = "https://js.stripe.com/v3/"; s.async = true;
      s.onload = () => { stripeLib = window.Stripe(PK); ok(stripeLib); };
      s.onerror = () => fail(new Error("Could not load Stripe. Check your connection and try again."));
      document.head.appendChild(s);
    });
  }

  // ---------- the card sheet ----------
  const css = document.createElement("style");
  css.textContent = `#kpay{position:fixed;inset:0;z-index:9999;display:flex;align-items:flex-end;justify-content:center;background:rgba(22,32,29,.45);font-family:'DM Sans',system-ui,sans-serif}
#kpay .k{background:#fff;width:100%;max-width:440px;border-radius:28px 28px 0 0;padding:20px 20px 26px;display:flex;flex-direction:column;gap:14px;max-height:92vh;overflow:auto}
@media(min-width:700px){#kpay{align-items:center}#kpay .k{border-radius:24px}}
#kpay h3{margin:0;font:700 20px Sora,sans-serif;color:#16201D}#kpay .row{display:flex;justify-content:space-between;font-size:15px;color:#16201D}
#kpay .muted{color:#56605C;font-size:13px}#kpay .err{color:#B34A26;font-size:14px;min-height:18px}
#kpay button{border:none;border-radius:999px;padding:15px;font:700 16px 'DM Sans',sans-serif;cursor:pointer}
#kpay .pay{background:#0E5A4C;color:#fff}#kpay .pay[disabled]{opacity:.6}#kpay .cancel{background:#F6F2EA;color:#16201D}`;
  document.head.appendChild(css);

  function sheet(amount, fee, title) {
    const el = document.createElement("div");
    el.id = "kpay";
    el.innerHTML = `<div class="k" role="dialog" aria-modal="true" aria-labelledby="kpayT">
<h3 id="kpayT">Pay into escrow</h3>
<span class="muted"></span>
<div class="row"><span>Job</span><b>€${(amount - fee).toFixed(2)}</b></div>
<div class="row"><span>Kodu fee (10%)</span><b>€${fee.toFixed(2)}</b></div>
<div class="row" style="font-size:17px"><span>Total</span><b>€${amount.toFixed(2)}</b></div>
<div id="kpayEl" style="min-height:120px"></div>
<span class="muted">Held safely by Kodu until you confirm the job is done. Card details go straight to Stripe.</span>
<div class="err" role="alert"></div>
<button class="pay" type="button" disabled>Pay €${amount.toFixed(2)}</button>
<button class="cancel" type="button">Cancel</button></div>`;
    el.querySelector(".muted").textContent = title || "";
    document.body.appendChild(el);
    return el;
  }

  async function payWithCard(j, data) {
    const el = sheet(Number(data.amount), Number(data.kodu_fee), j.title);
    const btn = el.querySelector(".pay"), errBox = el.querySelector(".err");
    const close = () => el.remove();
    el.querySelector(".cancel").onclick = close;
    let stripe, elements;
    try {
      stripe = await loadStripe();
      elements = stripe.elements({ clientSecret: data.client_secret, appearance: { theme: "stripe", variables: { colorPrimary: "#0E5A4C", borderRadius: "12px" } } });
      elements.create("payment", { layout: "tabs" }).mount("#kpayEl");
      btn.disabled = false;
    } catch (e) { errBox.textContent = e.message; return; }
    btn.onclick = async () => {
      btn.disabled = true; btn.textContent = "Paying…"; errBox.textContent = "";
      const { error, paymentIntent } = await stripe.confirmPayment({ elements, redirect: "if_required", confirmParams: { return_url: location.origin + "/?paid=" + j.dbId } });
      if (error) { errBox.textContent = error.message || "The payment did not go through."; btn.disabled = false; btn.textContent = `Pay €${Number(data.amount).toFixed(2)}`; return; }
      if (paymentIntent && ["succeeded", "processing", "requires_capture"].includes(paymentIntent.status)) {
        close();
        // ask Kodu to check the payment with Stripe and mark the money as held right away
        api.startPayment && fetchConfirm(j.dbId, paymentIntent.id);
        j.dbPaid = data.amount; j.status = "paid"; j.paidAt = "today"; save();
        go("paid");
        toast(`€${Number(data.amount).toFixed(2)} held by Kodu until you confirm the job`);
      }
    };
  }

  async function callFn(name, body) {
    try {
      const { data: s } = await sb.auth.getSession();
      const r = await fetch(`${cfg.supabaseUrl}/functions/v1/${name}`, { method: "POST",
        headers: { "Content-Type": "application/json", apikey: cfg.supabaseAnonKey, Authorization: `Bearer ${s.session ? s.session.access_token : ""}` },
        body: JSON.stringify(body) });
      return await r.json();
    } catch (e) { return { error: "Could not reach Kodu. Check your connection." }; }
  }

  // Back from Stripe Checkout
  (async () => {
    const q = new URLSearchParams(location.search), sid = q.get("session_id");
    if (q.get("checkout") === "cancel") { window.history.replaceState(null, "", location.pathname); setTimeout(() => toast("Payment cancelled. Nothing was charged"), 1200); return; }
    if (q.get("checkout") !== "success" || !sid) return;
    window.history.replaceState(null, "", location.pathname);
    for (let i = 0; i < 30 && !meNow(); i++) await new Promise((r) => setTimeout(r, 500)); // wait for login to restore
    const res = await callFn("create-checkout-session", { session_id: sid });
    if (res.status === "held") {
      const j = (S.jobs2 || []).find((x) => x.dbId === res.job_id);
      if (j) { j.dbPaid = res.amount || j.dbPaid || true; j.status = "paid"; j.paidAt = "today"; S.jobId = j.id; save(); go("paid"); }
      toast(`${res.amount ? "€" + Number(res.amount).toFixed(2) + " " : ""}held by Kodu until you confirm the job`);
    } else toast(res.error || "Stripe is still confirming your payment", res.error ? "err" : undefined);
  })();

  async function fetchConfirm(jobId, pi) {
    try {
      const { data: s } = await sb.auth.getSession();
      await fetch(`${cfg.supabaseUrl}/functions/v1/create-payment`, { method: "POST",
        headers: { "Content-Type": "application/json", apikey: cfg.supabaseAnonKey, Authorization: `Bearer ${s.session ? s.session.access_token : ""}` },
        body: JSON.stringify({ job_id: jobId, payment_intent: pi }) });
    } catch (e) { console.warn("[kodu stripe] confirm", e); }
  }

  // Runs before the app's own handlers (window capture), so a real card payment replaces the instant demo payment.
  window.addEventListener("click", async (e) => {
    const b = e.target.closest('[data-act="payNow"]');
    const m = meNow();
    if (!b || !m || m.role !== "expat") return;
    const j = (S.jobs2 || []).find((x) => x.id === S.jobId);
    if (!j || !j.dbId || j.dbPaid) return;
    e.stopImmediatePropagation(); e.preventDefault();
    if (b.dataset.busy) return; b.dataset.busy = "1";
    try {
      const { data: sent } = await sb.from("quotes").select("id, job_id, provider_id").eq("job_id", j.dbId).eq("status", "sent").order("sent_at", { ascending: false }).limit(1);
      if (sent && sent[0]) { const acc = await api.acceptQuote(sent[0]); if (acc.error) { toast(acc.error.message, "err"); return; } }
      // Stripe Checkout: send the customer to Stripe's hosted payment page
      const co = await callFn("create-checkout-session", { job_id: j.dbId });
      if (co.url) {
        save(); toast("Opening Stripe's secure payment page…");
        // Stripe's page cannot open inside the teacher page's phone frame: open it in the whole tab, and come back to the teacher page after
        if (window.KODU_SLOT && window.top !== window) { try { localStorage.setItem("koduT.checkout", JSON.stringify({ slot: window.KODU_SLOT, at: Date.now(), back: window.top.location.pathname })); } catch (x) {} window.top.location.href = co.url; }
        else location.href = co.url;
        return;
      }
      if (co.error && !co.test_mode) { toast(co.error, "err"); return; }
      const { data, error } = await api.startPayment(j.dbId, quote(j).total);
      if (error) { toast(error.message, "err"); return; }
      if (data && data.test_mode) { // the server is still in test mode
        j.dbPaid = data.amount; j.status = "paid"; j.paidAt = "today"; save(); go("paid");
        toast(`€${Number(data.amount).toFixed(2)} held by Kodu · test payment, no card charged`);
        return;
      }
      if (data && data.client_secret) await payWithCard(j, data);
    } finally { delete b.dataset.busy; }
  }, true);

  // Back from a bank redirect (some payment methods leave the page)
  const qs = new URLSearchParams(location.search);
  if (qs.get("redirect_status") === "succeeded") setTimeout(() => toast("Payment received. Kodu holds it until you confirm the job"), 1500);
  if (qs.get("payouts")) setTimeout(() => toast("Back from Stripe. Your payout details are saved"), 1500);

  // ---------- provider payouts ----------
  let payout = null;
  async function payoutStatus() {
    const { data } = await api.setUpPayoutsStatus();
    payout = data || null;
    if (typeof route !== "undefined" && route === "pearn") render();
  }
  api.setUpPayoutsStatus = async () => {
    try {
      const { data: s } = await sb.auth.getSession();
      const r = await fetch(`${cfg.supabaseUrl}/functions/v1/provider-onboarding`, { method: "POST",
        headers: { "Content-Type": "application/json", apikey: cfg.supabaseAnonKey, Authorization: `Bearer ${s.session ? s.session.access_token : ""}` },
        body: JSON.stringify({ status_only: true }) });
      return { data: await r.json(), error: null };
    } catch (e) { return { data: null, error: e }; }
  };
  const origEarn = SCREENS.pearn;
  SCREENS.pearn = () => {
    const html = origEarn();
    const m = meNow();
    if (!m || m.role !== "provider") return html;
    if (!payout) { payoutStatus(); return html; }
    if (!payout.configured) return html;
    const ok = payout.payouts_enabled;
    const card = `<div class="card col" style="gap:8px;border:1.5px solid ${ok ? "#BFE3D6" : "#F2C14E"}"><b style="font-family:Sora,sans-serif;font-size:16px">${ok ? "Payouts are on" : "Get paid to your bank"}</b><span class="muted" style="font-size:14px">${ok ? "When a customer confirms a job, your share goes straight to your bank account through Stripe." : "Add your bank details on Stripe's secure page. Kodu never sees your account number, and you need this before money can be released to you."}</span><button class="btn ${ok ? "ghost" : "a"}" data-stripe="payouts">${ok ? "Update payout details" : "Set up payouts with Stripe"}</button></div>`;
    const i = html.indexOf("<div class=\"card");
    return i > -1 ? html.slice(0, i) + card + html.slice(i) : html + card;
  };
  document.addEventListener("click", async (e) => {
    const b = e.target.closest('[data-stripe="payouts"]');
    if (!b) return;
    b.disabled = true; b.textContent = "Opening Stripe…";
    const { data, error } = await api.setUpPayouts();
    if (error || !data || !data.url) { toast((error && error.message) || (data && data.error) || "Could not open Stripe", "err"); b.disabled = false; b.textContent = "Set up payouts with Stripe"; return; }
    (window.KODU_SLOT && window.top !== window ? window.top : window).location.href = data.url;
  });
  // the return address Stripe sends providers back to
  const origSetUp = api.setUpPayouts;
  api.setUpPayouts = () => {
    const back = location.origin + location.pathname + "?payouts=1";
    return origSetUp ? (async () => {
      const { data: s } = await sb.auth.getSession();
      const r = await fetch(`${cfg.supabaseUrl}/functions/v1/provider-onboarding`, { method: "POST",
        headers: { "Content-Type": "application/json", apikey: cfg.supabaseAnonKey, Authorization: `Bearer ${s.session ? s.session.access_token : ""}` },
        body: JSON.stringify({ return_url: back }) });
      const d = await r.json();
      return r.ok ? { data: d, error: null } : { data: null, error: { message: d.error || "Could not open Stripe" } };
    })() : Promise.resolve({ data: null, error: { message: "Not available" } });
  };
})();
