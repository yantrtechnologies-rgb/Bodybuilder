import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword, verifyPassword, signToken, readToken, randomToken, encrypt, decrypt, safeEqual, permsFor } from './auth.js';
import { newSecret, verifyCode, otpauthUrl } from './totp.js';
import { emailConfigured, sendEmail } from './mail.js';
import { whatsappConfigured, whatsappSender, sendTemplate, toWaNumber, validSignature, handleWebhook, TEMPLATES } from './whatsapp.js';
import { smsConfigured, smsSender, smsTemplates, smsReady, sendSms, renderSms, SMS_TEMPLATES } from './sms.js';
import { subscriptionGatewayStatus, validPlatformSignature, handleSubscriptionWebhook, applySubscriptionPayment } from './subscriptions.js';
import { today, now, addDays } from './dates.js';
import {
  HttpError, fail, str, num, money, toId, dateOr, toEmail, toPassword, toColor, toImage, slugify,
  requireRole, audit, platformSettings, subscriptionState, extendFrom, recordPayment, MEMBER_SELECT, decorate, accessProblem,
} from './lib.js';
import { nowTime } from './dates.js';
import gymRoutes from './routes-gym.js';
import opsRoutes from './routes-ops.js';
import moreRoutes from './routes-more.js';

const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, gymId: u.gymId, memberId: u.memberId, mfa: Boolean(u.totpEnabled) });
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** Creates a single-use password reset token. Only its hash is stored. */
export async function createResetToken(db, userId, hours, createdBy) {
  const token = randomToken(32);
  await db.q('INSERT INTO password_resets (user_id, token_hash, expires_at, created_by, created_at) VALUES ($1, $2, $3, $4, $5)',
    [userId, sha256(token), new Date(Date.now() + hours * 36e5).toISOString(), createdBy, now()]);
  return token;
}
const branding = (g) => g && ({ id: g.id, name: g.name, slug: g.slug, logo: g.logo, primaryColor: g.primaryColor, currency: g.currency, tagline: g.tagline });
const publicUserExtra = (u) => ({ branchId: u.branchId ?? null });

