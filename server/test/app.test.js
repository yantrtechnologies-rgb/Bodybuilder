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
const { codeAt } = await import('../src/totp.js');
const { today, addDays } = await import('../src/dates.js');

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
