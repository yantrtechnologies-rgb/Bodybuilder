// Subscription payments: what a gym pays the platform for its plan. Kept entirely separate from
// the gyms' own member collections. A payment is applied either by the platform admin recording it,
// or by the signed webhook of the platform's own Razorpay account — never by the browser.
import crypto from 'node:crypto';
import { today, now, addDays } from './dates.js';
import { HttpError, extendFrom } from './lib.js';
import { safeEqual } from './auth.js';

let gateway = null; // tests inject one with setSubscriptionGateway()
export const setSubscriptionGateway = (fn) => { gateway = fn; };
let autopayApi = null; // tests inject one with setAutopayApi(): (method, path, body) => response body
export const setAutopayApi = (fn) => { autopayApi = fn; };

const env = (k) => (process.env[k] || '').trim();
/** Offered only when a payment could also be confirmed: keys to create the link and the webhook secret to trust the receipt. */
export const subscriptionPayConfigured = () => Boolean((gateway || autopayApi || (env('PLATFORM_RZP_KEY_ID') && env('PLATFORM_RZP_KEY_SECRET'))) && env('PLATFORM_RZP_WEBHOOK_SECRET'));
export const subscriptionGatewayStatus = () => ({
  configured: subscriptionPayConfigured(), keysSet: Boolean(env('PLATFORM_RZP_KEY_ID') && env('PLATFORM_RZP_KEY_SECRET')),
  webhookSecretSet: Boolean(env('PLATFORM_RZP_WEBHOOK_SECRET')), testMode: env('PLATFORM_RZP_KEY_ID').startsWith('rzp_test_'),
});

/** Creates a Razorpay payment link on the platform's account. Returns { id, url }. */
export async function createSubscriptionLink({ amount, description, reference, customer, notes, callbackUrl }) {
  if (gateway) return gateway({ amount, description, reference, customer, notes, callbackUrl });
  const r = await fetch('https://api.razorpay.com/v1/payment_links', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Basic ${Buffer.from(`${env('PLATFORM_RZP_KEY_ID')}:${env('PLATFORM_RZP_KEY_SECRET')}`).toString('base64')}` },
    body: JSON.stringify({
      amount: Math.round(amount * 100), currency: 'INR', description, reference_id: reference, customer,
      notify: { sms: false, email: false }, notes, ...(callbackUrl ? { callback_url: callbackUrl, callback_method: 'get' } : {}),
    }),
  }).catch(() => null);
  const data = r && (await r.json().catch(() => null));
  if (!r?.ok || !data?.short_url) throw new HttpError(502, `The payment gateway did not create a link${data?.error?.description ? `: ${data.error.description}` : '.'}`);
  return { id: data.id, url: data.short_url };
}

export function validPlatformSignature(rawBody, header) {
  const secret = env('PLATFORM_RZP_WEBHOOK_SECRET');
  if (!secret) return false;
  return safeEqual(String(header ?? ''), crypto.createHmac('sha256', secret).update(rawBody ?? '').digest('hex'));
}

/**
 * Applies one paid subscription term inside a transaction: moves the gym to the plan paid for (if different),
 * extends the subscription, writes the subscription invoice and settles a pending referral reward.
 */
export async function applySubscriptionPayment(tx, { gymId, planId = null, cycle, amount = null, method, note = null }) {
  const g = await tx.one('SELECT * FROM gyms WHERE id = $1 FOR UPDATE', [gymId]);
  const plan = g && (await tx.one('SELECT * FROM saas_plans WHERE id = $1', [planId ?? g.saasPlanId]));
  if (!g || !plan) throw new HttpError(404, 'Gym not found, or it has no plan');
  const start = g.subscriptionEnds && g.subscriptionEnds >= today() ? g.subscriptionEnds : today();
  const end = extendFrom(g.subscriptionEnds, cycle);
  const paid = amount ?? (cycle === 'yearly' ? plan.priceYearly : plan.priceMonthly);
  await tx.q('INSERT INTO saas_invoices (gym_id, plan_name, cycle, amount, period_start, period_end, method, note, paid_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)',
    [gymId, plan.name, cycle, paid, start, end, method, note, now()]);
  await tx.q("UPDATE gyms SET subscription_status = 'active', subscription_ends = $1, billing_cycle = $2, saas_plan_id = $3 WHERE id = $4", [end, cycle, plan.id, gymId]);
  // First paid subscription of a referred gym rewards the gym that referred it.
  const reward = await tx.one("UPDATE referral_rewards SET status = 'rewarded', rewarded_at = $1 WHERE referred_gym_id = $2 AND status = 'pending' RETURNING *", [now(), gymId]);
  if (reward) {
    const ref = await tx.one('SELECT subscription_ends FROM gyms WHERE id = $1', [reward.referrerGymId]);
    const base = ref.subscriptionEnds && ref.subscriptionEnds >= today() ? ref.subscriptionEnds : today();
    await tx.q('UPDATE gyms SET subscription_ends = $1 WHERE id = $2', [addDays(base, reward.rewardDays), reward.referrerGymId]);
  }
  return { name: g.name, planName: plan.name, end, amount: paid };
}

/**
 * Handles the platform Razorpay webhook body (signature already checked). A link is settled once:
 * repeats are harmless, and a payment smaller than the price is recorded in the audit log but not applied.
 */
export async function handleSubscriptionWebhook(db, body) {
  if (String(body?.event ?? '').startsWith('subscription.')) return handleMandateWebhook(db, body);
  if (body?.event !== 'payment_link.paid') return { ignored: true };
  const link = body.payload?.payment_link?.entity;
  const pay = body.payload?.payment?.entity;
  if (!link?.id || !pay?.id) return { ignored: true };
  return db.tx(async (tx) => {
    const row = await tx.one('SELECT * FROM saas_pay_links WHERE link_id = $1 FOR UPDATE', [String(link.id)]);
    if (!row) return { ignored: true };
    if (row.status === 'paid') return { received: true, duplicate: true };
    const paid = Number(pay.amount) / 100;
    if (!(paid >= row.amount - 0.005)) {
      await tx.q('INSERT INTO audit_logs (gym_id, user_name, action, detail, at) VALUES ($1, $2, $3, $4, $5)', [row.gymId, 'Razorpay', 'subscription.webhook_unapplied', `${pay.id}: paid ${paid}, expected ${row.amount}`, now()]);
      return { received: true, unapplied: true };
    }
    const out = await applySubscriptionPayment(tx, { gymId: row.gymId, planId: row.planId, cycle: row.cycle, amount: row.amount, method: `Online (${pay.method ?? 'gateway'})`, note: String(pay.id) });
    await tx.q("UPDATE saas_pay_links SET status = 'paid', gateway_payment_id = $1, paid_at = $2 WHERE id = $3", [String(pay.id), now(), row.id]);
    await tx.q('INSERT INTO audit_logs (gym_id, user_name, action, detail, at) VALUES ($1, $2, $3, $4, $5)', [row.gymId, 'Razorpay', 'subscription.paid_online', `${out.planName} ${row.cycle}: ${out.amount}, valid to ${out.end}`, now()]);
    return { received: true, duplicate: false };
  });
}

// ================= Autopay (a mandate the gym owner approves once; Razorpay then debits every period) =================

/** One call to the Razorpay API with the platform's keys. */
async function rzp(method, path, body) {
  if (autopayApi) return autopayApi(method, path, body);
  const r = await fetch(`https://api.razorpay.com/v1${path}`, {
    method, headers: { 'Content-Type': 'application/json', Authorization: `Basic ${Buffer.from(`${env('PLATFORM_RZP_KEY_ID')}:${env('PLATFORM_RZP_KEY_SECRET')}`).toString('base64')}` },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }).catch(() => null);
  const data = r && (await r.json().catch(() => null));
  if (!r?.ok || !data?.id) throw new HttpError(502, `The payment gateway refused the request${data?.error?.description ? `: ${data.error.description}` : '.'}`);
  return data;
}

