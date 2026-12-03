import { hashPassword, randomToken, encrypt, decrypt, can, STAFF_ROLES } from './auth.js';
import { today, now, addDays } from './dates.js';
import { createResetToken } from './app.js';
import { emailConfigured } from './mail.js';
import { whatsappConfigured, whatsappSender } from './whatsapp.js';
import { smsConfigured, smsSender } from './sms.js';
import { subscriptionPayConfigured, createSubscriptionLink, createMandate, cancelMandate, currentMandate, subscriptionPublicKey } from './subscriptions.js';
import {
  fail, str, num, money, toId, dateOr, toEmail, toPassword, toColor, toImage,
  requirePerm, requireRole, requireFeature, audit, notify, MEMBER_SELECT, decorate, getMember,
  createMembership, recordPayment, refundPayment, platformSettings, findCoupon,
} from './lib.js';

const MEMBER_FIELDS = ['name', 'email', 'phone', 'gender', 'dob', 'address', 'emergencyContact', 'goal', 'notes', 'healthNotes', 'height', 'goalWeight', 'avatar', 'trainerId', 'startDate', 'endDate', 'joinedAt', 'hold', 'autoRenew', 'branchId', 'whatsappOptIn', 'smsOptIn'];
const SELF_FIELDS = ['whatsappOptIn', 'smsOptIn', 'phone', 'address', 'emergencyContact', 'goal', 'height', 'goalWeight', 'avatar'];
const snake = (k) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

