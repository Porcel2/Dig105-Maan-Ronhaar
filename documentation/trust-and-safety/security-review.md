# Security review

Date: 7 December 2026. Tool: the Supabase database advisors (security and performance linter) run against the live project, plus a manual check of every function the app can call.

The fixes are in [`supabase/migrations/20261207180000_security_review_and_look_around.sql`](../../supabase/migrations/20261207180000_security_review_and_look_around.sql).

## How Kodu protects data

| Layer | What it does |
| --- | --- |
| Row level security | On every table. Each account only receives its own rows: a customer sees their own jobs, a provider sees jobs sent to them, chat messages only reach the two people on the job. |
| Column grants | Private columns are never sent to the app: users' email and phone, the landlord's email on a job, Stripe ids on payments and payouts, admin notes on complaints. |
| Guard triggers | The database itself refuses changes that break the rules: a sent quote's price cannot change, only the customer can accept a quote, a paid booking cannot be cancelled outside the problem report flow. |
| Admin functions | Admin actions run as database functions that first check the caller is an admin. They are logged in `admin_actions`. |
| Edge Functions | Anything with a secret (Stripe, DeepL, email) runs on the server. Secret keys never reach the browser or this repository. |
| Storage | Job photos and provider documents are private buckets. Images only (documents also PDF), at most 10 MB, opened through short lived signed links. |
| Payments | Stripe Checkout hosts the card form, so card numbers never touch Kodu. Payment status is confirmed by a signed Stripe webhook, not by the browser. |

## Findings and what we did

| Finding | Level | Decision |
| --- | --- | --- |
| Signed out visitors could call three admin functions (`admin_set_suspended`, `admin_update_complaint`, `admin_users`) | Warning | **Fixed.** Signed in accounts only now. They already refused anyone who is not an admin, so nothing leaked, but the door is now closed one step earlier. |
| Trigger functions `complaint_defaults` and `complaint_touch` were callable through the API | Warning | **Fixed.** Nobody can call them directly; they still run as triggers. |
| `is_suspended` callable by signed out visitors | Warning | **Fixed.** Signed in only; it is used by the rule that stops suspended accounts from posting jobs. |
| A policy on `users` evaluated the login check once per row | Performance | **Fixed.** Evaluated once per query. |
| Two overlapping policies on `services` and on `support_messages` | Performance | **Fixed.** One policy per action. |
| 15 foreign keys without an index | Info | **Fixed.** Indexes added. |
| Helper functions (`me`, `is_admin`, `is_job_party` and similar) callable by signed in users | Warning | **Kept on purpose.** The security rules call them, so signed in users need access. Each one only answers a question about the caller (who am I, am I on this job), never about anyone else. |
| Admin functions callable by signed in users | Warning | **Kept on purpose.** The admin panel calls them; each refuses non admins on its first line. |
| `reset_demo` and `admin_demo_view` callable without signing in | Warning | **Kept on purpose** for the teacher guide. Both only touch the two test accounts (and the teacher admin account). The read only view leaves out Stripe ids and document paths, and the reset runs at most once every 20 seconds. |
| Leaked password protection is off | Warning | **Open.** Supabase can reject passwords found in known data breaches (HaveIBeenPwned). It is a switch in the Supabase dashboard under Authentication and needs a paid plan. We would turn it on before a real launch. |
| Two indexes not used yet | Info | **Kept.** The tables are still small; they help once the admin panel filters thousands of complaints and users. |

## Still to do before a real launch

* Turn on leaked password protection and the admin authenticator step (built, switched off for the demo).
* Move Stripe from test mode to live mode after Stripe reviews the platform.
* Add automatic identity checks for providers instead of manual approval.
* Run the advisors again after every database change.
