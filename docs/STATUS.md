# Build status against the product specification

Last updated: 4 December 2026.

All three phases of the specification now have working, tested code for everything that can be built without an outside account, hardware or app-store listing. **It is still not production-ready**: the integrations below have not run against the real services, and the security and operations items at the end are open. This page says exactly where each part stands.

Legend: **Done** = built, connected to the backend, covered by automated tests or checked by hand · **Partial** = usable but narrower than specified · **Needs outside input** = cannot be finished from code alone · **Not started**.

## Phase 1 — MVP

| Area | Status | Notes |
|---|---|---|
| SaaS administrator portal | Done | Gyms, approve/suspend, plans with limits and 12 feature switches, trial/grace/referral settings, subscription payments, MRR, audit log, owner reset links. |
| Gym registration and branding | Done | 3-step sign-up, name, logo, colour, public page at `/g/<slug>`, branded member app and invoices. No custom domains or cover photo gallery. |
| Tenant isolation | Done | Every query filtered by gym; 34 tests include direct cross-gym requests on every module. Database-level row security not yet added. |
| Gym-owner referrals | Done | Codes, links, reward days on first payment, no data shared. |
| Member management | Done | Auto IDs, nine statuses, search, filters, CSV import/export, holds, branch. No signed-agreement storage or tags. |
| Membership plans | Done | Any duration, category, admission fee, tax, coupons, instalments, price history. No time-of-day restrictions or lifetime plans. |
| Payment scheduling, invoices, receipts | Done | Invoices, part payments, instalments, refunds, automatic renewal invoices, printable invoices. |
| Online payments | Needs outside input | Razorpay payment links with signed, idempotent webhook are written and tested with simulated webhooks. **Never run against a real Razorpay account.** No UPI AutoPay. Parked at your request. |
| Automated reminders | Partial | Hourly, de-duplicated, configurable schedule, in-app delivery. Email goes out through Amazon SES from `bodybuilder@xolnet.in` (set up 3 Dec 2026); the SES account is still in its sandbox, so mail only reaches verified addresses until AWS grants production access. **WhatsApp is written and tested with a stand-in sender** (templates, consent, retries, signed delivery receipts, STOP opt-out, per-plan switch) but **has never sent a real message**: it needs the Meta details in `WHATSAPP.md`. **SMS is written for AWS End User Messaging and tested with a stand-in sender** (same five messages, consent, DLT template IDs, retries, per-plan switch) but **has never sent a real SMS**: it needs the DLT registration and AWS sender ID in `SMS.md`. Push not started. |
| QR attendance | Done | Desk, card scan, entrance QR self check-in, access rules, audited overrides, device API for turnstiles. |
| Member app | Partial | Installable mobile web app with all member features. An Android and iOS app (`mobile/`, one app for all gyms and all roles) is built and tested in an Android emulator on 4 Dec 2026, with camera QR scanning, share sheet and payments on top of the app; the iOS project is prepared but has never been compiled. **Not submitted to either store**: needs the developer accounts, signing keys, a decision on plan purchase inside the app, and account deletion. See `MOBILE.md`. |
| Owner dashboards | Done | |
| SaaS subscriptions | Partial | Limits, feature gating, upgrade/downgrade, grace then read-only. Owners can pay for a plan online through the platform's own Razorpay account (payment link + signed webhook; live keys connected and one real payment confirmed on 3 Dec 2026, see PAYMENTS.md), or the platform records a payment by hand. Autopay: an owner can approve a Razorpay mandate that charges the plan every month or year and can stop it; the plan is extended only by the signed `subscription.charged` webhook. Autopay is tested with simulated webhooks only — no real mandate has been run. The live Razorpay webhook has had the seven `subscription.*` events switched on since 3 Dec 2026. |
| Accounts | Done | Roles, two-step login, password reset links, data export. Two-step login is optional, not enforced. |

