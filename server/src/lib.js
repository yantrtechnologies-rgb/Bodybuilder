import { today, now, isDate, addDays, addMonths, diffDays, periodEnd } from './dates.js';
import { can } from './auth.js';

// ---------- errors & input ----------
export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const fail = (status, message) => { throw new HttpError(status, message); };

export const str = (v, max = 300) => (v == null ? null : String(v).trim().slice(0, max) || null);
export const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
export const money = (v) => Math.round((Number(v) || 0) * 100) / 100;
export const toId = (v) => { const n = Number(v); if (!Number.isInteger(n) || n <= 0) fail(400, 'Invalid id'); return n; };
export const dateOr = (v, fallback) => (v == null || v === '' ? fallback : isDate(v) ? v : fail(400, 'Dates must be in YYYY-MM-DD format'));
export const toEmail = (v) => {
  const e = str(v, 200)?.toLowerCase() ?? null;
  if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) fail(400, 'Enter a valid email address');
  return e;
};
export const toPassword = (v) => {
  const p = typeof v === 'string' ? v : '';
  if (p.length < 8) fail(400, 'Password must be at least 8 characters');
  if (p.length > 200) fail(400, 'Password is too long');
  return p;
};
export const toColor = (v, fallback) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : fallback);
export const toImage = (v, limit = 400_000) => {
  if (!v) return null;
  const s = String(v);
  if (!s.startsWith('data:image/') || s.length > limit) fail(400, 'That picture is too large');
  return s;
};
export const slugify = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

// ---------- middleware helpers ----------
export const requirePerm = (perm) => (req, res, next) => (can(req.user.role, perm) ? next() : next(new HttpError(403, 'Your role does not allow this.')));
export const requireRole = (...roles) => (req, res, next) => (roles.includes(req.user.role) ? next() : next(new HttpError(403, 'Your role does not allow this.')));
export const requireFeature = (feature) => (req, res, next) => (req.features.includes(feature) ? next() : next(new HttpError(402, 'This feature is not included in your current subscription plan.')));

export async function audit(db, req, action, detail) {
  await db.q('INSERT INTO audit_logs (gym_id, user_id, user_name, action, detail, at) VALUES ($1, $2, $3, $4, $5, $6)',
    [req.gymId ?? null, req.user?.id ?? null, req.user?.name ?? 'system', action, detail ?? null, now()]);
}

/**
 * Every notification appears in the member app. `wa` names the approved WhatsApp template it also maps to
 * and that template's parameters ('{member}', '{gym}', '{code}', { money }, { date } are filled in at send time).
 */
export async function notify(db, gymId, memberId, kind, title, body, dedupeKey, wa = null) {
  await db.q(
    `INSERT INTO notifications (gym_id, member_id, kind, title, body, dedupe_key, created_at, wa_template, wa_params)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (gym_id, dedupe_key) DO NOTHING`,
    [gymId, memberId, kind, title, body, dedupeKey, now(), wa?.[0] ?? null, wa ? JSON.stringify(wa.slice(1)) : null],
  );
}

// ---------- members ----------
export const MEMBER_SELECT = `
  SELECT m.*, p.name AS plan_name, p.category AS plan_category, t.name AS trainer_name, b.name AS branch_name,
    (SELECT MAX(date) FROM attendance a WHERE a.member_id = m.id) AS last_visit,
    (SELECT COUNT(*)::int FROM attendance a WHERE a.member_id = m.id) AS visits,
    EXISTS (SELECT 1 FROM users u WHERE u.member_id = m.id) AS has_account,
    COALESCE((SELECT SUM(i.total - i.amount_paid) FROM invoices i WHERE i.member_id = m.id AND i.status IN ('unpaid', 'partial')), 0)::float8 AS balance,
    (SELECT MIN(i.due_date) FROM invoices i WHERE i.member_id = m.id AND i.status IN ('unpaid', 'partial')) AS next_due
  FROM members m LEFT JOIN plans p ON p.id = m.plan_id LEFT JOIN users t ON t.id = m.trainer_id LEFT JOIN branches b ON b.id = m.branch_id`;

/** One definition of membership status, used by lists, check-in rules and reminders alike. */
export function decorate(m) {
  const t = today();
  let status;
  if (m.hold) status = m.hold;
  else if (!m.endDate) status = 'prospect';
  else if (m.endDate < t) status = 'expired';
  else if (m.balance > 0.005 && m.nextDue && m.nextDue < t) status = 'overdue';
  else if (diffDays(m.endDate, t) <= 7) status = 'expiring';
  else if (m.planCategory === 'Trial') status = 'trial';
  else status = 'active';
  const { qrToken, healthNotes, notes, ...rest } = m;
  return { ...rest, qrToken, healthNotes, notes, status, daysLeft: m.endDate ? diffDays(m.endDate, t) : null, balance: money(m.balance) };
}

