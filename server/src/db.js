import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCHEMA } from './schema.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.DATA_DIR || path.join(here, '..', 'data');

// snake_case columns <-> camelCase JSON, in one place.
const camel = (row) => {
  const out = {};
  for (const k in row) out[k.replace(/_([a-z])/g, (_, c) => c.toUpperCase())] = row[k];
  return out;
};
const clean = (params) => params.map((v) => (v === undefined ? null : v));

function wrap(runner, withTx) {
  const q = async (sql, params = []) => (await runner(sql, clean(params))).rows.map(camel);
  return {
    q,
    one: async (sql, params = []) => (await q(sql, params))[0],
    tx: withTx,
  };
}

/**
 * One interface over two engines:
 *  - DATABASE_URL set  -> a real PostgreSQL server (production, e.g. AWS RDS)
 *  - otherwise         -> PGlite, PostgreSQL embedded in the Node process (local development, tests)
 */
export async function createDb({ url = process.env.DATABASE_URL, memory = false } = {}) {
  let db;
  if (url) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: url, max: 10, ssl: /sslmode=require|rds\.amazonaws\.com/.test(url) ? { rejectUnauthorized: false } : undefined });
    db = wrap((sql, p) => pool.query(sql, p), async (fn) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(wrap((sql, p) => client.query(sql, p), () => { throw new Error('Nested transaction'); }));
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    });
    db.close = () => pool.end();
    await pool.query(SCHEMA);
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    let lite;
    if (memory) lite = new PGlite();
    else {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      lite = new PGlite(path.join(DATA_DIR, 'pg'));
    }
    db = wrap((sql, p) => lite.query(sql, p), (fn) => lite.transaction((tx) => fn(wrap((sql, p) => tx.query(sql, p), () => { throw new Error('Nested transaction'); }))));
    db.close = () => lite.close();
    await lite.exec(SCHEMA);
  }
  return db;
}
