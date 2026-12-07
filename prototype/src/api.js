/* Kodu data layer: every call the app needs to talk to the real backend (Supabase).
 *
 * Load order in the page (tools/build.py does this): the supabase-js library
 * (prototype/vendor), config.js (sets window.KODU_CONFIG), then this file.
 *
 * With no config the app keeps running in demo mode on its built in data (KoduAPI.live === false).
 * Every function returns { data, error } like supabase-js, so screens can show error.message.
 */
(function () {
  const cfg = window.KODU_CONFIG || {};
  const live = !!(cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase);
  // A window that used the Expat / Provider test switch keeps its login to itself (sessionStorage),
  // so Sofía and Mart can be signed in side by side in two windows of the same browser.
  const tabAuth = () => { try { return sessionStorage.getItem("kodu.tabAuth") === "1"; } catch (e) { return false; } };
  const store = {
    getItem: (k) => (tabAuth() ? sessionStorage : localStorage).getItem(k),
    setItem: (k, v) => (tabAuth() ? sessionStorage : localStorage).setItem(k, v),
    removeItem: (k) => (tabAuth() ? sessionStorage : localStorage).removeItem(k),
  };
  const sb = live ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { storage: store, ...(window.KODU_SLOT ? { storageKey: "sb-kodu-auth-" + window.KODU_SLOT } : {}) } }) : null;
  const notLive = () => Promise.resolve({ data: null, error: { message: "Demo mode: backend not configured" } });
  const guard = (fn) => (live ? fn : notLive);
  // Readable columns only: the landlord's email and Stripe ids stay on the server
  const JOB = "id, expat_id, provider_id, category_id, service_id, title, description, written_language, district, scheduled_for, status, created_at";
  const PAY = "id, job_id, amount, kodu_fee, method, status, paid_at, released_at";
  const PROF = "user_id, business_name, bio, years_experience, cancellation_policy, verification_status, profile_score, pricing, hourly_rate, avg_rating, review_count, reply_time, badges, legacy_id, availability";
  const fn = (name, body) => sb.functions.invoke(name, { body });

  /** Storage keys only allow plain characters: "Foto lõpp (1).jpg" -> "Foto_lopp_1_.jpg" */
  const safeName = (file) => ((file && file.name) || "photo").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w.-]+/g, "_").slice(-60);

  const api = {
    live,
    client: sb,

    // ---------- Accounts ----------
    signUp: guard((email, password, { role = "expat", full_name, district } = {}) =>
      sb.auth.signUp({ email, password, options: { data: { role, full_name, district } } })),
    signIn: guard((email, password) => sb.auth.signInWithPassword({ email, password })),
    signInWithLink: guard((email) => sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.href } })),
    signOut: guard((scope) => sb.auth.signOut(scope ? { scope } : undefined)),
    me: guard(async () => {
      const { data, error } = await sb.rpc("my_profile");
      return { data: data && data[0], error };
    }),
    onAuthChange: (cb) => (live ? sb.auth.onAuthStateChange((_e, session) => cb(session)) : null),
    updateProfile: guard(async (fields) => {
      const { data: me } = await api.me();
      return sb.from("users").update(fields).eq("id", me.id).select("id, full_name, city, district").single();
    }),
    setLanguages: guard(async (langs /* [{code, level}] */) => {
      const { data: me } = await api.me();
      await sb.from("user_languages").delete().eq("user_id", me.id);
      return sb.from("user_languages").insert(langs.map((l) => ({ user_id: me.id, language_code: l.code.toLowerCase(), level: l.level })));
    }),

    // ---------- Reference data ----------
    categories: guard(() => sb.from("categories").select("id, name").order("id")),
    languages: guard(() => sb.from("languages").select("code, name").order("name")),

    // ---------- Search and profiles ----------
    /** filters: { category, city, district, language, minRating, maxPrice, verifiedOnly } */
    searchProviders: guard(async (f = {}) => {
      let q = sb.from("provider_profiles").select(
        "user_id, business_name, bio, avg_rating, review_count, profile_score, pricing, hourly_rate, reply_time, badges, cancellation_policy, verification_status," +
        "users!provider_profiles_user_id_fkey!inner(full_name, city, district, user_languages(language_code, level))," +
        "services!inner(id, title, fixed_price, duration_min, categories!inner(name))");
      if (f.category) q = q.eq("services.categories.name", f.category);
      if (f.city) q = q.eq("users.city", f.city);
      if (f.district) q = q.eq("users.district", f.district);
      if (f.minRating) q = q.gte("avg_rating", f.minRating);
      if (f.verifiedOnly !== false) q = q.eq("verification_status", "verified");
      const { data, error } = await q.order("profile_score", { ascending: false }).limit(200);
      if (error) return { data: null, error };
      let rows = data.map((p) => ({
        ...p,
        languages: (p.users.user_languages || []).map((l) => ({ code: l.language_code.trim().toUpperCase(), level: l.level })),
        from_price: Math.min(...p.services.map((s) => Number(s.fixed_price))),
      }));
      if (f.language) rows = rows.filter((p) => p.languages.some((l) => l.code === f.language.toUpperCase()));
      if (f.maxPrice) rows = rows.filter((p) => p.from_price <= f.maxPrice);
      return { data: rows, error: null };
    }),
    provider: guard((userId) => sb.from("provider_profiles")
      .select(PROF + ", users!provider_profiles_user_id_fkey!inner(full_name, city, district, country_from), services(id, title, fixed_price, duration_min, category_id)")
      .eq("user_id", userId).single()),
    providerLanguages: guard((userId) => sb.from("user_languages").select("language_code, level").eq("user_id", userId)),
    providerReviews: guard((userId) => sb.from("reviews")
      .select("rating, comment, provider_reply, created_at, jobs!inner(provider_id, users:expat_id(full_name, country_from))")
      .eq("jobs.provider_id", userId).order("created_at", { ascending: false })),

    // ---------- Provider: profile, menu, documents ----------
    createProviderProfile: guard(async (fields) => {
      const { data: me } = await api.me();
      return sb.from("provider_profiles").insert({ user_id: me.id, ...fields }).select(PROF).single();
    }),
    saveMenuItem: guard(async (item /* {id?, category_id, title, fixed_price, duration_min} */) => {
      const { data: me } = await api.me();
      return sb.from("services").upsert({ ...item, provider_id: me.id }).select().single();
    }),
    deleteMenuItem: guard((id) => sb.from("services").delete().eq("id", id)),
    uploadDocument: guard(async (docType, file) => {
      const { data: me } = await api.me();
      const path = `${me.id}/${docType}-${Date.now()}-${safeName(file)}`;
      const up = await sb.storage.from("provider-docs").upload(path, file);
      if (up.error) return up;
      return sb.from("verification_documents").insert({ provider_id: me.id, doc_type: docType, file_path: path }).select().single();
    }),
    setUpPayouts: guard(() => fn("provider-onboarding", { return_url: location.href })),

    // ---------- Jobs ----------
    /** job: { category_id, title, description, written_language, district, scheduled_for, provider_id?, service_id?, landlord_email? } */
    requestJob: guard(async (job) => {
      const { data: me } = await api.me();
      return sb.from("jobs").insert({ ...job, expat_id: me.id, status: "requested" }).select(JOB).single();
    }),
    myJobs: guard(() => sb.from("jobs")
      .select(JOB + ", services(title, fixed_price), quotes(*), payments(amount, status), change_orders(*), reviews(*)")
      .order("created_at", { ascending: false })),
    openRequests: guard(() => sb.from("jobs").select(JOB + ", categories(name)")
      .eq("status", "requested").is("provider_id", null).order("created_at", { ascending: false })),
    job: guard((id) => sb.from("jobs").select(JOB + ", quotes(*), payments(" + PAY + "), change_orders(*), reviews(*)").eq("id", id).single()),
    cancelJob: guard((id) => sb.from("jobs").update({ status: "cancelled" }).eq("id", id)),

    // ---------- Quotes ----------
    sendQuote: guard(async (jobId, labour_price, materials_deposit = 0) => {
      const { data: me } = await api.me();
      return sb.from("quotes").insert({ job_id: jobId, provider_id: me.id, labour_price, materials_deposit }).select().single();
    }),
    acceptQuote: guard(async (quote) => {
      const a = await sb.from("quotes").update({ status: "accepted" }).eq("id", quote.id);
      if (a.error) return a;
      await sb.from("quotes").update({ status: "declined" }).eq("job_id", quote.job_id).neq("id", quote.id);
      return sb.from("jobs").update({ provider_id: quote.provider_id, status: "quoted" }).eq("id", quote.job_id).select(JOB).single();
    }),

    // ---------- Change orders ----------
    proposeChangeOrder: guard(async (jobId, description, extra_amount, photoFile) => {
      let photo_url = null;
      if (photoFile) {
        const path = `${jobId}/change-${Date.now()}-${photoFile.name}`;
        const up = await sb.storage.from("job-photos").upload(path, photoFile);
        if (up.error) return up;
        photo_url = path;
      }
      return sb.from("change_orders").insert({ job_id: jobId, description, extra_amount, photo_url }).select().single();
    }),
    answerChangeOrder: guard((id, approve) =>
      sb.from("change_orders").update({ status: approve ? "approved" : "declined" }).eq("id", id).select().single()),
    uploadJobPhoto: guard((jobId, file) => sb.storage.from("job-photos").upload(`${jobId}/${Date.now()}-${safeName(file)}`, file)),
    photoUrl: guard((path) => sb.storage.from("job-photos").createSignedUrl(path, 3600)),

    // ---------- Chat ----------
    messages: guard((jobId) => sb.from("messages").select("*").eq("job_id", jobId).order("sent_at")),
    sendMessage: guard((jobId, text) => fn("send-message", { job_id: jobId, text })),
    /** cb(message) for each new message on this job; returns an unsubscribe function */
    onMessage: (jobId, cb) => {
      if (!live) return () => {};
      const ch = sb.channel(`job-${jobId}-${Math.random().toString(36).slice(2, 8)}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `job_id=eq.${jobId}` }, (p) => cb(p.new))
        .subscribe();
      return () => sb.removeChannel(ch);
    },

    // ---------- Payments (escrow) ----------
    /** Returns { client_secret, amount, kodu_fee }; confirm it with Stripe.js Payment Element */
    startPayment: guard((jobId, amount) => fn("create-payment", { job_id: jobId, amount })),
    confirmJobDone: guard((jobId) => fn("release-payment", { job_id: jobId })),
    payStripe: async (clientSecret, elementsMountSelector) => {
      if (!cfg.stripePublishableKey || !window.Stripe) return { error: { message: "Stripe not configured" } };
      const stripe = window.Stripe(cfg.stripePublishableKey);
      const elements = stripe.elements({ clientSecret });
      elements.create("payment").mount(elementsMountSelector);
      return { data: { confirm: () => stripe.confirmPayment({ elements, redirect: "if_required" }) }, error: null };
    },

    // ---------- Reviews ----------
    leaveReview: guard((jobId, rating, comment) => sb.from("reviews").insert({ job_id: jobId, rating, comment }).select().single()),
    replyToReview: guard((reviewId, provider_reply) => sb.from("reviews").update({ provider_reply }).eq("id", reviewId).select().single()),

    // ---------- Provider insights ----------
    insights: guard(async () => {
      const { data: me } = await api.me();
      const { data: jobs, error } = await sb.from("jobs")
        .select("id, status, created_at, payments(amount, kodu_fee, status), reviews(rating)").eq("provider_id", me.id);
      if (error) return { data: null, error };
      const done = jobs.filter((j) => j.status === "done");
      const earned = done.flatMap((j) => j.payments).filter((p) => p.status === "released")
        .reduce((a, p) => a + Number(p.amount) - Number(p.kodu_fee), 0);
      const ratings = done.flatMap((j) => (j.reviews ? [].concat(j.reviews) : [])).map((r) => r.rating);
      const { count: quotesSent } = await sb.from("quotes").select("id", { count: "exact", head: true }).eq("provider_id", me.id);
      const { count: quotesWon } = await sb.from("quotes").select("id", { count: "exact", head: true }).eq("provider_id", me.id).eq("status", "accepted");
      return { data: {
        jobs_done: done.length, earned_eur: Math.round(earned * 100) / 100,
        avg_rating: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null,
        quotes_sent: quotesSent || 0, quote_win_rate: quotesSent ? Math.round((100 * (quotesWon || 0)) / quotesSent) : null,
        upcoming: jobs.filter((j) => j.status === "booked").length,
      }, error: null };
    }),

    // ---------- Admin ----------
    pendingDocuments: guard(() => sb.from("verification_documents")
      .select("*, provider_profiles(business_name)").eq("status", "pending").order("uploaded_at")),
    documentUrl: guard((path) => sb.storage.from("provider-docs").createSignedUrl(path, 600)),
    reviewDocument: guard((id, approve) => sb.from("verification_documents")
      .update({ status: approve ? "approved" : "rejected", reviewed_at: new Date().toISOString() }).eq("id", id)),
    /** Admin decision on a provider: shows or hides them in search */
    setProviderVerified: guard((providerId, approve) => sb.rpc("set_provider_verification", { provider: providerId, approve })),
  };

  window.KoduAPI = api;
})();