export async function getMember(db, req, id) {
  const m = await db.one(`${MEMBER_SELECT} WHERE m.gym_id = $1 AND m.id = $2`, [req.gymId, id]);
  if (!m) fail(404, 'Member not found');
  if (req.user.role === 'member' && req.user.memberId !== m.id) fail(403, 'You can only access your own records');
  if (req.user.role === 'trainer' && m.trainerId !== req.user.id) fail(403, 'This member is not assigned to you');
  if (req.user.role !== 'member' && req.user.branchId && m.branchId !== req.user.branchId) fail(403, 'This member belongs to another branch');
  return decorate(m);
}

/** Who a request may see: members → themselves; trainers → their assigned members; other staff → everyone in the gym. */
export function scope(req, requestedMemberId) {
  if (req.user.role === 'member') return { memberId: req.user.memberId ?? fail(403, 'No member profile is linked to this account'), trainerId: null };
  return { memberId: requestedMemberId == null || requestedMemberId === '' ? null : toId(requestedMemberId), trainerId: req.user.role === 'trainer' ? req.user.id : null };
}

/** The access rules, in one place — used at the front desk, for self check-in and by door controllers. */
export function accessProblem(gym, m) {
  if (m.status === 'frozen') return 'This membership is frozen.';
  if (m.status === 'suspended') return 'This membership is suspended.';
  if (m.status === 'cancelled') return 'This membership was cancelled.';
  if (m.status === 'prospect') return 'No membership has been started yet.';
  if (m.status === 'expired') return `The membership expired on ${m.endDate}.`;
  if (m.status === 'overdue' && gym.blockOverdueCheckin) return `A payment of ${m.balance} is overdue.`;
  return null;
}

/** Audiences for announcements and campaigns. */
export const SEGMENTS = {
  all: (m) => m.status !== 'cancelled',
  current: (m) => ['active', 'expiring', 'trial', 'overdue'].includes(m.status),
  expiring: (m) => m.status === 'expiring',
  expired: (m) => m.status === 'expired',
  overdue: (m) => m.status === 'overdue',
  prospects: (m) => m.status === 'prospect',
  inactive: (m) => ['active', 'expiring', 'trial', 'overdue'].includes(m.status) && (!m.lastVisit || diffDays(today(), m.lastVisit) >= 14),
  birthday: (m) => m.status !== 'cancelled' && m.dob?.slice(5, 7) === today().slice(5, 7),
};

export async function findCoupon(db, gymId, code) {
  return db.one('SELECT * FROM coupons WHERE gym_id = $1 AND UPPER(code) = UPPER($2) AND active AND (valid_to IS NULL OR valid_to >= $3) AND (max_uses IS NULL OR used < max_uses)', [gymId, String(code).trim(), today()]);
}

// ---------- billing ----------
const SEQ = { member: 'member_seq', invoice: 'invoice_seq', receipt: 'receipt_seq' };
export async function nextSeq(db, gymId, which) {
  const col = SEQ[which];
  return (await db.one(`UPDATE gyms SET ${col} = ${col} + 1 WHERE id = $1 RETURNING ${col} AS n`, [gymId])).n;
}
const pad5 = (n) => String(n).padStart(5, '0');

