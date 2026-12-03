// Starts the API (with auto-restart) and the Vite dev server together.
// PORT picks the web port (default 5173); API_PORT picks the API port (default 5000).
// Settings in a local .env file (never committed) are passed to the API, e.g. the WhatsApp keys.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const webPort = process.env.PORT || '5173';
const apiPort = process.env.API_PORT || '5000';
// Read here, not with node's --env-file flag: in watch mode that flag makes node watch the whole project folder,
// so the API restarts every time the embedded database writes to server/data.
try { process.loadEnvFile(path.join(root, '.env')); } catch { /* no .env: fine */ }
const run = (args, env) => spawn(process.execPath, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });

const procs = [
  run(['--watch-path=server/src', 'server/src/server.js'], { PORT: apiPort }),
  run(['node_modules/vite/bin/vite.js', '--port', webPort, '--strictPort'], { API_PORT: apiPort }),
];
const stop = () => procs.forEach((p) => p.kill());

procs.forEach((p) => p.on('exit', (code) => { stop(); process.exit(code ?? 0); }));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
