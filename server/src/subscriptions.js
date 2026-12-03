// Subscription payments: what a gym pays the platform for its plan. Kept entirely separate from
// the gyms' own member collections. A payment is applied either by the platform admin recording it,
// or by the signed webhook of the platform's own Razorpay account — never by the browser.
import crypto from 'node:crypto';
import { today, now, addDays } from './dates.js';
import { HttpError, extendFrom } from './lib.js';
import { safeEqual } from './auth.js';

let gateway = null; // tests inject one with setSubscriptionGateway()
export const setSubscriptionGateway = (fn) => { gateway = fn; };

const env = (k) => (process.env[k] || '').trim();
/** Offered only when a payment could also be confirmed: keys to create the link and the webhook secret to trust the receipt. */
export const subscriptionPayConfigured = () => Boolean((gateway || (env('PLATFORM_RZP_KEY_ID') && env('PLATFORM_RZP_KEY_SECRET'))) && env('PLATFORM_RZP_WEBHOOK_SECRET'));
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