/** Assigns a plan: membership record (price snapshot) + invoice + member dates, all in the caller's transaction. */
export async function createMembership(tx, { gymId, member, plan, startDate, discount = 0, includeAdmission = false, dueDate, note, instalments = 1 }) {
  const t = today();
  const continuing = member.endDate && member.endDate >= t;
  const start = startDate ?? (continuing ? addDays(member.endDate, 1) : t);
  const end = periodEnd(start, plan.durationValue, plan.durationUnit);
  const membership = await tx.one(
    'INSERT INTO memberships (gym_id, member_id, plan_id, plan_name, price, start_date, end_date, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *',
    [gymId, member.id, plan.id, plan.name, plan.price, start, end, now()],
  );

  const items = [[`${plan.name} (${start} to ${end})`, money(plan.price)]];
  if (includeAdmission && plan.admissionFee > 0) items.push(['Admission fee', money(plan.admissionFee)]);
  const subtotal = money(items.reduce((s, i) => s + i[1], 0));
  const disc = money(Math.min(Math.max(discount, 0), subtotal));
  const tax = money(((subtotal - disc) * plan.taxPercent) / 100);
  const total = money(subtotal - disc + tax);
  // Payment schedule: one invoice, or the total split into equal monthly instalments —
  // each instalment is its own invoice with its own due date, so reminders, overdue
  // status and payments work per instalment. The last one absorbs rounding.
  const parts = total > 0 ? Math.min(Math.max(Math.round(instalments) || 1, 1), 12) : 1;
  const firstDue = dueDate ?? (start > t ? start : t);
  const share = (amount, i, used) => (i === parts - 1 ? money(amount - used) : money(amount / parts));
  const invoices = [];
  const used = { subtotal: 0, disc: 0, tax: 0 };
  for (let i = 0; i < parts; i++) {
    const part = { subtotal: share(subtotal, i, used.subtotal), disc: share(disc, i, used.disc), tax: share(tax, i, used.tax) };
    used.subtotal += part.subtotal; used.disc += part.disc; used.tax += part.tax;
    const partTotal = money(part.subtotal - part.disc + part.tax);
    const number = `INV-${pad5(await nextSeq(tx, gymId, 'invoice'))}`;
    const inv = await tx.one(
      `INSERT INTO invoices (gym_id, number, member_id, member_name, membership_id, issue_date, due_date, subtotal, discount, tax, total, status, note, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING *`,
      [gymId, number, member.id, member.name, membership.id, t, addMonths(firstDue, i), part.subtotal, part.disc, part.tax, partTotal, partTotal === 0 ? 'paid' : 'unpaid', note ?? null, now()],
    );
    if (parts === 1) {
      for (const [description, amount] of items) await tx.q('INSERT INTO invoice_items (gym_id, invoice_id, description, amount) VALUES ($1, $2, $3, $4)', [gymId, inv.id, description, amount]);
    } else {
      await tx.q('INSERT INTO invoice_items (gym_id, invoice_id, description, amount) VALUES ($1, $2, $3, $4)', [gymId, inv.id, `${items.map((x) => x[0]).join(' + ')} — instalment ${i + 1} of ${parts}`, part.subtotal]);
    }
    invoices.push(inv);
  }
  const invoice = invoices[0];
  const number = parts === 1 ? invoice.number : `${invoice.number} (1 of ${parts})`;
  // Extending a running membership keeps the original start date.
  await tx.q('UPDATE members SET plan_id = $1, start_date = $2, end_date = $3 WHERE id = $4 AND gym_id = $5',
    [plan.id, continuing && member.startDate && start > member.startDate ? member.startDate : start, end, member.id, gymId]);
  if (total > 0) await notify(tx, gymId, member.id, 'invoice', `Invoice ${number}`, `${plan.name} — amount due ${invoice.total}. Due on ${invoice.dueDate}.`, `inv:${invoice.id}:created`,
    ['payment_reminder', '{member}', { money: invoice.total }, plan.name, { date: invoice.dueDate }]);
  return { membership, invoice, invoices };
}

// ---------- automatic renewal ----------
/**
 * For members who opted in, creates the next membership term and its invoice a few days
 * before the current one ends. It does not collect money: the invoice goes through the
 * normal reminders, and is paid online or at the desk. Runs at most once per term.
 */
export async function runAutoRenewals(db) {
  const t = today();
  const due = await db.q(
    `SELECT m.id, m.gym_id, m.name, m.start_date, m.end_date, m.plan_id FROM members m JOIN gyms g ON g.id = m.gym_id JOIN plans p ON p.id = m.plan_id
     WHERE m.auto_renew AND m.hold IS NULL AND g.status = 'active' AND p.active AND p.category <> 'Trial'
       AND m.end_date >= $1::text AND m.end_date <= to_char((($1::text)::date + g.renew_days_before), 'YYYY-MM-DD')
       AND NOT EXISTS (SELECT 1 FROM memberships x WHERE x.member_id = m.id AND x.start_date > m.end_date)`,
    [t],
  );
  let created = 0;
  for (const m of due) {
    await db.tx(async (tx) => {
      const plan = await tx.one('SELECT * FROM plans WHERE id = $1 AND gym_id = $2', [m.planId, m.gymId]);
      const start = addDays(m.endDate, 1);
      const { invoice } = await createMembership(tx, { gymId: m.gymId, member: m, plan, startDate: start, dueDate: start, note: 'Automatic renewal' });
      await tx.q('INSERT INTO audit_logs (gym_id, user_name, action, detail, at) VALUES ($1, $2, $3, $4, $5)', [m.gymId, 'system', 'membership.auto_renewed', `${m.name}: ${plan.name}, invoice ${invoice.number}`, now()]);
    });
    created++;
  }
  return created;
}

