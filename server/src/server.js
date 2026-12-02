import { createDb } from './db.js';
import { createApp } from './app.js';
import { seed } from './seed.js';
import { runReminders } from './lib.js';

const db = await createDb();
await seed(db);

// Reminder engine: on start and then hourly. It is idempotent, so overlapping runs are harmless.
const remind = () => runReminders(db).then((n) => n && console.log(`[reminders] created ${n}`)).catch((err) => console.error('[reminders]', err.message));
remind();
setInterval(remind, 60 * 60_000).unref();

const port = Number(process.env.PORT) || 5000;
const server = createApp(db).listen(port, () => console.log(`[api] Bodybuilder listening on http://localhost:${port} (${process.env.DATABASE_URL ? 'PostgreSQL' : 'embedded PGlite'})`));

const stop = () => server.close(() => db.close().finally(() => process.exit(0)));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