const OPEN_MANDATE = "status IN ('created', 'active', 'pending', 'halted', 'paused')";
const TERMS = { monthly: 120, yearly: 10 }; // how many debits one mandate covers: ten years either way

/** The gym's current mandate, if any: the newest one that is not cancelled or finished. */
/** The key id is public: the browser needs it to open Razorpay's approval window. The secret never leaves the server. */
export const subscriptionPublicKey = () => env('PLATFORM_RZP_KEY_ID') || null;

export const currentMandate = (db, gymId) => db.one(`SELECT m.id, m.subscription_id, m.cycle, m.amount, m.status, m.first_charge, m.url, m.created_at, sp.name AS plan_name FROM saas_mandates m JOIN saas_plans sp ON sp.id = m.plan_id WHERE m.gym_id = $1 AND ${OPEN_MANDATE} ORDER BY m.id DESC LIMIT 1`, [gymId]);

/**
 * Creates a mandate for the gym owner to approve. Nothing changes for the gym here: the plan is extended only
 * when the signed webhook reports a debit. A gym that is paid up (or on trial) is first debited on its end date.
 */
export async function createMandate(db, { gym, plan, cycle, amount, userName }) {
  const active = await db.one("SELECT id FROM saas_mandates WHERE gym_id = $1 AND status IN ('active', 'pending', 'halted', 'paused')", [gym.id]);
  if (active) throw new HttpError(409, 'Autopay is already set up. Cancel it first to set it up again.');
  // An earlier request that was never approved is withdrawn, so two mandates cannot both be approved.
  for (const old of await db.q("SELECT id, subscription_id FROM saas_mandates WHERE gym_id = $1 AND status = 'created'", [gym.id])) {
    await rzp('POST', `/subscriptions/${old.subscriptionId}/cancel`, { cancel_at_cycle_end: 0 }).catch(() => null);
    await db.q("UPDATE saas_mandates SET status = 'cancelled', updated_at = $1 WHERE id = $2", [now(), old.id]);
  }
  const keyId = env('PLATFORM_RZP_KEY_ID') || 'test';
  let gp = await db.one('SELECT gateway_plan_id FROM saas_gateway_plans WHERE plan_id = $1 AND cycle = $2 AND amount = $3 AND key_id = $4', [plan.id, cycle, amount, keyId]);
  if (!gp) {
    const made = await rzp('POST', '/plans', { period: cycle === 'yearly' ? 'yearly' : 'monthly', interval: 1, item: { name: `Bodybuilder ${plan.name} - ${cycle}`, amount: Math.round(amount * 100), currency: 'INR' }, notes: { saas_plan: String(plan.id) } });
    gp = await db.one('INSERT INTO saas_gateway_plans (plan_id, cycle, amount, key_id, gateway_plan_id, created_at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (plan_id, cycle, amount, key_id) DO UPDATE SET gateway_plan_id = saas_gateway_plans.gateway_plan_id RETURNING gateway_plan_id', [plan.id, cycle, amount, keyId, made.id, now()]);
  }
  const firstCharge = gym.subscriptionEnds && gym.subscriptionEnds > today() ? gym.subscriptionEnds : null;
  const sub = await rzp('POST', '/subscriptions', {
    plan_id: gp.gatewayPlanId, total_count: TERMS[cycle] ?? TERMS.monthly, quantity: 1, customer_notify: 1,
    ...(firstCharge ? { start_at: Math.floor(Date.parse(`${firstCharge}T04:30:00Z`) / 1000) } : {}), // 10:00 in India on the end date
    notes: { gym_id: String(gym.id), gym: gym.name, plan: plan.name, cycle },
  });
  if (!sub.short_url) throw new HttpError(502, 'The payment gateway did not return an approval page.');
  await db.q('INSERT INTO saas_mandates (gym_id, plan_id, cycle, amount, subscription_id, url, first_charge, created_by, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)',
    [gym.id, plan.id, cycle, amount, sub.id, sub.short_url, firstCharge, userName, now()]);
  return { url: sub.short_url, subscriptionId: sub.id, firstCharge };
}

