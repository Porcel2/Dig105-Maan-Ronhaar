# Stripe integration: remaining steps

Kodu takes payments with **Stripe Checkout on a Stripe hosted page**. When an expat pays for a job, Kodu creates a Checkout Session for the job price plus the 10% Kodu fee and sends them to Stripe. The money is held on Kodu's Stripe balance (escrow) until the expat confirms the job, or 72 hours pass with no problem reported. Kodu then transfers the provider's share to their Stripe connected account. This is Stripe's "separate charges and transfers" pattern for marketplaces.

## Values to Replace

No placeholder values are left in the code. The Checkout Session uses Kodu's real values:

**Files containing these values:**
- [supabase/functions/create-checkout-session/index.ts](supabase/functions/create-checkout-session/index.ts)

| Field | Current Value | Notes |
|-------|--------------|-------|
| mode | payment | One payment per job. Kodu has no subscriptions. |
| success_url | https://kodu-neon.vercel.app/?checkout=success&session_id={CHECKOUT_SESSION_ID} | Built from `APP_URL` (default `https://kodu-neon.vercel.app`). Set the `APP_URL` secret in Supabase if the app moves to another domain. |
| cancel_url | https://kodu-neon.vercel.app/?checkout=cancel&job=<job id> | Built from `APP_URL`, as above. |
| line_items | Two items made with `price_data`: the job and the 10% Kodu fee | Every job has its own price (fixed menu price or accepted quote, plus approved change orders), so Kodu does not use Price IDs from the Dashboard. |

## Configured Parameters

These parameters were configured in Checkout Studio and are already set correctly.

**Files containing these parameters:**
- [supabase/functions/create-checkout-session/index.ts](supabase/functions/create-checkout-session/index.ts)

| Parameter | Value |
|-----------|-------|
| ui_mode | hosted_page (the function uses `npm:stripe@23`, version 21 or later) |
| billing_address_collection | auto |
| phone_number_collection | { enabled: false } |
| automatic_tax | { enabled: false } |
| allow_promotion_codes | false |
| submit_type | auto |
| integration_identifier | hosted_web_0001 |
| origin_context | web |

`payment_method_collection` is not set, because it only applies to subscriptions. These settings were checked against the "kodu sandbox" account: Stripe created a test session with all of them without errors.

## Setup steps

1. **API key.** In Stripe, open Developers, then API keys, and create a **restricted key** (`rk_test_`). Give it write access to Checkout Sessions, PaymentIntents, Transfers, Accounts and Account Links, and read access to Charges. In Supabase, open Project Settings, then Edge Functions, then Secrets, and add it as `STRIPE_SECRET_KEY`. Never paste it into chat, code or `config.js`. If a key was ever shared in chat, roll it.
2. **Publishable key.** Already set in [prototype/src/config.js](prototype/src/config.js) as `stripePublishableKey`. It is public by design.
3. **Connect.** In Stripe, open Connect and click Get started (choose Marketplace). Then, under Settings, Connect, Platform profile, accept platform loss liability. Providers set up payouts from the Earnings screen in the app.
4. **Webhook.** In Stripe, open Developers, then Webhooks, and add the endpoint `https://nunbubpbnhjrbtdgifhc.supabase.co/functions/v1/stripe-webhook` with these events:
   - `checkout.session.completed`
   - `checkout.session.async_payment_succeeded`
   - `checkout.session.async_payment_failed`
   - `checkout.session.expired`
   - `payment_intent.succeeded`
   - `payment_intent.payment_failed`

   Add its signing secret (`whsec_`) to Supabase as `STRIPE_WEBHOOK_SECRET`.

Until `STRIPE_SECRET_KEY` is set, Kodu stays in test mode: payments are recorded as held without a card, so the demo keeps working.

## New and changed files

- `supabase/functions/create-checkout-session/index.ts` (new): creates the Checkout Session, and confirms it when the customer returns.
- `supabase/functions/stripe-webhook/index.ts`: also handles Checkout events, and marks money as held only when `payment_status` is `paid`.
- `prototype/src/stripe.js`: the Pay button opens Stripe Checkout, and the app confirms the payment on return.

## How it works

1. The expat accepts a quote, or books a fixed price job, and taps Pay.
2. `create-checkout-session` records a pending payment and returns the Checkout URL. The app redirects to Stripe.
3. The expat pays on Stripe's page and is sent back to Kodu.
4. Kodu checks the session with Stripe and marks the money as held. The webhook does the same if the browser never comes back.
5. When the job is confirmed, `release-payment` checks that the provider's account can receive transfers, then transfers their share tied to the original charge.

## Testing

- Card that succeeds: 4242 4242 4242 4242, any future date, any CVC
- Card that needs 3D Secure: 4000 0025 0000 3155
- Declined card: 4000 0000 0000 0002
- Test accounts: customer kodu.customer@example.com and provider kodu.provider@example.com (password in the features doc)

## Next steps

- Move provider accounts to Stripe's Accounts v2 API, which Stripe recommends for new marketplaces.
- Turn on Radar rules for the platform. Kodu bears fraud losses as the merchant of record.
- Before going live, follow Stripe's go live checklist: https://docs.stripe.com/get-started/checklist/go-live

## Resources

- https://support.stripe.com
- https://docs.stripe.com/mcp
