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

Done:
- `STRIPE_SECRET_KEY` is set in Supabase, and Kodu's server can reach Stripe.
- The publishable key is in [prototype/src/config.js](prototype/src/config.js).
- Connect is enabled on the "kodu sandbox" account.
- The webhook endpoint `https://nunbubpbnhjrbtdgifhc.supabase.co/functions/v1/stripe-webhook` is created, with the six Checkout and PaymentIntent events. Without a `STRIPE_WEBHOOK_SECRET`, the function fetches each event from Stripe by its id instead of trusting the request, so forged events are rejected. Adding the endpoint's signing secret as `STRIPE_WEBHOOK_SECRET` later switches it to signature checks. If you use a restricted key, give it read access to Events.
- Provider payout accounts use Stripe Accounts v2 as marketplace recipients (Express dashboard, platform pays fees and covers losses, `stripe_balance.stripe_transfers` capability).

Still to do:
1. **Accept platform responsibilities.** In the Stripe Dashboard, open Settings, then Connect, then Platform profile, and review and accept that Kodu pays the Stripe fees and covers losses on provider accounts. Stripe requires this before any provider payout account can be created. Until then, the Set up payouts button tells the provider that Kodu's Stripe setup is unfinished.
2. **Roll the old secret key** if it was ever pasted anywhere outside Supabase.

Until a provider finishes payout setup, their jobs can be paid and held, but the money is not released to them.

## New and changed files

- `supabase/functions/create-checkout-session/index.ts` (new): creates the Checkout Session, and confirms it when the customer returns.
- `supabase/functions/stripe-webhook/index.ts`: also handles Checkout events, and marks money as held only when `payment_status` is `paid`.
- `prototype/src/stripe.js`: the Pay button opens Stripe Checkout, and the app confirms the payment on return.
- `supabase/functions/provider-onboarding/index.ts` and `release-payment/index.ts`: Accounts v2 provider accounts and v2 capability checks before transfers.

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

- Turn on Radar rules for the platform. Kodu bears fraud losses as the merchant of record.
- Before going live, follow Stripe's go live checklist: https://docs.stripe.com/get-started/checklist/go-live

## Resources

- https://support.stripe.com
- https://docs.stripe.com/mcp