## Phase 2 — growth and operations

| Area | Status | Notes |
|---|---|---|
| Sales CRM | Done | 10-stage board, follow-ups, history, public enquiry capture, one-step conversion, member referral credit. No Meta lead-ads import or sales targets. |
| Class bookings | Done | Single or weekly series, capacity, waiting list with automatic promotion, clash prevention, attendance marking, member self-booking. Classes are free with membership; no paid drop-in classes. |
| Personal training | Done | Packages invoiced like any sale, session booking, completion and no-show deduct from the package, member ratings, trainer scoping. No trainer commission payouts (commission % is stored, not paid out). |
| Workout and nutrition plans | Partial | Workout programmes, daily logs, weight/BMI, nutrition plans with targets and meals. No exercise video library, body measurements or progress photos. |
| Staff management | Partial | Roles, branch assignment, shift note, monthly salary, clock in/out with a 30-day record. No leave requests, rosters or payslips. |
| Marketing | Partial | Campaigns to eight audiences, coupon codes, member referral points with redemption. No scheduled or automated campaigns, surveys or challenges. |
| Expenses | Done | Expense log, six-month profit and loss with documented formula, equipment costs flow in automatically. |
| Advanced analytics | Done | Eight KPIs each with its formula, peak hours and days, collections by plan, trainer and branch tables. No custom date range or PDF export. |
| Multi-branch | Partial | Branches, members and staff per branch, branch-limited staff, branch figures in analytics. One price list for all branches; payments are not reported per branch. |

## Phase 3 — differentiation

| Area | Status | Notes |
|---|---|---|
| Retention risk | Done (rule-based) | Explainable score from five published rules, as the spec asks for the first stage. No predictive model. |
| Equipment maintenance | Done | Asset register, service schedule, fault reports from staff and members, repair costs. |
| POS and inventory | Done | Product catalogue, till, stock control, low-stock warnings, returns. No barcode camera scanning, suppliers or purchase orders. |
| Biometric and smart-lock integration | Needs outside input | A device API (`POST /api/access/check`) is ready and tested. Connecting a real turnstile or biometric reader needs that device and its vendor's configuration. Face recognition not started. |
| Gym discovery marketplace | Done | Opt-in public directory at `/gyms` with search. |
| AI business assistant, AI fitness and marketing assistants | Not started | Needs an AI model account (for example Amazon Bedrock on AWS) and a decision on cost per gym. |
| Wearable integrations | Not started | Needs developer accounts with each wearable vendor. |
| White-label mobile apps | Not started | The single Bodybuilder app already shows each gym's own name, logo and colour. A separately listed app per gym is not built, and Apple discourages it (`MOBILE.md`). |
| Franchise management, enterprise API | Not started | Multi-branch covers the single-owner case only. |

## Not in any phase list but in the specification

Support tickets (§24), light mode and Hindi/Odia (§26), and the 20 pre-development documents (§32) are **not started**.

## Before real customer data

- Run the app and its tests against a real PostgreSQL server (it has only run on the embedded engine).
- Live Razorpay test-mode run; SES email; first real WhatsApp message against Meta's test number; first real SMS once DLT registration is done.
- Database row-level security as a second line of defence.
- Make two-step login mandatory for owners and the platform admin; add backup codes.
- Backups: done on the live server (nightly to S3, restore rehearsed 3 Dec 2026; see `AWS.md`). Still open: an alert when a night fails.
- Member data deletion workflow and retention policy; DPDP Act review of consent wording.
- Independent security test.
- The larger screens load as one 1 MB script; split it for slower phones.

## Related guides

- `AWS.md` — how the app maps onto AWS and what changes on the day.
- `WHATSAPP.md` — what is needed for WhatsApp and how to get it.
- `SMS.md` — DLT registration, AWS sender ID and the settings for SMS.
- `MOBILE.md` — the Android and iOS app: building, signing and the store checklists.
