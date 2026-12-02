import { createDb } from './db.js';
import { createApp } from './app.js';
import { seed } from './seed.js';
import { runReminders, runAutoRenewals } from './lib.js';
import { deliverPending } from './mail.js';

const db = await createDb();
await seed(db);

// Hourly jobs: renewal invoices, then reminders, then email copies. Each is idempotent, so overlapping runs are harmless.
const remind = async () => {
  try {
    const renewed = await runAutoRenewals(db);
    const created = await runReminders(db);
    const mail = await deliverPending(db);
    if (renewed || created || mail.sent || mail.failed) console.log(`[jobs] renewals ${renewed}, reminders ${created}, emails sent ${mail.sent}, failed ${mail.failed}`);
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