export function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  // Keep the raw body: payment webhooks are verified against the exact bytes that were signed.
  app.use(express.json({ limit: '1mb', verify: (req, res, buf) => { req.rawBody = buf; } }));
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' });
    next();
  });

  // Optional CORS for the packaged mobile app or a separately hosted frontend.
  const origins = (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (origin && origins.includes(origin)) {
      res.set({ 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE' });
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  const api = express.Router();
  app.use('/api', api);

  // Rate limiter backed by the database, so it holds across several app instances.
  const throttle = async (key, max = 10, windowMs = 15 * 60_000) => {
    const t = Date.now();
    if ((await db.one('SELECT COUNT(*)::int AS n FROM rate_limits WHERE key = $1 AND at > $2', [key, t - windowMs])).n >= max) fail(429, 'Too many attempts. Please try again in a few minutes.');
    await db.q('INSERT INTO rate_limits (key, at) VALUES ($1, $2)', [key, t]);
  };

  const loadSession = async (user) => {
    const gym = user.gymId ? await db.one('SELECT g.*, sp.features, sp.name AS saas_plan_name FROM gyms g LEFT JOIN saas_plans sp ON sp.id = g.saas_plan_id WHERE g.id = $1', [user.gymId]) : null;
    return { user: { ...publicUser(user), ...publicUserExtra(user) }, gym: branding(gym), perms: permsFor(user.role), features: gym?.features ?? [] };
  };

  // ================= public =================
  // Load balancers call this; it only answers ok when the database is reachable too.
  api.get('/health', async (req, res) => { await db.one('SELECT 1 AS ok'); res.json({ status: 'ok', time: now() }); });

  api.get('/meta', async (req, res) => {
    const s = await platformSettings(db);
    res.json({ platformName: s.platformName, trialDays: s.trialDays, saasPlans: await db.q('SELECT * FROM saas_plans WHERE active ORDER BY sort, id') });
  });

  api.post('/auth/login', async (req, res) => {
    const email = toEmail(req.body?.email) ?? fail(400, 'Email is required');
    const key = `${req.ip}|${email}`;
    await throttle(key);
    const user = await db.one('SELECT * FROM users WHERE email = $1', [email]);
    if (!user || !user.active || !verifyPassword(String(req.body?.password ?? ''), user.salt, user.passwordHash)) fail(401, 'Incorrect email or password');
    // Second step for accounts that turned on two-step login.
    if (user.totpEnabled) {
      if (!req.body?.code) return res.status(401).json({ error: 'Enter the 6-digit code from your authenticator app.', mfaRequired: true });
      if (!verifyCode(decrypt(user.totpSecret), req.body.code)) return res.status(401).json({ error: 'That code is not correct. Try the current code.', mfaRequired: true });
    }
    await db.q('DELETE FROM rate_limits WHERE key = $1', [key]);
    res.json({ token: signToken(user), ...(await loadSession(user)) });
  });

  // Forgotten password. The answer is the same whether or not the email exists.
  api.post('/auth/forgot', async (req, res) => {
    const email = toEmail(req.body?.email) ?? fail(400, 'Email is required');
    await throttle(`${req.ip}|forgot`, 5, 60 * 60_000);
    const user = await db.one('SELECT u.*, g.name AS gym_name FROM users u LEFT JOIN gyms g ON g.id = u.gym_id WHERE u.email = $1 AND u.active', [email]);
    if (user) {
      const token = await createResetToken(db, user.id, 1, 'self-service');
      const link = `${String(req.headers.origin || `${req.protocol}://${req.get('host')}`)}/reset?token=${token}`;
      if (emailConfigured()) {
        await sendEmail({ to: email, subject: 'Reset your password', text: `Hello ${user.name},\n\nUse this link to choose a new password. It works once and expires in 1 hour:\n${link}\n\nIf you did not ask for this, you can ignore this email.`, fromName: user.gymName })
          .catch((err) => console.error('[mail] reset email failed:', err.message));
      } else if (process.env.NODE_ENV !== 'production') console.log(`[dev] Password reset link for ${email}: ${link}`);
    }
    res.json({ success: true, emailConfigured: emailConfigured() });
  });

  api.post('/auth/reset', async (req, res) => {
    await throttle(`${req.ip}|reset`, 10);
    const password = toPassword(req.body?.password);
    const row = await db.one('SELECT * FROM password_resets WHERE token_hash = $1', [sha256(String(req.body?.token ?? ''))]);
    if (!row || row.usedAt || row.expiresAt < now()) fail(400, 'This reset link is no longer valid. Ask for a new one.');
    const { hash, salt } = hashPassword(password);
    await db.tx(async (tx) => {
      await tx.q('UPDATE users SET password_hash = $1, salt = $2 WHERE id = $3', [hash, salt, row.userId]);
      await tx.q('UPDATE password_resets SET used_at = $1 WHERE user_id = $2 AND used_at IS NULL', [now(), row.userId]);
    });
    res.json({ success: true });
  });

  // Members activate their own login, but only for an email a gym has already put on a member record.
  api.post('/auth/activate', async (req, res) => {
    const email = toEmail(req.body?.email) ?? fail(400, 'Email is required');
    const password = toPassword(req.body?.password);
    await throttle(`${req.ip}|activate`);
    if (await db.one('SELECT id FROM users WHERE email = $1', [email])) fail(409, 'This account is already active. Sign in instead.');
    const member = await db.one('SELECT id, name, gym_id FROM members WHERE email = $1 ORDER BY id LIMIT 1', [email]);
    if (!member) fail(403, 'This email is not on a membership yet. Ask your gym to add it to your profile.');
    const { hash, salt } = hashPassword(password);
    const user = await db.one("INSERT INTO users (name, email, password_hash, salt, role, gym_id, member_id, created_at) VALUES ($1, $2, $3, $4, 'member', $5, $6, $7) RETURNING *",
      [member.name, email, hash, salt, member.gymId, member.id, now()]);
    res.status(201).json({ token: signToken(user), ...(await loadSession(user)) });
  });

  // Self-service gym onboarding: creates an isolated tenant and its owner account.
  api.post('/public/register', async (req, res) => {
    await throttle(`${req.ip}|register`, 5, 60 * 60_000);
    const b = req.body ?? {};
    const name = str(b.gymName, 60) ?? fail(400, 'Gym name is required');
    const ownerName = str(b.ownerName, 80) ?? fail(400, 'Your name is required');
    const email = toEmail(b.email) ?? fail(400, 'Email is required');
    const password = toPassword(b.password);
    if (await db.one('SELECT id FROM users WHERE email = $1', [email])) fail(409, 'An account with this email already exists. Sign in instead.');
    const settings = await platformSettings(db);
    const referrer = str(b.referralCode, 20) ? await db.one('SELECT id FROM gyms WHERE referral_code = $1', [str(b.referralCode, 20).toUpperCase()]) : null;
    if (str(b.referralCode, 20) && !referrer) fail(400, 'That referral code is not valid');
    const trialPlan = await db.one("SELECT id FROM saas_plans WHERE active ORDER BY (code = 'professional') DESC, sort LIMIT 1");

    const result = await db.tx(async (tx) => {
      let slug = slugify(name) || 'gym';
      for (let n = 2; await tx.one('SELECT id FROM gyms WHERE slug = $1', [slug]); n++) slug = `${slugify(name) || 'gym'}-${n}`;
      const gym = await tx.one(
        `INSERT INTO gyms (name, slug, business_name, owner_name, email, phone, address, city, gstin, tagline, logo, primary_color, member_prefix, status, saas_plan_id,
           subscription_status, subscription_ends, referral_code, referred_by, checkin_token, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 'trial', $16, $17, $18, $19, $20) RETURNING *`,
        [name, slug, str(b.businessName, 120), ownerName, email, str(b.phone, 30), str(b.address, 300), str(b.city, 80), str(b.gstin, 20)?.toUpperCase(), str(b.tagline, 120),
          toImage(b.logo), toColor(b.primaryColor, '#e9b949'), (name.replace(/[^A-Za-z]/g, '').slice(0, 2) || 'M').toUpperCase(),
          settings.requireApproval ? 'pending' : 'active', trialPlan?.id ?? null, addDays(today(), settings.trialDays),
          crypto.randomBytes(4).toString('hex').toUpperCase(), referrer?.id ?? null, randomToken(12), now()],
      );
      await tx.q('INSERT INTO branches (gym_id, name, address, phone) VALUES ($1, $2, $3, $4)', [gym.id, 'Main branch', gym.address, gym.phone]);
      const { hash, salt } = hashPassword(password);
      const user = await tx.one("INSERT INTO users (name, email, phone, password_hash, salt, role, gym_id, created_at) VALUES ($1, $2, $3, $4, $5, 'owner', $6, $7) RETURNING *",
        [ownerName, email, str(b.phone, 30), hash, salt, gym.id, now()]);
      if (referrer) await tx.q('INSERT INTO referral_rewards (referrer_gym_id, referred_gym_id, reward_days, created_at) VALUES ($1, $2, $3, $4)', [referrer.id, gym.id, settings.referralRewardDays, now()]);
      await tx.q('INSERT INTO audit_logs (gym_id, user_id, user_name, action, detail, at) VALUES ($1, $2, $3, $4, $5, $6)', [gym.id, user.id, ownerName, 'gym.registered', referrer ? `Referred by gym #${referrer.id}` : null, now()]);
      return user;
    });
    res.status(201).json({ token: signToken(result), ...(await loadSession(result)) });
  });

  // Gym directory: only gyms whose owner chose to be listed appear here.
  api.get('/public/gyms', async (req, res) => {
    const q = `%${String(req.query.q ?? '').trim().toLowerCase().slice(0, 40)}%`;
    res.json(await db.q(
      `SELECT g.name, g.slug, g.city, g.tagline, g.logo, g.primary_color, g.currency,
         (SELECT MIN(p.price) FROM plans p WHERE p.gym_id = g.id AND p.active AND p.price > 0) AS from_price
       FROM gyms g WHERE g.listed AND g.status = 'active' AND (LOWER(g.name) LIKE $1 OR LOWER(COALESCE(g.city, '')) LIKE $1) ORDER BY g.name LIMIT 100`, [q]));
  });

  /**
   * For turnstiles, door controllers and card readers: send the scanned card with the gym's device key,
   * get back allow / deny. An allowed scan is recorded as that day's attendance.
   */
  api.post('/access/check', async (req, res) => {
    const key = String(req.headers['x-device-key'] ?? '');
    const gym = key && (await db.one("SELECT * FROM gyms WHERE device_key_hash = $1 AND status = 'active'", [crypto.createHash('sha256').update(key).digest('hex')]));
    if (!gym) fail(401, 'Unknown device key');
    const code = str(req.body?.code, 60) ?? fail(400, 'code is required');
    const row = await db.one(`${MEMBER_SELECT} WHERE m.gym_id = $1 AND (m.qr_token = $2 OR UPPER(m.code) = UPPER($2))`, [gym.id, code]);
    if (!row) return res.json({ allow: false, reason: 'Card not recognised' });
    const m = decorate(row);
    const problem = accessProblem(gym, m);
    if (problem) return res.json({ allow: false, name: m.name, reason: problem });
    await db.q("INSERT INTO attendance (gym_id, member_id, date, check_in, method, branch_id) VALUES ($1, $2, $3, $4, 'device', $5) ON CONFLICT (member_id, date) DO NOTHING", [gym.id, m.id, today(), nowTime(), m.branchId]);
    res.json({ allow: true, name: m.name, memberId: m.code });
  });

  // A gym's public page: branding, plans and an enquiry form. Nothing private is exposed here.
  api.get('/public/gyms/:slug', async (req, res) => {
    const g = await db.one("SELECT * FROM gyms WHERE slug = $1 AND status = 'active'", [String(req.params.slug)]);
    if (!g) fail(404, 'Gym not found');
    res.json({
      ...branding(g), about: g.about, hours: g.hours, address: g.address, city: g.city, phone: g.phone,
      plans: await db.q('SELECT id, name, category, duration_value, duration_unit, price, admission_fee, description FROM plans WHERE gym_id = $1 AND active ORDER BY price', [g.id]),
    });
  });

  api.post('/public/gyms/:slug/enquiry', async (req, res) => {
    await throttle(`${req.ip}|enquiry`, 5, 60 * 60_000);
    const g = await db.one("SELECT id FROM gyms WHERE slug = $1 AND status = 'active'", [String(req.params.slug)]);
    if (!g) fail(404, 'Gym not found');
    const name = str(req.body?.name, 80) ?? fail(400, 'Your name is required');
    const phone = str(req.body?.phone, 30) ?? fail(400, 'A phone number is required');
    const lead = await db.one("INSERT INTO leads (gym_id, name, phone, email, source, interest, stage, created_at, updated_at) VALUES ($1, $2, $3, $4, 'Website', $5, 'new', $6, $6) RETURNING id",
      [g.id, name, phone, toEmail(req.body?.email), str(req.body?.interest, 200), now()]);
    await db.q("INSERT INTO lead_activities (gym_id, lead_id, kind, note, by_name, at) VALUES ($1, $2, 'created', 'Enquiry from the public page', 'Website', $3)", [g.id, lead.id, now()]);
    // A friend's member ID on the form credits that member when this enquiry becomes a membership.
    const ref = str(req.body?.referredBy, 30) && (await db.one('SELECT id FROM members WHERE gym_id = $1 AND UPPER(code) = UPPER($2)', [g.id, str(req.body.referredBy, 30)]));
    if (ref) await db.q("UPDATE leads SET referred_by_member = $1, source = 'Referral' WHERE id = $2", [ref.id, lead.id]);
    res.status(201).json({ success: true });
  });

  api.get('/public/checkin/:token', async (req, res) => {
    const g = await db.one("SELECT * FROM gyms WHERE checkin_token = $1 AND status = 'active'", [String(req.params.token)]);
    if (!g) fail(404, 'This check-in code is not valid');
    res.json(branding(g));
  });

  /**
   * Webhook of the platform's own Razorpay account: gyms paying for their subscription.
   * Nothing is accepted without the signature made with PLATFORM_RZP_WEBHOOK_SECRET.
   */
  api.post('/webhooks/razorpay-platform', async (req, res) => {
    if (!validPlatformSignature(req.rawBody, req.headers['x-razorpay-signature'])) fail(401, 'Invalid signature');
    res.json(await handleSubscriptionWebhook(db, req.body));
  });

  /**
   * Razorpay webhook. A payment only counts when the signature over the raw body matches the
   * gym's webhook secret; the gateway payment id makes repeated deliveries harmless.
   */
  api.post('/webhooks/razorpay/:slug', async (req, res) => {
    const gym = await db.one('SELECT * FROM gyms WHERE slug = $1', [String(req.params.slug)]);
    const secret = decrypt(gym?.rzpWebhookSecret);
    if (!gym || !secret) fail(404, 'Not found');
    const expected = crypto.createHmac('sha256', secret).update(req.rawBody ?? '').digest('hex');
    if (!safeEqual(String(req.headers['x-razorpay-signature'] ?? ''), expected)) fail(401, 'Invalid signature');
    if (req.body?.event !== 'payment_link.paid') return res.json({ ignored: true });
    const link = req.body.payload?.payment_link?.entity;
    const pay = req.body.payload?.payment?.entity;
    const invoice = link?.id && (await db.one('SELECT id FROM invoices WHERE gym_id = $1 AND pay_link_id = $2', [gym.id, link.id]));
    if (!invoice || !pay?.id) return res.json({ ignored: true });
    const result = await db.tx((tx) => recordPayment(tx, {
      gymId: gym.id, invoiceId: invoice.id, amount: money(pay.amount / 100), method: `Online (${pay.method ?? 'gateway'})`,
      reference: pay.id, gatewayPaymentId: pay.id, createdBy: 'Razorpay', capToBalance: true,
    })).catch(async (err) => {
      await audit(db, { gymId: gym.id }, 'payment.webhook_unapplied', `${pay.id}: ${err.message}`);
      return { duplicate: false, unapplied: true };
    });
    res.json({ received: true, duplicate: result.duplicate });
  });

  /**
   * Meta's WhatsApp webhook: delivery receipts and STOP replies. The GET is Meta's one-time ownership check;
   * every POST must carry Meta's signature over the raw body.
   */
  api.get('/webhooks/whatsapp', (req, res) => {
    const expected = (process.env.WHATSAPP_VERIFY_TOKEN || '').trim();
    if (!expected || req.query['hub.mode'] !== 'subscribe' || !safeEqual(String(req.query['hub.verify_token'] ?? ''), expected)) fail(403, 'Verification failed');
    res.type('text/plain').send(String(req.query['hub.challenge'] ?? ''));
  });
  api.post('/webhooks/whatsapp', async (req, res) => {
    if (!validSignature(req.rawBody, req.headers['x-hub-signature-256'])) fail(401, 'Invalid signature');
    res.json({ received: true, ...(await handleWebhook(db, req.body)) });
  });

  // ================= everything below needs a session =================
  api.use(async (req, res, next) => {
    const header = req.headers.authorization || '';
    const payload = readToken(header.startsWith('Bearer ') ? header.slice(7) : '');
    const user = payload && (await db.one('SELECT * FROM users WHERE id = $1', [payload.uid]));
    if (!user || !user.active || user.passwordHash.slice(0, 12) !== payload.fp) return res.status(401).json({ error: 'Please sign in again.' });
    req.user = user;
    req.gymId = user.gymId; // the tenant boundary: every gym query below is filtered by this
    req.features = [];
    if (user.gymId) {
      const gym = await db.one('SELECT g.*, sp.features, sp.max_members, sp.max_staff, sp.name AS saas_plan_name FROM gyms g LEFT JOIN saas_plans sp ON sp.id = g.saas_plan_id WHERE g.id = $1', [user.gymId]);
      if (gym.status === 'suspended') return res.status(403).json({ error: 'This gym account is suspended. Please contact support.' });
      if (gym.status === 'pending' && req.path !== '/auth/me') return res.status(403).json({ error: 'This gym is awaiting approval.' });
      req.gym = gym;
      req.features = gym.features ?? [];
      req.subscription = subscriptionState(gym, (await platformSettings(db)).graceDays);
      // After the grace period the account becomes read-only; nothing is deleted.
      if (req.subscription === 'locked' && req.method !== 'GET' && !req.path.startsWith('/auth/') && !req.path.startsWith('/gym/subscription/')) { // a locked gym can still pay to renew, or set up and cancel autopay
        return res.status(402).json({ error: 'Your subscription has expired. The account is read-only until it is renewed.' });
      }
    }
    next();
  });

  api.get('/auth/me', async (req, res) => res.json(await loadSession(req.user)));

  api.put('/auth/password', async (req, res) => {
    if (!verifyPassword(String(req.body?.currentPassword ?? ''), req.user.salt, req.user.passwordHash)) fail(400, 'Current password is incorrect');
    const { hash, salt } = hashPassword(toPassword(req.body?.newPassword));
    await db.q('UPDATE users SET password_hash = $1, salt = $2 WHERE id = $3', [hash, salt, req.user.id]);
    res.json({ token: signToken({ ...req.user, passwordHash: hash }) });
  });

  // ---- two-step login (authenticator app) ----
  api.post('/auth/mfa/setup', async (req, res) => {
    if (req.user.totpEnabled) fail(400, 'Two-step login is already on');
    const secret = newSecret();
    await db.q('UPDATE users SET totp_secret = $1 WHERE id = $2', [encrypt(secret), req.user.id]);
    res.json({ secret, url: otpauthUrl(secret, req.user.email, (await platformSettings(db)).platformName) });
  });
  api.post('/auth/mfa/enable', async (req, res) => {
    if (!req.user.totpSecret || !verifyCode(decrypt(req.user.totpSecret), req.body?.code)) fail(400, 'That code is not correct. Check the time on your phone and try the current code.');
    await db.q('UPDATE users SET totp_enabled = TRUE WHERE id = $1', [req.user.id]);
    await audit(db, req, 'account.mfa_enabled');
    res.json({ success: true });
  });
  api.post('/auth/mfa/disable', async (req, res) => {
    if (!verifyPassword(String(req.body?.password ?? ''), req.user.salt, req.user.passwordHash)) fail(400, 'Password is incorrect');
    await db.q('UPDATE users SET totp_enabled = FALSE, totp_secret = NULL WHERE id = $1', [req.user.id]);
    await audit(db, req, 'account.mfa_disabled');
    res.json({ success: true });
  });

  // ================= platform (SaaS super administrator) =================
  // Only aggregates about gyms are exposed here — never a gym's members, invoices or files.
  const platform = express.Router();
  api.use('/platform', requireRole('super_admin'), platform);

  const GYM_ROWS = `
    SELECT g.id, g.name, g.slug, g.owner_name, g.email, g.phone, g.city, g.status, g.subscription_status, g.subscription_ends, g.billing_cycle, g.created_at,
      g.saas_plan_id, sp.name AS saas_plan_name, sp.price_monthly, sp.price_yearly, r.name AS referred_by_name,
      (SELECT COUNT(*)::int FROM members m WHERE m.gym_id = g.id) AS members,
      (SELECT COUNT(*)::int FROM users u WHERE u.gym_id = g.id AND u.role <> 'member') AS staff
    FROM gyms g LEFT JOIN saas_plans sp ON sp.id = g.saas_plan_id LEFT JOIN gyms r ON r.id = g.referred_by`;

  platform.get('/gyms', async (req, res) => {
    const { graceDays } = await platformSettings(db);
    res.json((await db.q(`${GYM_ROWS} ORDER BY g.id DESC`)).map((g) => ({ ...g, subscription: subscriptionState(g, graceDays) })));
  });

  platform.put('/gyms/:id', async (req, res) => {
    const id = toId(req.params.id);
    const g = await db.one('SELECT * FROM gyms WHERE id = $1', [id]) ?? fail(404, 'Gym not found');
    const b = req.body ?? {};
    const status = ['pending', 'active', 'suspended'].includes(b.status) ? b.status : g.status;
    const planId = b.saasPlanId == null ? g.saasPlanId : toId(b.saasPlanId);
    if (!(await db.one('SELECT id FROM saas_plans WHERE id = $1', [planId]))) fail(400, 'Unknown plan');
    await db.q('UPDATE gyms SET status = $1, saas_plan_id = $2, subscription_ends = $3 WHERE id = $4', [status, planId, dateOr(b.subscriptionEnds, g.subscriptionEnds), id]);
    await audit(db, req, 'platform.gym_updated', `${g.name}: status ${status}, plan #${planId}`);
    res.json({ success: true });
  });

  // Support: a one-time link for a gym owner who is locked out. Also clears their two-step login.
  platform.post('/gyms/:id/owner-reset', async (req, res) => {
    const owner = await db.one("SELECT u.id, u.name, g.name AS gym_name FROM users u JOIN gyms g ON g.id = u.gym_id WHERE u.gym_id = $1 AND u.role = 'owner' ORDER BY u.id LIMIT 1", [toId(req.params.id)]) ?? fail(404, 'Gym owner not found');
    await db.q('UPDATE users SET totp_enabled = FALSE, totp_secret = NULL WHERE id = $1', [owner.id]);
    const token = await createResetToken(db, owner.id, 24, req.user.name);
    await audit(db, req, 'platform.owner_reset_link', `${owner.gymName}: ${owner.name}`);
    res.status(201).json({ token, name: owner.name });
  });

  // Record a SaaS subscription payment (kept entirely separate from the gyms' own member collections).
  platform.post('/gyms/:id/payments', async (req, res) => {
    const id = toId(req.params.id);
    const cycle = req.body?.cycle === 'yearly' ? 'yearly' : 'monthly';
    const out = await db.tx((tx) => applySubscriptionPayment(tx, { gymId: id, cycle, amount: num(req.body?.amount) != null ? money(num(req.body.amount)) : null, method: str(req.body?.method, 40) ?? 'Bank transfer', note: str(req.body?.note, 200) }));
    await audit(db, req, 'platform.subscription_paid', `${out.name}: ${out.amount}, valid to ${out.end}`);
    res.status(201).json(out);
  });

  platform.get('/overview', async (req, res) => {
    const { graceDays } = await platformSettings(db);
    const gyms = (await db.q(GYM_ROWS)).map((g) => ({ ...g, subscription: subscriptionState(g, graceDays) }));
    const paying = gyms.filter((g) => g.status === 'active' && g.subscription === 'active');
    res.json({
      gyms: gyms.length,
      trial: gyms.filter((g) => g.subscription === 'trial').length,
      paying: paying.length,
      lapsed: gyms.filter((g) => ['grace', 'locked'].includes(g.subscription)).length,
      pending: gyms.filter((g) => g.status === 'pending').length,
      members: gyms.reduce((s, g) => s + g.members, 0),
      // Monthly recurring revenue = each paying gym's plan price, yearly plans divided by 12.
      mrr: money(paying.reduce((s, g) => s + (g.billingCycle === 'yearly' ? (g.priceYearly ?? 0) / 12 : g.priceMonthly ?? 0), 0)),
      collected: (await db.one('SELECT COALESCE(SUM(amount), 0)::float8 AS s FROM saas_invoices')).s,
      payments: await db.q('SELECT si.*, g.name AS gym_name FROM saas_invoices si JOIN gyms g ON g.id = si.gym_id ORDER BY si.id DESC LIMIT 20'),
      referrals: await db.q('SELECT rr.*, a.name AS referrer_name, b.name AS referred_name FROM referral_rewards rr JOIN gyms a ON a.id = rr.referrer_gym_id JOIN gyms b ON b.id = rr.referred_gym_id ORDER BY rr.id DESC LIMIT 50'),
    });
  });

  const saasPlanInput = (b) => [
    str(b?.name, 40) ?? fail(400, 'Plan name is required'), money(b?.priceMonthly), money(b?.priceYearly), num(b?.maxMembers), num(b?.maxStaff),
    JSON.stringify(Array.isArray(b?.features) ? b.features.map((f) => String(f).slice(0, 40)).slice(0, 30) : []), b?.active !== false,
  ];
  platform.get('/plans', async (req, res) => res.json(await db.q('SELECT * FROM saas_plans ORDER BY sort, id')));
  platform.post('/plans', async (req, res) => {
    const code = slugify(req.body?.name ?? '') || fail(400, 'Plan name is required');
    if (await db.one('SELECT id FROM saas_plans WHERE code = $1', [code])) fail(409, 'A plan with this name already exists');
    res.status(201).json(await db.one('INSERT INTO saas_plans (name, price_monthly, price_yearly, max_members, max_staff, features, active, code, sort) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 99) RETURNING *', [...saasPlanInput(req.body), code]));
  });
  platform.put('/plans/:id', async (req, res) => {
    const row = await db.one('UPDATE saas_plans SET name = $1, price_monthly = $2, price_yearly = $3, max_members = $4, max_staff = $5, features = $6, active = $7 WHERE id = $8 RETURNING *', [...saasPlanInput(req.body), toId(req.params.id)]);
    await audit(db, req, 'platform.plan_updated', row?.name);
    res.json(row ?? fail(404, 'Plan not found'));
  });

  platform.get('/settings', async (req, res) => res.json(await platformSettings(db)));
  platform.put('/settings', async (req, res) => {
    const b = req.body ?? {};
    const next = {
      platformName: str(b.platformName, 40) ?? 'Bodybuilder', trialDays: Math.min(90, Math.max(0, Math.round(num(b.trialDays) ?? 14))),
      graceDays: Math.min(60, Math.max(0, Math.round(num(b.graceDays) ?? 7))), referralRewardDays: Math.min(365, Math.max(0, Math.round(num(b.referralRewardDays) ?? 30))),
      requireApproval: Boolean(b.requireApproval),
    };
    for (const [k, v] of Object.entries(next)) await db.q('INSERT INTO platform_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [k, String(v)]);
    await audit(db, req, 'platform.settings_updated');
    res.json(next);
  });

  // Online subscription payments: whether the platform's own Razorpay account is connected, and recent links.
  platform.get('/subscription-gateway', async (req, res) => {
    const links = await db.q('SELECT l.id, l.cycle, l.amount, l.status, l.created_at, l.paid_at, g.name AS gym_name, sp.name AS plan_name FROM saas_pay_links l JOIN gyms g ON g.id = l.gym_id JOIN saas_plans sp ON sp.id = l.plan_id ORDER BY l.id DESC LIMIT 20');
    const mandates = await db.q("SELECT m.id, m.cycle, m.amount, m.status, m.first_charge, m.created_at, g.name AS gym_name, sp.name AS plan_name, (SELECT MAX(c.at) FROM saas_mandate_charges c WHERE c.mandate_id = m.id) AS last_charged FROM saas_mandates m JOIN gyms g ON g.id = m.gym_id JOIN saas_plans sp ON sp.id = m.plan_id WHERE m.status <> 'cancelled' OR EXISTS (SELECT 1 FROM saas_mandate_charges c WHERE c.mandate_id = m.id) ORDER BY m.id DESC LIMIT 30");
    res.json({ ...subscriptionGatewayStatus(), webhookPath: '/api/webhooks/razorpay-platform', links, mandates });
  });

  // WhatsApp connection: what is configured, and a one-off test message to prove the sender works.
  platform.get('/whatsapp', async (req, res) => {
    const counts = await db.q("SELECT status, COUNT(*)::int AS n FROM deliveries WHERE channel = 'whatsapp' GROUP BY status");
    res.json({
      configured: whatsappConfigured(), sender: whatsappSender(), templates: Object.keys(TEMPLATES),
      webhookVerifyTokenSet: Boolean(process.env.WHATSAPP_VERIFY_TOKEN), appSecretSet: Boolean(process.env.WHATSAPP_APP_SECRET),
      counts: Object.fromEntries(counts.map((c) => [c.status, c.n])),
    });
  });
  platform.post('/whatsapp/test', async (req, res) => {
    if (!whatsappConfigured()) fail(400, 'WhatsApp is not configured on this server yet.');
    const to = toWaNumber(req.body?.to) ?? fail(400, 'Enter a mobile number with country code');
    const template = str(req.body?.template, 60) ?? 'hello_world';
    const params = Array.isArray(req.body?.params) ? req.body.params.slice(0, 10).map((p) => String(p).slice(0, 200)) : [];
    try {
      const sent = await sendTemplate({ to, template, params, lang: str(req.body?.lang, 10) ?? (template === 'hello_world' ? 'en_US' : process.env.WHATSAPP_LANG || 'en') });
      await audit(db, req, 'platform.whatsapp_test', `${template} to …${to.slice(-4)}`);
      res.json({ accepted: true, id: sent?.id ?? null });
    } catch (err) {
      fail(502, err.message);
    }
  });

  // SMS connection: what is configured, the texts to register on the DLT portal, and a one-off test message.
  platform.get('/sms', async (req, res) => {
    const counts = await db.q("SELECT status, COUNT(*)::int AS n FROM deliveries WHERE channel = 'sms' GROUP BY status");
    res.json({
      configured: smsConfigured(), sender: smsSender(), entityIdSet: Boolean((process.env.SMS_DLT_ENTITY_ID || '').trim()),
      templates: smsTemplates(), counts: Object.fromEntries(counts.map((c) => [c.status, c.n])),
    });
  });
  platform.post('/sms/test', async (req, res) => {
    if (!smsConfigured()) fail(400, 'SMS is not configured on this server yet.');
    const to = toWaNumber(req.body?.to, process.env.SMS_DEFAULT_COUNTRY || '91') ?? fail(400, 'Enter a mobile number');
    const template = SMS_TEMPLATES.includes(req.body?.template) ? req.body.template : 'welcome_member';
    if (!smsReady(template, to)) fail(400, `Set the DLT entity ID and the DLT template ID for ${template} first.`);
    try {
      // Sample values only; the wording is the registered template.
      const sent = await sendSms({ to, template, text: renderSms(template, template === 'welcome_member' ? ['Bodybuilder', 'Test'] : ['Test', 'Rs 100', 'Bodybuilder', '1 Jan 2027']) });
      await audit(db, req, 'platform.sms_test', `${template} to …${to.slice(-4)}`);
      res.json({ accepted: true, id: sent?.id ?? null });
    } catch (err) {
      fail(502, err.message);
    }
  });

  platform.get('/audit', async (req, res) => res.json(await db.q('SELECT a.*, g.name AS gym_name FROM audit_logs a LEFT JOIN gyms g ON g.id = a.gym_id ORDER BY a.id DESC LIMIT 200')));

  // ================= gym workspace =================
  api.use((req, res, next) => (req.gymId ? next() : next(new HttpError(403, 'This account is not linked to a gym.'))));
  gymRoutes(api, db);
  opsRoutes(api, db);
  moreRoutes(api, db);

  api.use((req, res) => res.status(404).json({ error: 'Not found' }));

  // The user guide (docs/manual) is a plain page with pictures, open to anyone: the Help links in the app point here.
  app.use('/guide', express.static(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'manual')));

  // Android / iOS app (mobile/, docs/MOBILE.md): these two files tell the phone that links to the pages below belong
  // to the app, so an entrance QR code, a reset link or the return from a payment opens there instead of the browser.
  // Until the settings exist the answer is an empty list, and links simply keep opening in the browser.
  //   ANDROID_APP_CERT_SHA256  the app's signing fingerprints from Play Console, comma separated
  //   APPLE_TEAM_ID            the 10-character Team ID from the Apple developer account
  const APP_ID = 'in.xolnet.bodybuilder';
  const APP_LINK_PATHS = ['/checkin/*', '/g/*', '/reset', '/settings', '/invoice/*', '/login']; // same list as AndroidManifest.xml and src/lib/native.ts
  app.get('/.well-known/assetlinks.json', (req, res) => {
    const prints = (process.env.ANDROID_APP_CERT_SHA256 || '').split(',').map((s) => s.trim().toUpperCase()).filter((s) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(s));
    res.json(prints.length ? [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: APP_ID, sha256_cert_fingerprints: prints } }] : []);
  });
  app.get('/.well-known/apple-app-site-association', (req, res) => {
    const team = (process.env.APPLE_TEAM_ID || '').trim();
    res.json({ applinks: { details: /^[A-Z0-9]{10}$/.test(team) ? [{ appIDs: [`${team}.${APP_ID}`], components: APP_LINK_PATHS.map((p) => ({ '/': p })) }] : [] } });
  });

  // In production the same server also serves the built web app.
  const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist));
    app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  // Errors: a readable message for the client, details only in the server log.
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    let status = err.status || (err.type === 'entity.too.large' ? 413 : err.type === 'entity.parse.failed' ? 400 : 500);
    let message = err.message;
    if (err.code === '23505') { status = 409; message = 'That value is already in use.'; }
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'Something went wrong. Please try again.' : status === 413 ? 'That upload is too large.' : message });
  });

  return app;
}
