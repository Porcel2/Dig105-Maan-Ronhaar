// Public settings for the live backend. Both values are meant to be public: the database's
// security rules decide what each person can see. Never put secret keys in this file.
window.KODU_CONFIG = {
  supabaseUrl: "https://nunbubpbnhjrbtdgifhc.supabase.co",
  supabaseAnonKey: "sb_publishable_gtgZZqYHh6mt8LYcfxkZAQ_cmBATwbP",
  stripePublishableKey: "", // add the pk_test_ key here once Stripe is set up
};
