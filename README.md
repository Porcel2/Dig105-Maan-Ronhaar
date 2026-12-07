# Kodu - DIG105

Kodu (Estonian for home) connects expats in Estonia with verified local service providers who speak their language. Expats find plumbers, electricians, painters, cleaners, handymen and movers, chat with automatic translation, and pay into escrow that is released once the job is confirmed. Providers receive translated requests, send fixed quotes, manage availability and get paid out weekly or instantly.

## Start here (for grading)
**[Teacher guide: kodu-neon.vercel.app/teacher.html](https://kodu-neon.vercel.app/teacher.html)** shows the customer and the provider side by side, both already signed in, with a checklist of every feature and an explanation of each backend call under the phones. A **Reset demo data** button puts everything back to the start.

| Account | Email | Password |
| --- | --- | --- |
| Sofía, customer | `kodu.customer@example.com` | `Kodu2026` |
| Mart, plumber | `kodu.provider@example.com` | `Kodu2026` |
| Admin ([admin panel](https://kodu-neon.vercel.app/admin.html)) | `kodu.admin@example.com` | shared by the team |

Payments run in Stripe test mode: card `4242 4242 4242 4242`, any future date, any CVC.

What to try, in about ten minutes: translated chat between Sofía (English) and Mart (Estonian), accepting a quote and paying into escrow, sending a quote as Mart, finishing a job and releasing the money, reporting a problem, settling it in the admin panel, and switching the app to another language (Arabic mirrors right to left).

## How it works
```mermaid
flowchart LR
  app["Kodu web app<br/>HTML, CSS, JavaScript<br/>hosted on Vercel"] -->|"reads and writes, row level security"| db[("Supabase Postgres<br/>19 tables")]
  app -->|"sign in"| auth["Supabase Auth<br/>email and Google"]
  app -->|"photos"| storage["Supabase Storage"]
  db -->|"live updates"| app
  app --> fn["Supabase Edge Functions<br/>9 functions"]
  fn --> deepl["DeepL<br/>chat and app translation"]
  fn --> stripe["Stripe<br/>Checkout, escrow, Connect payouts"]
  stripe -->|"webhook"| fn
  cron["pg_cron"] -->|"auto release after 72 hours"| fn
  admin["Admin panel"] -->|"checked admin functions"| db
```

## Overview
* **Tagline:** Local help, in your language. Book verified tradespeople in Estonia and chat with them in your own language.
* **Target Audience:** Expats, exchange students and foreign workers living in Estonian cities who rent or own a home and cannot deal with tradespeople in Estonian. Second audience: local providers who want reliable, prepaid expat customers.
* **Live App:** [kodu-neon.vercel.app](https://kodu-neon.vercel.app) (deployed on Vercel from this repo; it updates when changes are merged into main)
* **Prototype preview:** [Kodu clickable prototype](https://claude.ai/artifact/WMzbsRoT7fXTweao6BAQvq) (also runnable offline from [`prototype/index.html`](./prototype/index.html))

## Team Members
Team Kodu:
* **Maan Ronhaar** (@Porcel2)
* **Kristian Ojamaa**

The work is split 50/50. Both partners researched competitors, mapped the user flows, designed the screens and developed the app, splitting every page and feature evenly and reviewing each other's work. User tests were run together and the video diary is shared equally.

## Folder Navigation
* [/video-diaries/](./video-diaries/) - Video sprint entries & PPP logs
* [/miro-boards/](./miro-boards/) - Visual planning & UI designs
* [/documentation/](./documentation/) - Research notes, user test logs, [legal documents](./documentation/legal/), [trust and safety policies](./documentation/trust-and-safety/), the [help centre FAQ](./documentation/help-centre/faq.md) and the [design system](./documentation/design-system/)
* [/prototype/](./prototype/) - Prototype source, built app and provider dataset
* [/supabase/](./supabase/) - Backend: database, security rules, server functions
* [/tools/](./tools/) - Data generator, seed generator and build script

## Prototype
The prototype was built with Claude (Claude Code and the Claude Design canvas) instead of Lovable.ai. It is a single self contained HTML file covering both sides of the product.

Expat side: welcome and landing page, log in, registration with languages and home (including a landlord contact step), home, search with filters (category, city and district, language, pricing, date and time, rating, verification), provider profile, request and quote, escrow payment, translated chat, bookings, reviews and profile.

Provider side: registration with trade, languages, identity and VAT verification and payout, home with incoming requests, jobs with calendar and availability, quoting, translated chat, earnings and payouts, profile.

Every registration step has a Skip that fills sample data, and an Expat | Provider switch at the top of the app jumps between the two sides for demos. The app works as a phone app on narrow screens and as a desktop web app with sidebar navigation on wide screens.

## Requirements (MoSCoW)
**Must have.** As a provider, I want to receive job requests and reply with a fixed quote, so that I win expat customers without phone calls I cannot follow.
**Should have.** As a provider, I want a calendar of my booked and requested jobs, so that I never double book a day.
**Could have.** As a provider, I want to choose weekly or instant payouts, so that I control when my money arrives.
**Won't have this round.** As a provider, I want Kodu to generate and send my invoices automatically, so that I skip accounting work.

Acceptance criteria for each are on the Miro requirements frame, linked from [/miro-boards/](./miro-boards/).

## Build Log
| Dates | What was built |
| --- | --- |
| 11 to 14 Oct | Clickable prototype of both apps: expat and provider flows, desktop layout with sidebar, two pane chat, landlord step, VAT check |
| 25 Oct | Legal documents; disputes, landlord approval, reporting, saved providers, quick replies; provider feedback round (quote templates, week view, photos) |
| 2 to 8 Nov | Presentation mode with a scripted tour; fixed price service menus, portfolio, review replies, change orders; trust and safety policies, help centre, design system |
| 4 Dec | Live backend switched on: Supabase database and security rules, Stripe test payments, escrow release, photo uploads, Google sign in |
| 5 Dec | Every remaining screen built for real; Stripe Checkout and Connect payouts with webhook; email alerts; real reviews and insights |
| 6 Dec | Translated chat between the test accounts; the whole app in 16 languages with Arabic right to left; complaints, suspensions and the admin panel; trust and safety hardening |
| 7 Dec | Teacher guide, one click demo reset, read only admin view, database security review |

The full history is in the [commit log](https://github.com/Porcel2/Dig105-Maan-Ronhaar/commits/main).

## Known Limits
Honest notes on what a real launch would still need:
* **Test money only.** Stripe runs in test mode. Cards, escrow, refunds and payouts all work, but no real money moves.
* **Provider checks are manual.** Providers upload ID and licence photos and an admin approves them in the admin panel. There is no automatic identity or licence check yet.
* **Most providers are sample data.** The 414 providers are generated; only the test plumber Mart Test is a real account that answers requests and chats.
* **Test emails go nowhere.** The test accounts use example.com addresses, so request and quote alerts to them are not delivered.
* **Admin second sign in step is off.** An authenticator app step for admins is built but switched off to keep the demo simple.
* **Machine translation.** Chat and app translations come from DeepL and are not checked by a person, apart from the trade words.
* **No Apple sign in yet.** The button says it is coming soon; email and Google sign in are real.
* **Leaked password check is off.** Supabase can reject passwords found in data breaches; it needs a paid Supabase plan. See the [security review](./documentation/trust-and-safety/security-review.md).
* **Public demo reset.** Anyone can reset the demo from the teacher guide. It only touches the two test accounts and runs at most once every 20 seconds.

## Technology Notes
* App: vanilla HTML, CSS and JavaScript in one file, no framework, installable as a phone app. Without a backend config it falls back to a demo mode that keeps state in the browser.
* Backend (live): Supabase database with row level security on every table, storage, realtime chat and nine Edge Functions for DeepL translation, Stripe escrow payments, payouts, disputes and email. Migrations, functions and setup steps in [/supabase/](./supabase/).
* Data: 414 fictional providers across ten Estonian cities, generated by `tools/gen_providers.py` into `prototype/data/providers.json`.
* Build: `python3 tools/build.py` assembles `prototype/index.html` and `prototype/teacher.html` from `prototype/src/`. Vercel deploys the `prototype` folder on every push to main.
* Design: logo system, app icons, splash screens, component library and screen mockups on the Claude Design canvas.
* Brand: Mint `#BFE3D6`, Ink `#16201D`, Terracotta `#D9643A`, Deep green `#0E5A4C`, Ivory `#F6F2EA`. Sora for headings, DM Sans for body.
* Tools used: Claude, Claude Design, Miro, Realtime Colors, GitHub, OBS and CapCut for the video diaries.

All names, reviews and figures in the prototype are fictional.
