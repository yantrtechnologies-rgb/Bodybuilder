// Outgoing WhatsApp messages through Meta's WhatsApp Business Platform (Cloud API).
// One platform sender number serves every gym; each message names the gym in its text.
// Only approved templates are sent, only to members who agreed, and nothing is ever
// reported as sent unless Meta accepted it. Delivery and read receipts arrive by webhook.
import crypto from 'node:crypto';
import { now } from './dates.js';

let transport = null; // tests inject one with setWhatsAppSender()
export const setWhatsAppSender = (fn) => { transport = fn; };

const env = (k) => (process.env[k] || '').trim();
export const whatsappConfigured = () => Boolean(transport || (env('WHATSAPP_TOKEN') && env('WHATSAPP_PHONE_NUMBER_ID')));
/** The sender number as members see it, for display only. */
export const whatsappSender = () => env('WHATSAPP_DISPLAY_NUMBER') || null;

/** Templates the app knows how to fill, with the number of {{n}} placeholders in each body. See docs/WHATSAPP.md. */
export const TEMPLATES = { payment_reminder: 4, payment_overdue: 4, payment_received: 4, membership_expiring: 3, welcome_member: 3 };

/** Digits in international format without "+", or null when the number cannot be a mobile number. */
export function toWaNumber(phone, defaultCountry = env('WHATSAPP_DEFAULT_COUNTRY') || '91') {
  let d = String(phone ?? '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = defaultCountry + d;
  return d.length >= 11 && d.length <= 15 ? d : null;
}

// Meta rejects parameters containing new lines, tabs or runs of spaces.
const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) || '-';

export async function sendTemplate({ to, template, params, lang }) {
  if (transport) return transport({ to, template, params, lang });
  if (!whatsappConfigured()) throw new Error('WhatsApp is not configured');
  const res = await fetch(`https://graph.facebook.com/${env('WHATSAPP_API_VERSION') || 'v23.0'}/${env('WHATSAPP_PHONE_NUMBER_ID')}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env('WHATSAPP_TOKEN')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp', to, type: 'template',
      template: { name: template, language: { code: lang }, ...(params.length ? { components: [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text })) }] } : {}) },
    }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`WhatsApp answered ${res.status}: ${String(body?.error?.message ?? 'no details').slice(0, 200)}`);
  return { id: body?.messages?.[0]?.id ?? null };
}

const MAX_ATTEMPTS = 3;
const fmtDate = (iso) => { const d = new Date(`${iso}T00:00:00Z`); return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); };

/** Turns the stored parameter list into text. Names are filled in at send time so a corrected name is used. */
function fill(params, row) {
  return params.map((p) => {
    if (p === '{member}') return clean(row.memberName);
    if (p === '{gym}') return clean(row.gymName);
    if (p === '{code}') return clean(row.memberCode);
    if (p && typeof p === 'object' && 'money' in p) return clean(`${row.currency}${Number(p.money).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
    if (p && typeof p === 'object' && 'date' in p) return clean(fmtDate(p.date));
    return clean(p);
  });
}

/**
 * Sends a WhatsApp copy of each recent notification that maps to an approved template, to members
 * who agreed to WhatsApp, in gyms whose subscription includes it. One delivery row per notification
 * makes repeated runs safe; failures keep their reason and are retried, up to three attempts.
 */
