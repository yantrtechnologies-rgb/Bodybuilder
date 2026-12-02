# Build status against the product specification

Last updated: 2 December 2026.

The specification describes a three-phase product. This repository implements **most of Phase 1 (the MVP)** plus the leads pipeline from Phase 2. It is a working, tested foundation — **it is not yet production-ready** by the specification's own acceptance criteria. This page says exactly where it stands.

Legend: **Done** = built, connected to the backend and exercised by tests or by hand · **Partial** = usable but narrower than specified · **Not started**.

## By specification section

| § | Area | Status | Notes |
|---|---|---|---|
| 2A | SaaS super administrator | Partial | Gyms list, approve/suspend, plans with limits and feature flags, trial/grace/referral settings, record subscription payments, MRR, audit log, audited reset link for a locked-out owner. No support tickets, announcements, infrastructure monitoring or audited support access into a gym. |
| 2B | Gym owner | Partial | Registration, branding, staff, plans, billing, dashboards, rules, referrals, full data export, subscription payment history. No branches, expenses, equipment or inventory. |
| 2C–2E | Manager, receptionist, trainer | Done | Server-enforced permissions; manager discount limit; trainers see only assigned members. No trainer earnings or commissions. |
| 2F | Member | Partial | Membership, invoices, receipts, digital card, QR check-in, workouts, progress, notifications. No class or PT booking, referrals or service requests. |
| 3 | Onboarding & white-label | Partial | 3-step wizard; name, logo, colour, tagline, public page at `/g/<slug>`, branded invoices and member app. No cover image, photo gallery, custom domain or per-gym mobile apps. A login belongs to one gym (no multi-gym switching). |
| 4 | Gym-owner referrals | Partial | Codes, links, tracking, configurable reward (free days) on the referred gym's first payment, strict data separation. No cash commissions or fraud scoring. |
| 5 | Member management | Partial | Auto membership ID, profile, statuses (prospect, trial, active, expiring, overdue, expired, frozen, suspended, cancelled), search, filters, CSV import with duplicate detection, CSV export. No signed agreements/consent records, tags, or public self-registration with payment. |
| 6 | Membership plans | Partial | Any duration (days/weeks/months/years), category, price, admission fee, tax, hide/show, price history preserved. Instalments are chosen when a plan is assigned (see §7). No coupons, time-of-day or branch restrictions, freeze rules, lifetime plans. |
| 7 | Payments & billing | Partial | Invoices, part and advance payments at assignment, offline payments, discounts with role limits, refunds, receipts, printable GST-style invoice, outstanding tracking, Razorpay payment links with signed, idempotent webhook. **The Razorpay path is unit-tested with simulated webhooks but has not been run against a live Razorpay account.** Instalment schedules (2–12 monthly instalments, each its own invoice with its own due date and reminders). Automatic renewal for members who opt in: the next term and invoice are created a configurable number of days before expiry — **it creates the invoice; it does not charge the member** (no UPI AutoPay or card mandates). No settlement/reconciliation reports or gateway-fee tracking. One payment applies to one invoice. |
| 8 | Reminders & notifications | Partial | Configurable schedule, de-duplicated hourly engine, in-app delivery, announcements, delivery log. Email copies through Resend once `RESEND_API_KEY` and `EMAIL_FROM` are set: sent once, failures recorded with the reason and retried up to three times — **tested with a stand-in mail sender, not yet against the real Resend service.** **WhatsApp, SMS and push are not connected.** No templates editor, consent/opt-out management. |
| 9 | Attendance & access | Partial | Desk check-in, card scan (keyboard-wedge scanners), member self check-in via entrance QR, access rules with audited override, daily list. No RFID/biometric/turnstile integration, peak-hour or occupancy analytics. |
| 10 | Sales CRM | Partial | 10-stage board with drag and drop, list view, follow-ups, assignment, notes/calls history, lost reasons, public enquiry capture, one-step conversion to member. No automated follow-ups, targets, campaign ROI or Meta lead-ads integration. |
| 11–12 | Classes, personal training | Not started | |
| 13–14 | Workouts, nutrition, progress | Partial | Workout programmes, daily logs, weight and BMI tracking. No exercise library/videos, nutrition plans, body measurements or progress photos. |
| 15–18 | Staff/payroll, expenses, POS, equipment | Not started | Staff logins and roles exist; nothing else. |
| 19 | Marketing & engagement | Not started | Apart from announcements and the public gym page. |
| 20 | Member mobile app | Partial | Mobile-first installable web app (PWA). Not packaged for the Play Store or App Store. |
| 21 | Owner analytics | Partial | Active members, check-ins, renewals due, collected/outstanding, attendance, collections, growth and plan-mix charts, CSV reports. No retention/churn/ARPM KPIs, branch or trainer filters, Excel or PDF export. |
| 22 | AI features | Not started | The dashboard's Action Centre is transparent rules, not AI. |
| 23 | Multi-branch & franchise | Not started | |
| 24 | Support tickets | Not started | |
| 25 | SaaS subscriptions | Partial | Trial, monthly/yearly, member and staff limits, feature flags, upgrade/downgrade, grace then read-only, referral credit — all configurable without code. Subscription payments are recorded by hand; no online checkout, coupons or subscription invoices PDF. |
| 26 | UI/UX | Partial | Responsive, gym-branded, dark theme. **No light mode. English only (no Hindi/Odia).** |
| 27 | Architecture | Done | One modular backend for web and mobile; PostgreSQL; no platform lock-in. |
| 28 | Database | Partial | 22 tables with keys, constraints and indexes. Entities for unbuilt modules are absent. No ER diagram or data dictionary document. |
| 29 | Security & privacy | Partial | See below. |
| 30 | Acceptance tests | Partial | 19 automated API tests. Scenarios 1–8, 13–18, 23–25 are covered; 10–12 only via simulated webhooks; 9 and 27 for in-app and (stand-in) email delivery; 19–22, 26, 28–30 not covered. No performance, penetration or backup-restore testing. |
| 32 | Pre-development documents | Not produced | This status page and the README are the only documents. The 20 listed deliverables (PRD, BRD, wireframes, API docs, guides …) have not been written. |