export default function gymRoutes(api, db) {
  const owner = requireRole('owner');

  // ---------- gym profile, branding, rules ----------
  api.get('/gym', async (req, res) => {
    const g = req.gym;
    const base = { id: g.id, name: g.name, slug: g.slug, logo: g.logo, primaryColor: g.primaryColor, currency: g.currency, tagline: g.tagline, checkinToken: can(req.user.role, 'attendance') ? g.checkinToken : undefined, onlinePayments: Boolean(g.rzpKeyId) && req.features.includes('online_payments'), emailConfigured: emailConfigured(),
      whatsappConfigured: whatsappConfigured() && req.features.includes('whatsapp'), whatsappSender: whatsappSender(),
      smsConfigured: smsConfigured() && req.features.includes('sms'), smsSender: smsSender() };
    if (req.user.role !== 'owner') return res.json(base);
    const settings = await platformSettings(db);
    res.json({
      ...base, businessName: g.businessName, ownerName: g.ownerName, email: g.email, phone: g.phone, address: g.address, city: g.city, gstin: g.gstin,
      about: g.about, hours: g.hours, terms: g.terms, memberPrefix: g.memberPrefix, reminderOffsets: g.reminderOffsets, blockOverdueCheckin: g.blockOverdueCheckin,
      maxStaffDiscount: g.maxStaffDiscount, renewDaysBefore: g.renewDaysBefore, listed: g.listed, referralPoints: g.referralPoints, deviceKeySet: Boolean(g.deviceKeyHash), rzpKeyId: g.rzpKeyId, rzpConfigured: Boolean(g.rzpKeyId && g.rzpKeySecret), rzpWebhookConfigured: Boolean(g.rzpWebhookSecret),
      subscription: { state: req.subscription, status: g.subscriptionStatus, ends: g.subscriptionEnds, planName: g.saasPlanName, maxMembers: g.maxMembers, maxStaff: g.maxStaff, features: req.features, graceDays: settings.graceDays, payOnline: subscriptionPayConfigured(), planId: g.saasPlanId, billingCycle: g.billingCycle, autopay: (await currentMandate(db, g.id)) ?? null, payKeyId: subscriptionPublicKey(),
        payments: await db.q('SELECT plan_name, cycle, amount, period_start, period_end, method, paid_at FROM saas_invoices WHERE gym_id = $1 ORDER BY id DESC LIMIT 24', [g.id]) },
      usage: {
        members: (await db.one("SELECT COUNT(*)::int AS n FROM members WHERE gym_id = $1 AND hold IS DISTINCT FROM 'cancelled'", [g.id])).n,
        staff: (await db.one("SELECT COUNT(*)::int AS n FROM users WHERE gym_id = $1 AND role <> 'member'", [g.id])).n,
      },
      referral: {
        code: g.referralCode, rewardDays: settings.referralRewardDays,
        // Only the name and status of referred gyms — never their data.
        referred: await db.q('SELECT b.name, b.created_at, rr.status, rr.reward_days FROM referral_rewards rr JOIN gyms b ON b.id = rr.referred_gym_id WHERE rr.referrer_gym_id = $1 ORDER BY rr.id DESC', [g.id]),
      },
    });
  });

  api.put('/gym', owner, async (req, res) => {
    const b = req.body ?? {};
    const g = req.gym;
    const offsets = Array.isArray(b.reminderOffsets) ? [...new Set(b.reminderOffsets.map(Number).filter((n) => Number.isInteger(n) && n >= -30 && n <= 60))].sort((x, y) => x - y) : g.reminderOffsets;
    await db.q(
      `UPDATE gyms SET name = $1, business_name = $2, phone = $3, address = $4, city = $5, gstin = $6, tagline = $7, about = $8, hours = $9, terms = $10,
         logo = $11, primary_color = $12, currency = $13, member_prefix = $14, reminder_offsets = $15, block_overdue_checkin = $16, max_staff_discount = $17, renew_days_before = $19 WHERE id = $18`,
      [str(b.name, 60) ?? g.name, str(b.businessName, 120), str(b.phone, 30), str(b.address, 300), str(b.city, 80), str(b.gstin, 20)?.toUpperCase() ?? null, str(b.tagline, 120),
        str(b.about, 1500), str(b.hours, 200), str(b.terms, 4000), 'logo' in b ? toImage(b.logo) : g.logo, toColor(b.primaryColor, g.primaryColor), str(b.currency, 5) ?? g.currency,
        (str(b.memberPrefix, 6) ?? g.memberPrefix).toUpperCase().replace(/[^A-Z0-9]/g, '') || 'M', JSON.stringify(offsets), 'blockOverdueCheckin' in b ? Boolean(b.blockOverdueCheckin) : g.blockOverdueCheckin,
        Math.min(100, Math.max(0, num(b.maxStaffDiscount) ?? g.maxStaffDiscount)), g.id, Math.min(30, Math.max(0, Math.round(num(b.renewDaysBefore) ?? g.renewDaysBefore)))],
    );
    await db.q('UPDATE gyms SET listed = $1, referral_points = $2 WHERE id = $3', ['listed' in b ? Boolean(b.listed) : g.listed, Math.min(100000, Math.max(0, Math.round(num(b.referralPoints) ?? g.referralPoints))), g.id]);
    await audit(db, req, 'gym.settings_updated');
    res.json({ success: true });
  });

  // Pay for the subscription online: a payment link on the platform's Razorpay account, for the current plan or another one.
  // The subscription is extended later, by the platform's signed webhook — never by the browser.
  api.post('/gym/subscription/pay-link', owner, async (req, res) => {
    if (!subscriptionPayConfigured()) fail(400, 'Online subscription payments are not set up yet. Please contact the platform team.');
    const g = req.gym;
    const cycle = req.body?.cycle === 'yearly' ? 'yearly' : 'monthly';
    const plan = await db.one('SELECT * FROM saas_plans WHERE id = $1 AND active', [num(req.body?.planId) ?? g.saasPlanId]);
    if (!plan) fail(400, 'Unknown plan');
    const amount = money(cycle === 'yearly' ? plan.priceYearly : plan.priceMonthly);
    if (!(amount > 0)) fail(400, 'This plan has no price for that billing period.');
    // A smaller plan cannot be bought while the gym is over its limits.
    const members = (await db.one("SELECT COUNT(*)::int AS n FROM members WHERE gym_id = $1 AND hold IS DISTINCT FROM 'cancelled'", [g.id])).n;
    const staff = (await db.one("SELECT COUNT(*)::int AS n FROM users WHERE gym_id = $1 AND role <> 'member'", [g.id])).n;
    if (plan.maxMembers != null && members > plan.maxMembers) fail(400, `${plan.name} allows ${plan.maxMembers} members and you have ${members}.`);
    if (plan.maxStaff != null && staff > plan.maxStaff) fail(400, `${plan.name} allows ${plan.maxStaff} staff logins and you have ${staff}.`);
    const link = await createSubscriptionLink({
      amount, description: `Bodybuilder ${plan.name} — ${cycle === 'yearly' ? '1 year' : '1 month'} — ${g.name}`, reference: `sub-${g.id}-${Date.now()}`,
      customer: { name: g.ownerName ?? req.user.name, ...(req.user.email ? { email: req.user.email } : {}) },
      notes: { gym_id: String(g.id), plan: plan.name, cycle }, callbackUrl: `${req.protocol}://${req.get('host')}/settings?tab=subscription`,
    });
    await db.q('INSERT INTO saas_pay_links (gym_id, plan_id, cycle, amount, link_id, url, created_by, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [g.id, plan.id, cycle, amount, link.id, link.url, req.user.name, now()]);
    await audit(db, req, 'subscription.pay_link_created', `${plan.name} ${cycle}: ${amount}`);
    res.status(201).json({ url: link.url, amount, planName: plan.name, cycle });
  });

  // Autopay: the owner approves a mandate once on Razorpay's page; Razorpay then debits every period and the
  // platform's signed webhook extends the plan after each debit.
  api.post('/gym/subscription/autopay', owner, async (req, res) => {
    if (!subscriptionPayConfigured()) fail(400, 'Online subscription payments are not set up yet. Please contact the platform team.');
    const g = req.gym;
    const cycle = req.body?.cycle === 'yearly' ? 'yearly' : 'monthly';
    const plan = await db.one('SELECT * FROM saas_plans WHERE id = $1 AND active', [num(req.body?.planId) ?? g.saasPlanId]);
    if (!plan) fail(400, 'Unknown plan');
    const amount = money(cycle === 'yearly' ? plan.priceYearly : plan.priceMonthly);
    if (!(amount > 0)) fail(400, 'This plan has no price for that billing period.');
    const members = (await db.one("SELECT COUNT(*)::int AS n FROM members WHERE gym_id = $1 AND hold IS DISTINCT FROM 'cancelled'", [g.id])).n;
    const staff = (await db.one("SELECT COUNT(*)::int AS n FROM users WHERE gym_id = $1 AND role <> 'member'", [g.id])).n;
    if (plan.maxMembers != null && members > plan.maxMembers) fail(400, `${plan.name} allows ${plan.maxMembers} members and you have ${members}.`);
    if (plan.maxStaff != null && staff > plan.maxStaff) fail(400, `${plan.name} allows ${plan.maxStaff} staff logins and you have ${staff}.`);
    const out = await createMandate(db, { gym: g, plan, cycle, amount, userName: req.user.name });
    await audit(db, req, 'subscription.autopay_requested', `${plan.name} ${cycle}: ${amount}${out.firstCharge ? `, first debit ${out.firstCharge}` : ''}`);
    res.status(201).json({ url: out.url, subscriptionId: out.subscriptionId, amount, planName: plan.name, cycle, firstCharge: out.firstCharge });
  });

  api.post('/gym/subscription/autopay/cancel', owner, async (req, res) => {
    await cancelMandate(db, req.gym.id);
    await audit(db, req, 'subscription.autopay_cancelled', null);
    res.json({ ok: true });
  });

  // Payment gateway credentials: write-only. Secrets are encrypted and never sent back.
  api.put('/gym/gateway', owner, requireFeature('online_payments'), async (req, res) => {
    const b = req.body ?? {};
    const keyId = str(b.keyId, 60);
    if (!keyId) {
      await db.q('UPDATE gyms SET rzp_key_id = NULL, rzp_key_secret = NULL, rzp_webhook_secret = NULL WHERE id = $1', [req.gymId]);
    } else {
      await db.q('UPDATE gyms SET rzp_key_id = $1, rzp_key_secret = COALESCE($2, rzp_key_secret), rzp_webhook_secret = COALESCE($3, rzp_webhook_secret) WHERE id = $4',
        [keyId, encrypt(str(b.keySecret, 100)), encrypt(str(b.webhookSecret, 100)), req.gymId]);
    }
    await audit(db, req, 'gym.gateway_updated', keyId ? 'Razorpay keys saved' : 'Razorpay disconnected');
    res.json({ success: true });
  });

  api.get('/coupons/check', requirePerm('billing.write'), async (req, res) => {
    const c = await findCoupon(db, req.gymId, String(req.query.code ?? ''));
    res.json(c ? { code: c.code, kind: c.kind, value: c.value } : fail(404, 'That coupon code is not valid, has expired or is used up'));
  });

  api.get('/audit', owner, async (req, res) => res.json(await db.q('SELECT * FROM audit_logs WHERE gym_id = $1 ORDER BY id DESC LIMIT 200', [req.gymId])));

  // ---------- staff ----------
  const STAFF = "SELECT id, name, email, phone, role, active, totp_enabled AS mfa, branch_id, salary, shift, created_at FROM users WHERE gym_id = $1 AND role <> 'member'";
  // Branch, salary and shift — owner-only details of a staff login.
  const staffExtras = async (req, id, b) => {
    const branchId = num(b.branchId) || null;
    if (branchId && !(await db.one('SELECT id FROM branches WHERE id = $1 AND gym_id = $2', [branchId, req.gymId]))) fail(400, 'Unknown branch');
    await db.q('UPDATE users SET branch_id = $1, salary = $2, shift = $3 WHERE id = $4 AND gym_id = $5', [branchId, num(b.salary), str(b.shift, 80), id, req.gymId]);
  };
  api.get('/staff', requirePerm('members.read'), async (req, res) => {
    const rows = await db.q(`${STAFF} ORDER BY id`, [req.gymId]);
    res.json(req.user.role === 'owner' ? rows : rows.map(({ id, name, role }) => ({ id, name, role })));
  });
  api.post('/staff', owner, async (req, res) => {
    const b = req.body ?? {};
    const role = STAFF_ROLES.includes(b.role) && b.role !== 'owner' ? b.role : fail(400, 'Choose a role');
    const email = toEmail(b.email) ?? fail(400, 'Email is required');
    if (await db.one('SELECT id FROM users WHERE email = $1', [email])) fail(409, 'A login with this email already exists');
    const count = (await db.one("SELECT COUNT(*)::int AS n FROM users WHERE gym_id = $1 AND role <> 'member'", [req.gymId])).n;
    if (req.gym.maxStaff != null && count >= req.gym.maxStaff) fail(402, `Your plan allows ${req.gym.maxStaff} staff logins. Upgrade to add more.`);
    const { hash, salt } = hashPassword(toPassword(b.password));
    const row = await db.one('INSERT INTO users (name, email, phone, password_hash, salt, role, gym_id, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, name, email, role',
      [str(b.name, 80) ?? fail(400, 'Name is required'), email, str(b.phone, 30), hash, salt, role, req.gymId, now()]);
    await staffExtras(req, row.id, b);
    await audit(db, req, 'staff.added', `${row.name} as ${role}`);
    res.status(201).json(row);
  });
  api.put('/staff/:id', owner, async (req, res) => {
    const id = toId(req.params.id);
    const u = await db.one(`${STAFF} AND id = $2`, [req.gymId, id]) ?? fail(404, 'Staff member not found');
    if (u.role === 'owner') fail(400, "The owner's login can't be changed here");
    const b = req.body ?? {};
    const role = STAFF_ROLES.includes(b.role) && b.role !== 'owner' ? b.role : u.role;
    await db.q('UPDATE users SET name = $1, phone = $2, role = $3, active = $4 WHERE id = $5 AND gym_id = $6', [str(b.name, 80) ?? u.name, str(b.phone, 30), role, 'active' in b ? Boolean(b.active) : u.active, id, req.gymId]);
    if (b.password) {
      const { hash, salt } = hashPassword(toPassword(b.password));
      await db.q('UPDATE users SET password_hash = $1, salt = $2 WHERE id = $3 AND gym_id = $4', [hash, salt, id, req.gymId]);
    }
    if ('branchId' in b || 'salary' in b || 'shift' in b) await staffExtras(req, id, b);
    if (b.resetMfa === true) await db.q('UPDATE users SET totp_enabled = FALSE, totp_secret = NULL WHERE id = $1 AND gym_id = $2', [id, req.gymId]);
    await audit(db, req, 'staff.updated', `${u.name}: ${role}${b.active === false ? ', deactivated' : ''}${b.resetMfa === true ? ', two-step login reset' : ''}`);
    res.json({ success: true });
  });
  // A one-time link the owner hands to a staff member who forgot their password.
  api.post('/staff/:id/reset-link', owner, async (req, res) => {
    const u = await db.one(`${STAFF} AND id = $2`, [req.gymId, toId(req.params.id)]) ?? fail(404, 'Staff member not found');
    if (u.role === 'owner') fail(400, 'Use “Forgot password” on the sign-in page for your own account');
    const token = await createResetToken(db, u.id, 24, req.user.name);
    await audit(db, req, 'staff.reset_link', u.name);
    res.status(201).json({ token, name: u.name });
  });

  // Everything this gym has stored, in one file — for the owner's own records or to move elsewhere.
  api.get('/gym/export', owner, async (req, res) => {
    const tables = ['plans', 'members', 'memberships', 'invoices', 'invoice_items', 'payments', 'attendance', 'leads', 'lead_activities', 'weights', 'daily_logs', 'workouts', 'notifications'];
    const data = {};
    for (const table of tables) data[table] = await db.q(`SELECT * FROM ${table} WHERE gym_id = $1 ORDER BY id`, [req.gymId]);
    for (const m of data.members) { delete m.qrToken; delete m.avatar; }
    data.staff = await db.q(`${STAFF} ORDER BY id`, [req.gymId]);
    const { rzpKeySecret, rzpWebhookSecret, checkinToken, features, ...gym } = req.gym;
    await audit(db, req, 'gym.data_exported');
    res.json({ exportedAt: new Date().toISOString(), gym: { ...gym, logo: undefined }, ...data });
  });

  api.delete('/staff/:id', owner, async (req, res) => {
    const gone = await db.one("DELETE FROM users WHERE id = $1 AND gym_id = $2 AND role NOT IN ('owner', 'member') RETURNING name", [toId(req.params.id), req.gymId]);
    if (!gone) fail(404, 'Staff member not found');
    await db.q('UPDATE members SET trainer_id = NULL WHERE gym_id = $1 AND trainer_id = $2', [req.gymId, toId(req.params.id)]);
    await audit(db, req, 'staff.removed', gone.name);
    res.json({ success: true });
  });

  // ---------- membership plans ----------
  const planInput = (b) => {
    const value = num(b?.durationValue);
    const unit = ['day', 'week', 'month', 'year'].includes(b?.durationUnit) ? b.durationUnit : 'month';
    if (!Number.isInteger(value) || value < 1 || value > 3650) fail(400, 'Enter a duration of at least 1');
    const price = num(b?.price);
    if (price == null || price < 0) fail(400, 'Price must be zero or more');
    return [str(b?.name, 60) ?? fail(400, 'Plan name is required'), str(b?.category, 40) ?? 'Membership', value, unit, money(price), money(Math.max(0, num(b?.admissionFee) ?? 0)),
      Math.min(100, Math.max(0, num(b?.taxPercent) ?? 0)), str(b?.description, 300), b?.active !== false];
  };
  api.get('/plans', async (req, res) => {
    const rows = await db.q('SELECT * FROM plans WHERE gym_id = $1 ORDER BY active DESC, price, id', [req.gymId]);
    res.json(req.user.role === 'member' ? rows.filter((p) => p.active) : rows);
  });
  api.post('/plans', owner, async (req, res) => {
    res.status(201).json(await db.one('INSERT INTO plans (name, category, duration_value, duration_unit, price, admission_fee, tax_percent, description, active, gym_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *', [...planInput(req.body), req.gymId]));
  });
  // Editing a plan never touches existing memberships or invoices: they keep their own snapshot.
  api.put('/plans/:id', owner, async (req, res) => {
    const row = await db.one('UPDATE plans SET name = $1, category = $2, duration_value = $3, duration_unit = $4, price = $5, admission_fee = $6, tax_percent = $7, description = $8, active = $9 WHERE id = $10 AND gym_id = $11 RETURNING *',
      [...planInput(req.body), toId(req.params.id), req.gymId]);
    res.json(row ?? fail(404, 'Plan not found'));
  });
  api.delete('/plans/:id', owner, async (req, res) => {
    const id = toId(req.params.id);
    if (await db.one('SELECT 1 AS x FROM members WHERE plan_id = $1 AND gym_id = $2 LIMIT 1', [id, req.gymId])) fail(409, 'Members are on this plan. Hide it instead of deleting it.');
    await db.q('DELETE FROM plans WHERE id = $1 AND gym_id = $2', [id, req.gymId]);
    res.json({ success: true });
  });

  // ---------- members ----------
  const forViewer = (req, m) => {
    if (req.user.role !== 'member') return req.user.role === 'trainer' ? { ...m, balance: 0, nextDue: null } : m;
    const { notes, ...own } = m; // internal staff notes stay internal
    return own;
  };

  api.get('/members', async (req, res) => {
    if (req.user.role === 'member') return res.json(req.user.memberId ? [forViewer(req, await getMember(db, req, req.user.memberId))] : []);
    if (!can(req.user.role, 'members.read')) fail(403, 'Your role does not allow this.');
    const trainerId = req.user.role === 'trainer' ? req.user.id : null;
    const rows = await db.q(`${MEMBER_SELECT} WHERE m.gym_id = $1 AND ($2::int IS NULL OR m.trainer_id = $2) AND ($3::int IS NULL OR m.branch_id = $3) ORDER BY LOWER(m.name)`, [req.gymId, trainerId, req.user.branchId ?? null]);
    res.json(rows.map((m) => forViewer(req, decorate(m))));
  });

  api.get('/members/:id', async (req, res) => res.json(forViewer(req, await getMember(db, req, toId(req.params.id)))));

  async function memberInput(req, body, allowed, existingId = 0) {
    const out = {};
    for (const key of allowed) {
      if (!(key in body)) continue;
      const v = body[key];
      if (key === 'name') out.name = str(v, 120) ?? fail(400, 'Name is required');
      else if (key === 'email') {
        out.email = toEmail(v);
        if (out.email && (await db.one('SELECT id FROM members WHERE gym_id = $1 AND email = $2 AND id <> $3', [req.gymId, out.email, existingId]))) fail(409, 'Another member already uses this email');
      } else if (key === 'height' || key === 'goalWeight') out[key] = num(v);
      else if (key === 'branchId') {
        out.branchId = num(v) || null;
        if (out.branchId && !(await db.one('SELECT id FROM branches WHERE id = $1 AND gym_id = $2', [out.branchId, req.gymId]))) fail(400, 'Unknown branch');
        if (!out.branchId) delete out.branchId;
      } else if (key === 'trainerId') {
        out.trainerId = num(v);
        if (out.trainerId && !(await db.one("SELECT id FROM users WHERE id = $1 AND gym_id = $2 AND role <> 'member'", [out.trainerId, req.gymId]))) fail(400, 'Unknown trainer');
      } else if (['dob', 'startDate', 'endDate', 'joinedAt'].includes(key)) out[key] = dateOr(v, null);
      else if (key === 'hold') out.hold = ['frozen', 'suspended', 'cancelled'].includes(v) ? v : null;
      else if (key === 'autoRenew') out.autoRenew = Boolean(v);
      else if (key === 'whatsappOptIn') out.whatsappOptIn = v === true || v === 'true';
      else if (key === 'smsOptIn') out.smsOptIn = v === true || v === 'true';
      else if (key === 'avatar') out.avatar = toImage(v);
      else out[key] = str(v, key === 'notes' || key === 'healthNotes' ? 2000 : 300);
    }
    return out;
  }

  async function insertMember(tx, req, m) {
    const limit = req.gym.maxMembers;
    if (limit != null && (await tx.one("SELECT COUNT(*)::int AS n FROM members WHERE gym_id = $1 AND hold IS DISTINCT FROM 'cancelled'", [req.gymId])).n >= limit) {
      fail(402, `Your plan allows ${limit} members. Upgrade your subscription to add more.`);
    }
    const seq = (await tx.one('UPDATE gyms SET member_seq = member_seq + 1 WHERE id = $1 RETURNING member_seq AS n', [req.gymId])).n;
    const code = `${req.gym.memberPrefix}-${String(seq).padStart(4, '0')}`;
    if (!m.branchId) m.branchId = req.user.branchId ?? (await tx.one('SELECT MIN(id) AS id FROM branches WHERE gym_id = $1', [req.gymId])).id;
    const cols = Object.keys(m).filter((k) => k !== 'joinedAt');
    const row = await tx.one(
      `INSERT INTO members (gym_id, code, qr_token, joined_at${cols.map((c) => `, ${snake(c)}`).join('')}) VALUES ($1, $2, $3, $4${cols.map((_, i) => `, $${i + 5}`).join('')}) RETURNING id`,
      [req.gymId, code, randomToken(12), m.joinedAt ?? today(), ...cols.map((c) => m[c])],
    );
    return row.id;
  }

  api.post('/members', requirePerm('members.write'), async (req, res) => {
    const m = await memberInput(req, req.body ?? {}, MEMBER_FIELDS.filter((f) => f !== 'hold' && f !== 'autoRenew'));
    if (!m.name) fail(400, 'Name is required');
    if (m.whatsappOptIn) m.whatsappOptInAt = now();
    if (m.smsOptIn) m.smsOptInAt = now();
    if (m.phone && req.body?.allowDuplicate !== true) {
      const dup = await db.one('SELECT name, code FROM members WHERE gym_id = $1 AND phone = $2', [req.gymId, m.phone]);
      if (dup) fail(409, `${dup.name} (${dup.code}) already has this phone number.`);
    }
    const id = await db.tx(async (tx) => {
      const newId = await insertMember(tx, req, m);
      await notify(tx, req.gymId, newId, 'welcome', `Welcome to ${req.gym.name}`, 'Your member profile is ready. Check in from the home screen when you arrive.', `welcome:${newId}`, ['welcome_member', '{gym}', '{member}']);
      return newId;
    });
    await audit(db, req, 'member.created', m.name);
    if (m.whatsappOptIn) await audit(db, req, 'member.whatsapp_opt_in', `${m.name}: consent recorded by ${req.user.name}`);
    if (m.smsOptIn) await audit(db, req, 'member.sms_opt_in', `${m.name}: consent recorded by ${req.user.name}`);
    res.status(201).json(await getMember(db, req, id));
  });

  // Bulk import from a spreadsheet export (rows already parsed in the browser).
  api.post('/members/import', requirePerm('members.write'), requireFeature('bulk_import'), async (req, res) => {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, 1000) : fail(400, 'No rows to import');
    const result = { created: 0, skipped: [] };
    for (const [i, raw] of rows.entries()) {
      try {
        const m = await memberInput(req, raw ?? {}, ['name', 'email', 'phone', 'gender', 'dob', 'address', 'goal', 'joinedAt']);
        if (!m.name) fail(400, 'Name is missing');
        if (m.phone && (await db.one('SELECT id FROM members WHERE gym_id = $1 AND phone = $2', [req.gymId, m.phone]))) fail(409, 'Phone number already exists');
        await db.tx((tx) => insertMember(tx, req, m));
        result.created++;
      } catch (err) {
        result.skipped.push({ row: i + 2, name: raw?.name ?? '', reason: err.status ? err.message : 'Could not be read' });
        if (err.status === 402) break;
      }
    }
    await audit(db, req, 'member.imported', `${result.created} created, ${result.skipped.length} skipped`);
    res.json(result);
  });

  api.put('/members/:id', async (req, res) => {
    const id = toId(req.params.id);
    const before = await getMember(db, req, id);
    const staff = can(req.user.role, 'members.write');
    if (!staff && req.user.role !== 'member') fail(403, 'Your role does not allow this.');
    const m = await memberInput(req, req.body ?? {}, staff ? MEMBER_FIELDS : SELF_FIELDS, id);
    const consentChanged = 'whatsappOptIn' in m && m.whatsappOptIn !== before.whatsappOptIn;
    if (consentChanged) m.whatsappOptInAt = m.whatsappOptIn ? now() : null;
    const smsChanged = 'smsOptIn' in m && m.smsOptIn !== before.smsOptIn;
    if (smsChanged) m.smsOptInAt = m.smsOptIn ? now() : null;
    const keys = Object.keys(m);
    await db.tx(async (tx) => {
      if (keys.length) await tx.q(`UPDATE members SET ${keys.map((k, i) => `${snake(k)} = $${i + 1}`).join(', ')} WHERE id = $${keys.length + 1} AND gym_id = $${keys.length + 2}`, [...keys.map((k) => m[k]), id, req.gymId]);
      // Keep the member's login in step with their profile.
      if ('email' in m && m.email !== before.email) {
        if (!m.email) await tx.q('DELETE FROM users WHERE member_id = $1', [id]);
        else if (await tx.one('SELECT id FROM users WHERE email = $1 AND member_id IS DISTINCT FROM $2', [m.email, id])) fail(409, 'That email already belongs to another login');
        else await tx.q('UPDATE users SET email = $1 WHERE member_id = $2', [m.email, id]);
      }
      if (m.name) await tx.q('UPDATE users SET name = $1 WHERE member_id = $2', [m.name, id]);
    });
    if (consentChanged) await audit(db, req, m.whatsappOptIn ? 'member.whatsapp_opt_in' : 'member.whatsapp_opt_out', `${before.name}: ${staff ? `recorded by ${req.user.name}` : 'changed by the member'}`);
    if (smsChanged) await audit(db, req, m.smsOptIn ? 'member.sms_opt_in' : 'member.sms_opt_out', `${before.name}: ${staff ? `recorded by ${req.user.name}` : 'changed by the member'}`);
    if ('hold' in m && m.hold !== before.hold) await audit(db, req, 'member.status_changed', `${before.name}: ${m.hold ?? 'hold removed'}`);
    res.json(forViewer(req, await getMember(db, req, id)));
  });

  api.delete('/members/:id', requirePerm('members.delete'), async (req, res) => {
    const gone = await db.one('DELETE FROM members WHERE id = $1 AND gym_id = $2 RETURNING name', [toId(req.params.id), req.gymId]);
    if (!gone) fail(404, 'Member not found');
    await audit(db, req, 'member.deleted', gone.name);
    res.json({ success: true });
  });

  // Staff can set (or reset) a member's app password.
  api.put('/members/:id/password', requirePerm('members.write'), async (req, res) => {
    const member = await getMember(db, req, toId(req.params.id));
    if (!member.email) fail(400, 'Add an email to this member first — it is their login');
    const { hash, salt } = hashPassword(toPassword(req.body?.password));
    const existing = await db.one('SELECT id FROM users WHERE member_id = $1', [member.id]);
    if (existing) await db.q('UPDATE users SET password_hash = $1, salt = $2 WHERE id = $3', [hash, salt, existing.id]);
    else if (await db.one('SELECT id FROM users WHERE email = $1', [member.email])) fail(409, 'That email already belongs to another login');
    else await db.q("INSERT INTO users (name, email, password_hash, salt, role, gym_id, member_id, created_at) VALUES ($1, $2, $3, $4, 'member', $5, $6, $7)", [member.name, member.email, hash, salt, req.gymId, member.id, now()]);
    await audit(db, req, 'member.password_set', member.name);
    res.json({ success: true });
  });

  // ---------- memberships, invoices, payments ----------
  // Assign or renew a plan. Creates the membership record and its invoice; optionally takes a payment now.
  api.post('/members/:id/memberships', requirePerm('billing.write'), async (req, res) => {
    const member = await getMember(db, req, toId(req.params.id));
    const b = req.body ?? {};
    const plan = await db.one('SELECT * FROM plans WHERE id = $1 AND gym_id = $2', [toId(b.planId), req.gymId]) ?? fail(400, 'Choose a plan');
    const gross = plan.price + (b.includeAdmission ? plan.admissionFee : 0);
    // A coupon is a discount the owner has already authorised, so it bypasses the per-role limit.
    const coupon = str(b.coupon, 30) && req.features.includes('marketing') ? (await findCoupon(db, req.gymId, b.coupon)) ?? fail(400, 'That coupon code is not valid, has expired or is used up') : null;
    const discount = coupon ? money(coupon.kind === 'percent' ? (gross * Math.min(coupon.value, 100)) / 100 : Math.min(coupon.value, gross)) : money(Math.max(0, num(b.discount) ?? 0));
    if (discount > gross) fail(400, 'The discount is larger than the plan price');
    // Discount authority: owners any amount, managers up to the gym's limit, receptionists none.
    if (discount > 0 && !coupon && req.user.role !== 'owner') {
      const limit = req.user.role === 'manager' ? req.gym.maxStaffDiscount : 0;
      if (gross === 0 || (discount / gross) * 100 > limit + 0.001) fail(403, limit ? `You can approve discounts up to ${limit}%. Ask the owner for more.` : 'Only a manager or the owner can give a discount.');
    }
    let paid = money(Math.max(0, num(b.amountPaid) ?? 0));
    const out = await db.tx(async (tx) => {
      const made = await createMembership(tx, { gymId: req.gymId, member, plan, startDate: dateOr(b.startDate, undefined), discount, includeAdmission: Boolean(b.includeAdmission), dueDate: dateOr(b.dueDate, undefined), note: coupon ? `Coupon ${coupon.code}` : str(b.note, 300), instalments: num(b.instalments) ?? 1 });
      if (coupon && !(await tx.one('UPDATE coupons SET used = used + 1 WHERE id = $1 AND (max_uses IS NULL OR used < max_uses) RETURNING id', [coupon.id]))) fail(409, 'That coupon has just been used up');
      if (paid > money(made.invoices.reduce((s, i) => s + i.total, 0)) + 0.005) fail(400, 'The amount received is more than the invoice total');
      // Money received now is applied to the instalments in order.
      for (const inv of made.invoices) {
        const part = Math.min(paid, inv.total);
        if (part <= 0.005) break;
        await recordPayment(tx, { gymId: req.gymId, invoiceId: inv.id, amount: part, method: str(b.method, 40), reference: str(b.reference, 80), createdBy: req.user.name });
        paid = money(paid - part);
      }
      return made;
    });
    await audit(db, req, 'membership.assigned', `${member.name}: ${plan.name}, invoice ${out.invoice.number}${out.invoices.length > 1 ? ` in ${out.invoices.length} instalments` : ''}${discount ? `, discount ${discount}` : ''}`);
    res.status(201).json({ member: await getMember(db, req, member.id), invoiceId: out.invoice.id, invoiceIds: out.invoices.map((i) => i.id) });
  });

  const INVOICE_ROWS = 'SELECT i.*, m.code AS member_code FROM invoices i LEFT JOIN members m ON m.id = i.member_id';
  api.get('/invoices', async (req, res) => {
    const memberId = req.user.role === 'member' ? req.user.memberId : req.query.memberId ? toId(req.query.memberId) : null;
    if (req.user.role !== 'member' && !can(req.user.role, 'billing.read')) fail(403, 'Your role does not allow this.');
    const open = req.query.open === '1';
    res.json(await db.q(
      `${INVOICE_ROWS} WHERE i.gym_id = $1 AND ($2::int IS NULL OR i.member_id = $2) AND i.issue_date BETWEEN $3 AND $4 AND ($5::boolean IS FALSE OR i.status IN ('unpaid', 'partial'))
       ORDER BY i.id DESC LIMIT 500`,
      [req.gymId, memberId, dateOr(req.query.from, '0000-01-01'), dateOr(req.query.to, '9999-12-31'), open],
    ));
  });

  const getInvoice = async (req, id) => {
    const inv = await db.one(`${INVOICE_ROWS} WHERE i.id = $1 AND i.gym_id = $2`, [id, req.gymId]) ?? fail(404, 'Invoice not found');
    if (req.user.role === 'member' ? inv.memberId !== req.user.memberId : !can(req.user.role, 'billing.read')) fail(403, 'You cannot open this invoice');
    return inv;
  };

  api.get('/invoices/:id', async (req, res) => {
    const inv = await getInvoice(req, toId(req.params.id));
    const g = req.gym;
    res.json({
      ...inv,
      items: await db.q('SELECT description, amount FROM invoice_items WHERE invoice_id = $1 AND gym_id = $2 ORDER BY id', [inv.id, req.gymId]),
      payments: await db.q('SELECT id, receipt_no, kind, amount, method, date, reference, note, refund_of FROM payments WHERE invoice_id = $1 AND gym_id = $2 ORDER BY id', [inv.id, req.gymId]),
      member: inv.memberId ? await db.one('SELECT name, code, phone, email, address FROM members WHERE id = $1 AND gym_id = $2', [inv.memberId, req.gymId]) : null,
      gym: { name: g.name, businessName: g.businessName, address: g.address, city: g.city, phone: g.phone, email: g.email, gstin: g.gstin, logo: g.logo, currency: g.currency, terms: g.terms },
    });
  });

  api.post('/invoices/:id/payments', requirePerm('billing.write'), async (req, res) => {
    const b = req.body ?? {};
    const out = await db.tx((tx) => recordPayment(tx, { gymId: req.gymId, invoiceId: toId(req.params.id), amount: num(b.amount), method: str(b.method, 40), date: dateOr(b.date, undefined), reference: str(b.reference, 80), note: str(b.note, 300), createdBy: req.user.name }));
    await audit(db, req, 'payment.recorded', `${out.payment.receiptNo}: ${out.payment.amount} from ${out.payment.memberName}`);
    res.status(201).json(out.payment);
  });

  api.post('/invoices/:id/void', requirePerm('billing.refund'), async (req, res) => {
    const inv = await getInvoice(req, toId(req.params.id));
    if (inv.amountPaid > 0.005) fail(400, 'Refund the payments on this invoice before cancelling it');
    await db.q("UPDATE invoices SET status = 'void' WHERE id = $1 AND gym_id = $2", [inv.id, req.gymId]);
    await audit(db, req, 'invoice.voided', `${inv.number} (${inv.memberName})`);
    res.json({ success: true });
  });

  // Online payment: creates a Razorpay payment link on the gym's own Razorpay account.
  // The invoice is only marked paid later, by the signed webhook — never by the browser.
  api.post('/invoices/:id/pay-link', requireFeature('online_payments'), async (req, res) => {
    const inv = await getInvoice(req, toId(req.params.id));
    const secret = decrypt(req.gym.rzpKeySecret);
    if (!req.gym.rzpKeyId || !secret) fail(400, 'Online payments are not set up for this gym yet.');
    const balance = money(inv.total - inv.amountPaid);
    if (inv.status === 'void' || balance <= 0) fail(400, 'Nothing is due on this invoice');
    const member = inv.memberId ? await db.one('SELECT name, email, phone FROM members WHERE id = $1 AND gym_id = $2', [inv.memberId, req.gymId]) : null;
    const r = await fetch('https://api.razorpay.com/v1/payment_links', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Basic ${Buffer.from(`${req.gym.rzpKeyId}:${secret}`).toString('base64')}` },
      body: JSON.stringify({
        amount: Math.round(balance * 100), currency: 'INR', description: `${req.gym.name} — invoice ${inv.number}`, reference_id: `${req.gymId}-${inv.id}-${Date.now()}`,
        customer: { name: member?.name ?? inv.memberName, ...(member?.email ? { email: member.email } : {}), ...(member?.phone ? { contact: member.phone.replace(/[^\d+]/g, '') } : {}) },
        notify: { sms: false, email: false }, notes: { gym_id: String(req.gymId), invoice_id: String(inv.id) },
      }),
    }).catch(() => null);
    const data = r && (await r.json().catch(() => null));
    if (!r?.ok || !data?.short_url) fail(502, `The payment gateway did not create a link${data?.error?.description ? `: ${data.error.description}` : '.'}`);
    await db.q('UPDATE invoices SET pay_link_id = $1, pay_link_url = $2 WHERE id = $3 AND gym_id = $4', [data.id, data.short_url, inv.id, req.gymId]);
    res.json({ url: data.short_url });
  });

  api.get('/payments', async (req, res) => {
    const memberId = req.user.role === 'member' ? req.user.memberId : req.query.memberId ? toId(req.query.memberId) : null;
    if (req.user.role !== 'member' && !can(req.user.role, 'billing.read')) fail(403, 'Your role does not allow this.');
    res.json(await db.q(
      `SELECT p.*, i.number AS invoice_number FROM payments p JOIN invoices i ON i.id = p.invoice_id
       WHERE p.gym_id = $1 AND ($2::int IS NULL OR p.member_id = $2) AND p.date BETWEEN $3 AND $4 ORDER BY p.date DESC, p.id DESC LIMIT 2000`,
      [req.gymId, memberId, dateOr(req.query.from, '0000-01-01'), dateOr(req.query.to, '9999-12-31')],
    ));
  });

  api.post('/payments/:id/refund', requirePerm('billing.refund'), async (req, res) => {
    const refund = await db.tx((tx) => refundPayment(tx, { gymId: req.gymId, paymentId: toId(req.params.id), amount: num(req.body?.amount) ?? undefined, reason: str(req.body?.reason, 300), createdBy: req.user.name }));
    await audit(db, req, 'payment.refunded', `${refund.receiptNo}: ${refund.amount} to ${refund.memberName}`);
    res.status(201).json(refund);
  });

  // Collections summary for the dashboard. Collected = payments − refunds; outstanding = unpaid invoice balances.
  api.get('/finance/summary', requirePerm('dashboard.finance'), async (req, res) => {
    const t = today();
    const sum = async (from, to) => (await db.one("SELECT COALESCE(SUM(CASE WHEN kind = 'refund' THEN -amount ELSE amount END), 0)::float8 AS s FROM payments WHERE gym_id = $1 AND date BETWEEN $2 AND $3", [req.gymId, from, to])).s;
    const month = `${t.slice(0, 7)}-01`;
    const out = await db.one("SELECT COALESCE(SUM(total - amount_paid), 0)::float8 AS s, COUNT(*)::int AS n, COALESCE(SUM(CASE WHEN due_date < $2 THEN total - amount_paid ELSE 0 END), 0)::float8 AS overdue FROM invoices WHERE gym_id = $1 AND status IN ('unpaid', 'partial')", [req.gymId, t]);
    res.json({ today: money(await sum(t, t)), month: money(await sum(month, t)), last30: money(await sum(addDays(t, -29), t)), outstanding: money(out.s), openInvoices: out.n, overdue: money(out.overdue) });
  });
}