/** A one-line invoice for anything that is not a membership term (personal training packages, etc.). */
export async function simpleInvoice(tx, { gymId, member, description, amount, kind = 'other', dueDate }) {
  const t = today();
  const number = `INV-${pad5(await nextSeq(tx, gymId, 'invoice'))}`;
  const total = money(amount);
  const invoice = await tx.one(
    `INSERT INTO invoices (gym_id, number, member_id, member_name, issue_date, due_date, subtotal, total, status, kind, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8, $9, $10) RETURNING *`,
    [gymId, number, member.id, member.name, t, dueDate ?? t, total, total === 0 ? 'paid' : 'unpaid', kind, now()],
  );
  await tx.q('INSERT INTO invoice_items (gym_id, invoice_id, description, amount) VALUES ($1, $2, $3, $4)', [gymId, invoice.id, description, total]);
  if (total > 0) await notify(tx, gymId, member.id, 'invoice', `Invoice ${number}`, `${description} — amount due ${total}.`, `inv:${invoice.id}:created`,
    ['payment_reminder', '{member}', { money: total }, description, { date: invoice.dueDate }]);
  return invoice;
}

const invoiceStatus = (total, paid) => (paid <= 0.005 ? (total <= 0.005 ? 'paid' : 'unpaid') : paid >= total - 0.005 ? 'paid' : 'partial');

/**
 * Records money against an invoice. Safe to call twice for the same gateway payment:
 * the second call finds the first row and changes nothing.
 */
export async function recordPayment(tx, { gymId, invoiceId, amount, method, date, reference, note, gatewayPaymentId, createdBy, capToBalance = false }) {
  if (gatewayPaymentId) {
    const existing = await tx.one('SELECT * FROM payments WHERE gateway_payment_id = $1', [gatewayPaymentId]);
    if (existing) return { payment: existing, duplicate: true };
  }
  const inv = await tx.one('SELECT * FROM invoices WHERE id = $1 AND gym_id = $2 FOR UPDATE', [invoiceId, gymId]);
  if (!inv) fail(404, 'Invoice not found');
  if (inv.status === 'void') fail(400, 'This invoice was cancelled');
  const balance = money(inv.total - inv.amountPaid);
  let amt = money(amount);
  if (!(amt > 0)) fail(400, 'Enter an amount greater than zero');
  if (amt > balance + 0.005) {
    if (!capToBalance) fail(400, `Only ${balance} is outstanding on this invoice`);
    amt = balance;
  }
  if (!(amt > 0)) fail(400, 'This invoice is already paid');
  const receiptNo = `RCP-${pad5(await nextSeq(tx, gymId, 'receipt'))}`;
  const payment = await tx.one(
    `INSERT INTO payments (gym_id, invoice_id, member_id, member_name, receipt_no, kind, amount, method, date, reference, note, gateway_payment_id, created_by, created_at)
     VALUES ($1, $2, $3, $4, $5, 'payment', $6, $7, $8, $9, $10, $11, $12, $13) RETURNING *`,
    [gymId, inv.id, inv.memberId, inv.memberName, receiptNo, amt, method ?? 'Cash', date ?? today(), reference ?? null, note ?? null, gatewayPaymentId ?? null, createdBy ?? null, now()],
  );
  const paid = money(inv.amountPaid + amt);
  await tx.q('UPDATE invoices SET amount_paid = $1, status = $2 WHERE id = $3', [paid, invoiceStatus(inv.total, paid), inv.id]);
  if (inv.memberId) await notify(tx, gymId, inv.memberId, 'payment', 'Payment received', `We received ${amt} for invoice ${inv.number}. Receipt ${receiptNo}.`, `pay:${payment.id}`,
    ['payment_received', '{member}', { money: amt }, '{gym}', receiptNo]);
  return { payment, duplicate: false };
}

