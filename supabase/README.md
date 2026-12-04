# Kodu backend (Supabase)

The real backend for Kodu: a PostgreSQL database with security rules, file storage, live chat and five server functions for translation and escrow payments. Nothing here costs money on the free plans.

| Part | What it does | File |
|------|--------------|------|
| Schema | 13 tables (users, languages, providers, menus, jobs, quotes, payments, change orders, messages, reviews…), linked to Supabase logins | [migrations/20261204120000_schema.sql](./migrations/20261204120000_schema.sql) |
| Security rules | Each user sees only their own jobs, chats and payments; emails stay private; payments can only be written by the server | [migrations/20261204120100_security.sql](./migrations/20261204120100_security.sql) |
| Storage | Private buckets for job photos and provider ID documents | [migrations/20261204120200_storage.sql](./migrations/20261204120200_storage.sql) |
| Seed data | All 408 prototype providers with their languages and fixed price menus, plus demo jobs | [seed.sql](./seed.sql) (made by `python3 tools/gen_seed.py`) |
| `send-message` | Saves a chat message and translates it with DeepL into the other person's language | [functions/send-message](./functions/send-message/index.ts) |
| `create-payment` | Starts a Stripe payment for the job price plus Kodu's 10% fee; also charges approved change orders | [functions/create-payment](./functions/create-payment/index.ts) |
| `stripe-webhook` | Marks the money as held when Stripe confirms the payment, and books the job | [functions/stripe-webhook](./functions/stripe-webhook/index.ts) |
| `release-payment` | The expat confirms the job: money goes to the provider minus the fee. Also releases automatically 72 h after the visit | [functions/release-payment](./functions/release-payment/index.ts) |
| `provider-onboarding` | Sends a provider to Stripe's own page to add bank details for payouts | [functions/provider-onboarding](./functions/provider-onboarding/index.ts) |
| Front end layer | One `KoduAPI` object with every call the screens need (sign up, search, quotes, chat, pay, reviews, insights, admin) | [../prototype/src/api.js](../prototype/src/api.js) |

## Tested
`bash supabase/tests/run_local.sh` loads everything into a local PostgreSQL and runs 29 security checks, for example: visitors cannot read emails, an expat cannot see other people's jobs or write payments, a provider cannot approve his own change order, nobody can make themselves admin. All 29 pass. The server functions pass `deno check`. They have not yet run against live DeepL and Stripe accounts.

## Switching it on (about 30 minutes)
1. **Supabase project.** At [supabase.com](https://supabase.com) create a project, region *Central EU (Frankfurt)*.
2. **Database.** In *SQL Editor*, run the three files in `migrations/` in order, then `seed.sql`.
3. **Admin account.** Sign up in the app with your own email, then in *SQL Editor* run `update users set role = 'admin' where email = 'you@example.com';`
4. **Keys for the server functions.** In *Edge Functions > Secrets* add:
   * `DEEPL_API_KEY` from [deepl.com/pro-api](https://www.deepl.com/pro-api) (free plan)
   * `STRIPE_SECRET_KEY` (starts `sk_test_`) from Stripe > Developers > API keys, in test mode
   * `STRIPE_WEBHOOK_SECRET` (starts `whsec_`), after step 6
   * optional `RESEND_API_KEY` from [resend.com](https://resend.com) for email alerts
5. **Deploy the functions.** With the [Supabase CLI](https://supabase.com/docs/guides/cli): `supabase login`, `supabase link --project-ref <ref>`, then `supabase functions deploy`. Deploy `stripe-webhook` with `--no-verify-jwt`, because Stripe calls it without a login.
6. **Stripe webhook.** Stripe > Developers > Webhooks > Add endpoint: `https://<ref>.supabase.co/functions/v1/stripe-webhook`, events `payment_intent.succeeded` and `payment_intent.payment_failed`. Copy its signing secret into `STRIPE_WEBHOOK_SECRET`. Turn on *Connect* in Stripe (Express accounts) for provider payouts.
7. **Automatic release.** In *Integrations > Cron* add a job every hour that calls `release-payment` with body `{"auto": true}` and the service role key as the bearer token.
8. **Front end.** Copy `prototype/config.example.js` to `prototype/config.js` and fill in the project URL, the anon public key and the Stripe publishable key. In Vercel add the same values as environment variables.

Keys never go in chat, in commits or in `config.js` except the two public ones listed there.

## Still to do in the app
`api.js` is ready but the screens in `expat.js` and `provider.js` still read the built in demo data. The next step is to switch each screen to `KoduAPI` when `KoduAPI.live` is true (login, search, profile, request, quote, chat, pay, review, provider dashboard, admin), keeping demo mode as the fallback. That is best done once the Supabase project exists, so every screen can be tested against it.
