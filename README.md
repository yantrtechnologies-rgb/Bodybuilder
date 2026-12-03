# Bodybuilder — multi-tenant gym CRM

A subscription platform (SaaS) for gyms, yoga studios and fitness centres. Every gym gets its own isolated, branded workspace; the platform owner manages gyms and subscriptions.

| Area | Where | Who |
|---|---|---|
| Marketing site & gym sign-up | `/`, `/register` | Gym owners |
| Platform console | `/platform` | SaaS super administrator |
| Gym workspace | Front desk: `/dashboard`, `/members`, `/attendance`, `/billing`, `/leads`, `/classes`, `/shop` · Coaching: `/training`, `/workouts`, `/logs`, `/weight` · Business: `/analytics`, `/finance`, `/marketing`, `/equipment`, `/reports`, `/reminders` · `/settings` | Owner, manager, receptionist, trainer |
| Member app | `/me`, `/me/classes`, `/me/payments`, `/me/activity`, `/me/training`, `/me/workouts`, `/me/weight`, `/me/profile` | Members |
| Gym directory | `/gyms` | Anyone — only gyms that opted in |
| A gym's public page | `/g/<gym-slug>` | Anyone — shows that gym's plans and an enquiry form |

**What is built, what is partial and what is not started is tracked honestly in [docs/STATUS.md](docs/STATUS.md).** Read that before planning a launch. See also [docs/AWS.md](docs/AWS.md) and [docs/WHATSAPP.md](docs/WHATSAPP.md).

## Run it locally

Requires Node.js 22.13 or newer. Nothing else to install — the database (PostgreSQL) runs embedded in the app for local use.

```bash
npm install
npm run dev
```

Open http://localhost:5173. On first start it creates the database in `server/data/pg` with a platform admin, three subscription plans and two sample gyms.

On the sign-in page (local development only) there are one-tap buttons for each sample role: platform admin, gym owner, receptionist, trainer, member, and the owner of a second gym. The passwords come from `.env.example`.

- Reset the sample data: stop the app and delete `server/data/pg`.
- Start with no sample gyms: set `SEED_DEMO=false` before the first start.
- Try it on a phone: open the "Network" address that `npm run dev` prints, on the same Wi-Fi.

## Tests

```bash
npm test
```

34 end-to-end API tests on a throwaway database. They cover onboarding and branding, cross-gym access attempts on every module, invoices, part payments, instalments, refunds, automatic renewal, role and branch limits, check-in rules, duplicate payment webhooks, reminders and email retry, WhatsApp delivery (consent, retries, signed receipts, STOP), SMS delivery (consent, DLT templates, retries), password reset, two-step login, leads, classes (capacity, waiting list, clashes), personal training packages, shop stock, coupons, expenses and profit & loss, analytics, equipment, loyalty points, the door-controller API, the gym directory, subscription limits and online subscription payments.

## Production

```bash
npm run build
DATABASE_URL=postgres://… AUTH_SECRET=… NODE_ENV=production npm start
```

One Node process serves the API and the built web app on `PORT`; a `Dockerfile` packages it as one container. With `DATABASE_URL` set it uses a real PostgreSQL server (for example AWS RDS); the schema is created automatically. See `.env.example` for every setting.

## How the important parts work

- **Tenant isolation** — every gym-owned table has `gym_id`; every query in the gym API filters on the signed-in user's gym. The platform admin API exposes only counts and subscription data, never a gym's members or invoices.
- **Roles** — owner, manager, receptionist, trainer, member. Enforced on the server (`server/src/auth.js`), mirrored in the UI.
- **Billing** — assigning a plan creates a membership (with a price snapshot) and an invoice. Payments, part payments and refunds are separate ledger rows; "collected" on the dashboard is payments minus refunds.
- **Online payments** — each gym connects its own Razorpay account. An invoice is marked paid only by Razorpay's signed webhook, and a repeated webhook cannot create a second payment. Gyms pay for their own plan the same way, on the platform's Razorpay account (`PLATFORM_RZP_*`). Steps: [docs/PAYMENTS.md](docs/PAYMENTS.md).
- **User guide** — how owners, receptionists, trainers and members use the app, with screenshots: [docs/manual/Bodybuilder-User-Guide.pdf](docs/manual/Bodybuilder-User-Guide.pdf) (web version: `docs/manual/index.html`).
- **Billing schedules** — a plan can be paid in 2–12 monthly instalments (one invoice each). Members who opt in get their next term and invoice created automatically a few days before expiry.
- **Reminders** — an hourly job creates payment and expiry reminders, each exactly once, delivered inside the member app and, when configured, by email, by WhatsApp and by SMS (fixed approved templates, to members who agreed) with retries.
- **Accounts** — optional two-step login (authenticator app) for every account; forgotten passwords are reset with single-use links.
- **Check-in** — front desk (search, membership ID, or card scan) or the member scanning the gym's entrance QR. Expired, frozen, suspended and (optionally) overdue members are refused; overrides are audited.
- **Branding** — each gym's name, logo and colour are applied across its workspace, member app, invoices and public page.

## Tech

React 19, TypeScript, Vite, Tailwind CSS 4, Recharts · Node.js, Express 5 · PostgreSQL (PGlite embedded locally, `pg` in production) · scrypt password hashing, signed session tokens and AES-256-GCM for stored gateway secrets, all via `node:crypto`.

```
server/src/   schema.js · db.js · auth.js (roles) · lib.js (billing, reminders) · app.js (public, auth, platform)
              routes-gym.js (settings, staff, plans, members, invoices, payments) · routes-ops.js (attendance, leads, coaching, notifications)
              routes-more.js (branches, classes, personal training, nutrition, expenses, shop, equipment, points, analytics) · mail.js · whatsapp.js · sms.js · totp.js
server/test/  app.test.js
src/          lib/ · components/ · pages/ (Landing, Login, Register, GymPublic, Platform, admin/*, member/*)
docs/         STATUS.md · AWS.md · WHATSAPP.md
```
