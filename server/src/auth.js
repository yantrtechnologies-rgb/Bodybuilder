import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './db.js';

// Signing/encryption key: from the environment, or generated once and kept beside the local database.
function loadSecret() {
  if (process.env.AUTH_SECRET && process.env.AUTH_SECRET.length >= 16) return process.env.AUTH_SECRET;
  if (process.env.NODE_ENV === 'production') throw new Error('AUTH_SECRET (16+ characters) must be set in production');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const file = path.join(DATA_DIR, 'secret.key');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const secret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}
const SECRET = loadSecret();
const TOKEN_DAYS = 30;

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') };
}
export function verifyPassword(password, salt, hash) {
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}
export const randomToken = (bytes = 16) => crypto.randomBytes(bytes).toString('base64url');

const sign = (body) => crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
export const safeEqual = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// The token carries a fingerprint of the password hash, so changing a password signs out old sessions.
export function signToken(user) {
  const body = Buffer.from(JSON.stringify({ uid: user.id, fp: user.passwordHash.slice(0, 12), exp: Date.now() + TOKEN_DAYS * 864e5 })).toString('base64url');
  return `${body}.${sign(body)}`;
}
export function readToken(token) {
  const [body, mac] = String(token || '').split('.');
  if (!body || !mac || !safeEqual(mac, sign(body))) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    return payload.exp > Date.now() ? payload : null;
  } catch {
    return null;
  }
}

// Payment-gateway credentials are encrypted at rest (AES-256-GCM).
const KEY = crypto.createHash('sha256').update(`enc:${SECRET}`).digest();
export function encrypt(text) {
  if (!text) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const data = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64url')).join('.');
}
export function decrypt(blob) {
  if (!blob) return null;
  try {
    const [iv, tag, data] = blob.split('.').map((s) => Buffer.from(s, 'base64url'));
    const decipher = crypto.createDecipheriv('aes-256-gcm', KEY, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

// ---------- roles ----------
export const STAFF_ROLES = ['owner', 'manager', 'receptionist', 'trainer'];
const PERMS = {
  owner: ['*'],
  manager: ['members.read', 'members.write', 'members.delete', 'billing.read', 'billing.write', 'billing.refund', 'attendance', 'attendance.override', 'leads', 'coaching', 'reports', 'dashboard.finance', 'plans.read', 'notifications', 'classes', 'pt', 'finance', 'shop', 'shop.manage', 'equipment', 'marketing', 'analytics'],
  receptionist: ['members.read', 'members.write', 'billing.read', 'billing.write', 'attendance', 'leads', 'plans.read', 'classes', 'shop', 'equipment'],
  trainer: ['members.read', 'coaching', 'plans.read', 'classes', 'pt', 'equipment'],
  member: [],
};
export const can = (role, perm) => { const list = PERMS[role] || []; return list.includes('*') || list.includes(perm); };
export const permsFor = (role) => PERMS[role] || [];
