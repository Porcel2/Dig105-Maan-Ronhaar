// Copy this file to config.js and fill in the two public values from
// Supabase > Project Settings > API. These are safe in the browser:
// the security rules in supabase/migrations decide what each user can see.
// Never put the service_role key, the Stripe secret key or the DeepL key here.
window.KODU_CONFIG = {
  supabaseUrl: "https://YOUR-PROJECT.supabase.co",
  supabaseAnonKey: "YOUR-ANON-PUBLIC-KEY",
  stripePublishableKey: "pk_test_...", // Stripe > Developers > API keys (test mode)
};