/** Cancels the gym's mandate at Razorpay, so no further debit happens. The time already paid for stays. */
export async function cancelMandate(db, gymId) {
  const rows = await db.q(`SELECT id, subscription_id FROM saas_mandates WHERE gym_id = $1 AND ${OPEN_MANDATE}`, [gymId]);
  if (!rows.length) throw new HttpError(404, 'Autopay is not set up.');
  for (const m of rows) {
    await rzp('POST', `/subscriptions/${m.subscriptionId}/cancel`, { cancel_at_cycle_end: 0 });
    await db.q("UPDATE saas_mandates SET status = 'cancelled', updated_at = $1 WHERE id = $2", [now(), m.id]);
  }
}

const MANDATE_STATUS = { created: 'created', authenticated: 'active', active: 'active', pending: 'pending', halted: 'halted', paused: 'paused', cancelled: 'cancelled', completed: 'completed', expired: 'cancelled' };

/** subscription.* events of the platform webhook: keeps the mandate's status, and applies each debit exactly once. */
async function handleMandateWebhook(db, body) {
  const sub = body.payload?.subscription?.entity;
  if (!sub?.id) return { ignored: true };
  return db.tx(async (tx) => {
    const row = await tx.one('SELECT * FROM saas_mandates WHERE subscription_id = $1 FOR UPDATE', [String(sub.id)]);
    if (!row) return { ignored: true }; // a subscription of another product on the same Razorpay account
    const log = (action, detail) => tx.q('INSERT INTO audit_logs (gym_id, user_name, action, detail, at) VALUES ($1, $2, $3, $4, $5)', [row.gymId, 'Razorpay', action, detail, now()]);
    const status = MANDATE_STATUS[sub.status];
    const closed = row.status === 'cancelled' || row.status === 'completed'; // a late event never reopens a closed mandate
    if (status && status !== row.status && !closed) {
      await tx.q('UPDATE saas_mandates SET status = $1, updated_at = $2 WHERE id = $3', [status, now(), row.id]);
      await log('subscription.autopay_status', `${row.status} -> ${status}`);
    }
    if (body.event !== 'subscription.charged') return { received: true };
    const pay = body.payload?.payment?.entity;
    if (!pay?.id) return { ignored: true };
    if (await tx.one('SELECT 1 AS x FROM saas_mandate_charges WHERE payment_id = $1', [String(pay.id)])) return { received: true, duplicate: true };
    const paid = Number(pay.amount) / 100;
    if (!(paid >= row.amount - 0.005)) {
      await log('subscription.webhook_unapplied', `${pay.id}: paid ${paid}, expected ${row.amount}`);
      return { received: true, unapplied: true };
    }
    const out = await applySubscriptionPayment(tx, { gymId: row.gymId, planId: row.planId, cycle: row.cycle, amount: row.amount, method: `Autopay (${pay.method ?? 'gateway'})`, note: String(pay.id) });
    await tx.q('INSERT INTO saas_mandate_charges (payment_id, mandate_id, amount, at) VALUES ($1, $2, $3, $4)', [String(pay.id), row.id, row.amount, now()]);
    await log('subscription.paid_autopay', `${out.planName} ${row.cycle}: ${out.amount}, valid to ${out.end}`);
    return { received: true, duplicate: false };
  });
}
