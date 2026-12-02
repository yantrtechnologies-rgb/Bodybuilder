import { createDb } from './db.js';
import { createApp } from './app.js';
import { seed, upgrade } from './seed.js';
import { runReminders, runAutoRenewals } from './lib.js';
import { deliverPending } from './mail.js';
import { deliverWhatsApp } from './whatsapp.js';
import { deliverSms } from './sms.js';

const db = await createDb();
await seed(db);
await upgrade(db);

// Hourly jobs: renewal invoices, then reminders, then email, WhatsApp and SMS copies. Each is idempotent, so overlapping runs are harmless.
// A short lease in the database means that with several instances running, only one does each run.
const claim = async (name, ms) => Boolean(await db.one(
  'INSERT INTO job_locks (name, until) VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET until = EXCLUDED.until WHERE job_locks.until < $3 RETURNING name',
  [name, new Date(Date.now() + ms).toISOString(), new Date().toISOString()],
));
const remind = async () => {
  try {
    if (!(await claim('hourly-jobs', 10 * 60_000))) return;
    await db.q('DELETE FROM rate_limits WHERE at < $1', [Date.now() - 864e5]);
    const renewed = await runAutoRenewals(db);
    const created = await runReminders(db);
    const mail = await deliverPending(db);
    const wa = await deliverWhatsApp(db);
    const sms = await deliverSms(db);
    if (renewed || created || mail.sent || mail.failed || wa.sent || wa.failed || sms.sent || sms.failed) console.log(`[jobs] renewals ${renewed}, reminders ${created}, emails sent ${mail.sent}, failed ${mail.failed}, WhatsApp sent ${wa.sent}, failed ${wa.failed}, SMS sent ${sms.sent}, failed ${sms.failed}`);
  } catch (err) {
    console.error('[jobs]', err.message);
  }
};
remind();
setInterval(remind, 60 * 60_000).unref();

const port = Number(process.env.PORT) || 5000;
const server = createApp(db).listen(port, () => console.log(`[api] Bodybuilder listening on http://localhost:${port} (${process.env.DATABASE_URL ? 'PostgreSQL' : 'embedded PGlite'})`));

const stop = () => server.close(() => db.close().finally(() => process.exit(0)));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
