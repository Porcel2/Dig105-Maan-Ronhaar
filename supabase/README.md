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

## Live project
Running on Supabase project `nunbubpbnhjrbtdgifhc` (Central EU): all migrations applied, 414 providers loaded, 23 security checks passed against the live database (run in a transaction that was rolled back), Supabase's security advisor findings addressed, and all five server functions deployed. The app at [kodu-neon.vercel.app](https://kodu-neon.vercel.app) connects to it through `prototype/src/config.js` (public values only).

## Tested
`bash supabase/tests/run_local.sh` loads everything into a local PostgreSQL and runs 29 security checks, for example: visitors cannot read emails, an expat cannot see other people's jobs or write payments, a provider cannot approve his own change order, nobody can make themselves admin. All 29 pass. The server functions pass `deno check`. They have not yet run against live DeepL and Stripe accounts.

## Switching it on (about 30 minutes)
1. **Supabase project.** At [supabase.com](https://supabase.com) create a project, region *Central EU (Frankfurt)*.
2. **Database.** In *SQL Editor*, run the three files in `migrations/` in order, then `seed.sql`.
3. **Admin account.** Sign up in the app with your own email, then in *SQL Editor* run `update users set role = 'admin' where email = 'you@example.com';`
4. **Keys for the server functions.** In *Edge Functions > Secrets* add:
   * `DEEPL_API_KEY` (or `DEEPL`) from [deepl.com/pro-api](https://www.deepl.com/pro-api) (free plan)
   * `STRIPE_SECRET_KEY` (starts `sk_test_`) from Stripe > Developers > API keys, in test mode
   * `STRIPE_WEBHOOK_SECRET` (starts `whsec_`), after step 6
   * optional `RESEND_API_KEY` from [resend.com](https://resend.com) for email alerts
5. **Deploy the functions.** With the [Supabase CLI](https://supabase.com/docs/guides/cli): `supabase login`, `supabase link --project-ref <ref>`, then `supabase functions deploy`. Deploy `stripe-webhook` with `--no-verify-jwt`, because Stripe calls it without a login.
6. **Stripe webhook.** Stripe > Developers > Webhooks > Add endpoint: `https://<ref>.supabase.co/functions/v1/stripe-webhook`, events `payment_intent.succeeded` and `payment_intent.payment_failed`. Copy its signing secret into `STRIPE_WEBHOOK_SECRET`. Turn on *Connect* in Stripe (Express accounts) for provider payouts.
7. **Automatic release.** In *Integrations > Cron* add a job every hour that calls `release-payment` with body `{"auto": true}` and the service role key as the bearer token.
8. **Front end.** Copy `prototype/config.example.js` to `prototype/config.js` and fill in the project URL, the anon public key and the Stripe publishable key. In Vercel add the same values as environment variables.

Keys never go in chat, in commits or in `config.js` except the two public ones listed there.

## How the app uses it
`prototype/src/live.js` connects the existing screens to this backend whenever `config.js` is filled in:
* search and profiles show the providers from the database, including newly registered and verified ones
* log in checks the real account; finishing registration creates one and saves name, languages and, for providers, a business profile and fixed price menu (the Skip buttons' sample emails never create accounts)
* sending a request or booking a menu item saves the job; chat messages on it are translated by `send-message` and replies arrive live
* a signed in provider sees real requests for them and open requests, and the quotes they send are saved

A badge in the bottom left corner shows *Live* and who is signed in. Payments stay in demo mode until the Stripe keys are added.

## Still needed from the project owner
* **DeepL key** as the `DEEPL_API_KEY` (or `DEEPL`) secret (without it messages are delivered untranslated)
* **Stripe test keys**: `STRIPE_SECRET_KEY` secret, the `pk_test_` key in `prototype/src/config.js`, then the webhook from step 6
* **Auth settings**: *Authentication > URL Configuration*: Site URL `https://kodu-neon.vercel.app`. For quick demos turn off *Confirm email* under *Authentication > Providers > Email*, so new accounts can log in straight away
* **Admin**: after signing up, make your account admin (step 3) to approve provider documents

## Admin page

`https://kodu-neon.vercel.app/admin.html` lets an admin approve or reject new providers (they only appear in search once approved), open their uploaded documents, and see escrow totals and the latest jobs. Only accounts whose role is `admin` can use it; everyone else is logged straight out.

## Payments without Stripe (test mode)

Until `STRIPE_SECRET_KEY` is set, `create-payment` records a held test payment instead of charging a card, and `release-payment` releases it without a bank transfer. The app shows "test payment, no card charged". Once the key is added, both switch to real Stripe test payments automatically.

## Automatic release after 72 hours

A database scheduler (`pg_cron`, job `kodu-auto-release`, every hour at minute 7) calls `release-payment` with `{ "auto": true }`. Jobs whose visit was more than 72 hours ago, with money held and no problem reported, are paid out. The call carries a random token kept in the database vault (`kodu_cron_secret`) and checked by `cron_secret_ok`, which only the server can run. Reporting a problem marks the job `disputed`, and cancelled or disputed jobs are never released.

## Photos and documents

In live mode the photo buttons open a real file picker. ID and licence photos go to the private `provider-docs` bucket (in the provider's own folder) and show up on the admin page; request photos, problem report photos and after photos go to the job's folder in `job-photos`. Files picked during registration are uploaded once the account exists.

## Settling problems and finishing jobs

When an expat reports a problem the job becomes `disputed` and the money stays held. The admin page lists these under "Problems to settle" with three decisions, carried out by the `resolve-dispute` function (admins only): pay the provider, split 50/50, or refund the customer. Test payments are settled in the database; Stripe payments are refunded and transferred through Stripe.

A provider can mark a paid job as finished: the job moves to `in_progress` (only that provider, only from `booked`), the expat is asked in the chat to confirm, and the hourly automatic release also pays these jobs out 72 hours after the visit.

## Email alerts

A new request emails the provider it was sent to (or, for an open request, up to 25 verified providers in that trade), and a new quote emails the expat. Payments, messages and problem decisions already send alerts. Database triggers call the `notify-event` function with the database's own secret token. Nothing is sent until `RESEND_API_KEY` is added under Edge Functions secrets; without a verified domain, Resend only delivers to the email address of the Resend account owner.