export async function refundPayment(tx, { gymId, paymentId, amount, reason, createdBy }) {
  const pay = await tx.one("SELECT * FROM payments WHERE id = $1 AND gym_id = $2 AND kind = 'payment' FOR UPDATE", [paymentId, gymId]);
  if (!pay) fail(404, 'Payment not found');
  const done = (await tx.one('SELECT COALESCE(SUM(amount), 0)::float8 AS s FROM payments WHERE refund_of = $1', [pay.id])).s;
  const refundable = money(pay.amount - done);
  const amt = money(amount ?? refundable);
  if (!(amt > 0)) fail(400, 'Enter an amount greater than zero');
  if (amt > refundable + 0.005) fail(400, `Only ${refundable} of this payment can still be refunded`);
  const inv = await tx.one('SELECT * FROM invoices WHERE id = $1 FOR UPDATE', [pay.invoiceId]);
  const receiptNo = `RFD-${pad5(await nextSeq(tx, gymId, 'receipt'))}`;
  const refund = await tx.one(
    `INSERT INTO payments (gym_id, invoice_id, member_id, member_name, receipt_no, kind, amount, method, date, note, refund_of, created_by, created_at)
     VALUES ($1, $2, $3, $4, $5, 'refund', $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
    [gymId, pay.invoiceId, pay.memberId, pay.memberName, receiptNo, amt, pay.method, today(), reason ?? null, pay.id, createdBy ?? null, now()],
  );
  const paid = money(inv.amountPaid - amt);
  await tx.q('UPDATE invoices SET amount_paid = $1, status = $2 WHERE id = $3', [paid, invoiceStatus(inv.total, paid), inv.id]);
  return refund;
}

// ---------- reminder engine ----------
/**
 * Creates due-date and expiry reminders. Each has a dedupe key, so running this
 * every hour (or by hand) never produces a second copy of the same reminder.
 * Reminders are delivered in the member app, and copied to email and WhatsApp when those are configured.
 */
export async function runReminders(db, onlyGymId = null) {
  const t = today();
  const gyms = await db.q("SELECT id, name, reminder_offsets FROM gyms WHERE status = 'active' AND ($1::int IS NULL OR id = $1)", [onlyGymId]);
  let created = 0;
  for (const gym of gyms) {
    const before = (await db.one('SELECT COUNT(*)::int AS n FROM notifications WHERE gym_id = $1', [gym.id])).n;
    const offsets = Array.isArray(gym.reminderOffsets) ? gym.reminderOffsets : [];
    const open = await db.q("SELECT * FROM invoices WHERE gym_id = $1 AND status IN ('unpaid', 'partial') AND member_id IS NOT NULL", [gym.id]);
    for (const inv of open) {
      const offset = diffDays(t, inv.dueDate);
      if (!offsets.includes(offset)) continue;
      const due = money(inv.total - inv.amountPaid);
      const when = offset < 0 ? `is due in ${-offset} day${offset === -1 ? '' : 's'}` : offset === 0 ? 'is due today' : `was due ${offset} day${offset === 1 ? '' : 's'} ago`;
      await notify(db, gym.id, inv.memberId, 'payment_reminder', offset > 0 ? 'Payment overdue' : 'Payment reminder', `${due} for invoice ${inv.number} ${when}.`, `inv:${inv.id}:due:${offset}`,
        [offset > 0 ? 'payment_overdue' : 'payment_reminder', '{member}', { money: due }, `invoice ${inv.number}`, { date: inv.dueDate }]);
    }
    const ending = await db.q('SELECT id, end_date FROM members WHERE gym_id = $1 AND hold IS NULL AND end_date BETWEEN $2 AND $3', [gym.id, t, addDays(t, 7)]);
    for (const m of ending) {
      const left = diffDays(m.endDate, t);
      if (![7, 3, 1, 0].includes(left)) continue;
      await notify(db, gym.id, m.id, 'expiry_reminder', 'Membership ending', left === 0 ? `Your ${gym.name} membership ends today. Renew to keep your access.` : `Your ${gym.name} membership ends in ${left} day${left === 1 ? '' : 's'}.`, `mem:${m.id}:exp:${m.endDate}:${left}`,
        ['membership_expiring', '{member}', '{gym}', { date: m.endDate }]);
    }
    created += (await db.one('SELECT COUNT(*)::int AS n FROM notifications WHERE gym_id = $1', [gym.id])).n - before;
  }
  return created;
}

// ---------- SaaS subscription ----------
export async function platformSettings(db) {
  const rows = await db.q('SELECT key, value FROM platform_settings');
  const s = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    platformName: s.platformName || 'Bodybuilder',
    trialDays: Number(s.trialDays ?? 14),
    graceDays: Number(s.graceDays ?? 7),
    referralRewardDays: Number(s.referralRewardDays ?? 30),
    requireApproval: s.requireApproval === 'true',
  };
}

/** trial | active | grace (expired, still usable) | locked (read-only until renewed) */
export function subscriptionState(gym, graceDays) {
  const t = today();
  if (!gym.subscriptionEnds || gym.subscriptionEnds >= t) return gym.subscriptionStatus === 'trial' ? 'trial' : 'active';
  return diffDays(t, gym.subscriptionEnds) <= graceDays ? 'grace' : 'locked';
}

export const extendFrom = (currentEnd, cycle) => addMonths(currentEnd && currentEnd >= today() ? currentEnd : today(), cycle === 'yearly' ? 12 : 1);
export { addDays };
