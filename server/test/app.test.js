// End-to-end API tests against a throwaway in-memory database.
// Run with: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

process.env.SEED_DEMO = 'false';
process.env.AUTH_SECRET = 'test-secret-test-secret-test';
process.env.ADMIN_PASSWORD = 'admin-test-pw';

const { createDb } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');
const { seed } = await import('../src/seed.js');
const { runReminders, runAutoRenewals } = await import('../src/lib.js');
const { setMailer, deliverPending } = await import('../src/mail.js');
const { setWhatsAppSender, deliverWhatsApp } = await import('../src/whatsapp.js');
const { setSmsSender, deliverSms } = await import('../src/sms.js');
const { setSubscriptionGateway, setAutopayApi } = await import('../src/subscriptions.js');
const { codeAt } = await import('../src/totp.js');
const { today, addDays, addMonths } = await import('../src/dates.js');

let db; let server; let base;
const call = async (method, path, token, body, headers = {}) => {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const ok = async (...args) => { const r = await call(...args); assert.ok(r.status < 300, `${args[0]} ${args[1]} -> ${r.status} ${JSON.stringify(r.body)}`); return r.body; };
const login = async (email, password) => (await ok('POST', '/auth/login', null, { email, password })).token;

const S = {}; // shared state across the ordered tests below

before(async () => {
  db = await createDb({ memory: true, url: '' });
  await seed(db);
  server = createApp(db).listen(0);
  base = `http://localhost:${server.address().port}/api`;
});
after(async () => { server.close(); await db.close(); });

test('1. two gyms onboard independently, each with its own branding', async () => {
  S.admin = await login('admin@bodybuilder.app', 'admin-test-pw');
  const a = await ok('POST', '/public/register', null, { gymName: 'Alpha Gym', ownerName: 'Asha', email: 'a@alpha.test', password: 'password-a', primaryColor: '#ff0000' });
  S.a = a.token; S.gymA = a.gym;
  const codeA = (await ok('GET', '/gym', S.a)).referral.code;
  const b = await ok('POST', '/public/register', null, { gymName: 'Beta Gym', ownerName: 'Bala', email: 'b@beta.test', password: 'password-b', primaryColor: '#00ff00', referralCode: codeA });
  S.b = b.token; S.gymB = b.gym;
  assert.equal(a.gym.primaryColor, '#ff0000');
  assert.equal(b.gym.primaryColor, '#00ff00');
  assert.notEqual(a.gym.slug, b.gym.slug);
  assert.equal((await ok('GET', '/platform/gyms', S.admin)).length, 2);
});

test('2. plan, member with unique ID, invoice and payment schedule', async () => {
  S.plan = await ok('POST', '/plans', S.a, { name: 'Monthly', durationValue: 1, durationUnit: 'month', price: 1000, admissionFee: 200, taxPercent: 18 });
  S.m1 = await ok('POST', '/members', S.a, { name: 'Member One', phone: '900000001', email: 'one@alpha.test' });
  const m2 = await ok('POST', '/members', S.a, { name: 'Member Two', phone: '900000002' });
  assert.match(S.m1.code, /^AL-0001$/);
  assert.equal(m2.code, 'AL-0002');
  assert.equal(S.m1.status, 'prospect');
  assert.equal((await call('POST', '/members', S.a, { name: 'Dup', phone: '900000001' })).status, 409, 'duplicate phone is detected');

  const r = await ok('POST', `/members/${S.m1.id}/memberships`, S.a, { planId: S.plan.id, includeAdmission: true, discount: 100 });
  S.inv = await ok('GET', `/invoices/${r.invoiceId}`, S.a);
  assert.equal(S.inv.subtotal, 1200);
  assert.equal(S.inv.tax, 198, '18% of (1200 − 100)');
  assert.equal(S.inv.total, 1298);
  assert.equal(S.inv.status, 'unpaid');
  assert.equal(r.member.status, 'active');
  assert.equal(r.member.balance, 1298);
});

test('3. partial payment, overpayment refusal, full payment, refund — balances stay exact', async () => {
  const p1 = await ok('POST', `/invoices/${S.inv.id}/payments`, S.a, { amount: 500, method: 'Cash' });
  assert.match(p1.receiptNo, /^RCP-/);
  assert.equal((await ok('GET', `/invoices/${S.inv.id}`, S.a)).status, 'partial');
  assert.equal((await call('POST', `/invoices/${S.inv.id}/payments`, S.a, { amount: 5000 })).status, 400, 'cannot pay more than is due');
  const p2 = await ok('POST', `/invoices/${S.inv.id}/payments`, S.a, { amount: 798, method: 'UPI' });
  assert.equal((await ok('GET', `/invoices/${S.inv.id}`, S.a)).status, 'paid');
  await ok('POST', `/payments/${p2.id}/refund`, S.a, { amount: 298, reason: 'Goodwill' });
  assert.equal((await call('POST', `/payments/${p2.id}/refund`, S.a, { amount: 600 })).status, 400, 'cannot refund more than was paid');
  const inv = await ok('GET', `/invoices/${S.inv.id}`, S.a);
  assert.equal(inv.amountPaid, 1000);
  assert.equal(inv.status, 'partial');
  // The dashboard figure reconciles with the ledger: 500 + 798 − 298.
  assert.equal((await ok('GET', '/finance/summary', S.a)).month, 1000);
  assert.equal((await ok('GET', '/finance/summary', S.a)).outstanding, 298);
});

test('4. tenant isolation: gym B cannot reach gym A data by any direct request', async () => {
  assert.deepEqual(await ok('GET', '/members', S.b), []);
  assert.deepEqual(await ok('GET', '/invoices', S.b), []);
  assert.deepEqual(await ok('GET', '/payments', S.b), []);
  for (const [method, path, body] of [
    ['GET', `/members/${S.m1.id}`], ['PUT', `/members/${S.m1.id}`, { name: 'Hacked' }], ['DELETE', `/members/${S.m1.id}`],
    ['GET', `/invoices/${S.inv.id}`], ['POST', `/invoices/${S.inv.id}/payments`, { amount: 1 }], ['POST', `/invoices/${S.inv.id}/void`],
    ['POST', `/members/${S.m1.id}/memberships`, { planId: S.plan.id }], ['PUT', `/plans/${S.plan.id}`, { name: 'x', durationValue: 1, price: 1 }],
    ['POST', '/attendance', { memberId: S.m1.id }], ['POST', '/weights', { memberId: S.m1.id, weight: 70 }], ['PUT', `/members/${S.m1.id}/password`, { password: 'newpassword' }],
  ]) {
    const r = await call(method, path, S.b, body);
    assert.ok([400, 404].includes(r.status), `${method} ${path} as gym B -> ${r.status}`);
  }
  assert.equal((await ok('GET', `/members/${S.m1.id}`, S.a)).name, 'Member One', 'gym A data is untouched');
  // Gym A referred gym B, but sees only its name and referral status.
  const referred = (await ok('GET', '/gym', S.a)).referral.referred;
  assert.deepEqual(Object.keys(referred[0]).sort(), ['createdAt', 'name', 'rewardDays', 'status']);
});

test('5. platform admin and gym users stay in their own areas', async () => {
  assert.equal((await call('GET', '/members', S.admin)).status, 403, 'platform admin has no route into member records');
  assert.equal((await call('GET', '/platform/gyms', S.a)).status, 403);
  assert.equal((await call('GET', '/members', null)).status, 401);
  assert.equal((await call('GET', '/members', 'forged.token')).status, 401);
});

test('6. staff roles: receptionist and trainer are limited server-side', async () => {
  await ok('POST', '/staff', S.a, { name: 'Desk', email: 'desk@alpha.test', role: 'receptionist', password: 'password-d' });
  const tr = await ok('POST', '/staff', S.a, { name: 'Coach', email: 'coach@alpha.test', role: 'trainer', password: 'password-t' });
  const desk = await login('desk@alpha.test', 'password-d');
  const coach = await login('coach@alpha.test', 'password-t');
  const pay = (await ok('GET', '/payments', S.a))[0];
  for (const [method, path, body] of [
    ['POST', '/plans', { name: 'Free', durationValue: 1, price: 0 }], ['DELETE', `/members/${S.m1.id}`], ['POST', `/payments/${pay.id}/refund`, {}],
    ['PUT', '/gym', { name: 'Mine now' }], ['POST', '/staff', { name: 'x', email: 'x@x.test', role: 'manager', password: 'password-x' }], ['GET', '/finance/summary'], ['GET', '/audit'],
    ['POST', `/members/${S.m1.id}/memberships`, { planId: S.plan.id, discount: 50 }],
  ]) assert.equal((await call(method, path, desk, body)).status, 403, `receptionist ${method} ${path}`);
  assert.equal((await call('GET', '/invoices', coach)).status, 403, 'trainer cannot see billing');
  assert.equal((await ok('GET', '/members', coach)).length, 0, 'trainer sees only assigned members');
  await ok('PUT', `/members/${S.m1.id}`, S.a, { trainerId: tr.id });
  assert.equal((await ok('GET', '/members', coach)).length, 1);
});

test('7. check-in follows membership rules; overrides are audited', async () => {
  const lapsed = await ok('POST', '/members', S.a, { name: 'Lapsed', phone: '900000003' });
  await ok('POST', `/members/${lapsed.id}/memberships`, S.a, { planId: S.plan.id, startDate: addDays(today(), -60), amountPaid: 1180 });
  assert.equal((await ok('GET', `/members/${lapsed.id}`, S.a)).status, 'expired');
  assert.equal((await call('POST', '/attendance', S.a, { memberId: lapsed.id })).status, 403);
  await ok('POST', '/attendance', S.a, { memberId: lapsed.id, override: true });
  assert.ok((await ok('GET', '/audit', S.a)).some((x) => x.action === 'attendance.override'));

  const card = (await db.one('SELECT qr_token FROM members WHERE id = $1', [S.m1.id])).qrToken;
  const row = await ok('POST', '/attendance', S.a, { code: card });
  assert.equal(row.method, 'qr');
  assert.equal((await ok('POST', '/attendance', S.a, { code: S.m1.code })).id, row.id, 'a second scan the same day does not duplicate');

  // Member self check-in needs the QR displayed at the gym.
  const member = (await ok('POST', '/auth/activate', null, { email: 'one@alpha.test', password: 'password-m' })).token;
  S.member = member;
  assert.equal((await call('POST', '/attendance/self', member, { token: 'guess' })).status, 400);
  await ok('PUT', `/members/${S.m1.id}`, S.a, { hold: 'suspended' });
  const token = (await ok('GET', '/gym', S.a)).checkinToken;
  await db.q('DELETE FROM attendance WHERE member_id = $1', [S.m1.id]);
  assert.equal((await call('POST', '/attendance/self', member, { token })).status, 403, 'suspended members are refused');
  await ok('PUT', `/members/${S.m1.id}`, S.a, { hold: null });
  await ok('POST', '/attendance/self', member, { token });
});

test('8. a member sees only their own records', async () => {
  assert.equal((await ok('GET', '/members', S.member)).length, 1);
  assert.equal((await ok('GET', '/invoices', S.member)).length, 1);
  const other = (await ok('GET', '/members', S.a)).find((m) => m.id !== S.m1.id);
  assert.equal((await call('GET', `/members/${other.id}`, S.member)).status, 403);
  assert.equal((await call('POST', `/invoices/${S.inv.id}/payments`, S.member, { amount: 298 })).status, 403, 'members cannot mark their own invoice paid');
  assert.equal((await ok('GET', `/members/${S.m1.id}`, S.member)).notes, undefined, 'internal notes are hidden from the member');
});

test('9. gateway webhook: signature required, duplicates harmless, failures never mark paid', async () => {
  await ok('PUT', '/gym/gateway', S.a, { keyId: 'rzp_test_x', keySecret: 'secret', webhookSecret: 'whsec' });
  await db.q("UPDATE invoices SET pay_link_id = 'plink_1' WHERE id = $1", [S.inv.id]);
  const send = (payload, secret = 'whsec') => {
    const raw = JSON.stringify(payload);
    return call('POST', `/webhooks/razorpay/${S.gymA.slug}`, null, raw, { 'x-razorpay-signature': crypto.createHmac('sha256', secret).update(raw).digest('hex') });
  };
  const paid = { event: 'payment_link.paid', payload: { payment_link: { entity: { id: 'plink_1' } }, payment: { entity: { id: 'pay_abc', amount: 29800, method: 'upi' } } } };
  assert.equal((await send(paid, 'wrong')).status, 401);
  assert.equal((await send({ event: 'payment.failed', payload: {} })).body.ignored, true);
  assert.equal((await ok('GET', `/invoices/${S.inv.id}`, S.a)).status, 'partial', 'still unpaid after a bad signature and a failed payment');
  assert.equal((await send(paid)).body.duplicate, false);
  assert.equal((await send(paid)).body.duplicate, true);
  const inv = await ok('GET', `/invoices/${S.inv.id}`, S.a);
  assert.equal(inv.status, 'paid');
  assert.equal(inv.payments.filter((p) => p.reference === 'pay_abc').length, 1, 'exactly one transaction recorded');
  assert.equal((await ok('GET', '/gym', S.a)).rzpKeyId, 'rzp_test_x');
  assert.equal(JSON.stringify(await ok('GET', '/gym', S.a)).includes('whsec'), false, 'secrets are never returned');
});

test('10. reminders are created once, however often the job runs', async () => {
  const m = await ok('POST', '/members', S.a, { name: 'Due Soon', phone: '900000004' });
  await ok('POST', `/members/${m.id}/memberships`, S.a, { planId: S.plan.id, dueDate: addDays(today(), 3) });
  assert.ok((await runReminders(db)) >= 1);
  assert.equal(await runReminders(db), 0);
  assert.ok((await ok('GET', '/notifications', S.a)).some((n) => n.kind === 'payment_reminder' && n.memberName === 'Due Soon'));
});

test('11. leads: public enquiry lands in the right gym and converts without re-entry', async () => {
  await ok('POST', `/public/gyms/${S.gymA.slug}/enquiry`, null, { name: 'Walk In', phone: '900000009', interest: 'Annual plan' });
  assert.equal((await ok('GET', '/leads', S.b)).length, 0);
  const lead = (await ok('GET', '/leads', S.a))[0];
  await ok('PUT', `/leads/${lead.id}`, S.a, { stage: 'trial_booked' });
  assert.equal((await call('GET', `/leads/${lead.id}`, S.b)).status, 404);
  const { memberId } = await ok('POST', `/leads/${lead.id}/convert`, S.a);
  assert.equal((await ok('GET', `/members/${memberId}`, S.a)).phone, '900000009');
  assert.equal((await ok('GET', `/leads/${lead.id}`, S.a)).stage, 'converted');
});

test('12. SaaS plans: limits, feature gates, upgrade, referral reward, expiry lock', async () => {
  const plans = await ok('GET', '/platform/plans', S.admin);
  const starter = plans.find((p) => p.code === 'starter');
  const pro = plans.find((p) => p.code === 'professional');
  const gymB = (await ok('GET', '/platform/gyms', S.admin)).find((g) => g.slug === S.gymB.slug);

  // Downgrade B to Starter with a 1-member cap: limits and feature gates apply at once.
  await ok('PUT', `/platform/plans/${starter.id}`, S.admin, { ...starter, maxMembers: 1 });
  await ok('PUT', `/platform/gyms/${gymB.id}`, S.admin, { saasPlanId: starter.id });
  await ok('POST', '/members', S.b, { name: 'Only One' });
  assert.equal((await call('POST', '/members', S.b, { name: 'One Too Many' })).status, 402);
  assert.equal((await call('GET', '/leads', S.b)).status, 402, 'CRM is not in Starter');
  // Upgrade restores both.
  await ok('PUT', `/platform/gyms/${gymB.id}`, S.admin, { saasPlanId: pro.id });
  await ok('POST', '/members', S.b, { name: 'Now Allowed' });
  assert.equal((await call('GET', '/leads', S.b)).status, 200);

  // B's first subscription payment rewards A (the referrer) with extra days.
  const before = (await ok('GET', '/gym', S.a)).subscription.ends;
  await ok('POST', `/platform/gyms/${gymB.id}/payments`, S.admin, { cycle: 'monthly' });
  assert.equal((await ok('GET', '/gym', S.a)).subscription.ends, addDays(before, 30));
  assert.equal((await ok('GET', '/gym', S.b)).subscription.state, 'active');

  // Long-expired subscription: read-only, nothing deleted.
  await ok('PUT', `/platform/gyms/${gymB.id}`, S.admin, { subscriptionEnds: addDays(today(), -40) });
  assert.equal((await call('POST', '/members', S.b, { name: 'Blocked' })).status, 402);
  assert.equal((await ok('GET', '/members', S.b)).length, 2);
  // Suspension blocks the gym entirely.
  await ok('PUT', `/platform/gyms/${gymB.id}`, S.admin, { status: 'suspended' });
  assert.equal((await call('GET', '/members', S.b)).status, 403);
});

test('13. editing a plan does not change existing invoices or memberships', async () => {
  await ok('PUT', `/plans/${S.plan.id}`, S.a, { name: 'Monthly', durationValue: 1, durationUnit: 'month', price: 9999 });
  assert.equal((await ok('GET', `/invoices/${S.inv.id}`, S.a)).total, 1298);
  assert.equal((await db.one('SELECT price FROM memberships WHERE member_id = $1 ORDER BY id LIMIT 1', [S.m1.id])).price, 1000);
});

// ---- these run on a third gym so they do not depend on the state left by the tests above ----
test('14. instalments: the total is split exactly, each part with its own due date', async () => {
  const c = await ok('POST', '/public/register', null, { gymName: 'Gamma Gym', ownerName: 'Gita', email: 'c@gamma.test', password: 'password-c' });
  S.c = c.token;
  S.planC = await ok('POST', '/plans', S.c, { name: 'Annual', durationValue: 12, durationUnit: 'month', price: 10000, taxPercent: 18 });
  S.mc = await ok('POST', '/members', S.c, { name: 'Split Payer', email: 'split@gamma.test' });
  const r = await ok('POST', `/members/${S.mc.id}/memberships`, S.c, { planId: S.planC.id, instalments: 3, amountPaid: 5000, method: 'UPI' });
  assert.equal(r.invoiceIds.length, 3);
  const invoices = (await ok('GET', `/invoices?memberId=${S.mc.id}`, S.c)).sort((a, b) => a.id - b.id);
  assert.equal(Math.round(invoices.reduce((t, i) => t + i.total, 0) * 100), 1180000, 'parts add up to 10,000 + 18%');
  assert.deepEqual(invoices.map((i) => i.dueDate), [0, 1, 2].map((n) => { const d = new Date(); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }));
  // 5,000 received now: first instalment (3,933.33) fully paid, the rest goes to the second.
  assert.deepEqual(invoices.map((i) => i.status), ['paid', 'partial', 'unpaid']);
  assert.equal(r.member.balance, 6800);
  assert.equal(r.member.status, 'active', 'future instalments are not overdue');
  assert.equal((await call('POST', `/members/${S.mc.id}/memberships`, S.c, { planId: S.planC.id, amountPaid: 999999 })).status, 400);
});

test('15. automatic renewal creates the next term and invoice once', async () => {
  const monthly = await ok('POST', '/plans', S.c, { name: 'Monthly', durationValue: 1, durationUnit: 'month', price: 1500 });
  const m = await ok('POST', '/members', S.c, { name: 'Auto Renew' });
  await ok('POST', `/members/${m.id}/memberships`, S.c, { planId: monthly.id, startDate: addDays(today(), -28), amountPaid: 1500 });
  const before = await ok('GET', `/members/${m.id}`, S.c);
  assert.equal(await runAutoRenewals(db), 0, 'nothing happens unless the member opted in');
  await ok('PUT', `/members/${m.id}`, S.c, { autoRenew: true });
  await ok('PUT', '/gym', S.c, { renewDaysBefore: 5 });
  assert.equal(await runAutoRenewals(db), 1);
  assert.equal(await runAutoRenewals(db), 0, 'a second run does not bill again');
  const after = await ok('GET', `/members/${m.id}`, S.c);
  assert.ok(after.endDate > before.endDate);
  assert.equal(after.balance, 1500);
  const inv = (await ok('GET', `/invoices?memberId=${m.id}`, S.c))[0];
  assert.equal(inv.dueDate, addDays(before.endDate, 1));
});

test('16. password reset: single-use links; forgot never reveals whether an email exists', async () => {
  await ok('POST', '/staff', S.c, { name: 'Desk C', email: 'desk@gamma.test', role: 'receptionist', password: 'password-old' });
  const staff = (await ok('GET', '/staff', S.c)).find((u) => u.email === 'desk@gamma.test');
  const { token } = await ok('POST', `/staff/${staff.id}/reset-link`, S.c);
  assert.equal((await call('POST', '/auth/reset', null, { token: 'wrong', password: 'password-new' })).status, 400);
  await ok('POST', '/auth/reset', null, { token, password: 'password-new' });
  assert.equal((await call('POST', '/auth/reset', null, { token, password: 'password-again' })).status, 400, 'a link works once');
  assert.equal((await call('POST', '/auth/login', null, { email: 'desk@gamma.test', password: 'password-old' })).status, 401);
  await login('desk@gamma.test', 'password-new');
  assert.equal((await call('POST', `/staff/${staff.id}/reset-link`, await login('desk@gamma.test', 'password-new'))).status, 403, 'only the owner can issue links');

  // Self-service: the reset email carries the link; unknown addresses get the same answer.
  const outbox = [];
  setMailer(async (mail) => { outbox.push(mail); });
  const known = await ok('POST', '/auth/forgot', null, { email: 'c@gamma.test' });
  const unknown = await ok('POST', '/auth/forgot', null, { email: 'nobody@nowhere.test' });
  assert.deepEqual(known, unknown);
  assert.equal(outbox.length, 1);
  const emailed = outbox[0].text.match(/token=([\w-]+)/)[1];
  await ok('POST', '/auth/reset', null, { token: emailed, password: 'password-c2' });
  S.c = await login('c@gamma.test', 'password-c2');
  setMailer(null);
});

test('17. two-step login: required once enabled, wrong codes refused, owner lockout can be cleared by support', async () => {
  const { secret } = await ok('POST', '/auth/mfa/setup', S.c);
  assert.equal((await call('POST', '/auth/mfa/enable', S.c, { code: '000000' })).status, 400);
  await ok('POST', '/auth/mfa/enable', S.c, { code: codeAt(secret) });
  const noCode = await call('POST', '/auth/login', null, { email: 'c@gamma.test', password: 'password-c2' });
  assert.equal(noCode.status, 401);
  assert.equal(noCode.body.mfaRequired, true);
  assert.equal(noCode.body.token, undefined);
  const bad = codeAt(secret) === '123456' ? '654321' : '123456';
  assert.equal((await call('POST', '/auth/login', null, { email: 'c@gamma.test', password: 'password-c2', code: bad })).status, 401);
  const good = await ok('POST', '/auth/login', null, { email: 'c@gamma.test', password: 'password-c2', code: codeAt(secret) });
  assert.equal(good.user.mfa, true);
  assert.equal(JSON.stringify(await ok('GET', '/auth/me', good.token)).includes(secret), false, 'the secret is never sent back');

  // Lost phone: the platform admin issues a reset link, which also clears two-step login. It is audited.
  const gym = (await ok('GET', '/platform/gyms', S.admin)).find((g) => g.email === 'c@gamma.test');
  const { token } = await ok('POST', `/platform/gyms/${gym.id}/owner-reset`, S.admin);
  await ok('POST', '/auth/reset', null, { token, password: 'password-c3' });
  S.c = await login('c@gamma.test', 'password-c3');
  assert.ok((await ok('GET', '/platform/audit', S.admin)).some((a) => a.action === 'platform.owner_reset_link'));
});

test('18. email delivery: sent once, failures recorded and retried, nothing sent when not configured', async () => {
  assert.deepEqual(await deliverPending(db), { sent: 0, failed: 0 }, 'no provider configured: nothing is attempted or faked');
  let fail = true;
  const sent = [];
  setMailer(async (mail) => { if (fail && mail.to === 'split@gamma.test') throw new Error('mailbox unavailable'); sent.push(mail); });
  const first = await deliverPending(db);
  assert.ok(first.failed >= 1);
  const log = await ok('GET', '/notifications', S.c);
  assert.ok(log.some((n) => n.emailStatus === 'failed' && n.emailError === 'mailbox unavailable'));
  fail = false;
  const second = await deliverPending(db);
  assert.equal(second.sent, first.failed, 'failed emails are retried');
  assert.deepEqual(await deliverPending(db), { sent: 0, failed: 0 }, 'and never sent twice');
  setMailer(null);
});

test('19. owner can export all of their gym data — and only theirs', async () => {
  const data = await ok('GET', '/gym/export', S.c);
  assert.equal(data.gym.name, 'Gamma Gym');
  assert.ok(data.members.length >= 2 && data.invoices.length >= 4 && data.payments.length >= 2);
  assert.ok(data.members.every((m) => m.gymId === data.gym.id));
  const text = JSON.stringify(data);
  for (const leaked of ['passwordHash', 'salt', 'rzpKeySecret', 'totpSecret', 'Member One', 'alpha.test']) assert.equal(text.includes(leaked), false, `${leaked} must not appear`);
  assert.equal((await call('GET', '/gym/export', await login('desk@gamma.test', 'password-new'))).status, 403);
});

// ================= Phase 2 and 3 modules, on a fourth gym =================
test('20. new modules follow the subscription plan', async () => {
  const d = await ok('POST', '/public/register', null, { gymName: 'Delta Gym', ownerName: 'Dev', email: 'd@delta.test', password: 'password-d' });
  S.d = d.token; S.gymD = d.gym;
  assert.equal((await call('GET', '/products', S.d)).status, 402, 'the shop is not in Professional');
  assert.equal((await call('POST', '/branches', S.d, { name: 'Second' })).status, 402);
  const gym = (await ok('GET', '/platform/gyms', S.admin)).find((g) => g.slug === d.gym.slug);
  const premium = (await ok('GET', '/platform/plans', S.admin)).find((p) => p.code === 'premium');
  await ok('PUT', `/platform/gyms/${gym.id}`, S.admin, { saasPlanId: premium.id });
  assert.equal((await call('GET', '/products', S.d)).status, 200);

  S.planD = await ok('POST', '/plans', S.d, { name: 'Monthly', durationValue: 1, durationUnit: 'month', price: 2000 });
  S.d1 = await ok('POST', '/members', S.d, { name: 'Dee One', phone: '911' });
  S.d2 = await ok('POST', '/members', S.d, { name: 'Dee Two', phone: '912' });
  S.d3 = await ok('POST', '/members', S.d, { name: 'Dee Three', phone: '913' });
  for (const m of [S.d1, S.d2]) await ok('POST', `/members/${m.id}/memberships`, S.d, { planId: S.planD.id, amountPaid: 2000 });
  await ok('POST', '/staff', S.d, { name: 'Tina Trainer', email: 'tina@delta.test', role: 'trainer', password: 'password-t1' });
  await ok('POST', '/staff', S.d, { name: 'Ravi Desk', email: 'ravi@delta.test', role: 'receptionist', password: 'password-r1' });
  S.tina = await login('tina@delta.test', 'password-t1');
  S.ravi = await login('ravi@delta.test', 'password-r1');
  S.staffD = await ok('GET', '/staff', S.d);
});

test('21. classes: capacity is never exceeded, waiting list is promoted, clashes and lapsed members are refused', async () => {
  const day = addDays(today(), 1);
  const { id } = await ok('POST', '/classes', S.d, { name: 'Yoga', date: day, startTime: '18:00', endTime: '19:00', capacity: 1 });
  const made = await ok('POST', '/classes', S.d, { name: 'HIIT', date: day, startTime: '18:30', endTime: '19:15', capacity: 5, repeatWeeks: 2 });
  assert.equal(made.created, 3, 'a weekly series creates one session per week');
  assert.equal((await ok('POST', `/classes/${id}/book`, S.d, { memberId: S.d1.id })).status, 'booked');
  assert.equal((await ok('POST', `/classes/${id}/book`, S.d, { memberId: S.d2.id })).status, 'waitlist');
  assert.equal((await call('POST', `/classes/${id}/book`, S.d, { memberId: S.d1.id })).status, 409, 'no double booking');
  assert.equal((await call('POST', `/classes/${made.id}/book`, S.d, { memberId: S.d1.id })).status, 409, 'overlapping class is refused');
  assert.equal((await call('POST', `/classes/${id}/book`, S.d, { memberId: S.d3.id })).status, 403, 'no membership, no booking');
  await ok('POST', `/classes/${id}/cancel`, S.d, { memberId: S.d1.id });
  const roster = await ok('GET', `/classes/${id}/bookings`, S.d);
  assert.deepEqual(roster.map((r) => [r.memberName, r.status]), [['Dee Two', 'booked']], 'the waiting member took the freed place');
  const listed = (await ok('GET', `/classes?from=${day}&to=${day}`, S.d)).find((c) => c.id === id);
  assert.equal(listed.booked, 1);
  assert.equal((await call('POST', `/classes/${id}/book`, S.a, { memberId: S.m1.id })).status, 404, 'another gym cannot book into this class');
  assert.equal((await call('POST', '/classes', S.d, { name: 'Bad', date: day, startTime: '19:00', endTime: '18:00' })).status, 400);
});

test('22. personal training: sessions come off the package and cannot be over-booked', async () => {
  const tina = S.staffD.find((u) => u.email === 'tina@delta.test');
  const pkg = await ok('POST', '/pt/packages', S.d, { memberId: S.d1.id, trainerId: tina.id, sessionsTotal: 2, price: 3000, amountPaid: 1000 });
  const inv = (await ok('GET', `/invoices?memberId=${S.d1.id}`, S.d)).find((i) => i.id === pkg.invoiceId);
  assert.equal(inv.total, 3000);
  assert.equal(inv.status, 'partial');
  const s1 = await ok('POST', '/pt/sessions', S.tina, { packageId: pkg.id, date: today(), time: '07:00' });
  await ok('POST', '/pt/sessions', S.tina, { packageId: pkg.id, date: addDays(today(), 2) });
  assert.equal((await call('POST', '/pt/sessions', S.tina, { packageId: pkg.id, date: addDays(today(), 3) })).status, 400, 'both sessions are already scheduled');
  await ok('PUT', `/pt/sessions/${s1.id}`, S.tina, { status: 'completed', notes: 'Good form' });
  const after = (await ok('GET', '/pt/packages', S.tina))[0];
  assert.equal(after.used, 1);
  assert.equal(after.scheduled, 1);
  assert.equal((await call('POST', '/pt/packages', S.tina, { memberId: S.d1.id, sessionsTotal: 5, price: 1 })).status, 403, 'trainers cannot sell packages');
  assert.equal((await ok('GET', '/pt/packages', S.ravi).catch(() => null)), null, 'receptionists have no access to training');
});

test('23. shop: stock and sale move together; an oversell changes nothing; a return restores stock', async () => {
  const bar = await ok('POST', '/products', S.d, { name: 'Protein Bar', price: 90, cost: 55, stock: 5, lowStockAt: 2 });
  assert.equal((await call('POST', '/products', S.ravi, { name: 'Sneaky', price: 1 })).status, 403, 'receptionists sell but do not manage the catalogue');
  const sale = await ok('POST', '/sales', S.ravi, { items: [{ productId: bar.id, qty: 3 }], method: 'UPI' });
  assert.equal(sale.total, 270);
  assert.equal((await call('POST', '/sales', S.ravi, { items: [{ productId: bar.id, qty: 3 }] })).status, 409);
  const stock = async () => (await ok('GET', '/products', S.d)).find((p) => p.id === bar.id).stock;
  assert.equal(await stock(), 2);
  assert.equal((await ok('GET', '/sales', S.d)).length, 1, 'the refused sale left no record');
  await ok('DELETE', `/sales/${sale.id}`, S.d);
  assert.equal(await stock(), 5);
});

test('24. coupons: applied by anyone at the desk, limited by uses', async () => {
  await ok('POST', '/coupons', S.d, { code: 'HALF', kind: 'percent', value: 50, maxUses: 1, active: true });
  const r = await ok('POST', `/members/${S.d3.id}/memberships`, S.ravi, { planId: S.planD.id, coupon: 'half' });
  assert.equal((await ok('GET', `/invoices/${r.invoiceId}`, S.d)).total, 1000);
  assert.equal((await call('POST', `/members/${S.d3.id}/memberships`, S.ravi, { planId: S.planD.id, coupon: 'HALF' })).status, 400, 'used up');
  assert.equal((await call('POST', `/members/${S.d3.id}/memberships`, S.ravi, { planId: S.planD.id, coupon: 'NOPE' })).status, 400);
});

test('25. branches: staff tied to a branch only see that branch', async () => {
  const main = (await ok('GET', '/branches', S.d))[0];
  const north = await ok('POST', '/branches', S.d, { name: 'North' });
  await ok('PUT', `/members/${S.d2.id}`, S.d, { branchId: north.id });
  const ravi = S.staffD.find((u) => u.email === 'ravi@delta.test');
  await ok('PUT', `/staff/${ravi.id}`, S.d, { branchId: north.id, salary: 15000 });
  const seen = await ok('GET', '/members', S.ravi);
  assert.deepEqual(seen.map((m) => m.name), ['Dee Two']);
  assert.equal((await call('GET', `/members/${S.d1.id}`, S.ravi)).status, 403);
  const created = await ok('POST', '/members', S.ravi, { name: 'North Walk-in' });
  assert.equal(created.branchId, north.id, 'new members join the staff member’s branch');
  assert.equal((await call('DELETE', `/branches/${north.id}`, S.d)).status, 409, 'a branch with members cannot be deleted');
  assert.equal((await ok('GET', '/members', S.d)).filter((m) => m.branchId === main.id).length, 2);
});

test('26. expenses, profit & loss and analytics reconcile with the ledgers', async () => {
  await ok('POST', '/expenses', S.d, { date: today(), category: 'Rent', amount: 1200 });
  assert.equal((await call('GET', '/expenses', S.ravi)).status, 403);
  const month = (await ok('GET', '/finance/pnl', S.d)).months.at(-1);
  // Collections: 2 × 2000 memberships + 1000 PT deposit. Shop: sale was returned. Salaries: Ravi 15000.
  assert.equal(month.collections, 5000);
  assert.equal(month.shop, 0);
  assert.equal(month.expenses, 1200);
  assert.equal(month.profit, 5000 - 1200 - 15000);
  const a = await ok('GET', '/analytics', S.d);
  assert.ok(a.kpis.every((k) => typeof k.formula === 'string' && k.formula.length > 10), 'every KPI states its formula');
  assert.equal(a.kpis.find((k) => k.key === 'active').value, 3);
  assert.equal(a.branches.length, 2);
  assert.equal((await call('GET', '/analytics', S.tina)).status, 403);
});

test('27. equipment: members report faults, staff service them, costs become expenses', async () => {
  const eq = await ok('POST', '/equipment-items', S.d, { name: 'Treadmill', status: 'ok', serviceEveryDays: 90 });
  const dee = (await ok('PUT', `/members/${S.d1.id}/password`, S.d, { password: 'password-dee' }).catch(() => null));
  assert.equal(dee, null, 'a member needs an email before a login can be set');
  await ok('PUT', `/members/${S.d1.id}`, S.d, { email: 'dee1@delta.test' });
  await ok('PUT', `/members/${S.d1.id}/password`, S.d, { password: 'password-dee' });
  S.dee = await login('dee1@delta.test', 'password-dee');
  assert.deepEqual(Object.keys((await ok('GET', '/equipment', S.dee))[0]).sort(), ['id', 'name', 'status'], 'members see only what they need to report a fault');
  await ok('POST', `/equipment/${eq.id}/logs`, S.dee, { note: 'Belt slipping', kind: 'service', cost: 99999 });
  const item = async () => (await ok('GET', '/equipment-items', S.d)).find((e) => e.id === eq.id);
  assert.equal((await item()).status, 'needs_service', 'a member can only ever file a fault');
  await ok('POST', `/equipment/${eq.id}/logs`, S.d, { kind: 'repair', cost: 800, note: 'New belt' });
  assert.equal((await item()).status, 'ok');
  assert.ok((await ok('GET', '/expenses', S.d)).some((e) => e.category === 'Equipment maintenance' && e.amount === 800));
});

test('28. member referrals earn points; points cannot go negative', async () => {
  await ok('POST', `/public/gyms/${S.gymD.slug}/enquiry`, null, { name: 'Friend Of Dee', phone: '999', referredBy: S.d1.code });
  const lead = (await ok('GET', '/leads', S.d))[0];
  assert.equal(lead.source, 'Referral');
  await ok('POST', `/leads/${lead.id}/convert`, S.d);
  assert.equal((await ok('GET', '/points', S.dee)).balance, 100);
  assert.equal((await call('POST', '/points', S.d, { memberId: S.d1.id, points: -500 })).status, 400);
  await ok('POST', '/points', S.d, { memberId: S.d1.id, points: -40, reason: 'Protein bar' });
  assert.equal((await ok('GET', '/points', S.dee)).balance, 60);
  // Members also book their own classes and see only their own training.
  const cls = (await ok('GET', '/classes', S.dee)).find((c) => c.name === 'HIIT');
  assert.equal((await ok('POST', `/classes/${cls.id}/book`, S.dee)).status, 'booked');
  assert.equal((await ok('GET', '/classes', S.dee)).find((c) => c.id === cls.id).myStatus, 'booked');
  assert.equal((await ok('GET', '/pt/packages', S.dee)).length, 1);
});

test('29. door controller API: needs the gym device key; allows and refuses by the same rules as the desk', async () => {
  const { key } = await ok('POST', '/gym/device-key', S.d);
  const scan = (code, k = key) => call('POST', '/access/check', null, { code }, { 'x-device-key': k });
  assert.equal((await scan(S.d1.code, 'wrong-key')).status, 401);
  await db.q('DELETE FROM attendance WHERE member_id = $1', [S.d1.id]);
  assert.deepEqual((await scan(S.d1.code)).body, { allow: true, name: 'Dee One', memberId: S.d1.code });
  assert.equal((await ok('GET', `/attendance?memberId=${S.d1.id}`, S.d))[0].method, 'device');
  await ok('PUT', `/members/${S.d1.id}`, S.d, { hold: 'frozen' });
  assert.equal((await scan(S.d1.code)).body.allow, false);
  assert.equal((await scan(S.m1.code)).body.allow, false, "another gym's card is not recognised");
  assert.equal(JSON.stringify(await ok('GET', '/gym', S.d)).includes(key), false, 'the key is shown once and never stored in readable form');
});

test('30. gym directory lists only gyms that opted in', async () => {
  assert.deepEqual(await ok('GET', '/public/gyms', null), []);
  await ok('PUT', '/gym', S.d, { listed: true });
  const list = await ok('GET', '/public/gyms?q=delta', null);
  assert.deepEqual(list.map((g) => g.name), ['Delta Gym']);
  assert.equal(list[0].fromPrice, 2000);
  assert.deepEqual(Object.keys(list[0]).sort(), ['city', 'currency', 'fromPrice', 'logo', 'name', 'primaryColor', 'slug', 'tagline']);
});

test('31. the new tables are isolated between gyms too', async () => {
  for (const path of ['/classes', '/pt/packages', '/pt/sessions', '/nutrition', '/expenses', '/coupons', '/equipment-items', '/products', '/sales', '/points', '/branches']) {
    const mine = await call('GET', path, S.c);
    const rows = Array.isArray(mine.body) ? mine.body : [];
    assert.ok(mine.status === 402 || rows.every((r) => !JSON.stringify(r).includes('Dee') && r.name !== 'North'), `${path} leaked gym D data to gym C`);
  }
  const product = (await ok('GET', '/products', S.d))[0];
  const expense = (await ok('GET', '/expenses', S.d))[0];
  for (const [method, path, body] of [['PUT', `/expenses/${expense.id}`, { date: today(), category: 'x', amount: 1 }], ['DELETE', `/expenses/${expense.id}`], ['POST', '/sales', { items: [{ productId: product.id, qty: 1 }] }], ['POST', '/nutrition', { memberId: S.d1.id, title: 'x' }], ['POST', '/pt/packages', { memberId: S.d1.id, sessionsTotal: 1 }]]) {
    const r = await call(method, path, S.a, body);
    assert.ok([400, 402, 404].includes(r.status) || (method === 'DELETE' && r.status === 200), `${method} ${path} as gym A -> ${r.status}`);
  }
  assert.equal((await ok('GET', '/expenses', S.d)).length, 2, 'gym D expenses are untouched');
});

test('32. WhatsApp: consent and plan required, sent once with retries, receipts and STOP only by signed webhook', async () => {
  assert.deepEqual(await deliverWhatsApp(db), { sent: 0, failed: 0 }, 'not configured: nothing is attempted or faked');
  const e = await ok('POST', '/public/register', null, { gymName: 'Epsilon Gym', ownerName: 'Esha', email: 'e@epsilon.test', password: 'password-e' });
  S.e = e.token;
  const plans = await ok('GET', '/platform/plans', S.admin);
  const gym = (await ok('GET', '/platform/gyms', S.admin)).find((g) => g.slug === e.gym.slug);
  await ok('PUT', `/platform/gyms/${gym.id}`, S.admin, { saasPlanId: plans.find((p) => p.code === 'premium').id });
  const plan = await ok('POST', '/plans', S.e, { name: 'Monthly', durationValue: 1, durationUnit: 'month', price: 1000 });
  const yes = await ok('POST', '/members', S.e, { name: 'Asha Yes', phone: '98765 43210', whatsappOptIn: true });
  const no = await ok('POST', '/members', S.e, { name: 'Nikhil No', phone: '9123456780' });
  await ok('POST', '/members', S.e, { name: 'Bad Number', phone: '12345', whatsappOptIn: true });
  for (const m of [yes, no]) await ok('POST', `/members/${m.id}/memberships`, S.e, { planId: plan.id, amountPaid: 400, method: 'Cash' });

  const sent = [];
  let failing = true;
  setWhatsAppSender(async (m) => { if (failing && m.template === 'payment_received') throw new Error('rate limited'); sent.push(m); return { id: `wamid.${sent.length}` }; });
  assert.deepEqual(await deliverWhatsApp(db), { sent: 2, failed: 1 });
  assert.ok(sent.every((m) => m.to === '919876543210'), 'only the member who agreed, in international format');
  assert.deepEqual(sent.find((m) => m.template === 'welcome_member').params, ['Epsilon Gym', 'Asha Yes']);
  assert.equal(sent.find((m) => m.template === 'payment_reminder').params[1], '₹1,000');
  failing = false;
  assert.deepEqual(await deliverWhatsApp(db), { sent: 1, failed: 0 }, 'the failure is retried');
  const receipt = sent.at(-1);
  assert.deepEqual(receipt.params.slice(0, 3), ['Asha Yes', '₹400', 'Epsilon Gym']);
  assert.match(receipt.params[3], /^RCP-/);
  assert.deepEqual(await deliverWhatsApp(db), { sent: 0, failed: 0 }, 'and nothing is sent twice');
  const waOf = async (name) => (await ok('GET', '/notifications', S.e)).filter((n) => n.memberName === name).map((n) => n.waStatus);
  assert.deepEqual(await waOf('Nikhil No'), [null, null, null], 'no consent: no WhatsApp');
  assert.deepEqual(await waOf('Bad Number'), [null], 'unusable number: nothing queued');

  // Receipts: unsigned or wrongly signed calls are refused; receipts never move a status backwards.
  const hook = (payload, secret) => { const raw = JSON.stringify(payload); return call('POST', '/webhooks/whatsapp', null, raw, secret ? { 'X-Hub-Signature-256': `sha256=${crypto.createHmac('sha256', secret).update(raw).digest('hex')}` } : {}); };
  const statuses = (...list) => ({ entry: [{ changes: [{ value: { statuses: list } }] }] });
  assert.equal((await hook(statuses({ id: 'wamid.1', status: 'read' }), 'anything')).status, 401, 'no app secret set: nothing accepted');
  process.env.WHATSAPP_APP_SECRET = 'meta-app-secret';
  assert.equal((await hook(statuses({ id: 'wamid.1', status: 'read' }))).status, 401);
  assert.equal((await hook(statuses({ id: 'wamid.1', status: 'read' }), 'wrong')).status, 401);
  assert.equal((await hook(statuses({ id: 'wamid.1', status: 'read' }, { id: 'wamid.1', status: 'delivered' }, { id: 'wamid.2', status: 'failed', errors: [{ title: 'Number not on WhatsApp' }] }), 'meta-app-secret')).body.statuses, 2);
  const after = await ok('GET', '/notifications', S.e);
  assert.ok(after.some((n) => n.waStatus === 'read') && after.some((n) => n.waStatus === 'failed' && n.waError === 'Number not on WhatsApp'));
  assert.deepEqual(await deliverWhatsApp(db), { sent: 0, failed: 0 }, 'a final failure from Meta is not sent again');
  process.env.WHATSAPP_VERIFY_TOKEN = 'verify-me';
  assert.equal((await call('GET', '/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=4242', null)).body, 4242);
  assert.equal((await call('GET', '/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=4242', null)).status, 403);

  // Without the plan feature nothing goes out; a STOP reply withdraws consent for good.
  const open = (await ok('GET', `/invoices?memberId=${yes.id}`, S.e))[0];
  await ok('PUT', `/platform/gyms/${gym.id}`, S.admin, { saasPlanId: plans.find((p) => p.code === 'starter').id });
  await ok('POST', `/invoices/${open.id}/payments`, S.e, { amount: 100, method: 'Cash' });
  assert.deepEqual(await deliverWhatsApp(db), { sent: 0, failed: 0 });
  assert.equal((await ok('GET', '/gym', S.e)).whatsappConfigured, false);
  assert.equal((await hook({ entry: [{ changes: [{ value: { messages: [{ from: '919876543210', text: { body: ' Stop ' } }] } }] }] }, 'meta-app-secret')).body.optOuts, 1);
  assert.equal((await ok('GET', `/members/${yes.id}`, S.e)).whatsappOptIn, false);
  await ok('PUT', `/platform/gyms/${gym.id}`, S.admin, { saasPlanId: plans.find((p) => p.code === 'premium').id });
  assert.deepEqual(await deliverWhatsApp(db), { sent: 0, failed: 0 });
  // Agreeing again later only covers messages created from then on.
  await ok('PUT', `/members/${yes.id}`, S.e, { whatsappOptIn: true });
  assert.deepEqual(await deliverWhatsApp(db), { sent: 0, failed: 0 });

  // Test message: platform admin only.
  assert.equal((await call('POST', '/platform/whatsapp/test', S.e, { to: '9876543210' })).status, 403);
  await ok('POST', '/platform/whatsapp/test', S.admin, { to: '9876543210' });
  assert.deepEqual([sent.at(-1).template, sent.at(-1).to, sent.at(-1).lang], ['hello_world', '919876543210', 'en_US']);
  setWhatsAppSender(null);
  delete process.env.WHATSAPP_APP_SECRET; delete process.env.WHATSAPP_VERIFY_TOKEN;
});

test('33. SMS: consent, plan and a registered DLT template required, sent once with retries', async () => {
  assert.deepEqual(await deliverSms(db), { sent: 0, failed: 0 }, 'not configured: nothing is attempted or faked');
  const plan = (await ok('GET', '/plans', S.e)).find((p) => p.name === 'Monthly');
  const yes = await ok('POST', '/members', S.e, { name: 'Sana Sms', phone: '98111 22233', smsOptIn: true });
  const no = await ok('POST', '/members', S.e, { name: 'Nope Sms', phone: '9811122244' });
  for (const m of [yes, no]) await ok('POST', `/members/${m.id}/memberships`, S.e, { planId: plan.id, amountPaid: 400, method: 'Cash' });

  const sent = [];
  let failing = true;
  setSmsSender(async (m) => { if (failing && m.template === 'payment_received') throw new Error('throttled'); sent.push(m); return { id: `sms.${sent.length}` }; });
  process.env.SMS_SENDER_ID = 'BDYBLD';
  assert.deepEqual(await deliverSms(db), { sent: 0, failed: 0 }, 'Indian numbers: nothing goes out without DLT IDs');
  Object.assign(process.env, { SMS_DLT_ENTITY_ID: '1101', SMS_DLT_TEMPLATE_WELCOME_MEMBER: '2001', SMS_DLT_TEMPLATE_PAYMENT_RECEIVED: '2002' });
  assert.deepEqual(await deliverSms(db), { sent: 1, failed: 1 });
  assert.deepEqual(sent[0], { to: '919811122233', template: 'welcome_member', text: 'Welcome to Epsilon Gym, Sana Sms! Your membership account has been created. See you at the gym. - Bodybuilder', entityId: '1101', templateId: '2001' });
  failing = false;
  assert.deepEqual(await deliverSms(db), { sent: 1, failed: 0 }, 'the failure is retried');
  assert.match(sent[1].text, /^Hi Sana Sms, we have received your payment of Rs 400 at Epsilon Gym\. Your receipt number is RCP-\S+\. Thank you\. - Bodybuilder$/);
  process.env.SMS_DLT_TEMPLATE_PAYMENT_REMINDER = '2003'; // a template registered later still goes out
  assert.deepEqual(await deliverSms(db), { sent: 1, failed: 0 });
  assert.match(sent[2].text, /^Hi Sana Sms, Rs 1,000 is due for Monthly on /);
  assert.ok(sent.every((m) => /^[\x20-\x7E]+$/.test(m.text)), 'plain characters only');
  assert.deepEqual(await deliverSms(db), { sent: 0, failed: 0 }, 'and nothing is sent twice');
  const list = await ok('GET', '/notifications', S.e);
  assert.ok(list.filter((n) => n.memberName === 'Nope Sms').every((n) => n.smsStatus === null), 'no consent: no SMS');
  assert.equal(list.filter((n) => n.memberName === 'Sana Sms' && n.smsStatus === 'sent').length, 3);

  // Consent withdrawn, or a plan without SMS: nothing goes out.
  const open = (await ok('GET', `/invoices?memberId=${yes.id}`, S.e))[0];
  await ok('PUT', `/members/${yes.id}`, S.e, { smsOptIn: false });
  await ok('POST', `/invoices/${open.id}/payments`, S.e, { amount: 100, method: 'Cash' });
  assert.deepEqual(await deliverSms(db), { sent: 0, failed: 0 });
  await ok('PUT', `/members/${yes.id}`, S.e, { smsOptIn: true });
  assert.equal((await ok('GET', '/gym', S.e)).smsConfigured, true);
  const plans = await ok('GET', '/platform/plans', S.admin);
  const gym = (await ok('GET', '/platform/gyms', S.admin)).find((g) => g.name === 'Epsilon Gym');
  await ok('PUT', `/platform/gyms/${gym.id}`, S.admin, { saasPlanId: plans.find((p) => p.code === 'starter').id });
  await ok('POST', `/invoices/${open.id}/payments`, S.e, { amount: 100, method: 'Cash' });
  assert.deepEqual(await deliverSms(db), { sent: 0, failed: 0 });
  assert.equal((await ok('GET', '/gym', S.e)).smsConfigured, false);

  // Platform console: the texts to register, and a test message for the platform admin only.
  const status = await ok('GET', '/platform/sms', S.admin);
  assert.equal(status.templates.length, 5);
  assert.deepEqual(status.templates.find((t) => t.name === 'welcome_member'), { name: 'welcome_member', dltText: 'Welcome to {#var#}, {#var#}! Your membership account has been created. See you at the gym. - Bodybuilder', idSet: true });
  assert.equal((await call('POST', '/platform/sms/test', S.e, { to: '9876543210' })).status, 403);
  assert.equal((await call('POST', '/platform/sms/test', S.admin, { to: '9876543210', template: 'payment_overdue' })).status, 400, 'no DLT ID for that template');
  await ok('POST', '/platform/sms/test', S.admin, { to: '9876543210' });
  assert.deepEqual([sent.at(-1).template, sent.at(-1).to], ['welcome_member', '919876543210']);
  setSmsSender(null);
  for (const k of Object.keys(process.env)) if (k.startsWith('SMS_')) delete process.env[k];
});

test('34. Subscription paid online: only the signed platform webhook extends a plan, once, and a locked gym can still pay', async () => {
  assert.equal((await ok('GET', '/gym', S.e)).subscription.payOnline, false);
  assert.equal((await call('POST', '/gym/subscription/pay-link', S.e, { cycle: 'monthly' })).status, 400, 'not configured: no link is offered');
  const links = [];
  setSubscriptionGateway(async (l) => { links.push(l); return { id: `plink_${links.length}`, url: `https://rzp.test/${links.length}` }; });
  assert.equal((await ok('GET', '/gym', S.e)).subscription.payOnline, false, 'keys without a webhook secret are not enough');
  process.env.PLATFORM_RZP_WEBHOOK_SECRET = 'plat-secret';
  const before = (await ok('GET', '/gym', S.e)).subscription;
  assert.equal(before.payOnline, true);
  const pro = (await ok('GET', '/platform/plans', S.admin)).find((p) => p.code === 'professional');
  const made = await ok('POST', '/gym/subscription/pay-link', S.e, { planId: pro.id, cycle: 'yearly' });
  assert.deepEqual([made.url, made.amount, links[0].amount], ['https://rzp.test/1', 28999, 28999]);
  assert.equal((await ok('GET', '/gym', S.e)).subscription.planName, before.planName, 'creating a link changes nothing');

  const hook = (linkId, payId, rupees, secret) => { const raw = JSON.stringify({ event: 'payment_link.paid', payload: { payment_link: { entity: { id: linkId } }, payment: { entity: { id: payId, amount: rupees * 100, method: 'upi' } } } }); return call('POST', '/webhooks/razorpay-platform', null, raw, secret ? { 'X-Razorpay-Signature': crypto.createHmac('sha256', secret).update(raw).digest('hex') } : {}); };
  assert.equal((await hook('plink_1', 'pay_1', 28999)).status, 401);
  assert.equal((await hook('plink_1', 'pay_1', 28999, 'wrong')).status, 401);
  assert.equal((await hook('plink_1', 'pay_0', 100, 'plat-secret')).body.unapplied, true, 'a smaller payment is not accepted for the plan');
  assert.equal((await hook('plink_unknown', 'pay_x', 28999, 'plat-secret')).body.ignored, true);
  assert.equal((await ok('GET', '/gym', S.e)).subscription.planName, before.planName);
  assert.equal((await hook('plink_1', 'pay_1', 28999, 'plat-secret')).body.duplicate, false);
  const after = (await ok('GET', '/gym', S.e)).subscription;
  assert.deepEqual([after.planName, after.state, after.billingCycle], ['Professional', 'active', 'yearly']);
  assert.ok(after.ends >= addDays(today(), 364), 'one year added');
  assert.deepEqual([after.payments[0].amount, after.payments[0].method, after.payments.length], [28999, 'Online (upi)', before.payments.length + 1]);
  assert.equal((await hook('plink_1', 'pay_1', 28999, 'plat-secret')).body.duplicate, true);
  const again = (await ok('GET', '/gym', S.e)).subscription;
  assert.deepEqual([again.ends, again.payments.length], [after.ends, after.payments.length], 'a repeated webhook changes nothing');

  // Expired past the grace period: everything is read-only except paying to renew.
  await db.q("UPDATE gyms SET subscription_ends = '2020-01-01' WHERE name = 'Epsilon Gym'");
  assert.equal((await call('POST', '/members', S.e, { name: 'Too Late' })).status, 402);
  const renew = await ok('POST', '/gym/subscription/pay-link', S.e, { cycle: 'monthly' });
  assert.equal(renew.amount, 2999);
  await hook('plink_2', 'pay_2', 2999, 'plat-secret');
  assert.equal((await ok('GET', '/gym', S.e)).subscription.state, 'active');
  await ok('POST', '/members', S.e, { name: 'Back Again' });

  assert.equal((await call('GET', '/platform/subscription-gateway', S.e)).status, 403);
  const status = await ok('GET', '/platform/subscription-gateway', S.admin);
  assert.deepEqual([status.configured, status.links.length, status.links[0].status], [true, 2, 'paid']);
  setSubscriptionGateway(null);
  delete process.env.PLATFORM_RZP_WEBHOOK_SECRET;
});

test('35. Autopay: a mandate changes nothing until the signed webhook reports a debit; each debit extends the plan once; the owner can stop it', async () => {
  const calls = [];
  setAutopayApi(async (method, path, body) => {
    calls.push({ path, body });
    if (path === '/plans') return { id: 'plan_x' };
    if (path === '/subscriptions') return { id: `sub_${calls.filter((c) => c.path === '/subscriptions').length}`, short_url: 'https://rzp.test/sub' };
    return { id: path.split('/')[2], status: 'cancelled' };
  });
  process.env.PLATFORM_RZP_WEBHOOK_SECRET = 'plat-secret';
  const sub = async () => (await ok('GET', '/gym', S.e)).subscription;
  const before = await sub();
  assert.equal(before.autopay, null);
  assert.equal((await call('POST', '/gym/subscription/autopay', S.tina, { cycle: 'monthly' })).status, 403, 'only the owner');

  // A paid-up gym is first debited on the day its current period ends.
  const made = await ok('POST', '/gym/subscription/autopay', S.e, { cycle: 'monthly' });
  assert.deepEqual([made.url, made.amount, made.firstCharge], ['https://rzp.test/sub', 2999, before.ends]);
  const sent = calls.find((c) => c.path === '/subscriptions').body;
  assert.deepEqual([sent.plan_id, sent.start_at, calls[0].body.item.amount], ['plan_x', Date.parse(`${before.ends}T04:30:00Z`) / 1000, 299900]);
  assert.deepEqual([(await sub()).autopay.status, (await sub()).ends], ['created', before.ends], 'asking for a mandate changes nothing');
  // Asking again withdraws the request that was never approved, and reuses the plan at the gateway.
  await ok('POST', '/gym/subscription/autopay', S.e, { cycle: 'monthly' });
  assert.deepEqual(calls.map((c) => c.path), ['/plans', '/subscriptions', '/subscriptions/sub_1/cancel', '/subscriptions']);

  const hook = (event, subId, status, pay, secret = 'plat-secret') => {
    const raw = JSON.stringify({ event, payload: { subscription: { entity: { id: subId, status } }, ...(pay ? { payment: { entity: { id: pay[0], amount: pay[1] * 100, method: 'upi' } } } : {}) } });
    return call('POST', '/webhooks/razorpay-platform', null, raw, secret ? { 'X-Razorpay-Signature': crypto.createHmac('sha256', secret).update(raw).digest('hex') } : {});
  };
  assert.equal((await hook('subscription.charged', 'sub_2', 'active', ['pay_a1', 2999], null)).status, 401);
  assert.equal((await hook('subscription.charged', 'sub_other_product', 'active', ['pay_zz', 2999])).body.ignored, true);
  assert.equal((await hook('subscription.charged', 'sub_1', 'active', ['pay_old', 2999])).body.duplicate, false, 'money taken on a withdrawn mandate is still credited');
  const credited = await sub();
  assert.equal(credited.ends, addMonths(before.ends, 1));
  assert.equal(credited.autopay.status, 'created', 'a late event does not reopen the withdrawn mandate');

  await hook('subscription.authenticated', 'sub_2', 'authenticated');
  assert.deepEqual([(await sub()).autopay.status, (await sub()).ends], ['active', credited.ends], 'approval alone extends nothing');
  assert.equal((await call('POST', '/gym/subscription/autopay', S.e, { cycle: 'monthly' })).status, 409);
  assert.equal((await hook('subscription.charged', 'sub_2', 'active', ['pay_small', 5])).body.unapplied, true);
  assert.equal((await sub()).ends, credited.ends);
  assert.equal((await hook('subscription.charged', 'sub_2', 'active', ['pay_a1', 2999])).body.duplicate, false);
  const one = await sub();
  assert.deepEqual([one.ends, one.payments[0].method, one.payments[0].amount], [addMonths(before.ends, 2), 'Autopay (upi)', 2999]);
  assert.equal((await hook('subscription.charged', 'sub_2', 'active', ['pay_a1', 2999])).body.duplicate, true);
  assert.deepEqual([(await sub()).ends, (await sub()).payments.length], [one.ends, one.payments.length], 'a repeated webhook changes nothing');
  await hook('subscription.charged', 'sub_2', 'active', ['pay_a2', 2999]);
  assert.equal((await sub()).ends, addMonths(before.ends, 3), 'the next debit extends again');
  await hook('subscription.pending', 'sub_2', 'pending');
  assert.equal((await sub()).autopay.status, 'pending');

  const mandates = (await ok('GET', '/platform/subscription-gateway', S.admin)).mandates;
  assert.deepEqual([mandates[0].status, mandates[0].amount, Boolean(mandates[0].lastCharged)], ['pending', 2999, true]);

  // A locked gym can still set up or stop autopay; another gym cannot stop this one.
  assert.equal((await call('POST', '/gym/subscription/autopay/cancel', S.a)).status, 404);
  await ok('POST', '/gym/subscription/autopay/cancel', S.e);
  assert.equal(calls.at(-1).path, '/subscriptions/sub_2/cancel');
  assert.equal((await sub()).autopay, null);
  await hook('subscription.activated', 'sub_2', 'active');
  assert.equal((await sub()).autopay, null, 'a late event does not switch autopay back on');
  assert.equal((await sub()).ends, addMonths(before.ends, 3), 'stopping keeps the time already paid for');
  setAutopayApi(null);
  delete process.env.PLATFORM_RZP_WEBHOOK_SECRET;
});

test('36. Mobile app links: the phone is told which app owns the links only once the fingerprint and team are set', async () => {
  const site = base.replace(/\/api$/, '');
  const get = async (path) => (await fetch(site + path)).json();
  assert.deepEqual(await get('/.well-known/assetlinks.json'), []);
  assert.deepEqual((await get('/.well-known/apple-app-site-association')).applinks.details, []);

  const print = Array(32).fill('AB').join(':');
  process.env.ANDROID_APP_CERT_SHA256 = `${print.toLowerCase()}, not-a-fingerprint`;
  process.env.APPLE_TEAM_ID = 'ABCDE12345';
  const [link] = await get('/.well-known/assetlinks.json');
  assert.equal(link.target.package_name, 'in.xolnet.bodybuilder');
  assert.deepEqual(link.target.sha256_cert_fingerprints, [print], 'badly formed values are dropped');
  const [detail] = (await get('/.well-known/apple-app-site-association')).applinks.details;
  assert.deepEqual(detail.appIDs, ['ABCDE12345.in.xolnet.bodybuilder']);
  assert.ok(detail.components.some((c) => c['/'] === '/checkin/*'));
  delete process.env.ANDROID_APP_CERT_SHA256;
  delete process.env.APPLE_TEAM_ID;
});