## Security: in place and missing

In place: tenant filter on every gym query, role checks on the server, scrypt password hashing, signed sessions that are invalidated by a password change, optional two-step login with an authenticator app for every account, single-use expiring password-reset links (by email, or issued by the owner / platform support and audited), owner data export, login/registration rate limiting, input validation, parameterised SQL throughout, webhook signature verification, idempotent payment processing, encrypted gateway secrets, audit log for money and access overrides, no secrets in frontend code.

Missing before real customer data: database-level row security as a second line of defence, making two-step login mandatory for owners and the platform admin (it is optional today, with no backup codes), OTP login by SMS, shared rate-limit store for more than one server, automated backups with a tested restore (on AWS, RDS automated backups cover this once enabled — restore still has to be rehearsed), member data deletion workflow and retention policy, security headers/CSP review, an independent penetration test, and a DPDP Act review of consent and notices.

## Needs something from outside before it can work

| Capability | What is needed |
|---|---|
| Online payments | A Razorpay account per gym (KYC by Razorpay); test-mode run before going live |
| WhatsApp reminders | Meta WhatsApp Business API access, approved message templates |
| SMS | An SMS gateway and DLT registration (India) |
| Email | A Resend account and a verified sending domain; then set `RESEND_API_KEY` and `EMAIL_FROM` |
| Push notifications | Firebase project; native app wrappers |
| Play Store / App Store | Developer accounts (Google one-time fee, Apple yearly fee), app review |
| Biometric / RFID / turnstiles | The specific hardware and its vendor SDK |
| GST e-invoicing | A CA's review of invoice format and tax treatment |

## Suggested next steps

1. Finish Phase 1 with real accounts: live Razorpay test-mode run, real email send through Resend, WhatsApp delivery, backups with a rehearsed restore.
2. Pilot with one or two real gyms on the hosted version.
3. Phase 2 in order of gym demand: multi-branch, classes and PT booking, expenses, staff attendance.