export async function deliverWhatsApp(db) {
  if (!whatsappConfigured()) return { sent: 0, failed: 0 };
  const since = new Date(Date.now() - 3 * 864e5).toISOString();
  const fresh = await db.q(
    `SELECT n.id, n.gym_id, m.phone FROM notifications n JOIN members m ON m.id = n.member_id
     JOIN gyms g ON g.id = n.gym_id JOIN saas_plans sp ON sp.id = g.saas_plan_id
     WHERE n.wa_template IS NOT NULL AND n.created_at >= $1 AND m.whatsapp_opt_in AND m.phone IS NOT NULL AND n.created_at >= COALESCE(m.whatsapp_opt_in_at, '')
       AND g.status = 'active' AND sp.features @> '["whatsapp"]'::jsonb
       AND NOT EXISTS (SELECT 1 FROM deliveries d WHERE d.notification_id = n.id AND d.channel = 'whatsapp')`,
    [since],
  );
  for (const n of fresh) {
    const to = toWaNumber(n.phone);
    if (!to) continue; // not a usable mobile number: nothing is queued, so fixing the number later still works
    await db.q("INSERT INTO deliveries (gym_id, notification_id, channel, recipient, status, attempts, updated_at) VALUES ($1, $2, 'whatsapp', $3, 'queued', 0, $4) ON CONFLICT (notification_id, channel) DO NOTHING", [n.gymId, n.id, to, now()]);
  }
  const due = await db.q(
    `SELECT d.id, d.recipient, n.wa_template, n.wa_params, m.name AS member_name, m.code AS member_code, m.whatsapp_opt_in, g.name AS gym_name, g.currency FROM deliveries d
     JOIN notifications n ON n.id = d.notification_id JOIN members m ON m.id = n.member_id JOIN gyms g ON g.id = d.gym_id
     WHERE d.channel = 'whatsapp' AND d.status IN ('queued', 'failed') AND d.attempts < $1 ORDER BY d.id LIMIT 200`,
    [MAX_ATTEMPTS],
  );
  const out = { sent: 0, failed: 0 };
  const lang = env('WHATSAPP_LANG') || 'en';
  for (const d of due) {
    if (!d.whatsappOptIn) { // agreed when queued, withdrew before it went out
      await db.q("UPDATE deliveries SET status = 'cancelled', error = 'Member opted out', updated_at = $1 WHERE id = $2", [now(), d.id]);
      continue;
    }
    try {
      const sent = await sendTemplate({ to: d.recipient, template: d.waTemplate, params: fill(JSON.parse(d.waParams || '[]'), d), lang });
      await db.q("UPDATE deliveries SET status = 'sent', attempts = attempts + 1, error = NULL, provider_id = $1, updated_at = $2 WHERE id = $3", [sent?.id ?? null, now(), d.id]);
      out.sent++;
    } catch (err) {
      await db.q("UPDATE deliveries SET status = 'failed', attempts = attempts + 1, error = $1, updated_at = $2 WHERE id = $3", [String(err.message).slice(0, 300), now(), d.id]);
      out.failed++;
    }
  }
  return out;
}

// ---------- webhook (delivery receipts and opt-out replies) ----------
/** Meta signs every webhook body with the app secret. Without the secret set, nothing is accepted. */
export function validSignature(rawBody, header) {
  const secret = env('WHATSAPP_APP_SECRET');
  if (!secret) return false;
  const expected = `sha256=${crypto.createHmac('sha256', secret).update(rawBody ?? '').digest('hex')}`;
  const given = String(header ?? '');
  return given.length === expected.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

const RANK = { sent: 1, delivered: 2, read: 3 };
const STOP_WORDS = new Set(['stop', 'unsubscribe', 'opt out', 'optout', 'cancel']);

export async function handleWebhook(db, body) {
  const out = { statuses: 0, optOuts: 0 };
  for (const entry of body?.entry ?? []) for (const change of entry?.changes ?? []) {
    const v = change?.value ?? {};
    for (const s of v.statuses ?? []) {
      const row = s?.id && (await db.one("SELECT id, status FROM deliveries WHERE channel = 'whatsapp' AND provider_id = $1", [String(s.id)]));
      if (!row) continue;
      if (s.status === 'failed') {
        // attempts is set to the limit: Meta has given a final answer, so it is not sent again.
        const reason = s.errors?.[0]?.title ?? s.errors?.[0]?.message ?? 'Not delivered';
        await db.q("UPDATE deliveries SET status = 'failed', attempts = $1, error = $2, updated_at = $3 WHERE id = $4", [MAX_ATTEMPTS, String(reason).slice(0, 300), now(), row.id]);
        out.statuses++;
      } else if (RANK[s.status] && RANK[s.status] > (RANK[row.status] ?? 0)) { // receipts can arrive out of order
        await db.q('UPDATE deliveries SET status = $1, updated_at = $2 WHERE id = $3', [s.status, now(), row.id]);
        out.statuses++;
      }
    }
    for (const msg of v.messages ?? []) {
      const text = String(msg?.text?.body ?? msg?.button?.text ?? '').trim().toLowerCase();
      const from = String(msg?.from ?? '').replace(/\D/g, '');
      if (!STOP_WORDS.has(text) || from.length < 10) continue;
      // The same person may be a member of more than one gym; a STOP applies to all of them.
      const rows = await db.q("UPDATE members SET whatsapp_opt_in = FALSE, whatsapp_opt_in_at = NULL WHERE whatsapp_opt_in AND right(regexp_replace(COALESCE(phone, ''), '\\D', '', 'g'), 10) = $1 RETURNING id, gym_id, name", [from.slice(-10)]);
      for (const m of rows) await db.q('INSERT INTO audit_logs (gym_id, user_name, action, detail, at) VALUES ($1, $2, $3, $4, $5)', [m.gymId, 'system', 'member.whatsapp_opt_out', `${m.name} replied STOP on WhatsApp`, now()]);
      out.optOuts += rows.length;
    }
  }
  return out;
}
