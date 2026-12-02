// Outgoing SMS through AWS End User Messaging (SMS). One platform sender ID serves every gym;
// each message names the gym in its text. In India every SMS must match a template registered
// on a DLT portal, so only the fixed texts below are sent, each with its DLT template ID.
// Nothing is ever reported as sent unless AWS accepted it. See docs/SMS.md.
import { now } from './dates.js';
import { toWaNumber } from './whatsapp.js';

let transport = null; // tests inject one with setSmsSender()
export const setSmsSender = (fn) => { transport = fn; };

const env = (k) => (process.env[k] || '').trim();
/** The sender ID members see (six letters in India), e.g. BDYBLD. */
export const smsSender = () => env('SMS_SENDER_ID') || null;
export const smsConfigured = () => Boolean(smsSender());
const signature = () => env('SMS_SIGNATURE') || 'Bodybuilder';

/**
 * The same notifications that map to WhatsApp templates, as SMS texts. {1}, {2}… are filled per message.
 * The wording registered on the DLT portal must match these exactly, with {#var#} in place of each number.
 */
const TEXTS = {
  payment_reminder: 'Hi {1}, {2} is due for {3} on {4}. Please pay at the front desk or in the member app. - {sign}',
  payment_overdue: 'Hi {1}, your payment of {2} for {3} was due on {4} and is now overdue. Please pay at the front desk or in the member app. - {sign}',
  payment_received: 'Hi {1}, we have received your payment of {2} at {3}. Your receipt number is {4}. Thank you. - {sign}',
  membership_expiring: 'Hi {1}, your membership at {2} ends on {3}. Please renew at the front desk or in the member app. - {sign}',
  welcome_member: 'Welcome to {1}, {2}! Your membership account has been created. See you at the gym. - {sign}',
};
export const SMS_TEMPLATES = Object.keys(TEXTS);
const templateId = (name) => env(`SMS_DLT_TEMPLATE_${name.toUpperCase()}`);
/** The text to register on the DLT portal for one template. */
export const dltText = (name) => TEXTS[name].replace(/\{\d\}/g, '{#var#}').replace('{sign}', signature());
export const smsTemplates = () => SMS_TEMPLATES.map((name) => ({ name, dltText: dltText(name), idSet: Boolean(templateId(name)) }));

const isIndia = (to) => to.startsWith('91') && to.length === 12;
/** Indian numbers need the DLT entity ID and this template's DLT ID; without them carriers drop the message, so it is not attempted. */
export const smsReady = (name, to) => Boolean(TEXTS[name]) && (!isIndia(to) || Boolean(env('SMS_DLT_ENTITY_ID') && templateId(name)));

// A DLT variable holds at most 30 characters. Plain letters keep the message in the cheaper 160-character encoding.
const clean = (v) => String(v ?? '').replace(/₹\s?/g, 'Rs ').replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30).trim() || '-';
const fmtDate = (iso) => { const d = new Date(`${iso}T00:00:00Z`); return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); };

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
export const renderSms = (name, values) => TEXTS[name].replace(/\{(\d)\}/g, (_, n) => values[Number(n) - 1] ?? '-').replace('{sign}', signature());

let aws = null; // the AWS client is loaded on first use; on AWS it signs with the task or instance role
async function awsClient() {
  if (!aws) {
    const sdk = await import('@aws-sdk/client-pinpoint-sms-voice-v2');
    aws = { client: new sdk.PinpointSMSVoiceV2Client({ region: env('SMS_AWS_REGION') || env('AWS_REGION') || 'ap-south-1' }), Send: sdk.SendTextMessageCommand };
  }
  return aws;
}

