// Outgoing email through Amazon SES, sent from the address in EMAIL_FROM. On AWS the server's own role
// is the credential, so there is no key to keep. (RESEND_API_KEY, if set, sends through Resend instead.)
// Nothing is ever reported as sent unless the provider accepted it.
import { now } from './dates.js';

let transport = null; // tests can inject one with setMailer()
export const setMailer = (fn) => { transport = fn; };

const env = (k) => (process.env[k] || '').trim();
export const emailConfigured = () => Boolean(transport || env('EMAIL_FROM'));

let ses = null; // created on first use
export async function sendEmail({ to, subject, text, fromName }) {
  if (transport) return transport({ to, subject, text, fromName });
  if (!emailConfigured()) throw new Error('Email is not configured');
  const from = `${(fromName || 'Bodybuilder').replace(/[<>"\r\n]/g, '')} <${env('EMAIL_FROM')}>`;
  if (env('RESEND_API_KEY')) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text }),
    });
    if (!res.ok) throw new Error(`Email provider answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return;
  }
  if (!ses) {
    const sdk = await import('@aws-sdk/client-sesv2');
    ses = { client: new sdk.SESv2Client({ region: env('EMAIL_AWS_REGION') || env('AWS_REGION') || 'ap-southeast-2' }), Send: sdk.SendEmailCommand };
  }
  await ses.client.send(new ses.Send({
    FromEmailAddress: from, Destination: { ToAddresses: [to] },
    ...(env('EMAIL_REPLY_TO') ? { ReplyToAddresses: [env('EMAIL_REPLY_TO')] } : {}),
    Content: { Simple: { Subject: { Data: subject, Charset: 'UTF-8' }, Body: { Text: { Data: text, Charset: 'UTF-8' } } } },
  }));
}

const MAX_ATTEMPTS = 3;

/**
 * Emails a copy of each recent in-app notification to members who have an email address.
 * One delivery row per notification makes this safe to run repeatedly; failures are
 * recorded with the reason and retried on later runs, up to three attempts.
 */
export async function deliverPending(db) {
  if (!emailConfigured()) return { sent: 0, failed: 0 };
  const since = new Date(Date.now() - 3 * 864e5).toISOString();
  await db.q(
    `INSERT INTO deliveries (gym_id, notification_id, channel, recipient, status, attempts, updated_at)
     SELECT n.gym_id, n.id, 'email', m.email, 'queued', 0, $2 FROM notifications n JOIN members m ON m.id = n.member_id
     WHERE m.email IS NOT NULL AND n.created_at >= $1 ON CONFLICT (notification_id, channel) DO NOTHING`,
    [since, now()],
  );
  const due = await db.q(
    `SELECT d.id, d.recipient, d.attempts, n.title, n.body, g.name AS gym_name FROM deliveries d
     JOIN notifications n ON n.id = d.notification_id JOIN gyms g ON g.id = d.gym_id
     WHERE d.channel = 'email' AND d.status IN ('queued', 'failed') AND d.attempts < $1 ORDER BY d.id LIMIT 200`,
    [MAX_ATTEMPTS],
  );
  const out = { sent: 0, failed: 0 };
  for (const d of due) {
    try {
      await sendEmail({ to: d.recipient, subject: `${d.title} — ${d.gymName}`, text: `${d.body}\n\n— ${d.gymName}`, fromName: d.gymName });
      await db.q("UPDATE deliveries SET status = 'sent', attempts = attempts + 1, error = NULL, updated_at = $1 WHERE id = $2", [now(), d.id]);
      out.sent++;
    } catch (err) {
      await db.q("UPDATE deliveries SET status = 'failed', attempts = attempts + 1, error = $1, updated_at = $2 WHERE id = $3", [String(err.message).slice(0, 300), now(), d.id]);
      out.failed++;
    }
  }
  return out;
}
