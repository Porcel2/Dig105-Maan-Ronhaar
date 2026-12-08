/* Teacher mode, for grading.
   ?as=expat|provider   signs this copy of the app in as Sofía (customer) or Mart (provider)
   ?behind=1            shows the "Behind the scenes" panel: every call to Supabase and Stripe, explained
   In a teacher page phone (?slot=a|b) the panel is available and the prototype bar is hidden. */
(function () {
  const q = new URLSearchParams(location.search);
  const slot = window.KODU_SLOT;
  const TEST = { expat: "kodu.customer@example.com", provider: "kodu.provider@example.com" };

  if (slot) {
    const st = document.createElement("style");
    st.textContent = ".devbar,#koduLive{display:none!important}";
    document.head.appendChild(st);
  }

  // ---------- sign in as a test account ----------
  const as = q.get("as");
  if (as === "expat" || as === "provider") {
    let tries = 0;
    const tick = () => {
      if (S.loggedIn && S.email === TEST[as] && S.role === as) return; // already this account
      const b = document.querySelector('[data-switch="' + as + '"]');
      if (!b || !(window.KoduAPI && window.KoduAPI.live)) { if (++tries < 40) setTimeout(tick, 250); return; }
      b.click();
    };
    setTimeout(tick, 600);
  }

  // ---------- behind the scenes ----------
  const FN = {
    "send-message": "Saves the chat message and translates it with DeepL into the other person's language.",
    "translate-ui": "Translates the app's own words (buttons, labels) with DeepL. Results are cached in the database.",
    "create-checkout-session": "Asks Stripe for a secure test payment page for this booking.",
    "create-payment": "Records the payment as held by Kodu (escrow) until the job is confirmed.",
    "release-payment": "Releases the held money to the provider after the customer confirms.",
    "resolve-dispute": "An admin settles a dispute: refund the customer or pay the provider.",
    "notify-event": "Sends an email about a new request or quote.",
    "provider-onboarding": "Stripe Connect: the provider's payout account.",
    "stripe-webhook": "Stripe tells Kodu that a payment went through.",
  };
  const TABLE = {
    jobs: "requests and bookings", quotes: "quotes", messages: "chat messages", payments: "payments",
    complaints: "complaints", complaint_updates: "complaint updates", users: "user profiles",
    user_languages: "spoken languages", provider_profiles: "provider profiles", services: "provider services",
    reviews: "reviews", categories: "trade categories", change_orders: "change requests",
    support_messages: "messages from Kodu", ui_translations: "cached translations", job_photos: "job photos",
  };
  function explain(c) {
    let u; try { u = new URL(c.url); } catch (e) { return null; }
    const p = u.pathname, m = c.method;
    let what, where;
    if (u.hostname.endsWith("stripe.com")) { where = "Stripe"; what = "Stripe test mode payment call."; }
    else if (p.startsWith("/rest/v1/rpc/")) {
      const fn = p.slice(13); where = "Database function";
      what = fn === "reset_demo" ? "Puts the two test accounts back to the starting demo." : "Runs the database function " + fn + ". It checks who is asking before doing anything.";
    } else if (p.startsWith("/rest/v1/")) {
      const t = p.slice(9).split("/")[0], name = TABLE[t] || t; where = "Database · " + t;
      what = m === "GET" ? "Reads " + name + ". Row level security only returns rows this account is allowed to see."
        : m === "POST" ? "Adds to " + name + ". The security rules check this account may do it."
        : m === "PATCH" ? "Updates " + name + ". Guard rules block changes that are not allowed."
        : m === "DELETE" ? "Deletes from " + name + "." : m + " " + name;
    } else if (p.startsWith("/functions/v1/")) {
      const f = p.slice(14).split("/")[0]; where = "Edge Function · " + f; what = FN[f] || "Server code on Supabase.";
    } else if (p.startsWith("/auth/v1/")) {
      where = "Supabase Auth";
      what = /token/.test(p) ? (u.searchParams.get("grant_type") === "refresh_token" ? "Keeps the login fresh." : "Signs in with email and password.")
        : /logout/.test(p) ? "Signs out." : /user/.test(p) ? "Checks who is signed in." : "Login service.";
    } else if (p.startsWith("/storage/v1/")) {
      where = "Supabase Storage"; what = m === "GET" ? "Fetches a private photo with a short lived signed link." : "Uploads a photo (images only, 10 MB at most).";
    } else return null;
    return { where, what };
  }
  window.KODU_EXPLAIN = explain; // used by the teacher page under each phone
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  let on = q.get("behind") === "1";
  try { if (localStorage.getItem("kodu.behind") === "1") on = true; } catch (e) {}
  let box = null, open = true;
  function draw() {
    if (!on) { if (box) { box.remove(); box = null; } return; }
    if (!box) {
      box = document.createElement("div");
      box.id = "behind"; box.setAttribute("data-notr", ""); box.setAttribute("dir", "ltr");
      box.style.cssText = "position:fixed;left:8px;right:8px;bottom:8px;z-index:9999;max-width:520px;margin:0 auto;background:#16201D;color:#F6F2EA;border-radius:14px;font:13px/1.35 system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.25)";
      box.addEventListener("click", (e) => {
        if (e.target.closest("[data-bh=toggle]")) { open = !open; draw(); }
        if (e.target.closest("[data-bh=off]")) { on = false; try { localStorage.removeItem("kodu.behind"); } catch (x) {} draw(); }
      });
      document.body.appendChild(box);
    }
    const rows = (window.KODU_CALLS || []).slice(-25).reverse().map((c) => {
      const x = explain(c); if (!x) return "";
      const ok = c.status >= 200 && c.status < 400, col = c.status === 0 ? "#F2C14E" : ok ? "#7FD3B4" : "#FF9B8A";
      const note = c.status === 401 || c.status === 403 ? " Blocked by the security rules." : c.status >= 400 ? " Refused." : "";
      return `<div style="padding:7px 0;border-top:1px solid rgba(255,255,255,.08)"><div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(x.where)}</b><span style="color:${col};white-space:nowrap">${c.status === 0 ? "…" : c.status === -1 ? "offline" : c.status} · ${c.ms} ms</span></div><div style="opacity:.85">${esc(x.what + note)}</div></div>`;
    }).join("");
    box.innerHTML = `<div style="display:flex;align-items:center;justify-content:space-between;padding:9px 12px"><b style="font-size:14px">Behind the scenes</b><span><button data-bh="toggle" style="background:none;border:1px solid rgba(255,255,255,.25);color:inherit;border-radius:8px;padding:3px 9px;cursor:pointer;font:inherit">${open ? "Hide" : "Show"}</button> <button data-bh="off" aria-label="Close" style="background:none;border:none;color:inherit;cursor:pointer;font:inherit;font-size:16px">✕</button></span></div>`
      + (open ? `<div style="max-height:30vh;overflow:auto;padding:0 12px 10px">${rows || '<div style="opacity:.7;padding:6px 0">Use the app: each call to the backend shows up here with what it does.</div>'}<div style="opacity:.6;padding-top:6px;border-top:1px solid rgba(255,255,255,.08)">New messages and status changes also arrive live over Supabase Realtime (not listed).</div></div>` : "");
  }
  let pending = false;
  window.addEventListener("kodu-call", () => { if (on && open && !pending) { pending = true; setTimeout(() => { pending = false; draw(); }, 150); } });
  window.addEventListener("message", (e) => {
    if (e.origin !== location.origin || !e.data || e.data.kodu !== "behind") return;
    on = !!e.data.on; try { on ? localStorage.setItem("kodu.behind", "1") : localStorage.removeItem("kodu.behind"); } catch (x) {}
    draw();
  });
  if (document.body) draw(); else document.addEventListener("DOMContentLoaded", draw);
})();