export async function sendSms({ to, template, text }) {
  if (!smsConfigured()) throw new Error('SMS is not configured');
  if (!smsReady(template, to)) throw new Error(`The DLT entity ID or the DLT template ID for ${template} is not set`);
  if (transport) return transport({ to, template, text, entityId: env('SMS_DLT_ENTITY_ID') || null, templateId: templateId(template) || null });
  const { client, Send } = await awsClient();
  try {
    const out = await client.send(new Send({
      DestinationPhoneNumber: `+${to}`, OriginationIdentity: smsSender(), MessageBody: text, MessageType: 'TRANSACTIONAL',
      ...(env('SMS_CONFIGURATION_SET') ? { ConfigurationSetName: env('SMS_CONFIGURATION_SET') } : {}),
      ...(isIndia(to) ? { DestinationCountryParameters: { IN_ENTITY_ID: env('SMS_DLT_ENTITY_ID'), IN_TEMPLATE_ID: templateId(template) } } : {}),
    }));
    return { id: out?.MessageId ?? null };
  } catch (err) {
    throw new Error(`AWS SMS answered ${err?.name ?? 'an error'}: ${String(err?.message ?? 'no details').slice(0, 200)}`);
  }
}

const MAX_ATTEMPTS = 3;

/**
 * Sends an SMS copy of each recent notification that has a registered text, to members who agreed
 * to SMS, in gyms whose subscription includes it. One delivery row per notification makes repeated
 * runs safe; failures keep their reason and are retried, up to three attempts.
 */
export async function deliverSms(db) {
  if (!smsConfigured()) return { sent: 0, failed: 0 };
  const since = new Date(Date.now() - 3 * 864e5).toISOString();
  const fresh = await db.q(
    `SELECT n.id, n.gym_id, n.wa_template, m.phone FROM notifications n JOIN members m ON m.id = n.member_id
     JOIN gyms g ON g.id = n.gym_id JOIN saas_plans sp ON sp.id = g.saas_plan_id
     WHERE n.wa_template IS NOT NULL AND n.created_at >= $1 AND m.sms_opt_in AND m.phone IS NOT NULL AND n.created_at >= COALESCE(m.sms_opt_in_at, '')
       AND g.status = 'active' AND sp.features @> '["sms"]'::jsonb
       AND NOT EXISTS (SELECT 1 FROM deliveries d WHERE d.notification_id = n.id AND d.channel = 'sms')`,
    [since],
  );
  for (const n of fresh) {
    const to = toWaNumber(n.phone, env('SMS_DEFAULT_COUNTRY') || '91');
    if (!to || !smsReady(n.waTemplate, to)) continue; // nothing is queued, so fixing the number or adding the template ID later still works
    await db.q("INSERT INTO deliveries (gym_id, notification_id, channel, recipient, status, attempts, updated_at) VALUES ($1, $2, 'sms', $3, 'queued', 0, $4) ON CONFLICT (notification_id, channel) DO NOTHING", [n.gymId, n.id, to, now()]);
  }
  const due = await db.q(
    `SELECT d.id, d.recipient, n.wa_template, n.wa_params, m.name AS member_name, m.code AS member_code, m.sms_opt_in, g.name AS gym_name, g.currency FROM deliveries d
     JOIN notifications n ON n.id = d.notification_id JOIN members m ON m.id = n.member_id JOIN gyms g ON g.id = d.gym_id
     WHERE d.channel = 'sms' AND d.status IN ('queued', 'failed') AND d.attempts < $1 ORDER BY d.id LIMIT 200`,
    [MAX_ATTEMPTS],
  );
  const out = { sent: 0, failed: 0 };
  for (const d of due) {
    if (!d.smsOptIn) { // agreed when queued, withdrew before it went out
      await db.q("UPDATE deliveries SET status = 'cancelled', error = 'Member opted out', updated_at = $1 WHERE id = $2", [now(), d.id]);
      continue;
    }
    try {
      const sent = await sendSms({ to: d.recipient, template: d.waTemplate, text: renderSms(d.waTemplate, fill(JSON.parse(d.waParams || '[]'), d)) });
      await db.q("UPDATE deliveries SET status = 'sent', attempts = attempts + 1, error = NULL, provider_id = $1, updated_at = $2 WHERE id = $3", [sent?.id ?? null, now(), d.id]);
      out.sent++;
    } catch (err) {
      await db.q("UPDATE deliveries SET status = 'failed', attempts = attempts + 1, error = $1, updated_at = $2 WHERE id = $3", [String(err.message).slice(0, 300), now(), d.id]);
      out.failed++;
    }
  }
  return out;
}
