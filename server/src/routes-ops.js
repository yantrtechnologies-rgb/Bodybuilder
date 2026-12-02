import { can } from './auth.js';
import { today, now, nowTime } from './dates.js';
import { fail, str, num, toId, dateOr, toEmail, requirePerm, requireFeature, audit, notify, getMember, scope, MEMBER_SELECT, decorate, runReminders, runAutoRenewals, accessProblem, SEGMENTS } from './lib.js';
import { deliverPending } from './mail.js';
import { deliverWhatsApp } from './whatsapp.js';
import { deliverSms } from './sms.js';
import { randomToken } from './auth.js';

export const LEAD_STAGES = ['new', 'attempted', 'contacted', 'visit', 'trial_booked', 'trial_done', 'proposal', 'negotiation', 'converted', 'lost'];

export default function opsRoutes(api, db) {
  // ================= attendance & access control =================
  const ATT = 'SELECT a.*, m.name AS member_name, m.code AS member_code FROM attendance a JOIN members m ON m.id = a.member_id';

  async function checkIn(req, m, { date, method, override }) {
    const t = today();
    if (date > t) fail(400, 'You cannot check in for a future date');
    const problem = date === t ? accessProblem(req.gym, m) : null;
    if (problem) {
      if (!(override && can(req.user.role, 'attendance.override'))) fail(403, `${m.name} cannot be checked in. ${problem}`);
      await audit(db, req, 'attendance.override', `${m.name}: ${problem}`);
      method = 'override';
    }
    await db.q('INSERT INTO attendance (gym_id, member_id, date, check_in, method, branch_id) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (member_id, date) DO NOTHING', [req.gymId, m.id, date, date === t ? nowTime() : null, method, req.user.branchId ?? m.branchId ?? null]);
    return db.one(`${ATT} WHERE a.member_id = $1 AND a.date = $2 AND a.gym_id = $3`, [m.id, date, req.gymId]);
  }

  api.get('/attendance', async (req, res) => {
    if (req.user.role !== 'member' && !can(req.user.role, 'attendance') && !can(req.user.role, 'coaching')) fail(403, 'Your role does not allow this.');
    const s = scope(req, req.query.memberId);
    res.json(await db.q(
      `${ATT} WHERE a.gym_id = $1 AND a.date BETWEEN $2 AND $3 AND ($4::int IS NULL OR a.member_id = $4) AND ($5::int IS NULL OR m.trainer_id = $5) ORDER BY a.date DESC, a.check_in DESC NULLS LAST`,
      [req.gymId, dateOr(req.query.from, '0000-01-01'), dateOr(req.query.to, '9999-12-31'), s.memberId, s.trainerId],
    ));
  });

  // Front desk: by member id, or by scanning a digital membership card / typing a membership ID.
  api.post('/attendance', requirePerm('attendance'), async (req, res) => {
    const b = req.body ?? {};
    let id = b.memberId ? toId(b.memberId) : null;
    let method = 'desk';
    if (!id) {
      const code = str(b.code, 60) ?? fail(400, 'Scan a card or choose a member');
      const found = await db.one('SELECT id, (qr_token = $2) AS scanned FROM members WHERE gym_id = $1 AND (qr_token = $2 OR UPPER(code) = UPPER($2))', [req.gymId, code]);
      if (!found) fail(404, 'No member matches that card or membership ID');
      id = found.id;
      if (found.scanned) method = 'qr';
    }
    const m = await getMember(db, req, id);
    res.status(201).json(await checkIn(req, m, { date: dateOr(b.date, today()), method, override: b.override === true }));
  });

  // Members check themselves in by scanning the QR code displayed at the gym.
  api.post('/attendance/self', async (req, res) => {
    if (req.user.role !== 'member' || !req.user.memberId) fail(403, 'Only members can check themselves in');
    if (str(req.body?.token, 60) !== req.gym.checkinToken) fail(400, "Scan the check-in QR code at your gym's front desk.");
    const m = await getMember(db, req, req.user.memberId);
    res.status(201).json(await checkIn(req, m, { date: today(), method: 'self', override: false }));
  });

  api.put('/attendance/:id/checkout', async (req, res) => {
    const row = await db.one('SELECT * FROM attendance WHERE id = $1 AND gym_id = $2', [toId(req.params.id), req.gymId]) ?? fail(404, 'Check-in not found');
    if (req.user.role === 'member' ? row.memberId !== req.user.memberId : !can(req.user.role, 'attendance')) fail(403, 'Your role does not allow this.');
    await db.q('UPDATE attendance SET check_out = $1 WHERE id = $2 AND gym_id = $3', [nowTime(), row.id, req.gymId]);
    res.json({ ...row, checkOut: nowTime() });
  });

  api.delete('/attendance/:id', requirePerm('attendance'), async (req, res) => {
    const gone = await db.one('DELETE FROM attendance WHERE id = $1 AND gym_id = $2 RETURNING member_id, date', [toId(req.params.id), req.gymId]);
    if (gone) await audit(db, req, 'attendance.removed', `Member #${gone.memberId} on ${gone.date}`);
    res.json({ success: true });
  });

  // ================= sales CRM: leads =================
  const leads = [requirePerm('leads'), requireFeature('leads')];
  const LEADS = 'SELECT l.*, u.name AS assigned_name FROM leads l LEFT JOIN users u ON u.id = l.assigned_to';
  const activity = (tx, req, leadId, kind, note) => tx.q('INSERT INTO lead_activities (gym_id, lead_id, kind, note, by_name, at) VALUES ($1, $2, $3, $4, $5, $6)', [req.gymId, leadId, kind, note, req.user.name, now()]);
  const getLead = async (req, id) => (await db.one(`${LEADS} WHERE l.id = $1 AND l.gym_id = $2`, [id, req.gymId])) ?? fail(404, 'Lead not found');

  api.get('/leads', ...leads, async (req, res) => res.json(await db.q(`${LEADS} WHERE l.gym_id = $1 ORDER BY l.updated_at DESC LIMIT 1000`, [req.gymId])));

  api.get('/leads/:id', ...leads, async (req, res) => {
    const lead = await getLead(req, toId(req.params.id));
    res.json({ ...lead, activities: await db.q('SELECT * FROM lead_activities WHERE lead_id = $1 AND gym_id = $2 ORDER BY id DESC', [lead.id, req.gymId]) });
  });

  const leadInput = async (req, b, base = {}) => {
    const assigned = 'assignedTo' in b ? num(b.assignedTo) : base.assignedTo ?? null;
    if (assigned && !(await db.one("SELECT id FROM users WHERE id = $1 AND gym_id = $2 AND role <> 'member'", [assigned, req.gymId]))) fail(400, 'Unknown staff member');
    return {
      name: str(b.name, 80) ?? base.name ?? fail(400, 'Name is required'),
      phone: 'phone' in b ? str(b.phone, 30) : base.phone ?? null,
      email: 'email' in b ? toEmail(b.email) : base.email ?? null,
      source: 'source' in b ? str(b.source, 40) : base.source ?? null,
      interest: 'interest' in b ? str(b.interest, 200) : base.interest ?? null,
      stage: LEAD_STAGES.includes(b.stage) ? b.stage : base.stage ?? 'new',
      assignedTo: assigned || null,
      followUp: 'followUp' in b ? dateOr(b.followUp, null) : base.followUp ?? null,
      lostReason: 'lostReason' in b ? str(b.lostReason, 200) : base.lostReason ?? null,
    };
  };

  api.post('/leads', ...leads, async (req, res) => {
    const l = await leadInput(req, req.body ?? {});
    const id = await db.tx(async (tx) => {
      const row = await tx.one('INSERT INTO leads (gym_id, name, phone, email, source, interest, stage, assigned_to, follow_up, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10) RETURNING id',
        [req.gymId, l.name, l.phone, l.email, l.source ?? 'Walk-in', l.interest, l.stage, l.assignedTo, l.followUp, now()]);
      await activity(tx, req, row.id, 'created', str(req.body?.note, 500) ?? 'Lead added');
      // "Referred by" takes a member ID; the referrer earns points when the lead becomes a member.
      const ref = str(req.body?.referredBy, 30) && (await tx.one('SELECT id FROM members WHERE gym_id = $1 AND UPPER(code) = UPPER($2)', [req.gymId, str(req.body.referredBy, 30)]));
      if (str(req.body?.referredBy, 30) && !ref) fail(400, 'No member has that member ID');
      if (ref) await tx.q('UPDATE leads SET referred_by_member = $1 WHERE id = $2', [ref.id, row.id]);
      return row.id;
    });
    res.status(201).json(await getLead(req, id));
  });

  api.put('/leads/:id', ...leads, async (req, res) => {
    const before = await getLead(req, toId(req.params.id));
    if (before.stage === 'converted' && req.body?.stage && req.body.stage !== 'converted') fail(400, 'This lead is already a member');
    const l = await leadInput(req, req.body ?? {}, before);
    if (l.stage === 'converted' && before.stage !== 'converted') fail(400, 'Use “Convert to member” to finish this lead');
    await db.tx(async (tx) => {
      await tx.q('UPDATE leads SET name = $1, phone = $2, email = $3, source = $4, interest = $5, stage = $6, assigned_to = $7, follow_up = $8, lost_reason = $9, updated_at = $10 WHERE id = $11 AND gym_id = $12',
        [l.name, l.phone, l.email, l.source, l.interest, l.stage, l.assignedTo, l.followUp, l.stage === 'lost' ? l.lostReason : null, now(), before.id, req.gymId]);
      if (l.stage !== before.stage) await activity(tx, req, before.id, 'stage', `${before.stage} → ${l.stage}${l.stage === 'lost' && l.lostReason ? ` (${l.lostReason})` : ''}`);
    });
    res.json(await getLead(req, before.id));
  });

  api.post('/leads/:id/activities', ...leads, async (req, res) => {
    const lead = await getLead(req, toId(req.params.id));
    const note = str(req.body?.note, 1000) ?? fail(400, 'Write a note first');
    await db.tx(async (tx) => {
      await activity(tx, req, lead.id, ['call', 'note'].includes(req.body?.kind) ? req.body.kind : 'note', note);
      await tx.q('UPDATE leads SET updated_at = $1 WHERE id = $2 AND gym_id = $3', [now(), lead.id, req.gymId]);
    });
    res.status(201).json({ success: true });
  });

  // Turns a lead into a member without anyone re-typing their details.
  api.post('/leads/:id/convert', ...leads, requirePerm('members.write'), async (req, res) => {
    const lead = await getLead(req, toId(req.params.id));
    if (lead.memberId) fail(409, 'This lead is already a member');
    if (lead.email && (await db.one('SELECT id FROM members WHERE gym_id = $1 AND email = $2', [req.gymId, lead.email]))) fail(409, 'A member with this email already exists');
    const limit = req.gym.maxMembers;
    const memberId = await db.tx(async (tx) => {
      if (limit != null && (await tx.one("SELECT COUNT(*)::int AS n FROM members WHERE gym_id = $1 AND hold IS DISTINCT FROM 'cancelled'", [req.gymId])).n >= limit) fail(402, `Your plan allows ${limit} members. Upgrade your subscription to add more.`);
      const seq = (await tx.one('UPDATE gyms SET member_seq = member_seq + 1 WHERE id = $1 RETURNING member_seq AS n', [req.gymId])).n;
      const m = await tx.one('INSERT INTO members (gym_id, code, qr_token, name, email, phone, goal, joined_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id',
        [req.gymId, `${req.gym.memberPrefix}-${String(seq).padStart(4, '0')}`, randomToken(12), lead.name, lead.email, lead.phone, lead.interest, today()]);
      await tx.q("UPDATE leads SET stage = 'converted', member_id = $1, updated_at = $2 WHERE id = $3 AND gym_id = $4", [m.id, now(), lead.id, req.gymId]);
      await activity(tx, req, lead.id, 'stage', `${lead.stage} → converted`);
      if (lead.referredByMember && req.gym.referralPoints > 0) {
        await tx.q('INSERT INTO points (gym_id, member_id, points, reason, at) VALUES ($1, $2, $3, $4, $5)', [req.gymId, lead.referredByMember, req.gym.referralPoints, `Referred ${lead.name}`, now()]);
        await notify(tx, req.gymId, lead.referredByMember, 'reward', 'Referral reward', `${lead.name} joined on your recommendation. You earned ${req.gym.referralPoints} points.`, `ref:${lead.id}`);
      }
      return m.id;
    });
    await audit(db, req, 'lead.converted', lead.name);
    res.status(201).json({ memberId });
  });

  api.delete('/leads/:id', ...leads, async (req, res) => {
    await db.q('DELETE FROM leads WHERE id = $1 AND gym_id = $2', [toId(req.params.id), req.gymId]);
    res.json({ success: true });
  });

  // ================= coaching: weight, daily logs, workouts =================
  const coaching = [requireFeature('coaching'), (req, res, next) => (req.user.role === 'member' || can(req.user.role, 'coaching') ? next() : next(fail(403, 'Your role does not allow this.')))];
  /** Confirms the caller may write for this member (own record, assigned member, or gym staff). */
  const memberFor = async (req, requested) => {
    const s = scope(req, requested);
    return getMember(db, req, s.memberId ?? fail(400, 'Choose a member'));
  };

  api.get('/weights', ...coaching, async (req, res) => {
    const s = scope(req, req.query.memberId);
    res.json(await db.q(
      'SELECT w.*, m.name AS member_name FROM weights w JOIN members m ON m.id = w.member_id WHERE w.gym_id = $1 AND ($2::int IS NULL OR w.member_id = $2) AND ($3::int IS NULL OR m.trainer_id = $3) ORDER BY w.date DESC LIMIT 2000',
      [req.gymId, s.memberId, s.trainerId],
    ));
  });
  api.post('/weights', ...coaching, async (req, res) => {
    const m = await memberFor(req, req.body?.memberId);
    const weight = num(req.body?.weight);
    if (weight == null || weight < 20 || weight > 400) fail(400, 'Enter a weight between 20 and 400 kg');
    const date = dateOr(req.body?.date, today());
    if (date > today()) fail(400, 'The date cannot be in the future');
    res.status(201).json(await db.one('INSERT INTO weights (gym_id, member_id, date, weight) VALUES ($1, $2, $3, $4) ON CONFLICT (member_id, date) DO UPDATE SET weight = EXCLUDED.weight RETURNING *', [req.gymId, m.id, date, weight]));
  });
  api.delete('/weights/:id', ...coaching, async (req, res) => {
    const row = await db.one('SELECT * FROM weights WHERE id = $1 AND gym_id = $2', [toId(req.params.id), req.gymId]) ?? fail(404, 'Entry not found');
    await getMember(db, req, row.memberId);
    await db.q('DELETE FROM weights WHERE id = $1 AND gym_id = $2', [row.id, req.gymId]);
    res.json({ success: true });
  });

  api.get('/logs', ...coaching, async (req, res) => {
    const s = scope(req, req.query.memberId);
    res.json(await db.q(
      `SELECT l.*, m.name AS member_name FROM daily_logs l JOIN members m ON m.id = l.member_id
       WHERE l.gym_id = $1 AND l.date BETWEEN $2 AND $3 AND ($4::int IS NULL OR l.member_id = $4) AND ($5::int IS NULL OR m.trainer_id = $5) ORDER BY l.date DESC, l.id DESC LIMIT 2000`,
      [req.gymId, dateOr(req.query.from, '0000-01-01'), dateOr(req.query.to, '9999-12-31'), s.memberId, s.trainerId],
    ));
  });
  api.post('/logs', ...coaching, async (req, res) => {
    const b = req.body ?? {};
    const m = await memberFor(req, b.memberId);
    const date = dateOr(b.date, today());
    if (date > today()) fail(400, 'The date cannot be in the future');
    const mood = num(b.mood);
    const values = [str(b.workout, 120), num(b.duration), num(b.calories), num(b.water), num(b.sleep), mood == null ? null : Math.min(5, Math.max(1, Math.round(mood))), str(b.notes, 1000)];
    if (values.every((v) => v == null)) fail(400, 'Fill in at least one field');
    res.status(201).json(await db.one('INSERT INTO daily_logs (gym_id, member_id, date, workout, duration, calories, water, sleep, mood, notes) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *', [req.gymId, m.id, date, ...values]));
  });
  api.delete('/logs/:id', ...coaching, async (req, res) => {
    const row = await db.one('SELECT * FROM daily_logs WHERE id = $1 AND gym_id = $2', [toId(req.params.id), req.gymId]) ?? fail(404, 'Log not found');
    await getMember(db, req, row.memberId);
    await db.q('DELETE FROM daily_logs WHERE id = $1 AND gym_id = $2', [row.id, req.gymId]);
    res.json({ success: true });
  });

  const WORKOUTS = 'SELECT w.*, m.name AS member_name FROM workouts w LEFT JOIN members m ON m.id = w.member_id';
  const staffCoach = [requireFeature('coaching'), requirePerm('coaching')];
  const workoutInput = async (req, b) => {
    const exercises = (Array.isArray(b?.exercises) ? b.exercises : []).slice(0, 40).map((e) => ({ name: str(e?.name, 80), sets: num(e?.sets), reps: str(e?.reps, 30) })).filter((e) => e.name);
    const memberId = num(b?.memberId);
    if (memberId) await getMember(db, req, memberId);
    return [str(b?.title, 80) ?? fail(400, 'Give the workout a title'), str(b?.level, 30), str(b?.focus, 120), str(b?.days, 40), str(b?.notes, 1000), JSON.stringify(exercises), memberId || null];
  };
  api.get('/workouts', ...coaching, async (req, res) => {
    if (req.user.role === 'member') return res.json(await db.q(`${WORKOUTS} WHERE w.gym_id = $1 AND (w.member_id IS NULL OR w.member_id = $2) ORDER BY w.member_id NULLS LAST, w.id`, [req.gymId, req.user.memberId]));
    const trainerId = req.user.role === 'trainer' ? req.user.id : null;
    res.json(await db.q(`${WORKOUTS} WHERE w.gym_id = $1 AND ($2::int IS NULL OR w.member_id IS NULL OR m.trainer_id = $2) ORDER BY w.id`, [req.gymId, trainerId]));
  });
  api.post('/workouts', ...staffCoach, async (req, res) => {
    res.status(201).json(await db.one('INSERT INTO workouts (title, level, focus, days, notes, exercises, member_id, gym_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *', [...(await workoutInput(req, req.body)), req.gymId]));
  });
  api.put('/workouts/:id', ...staffCoach, async (req, res) => {
    const row = await db.one('UPDATE workouts SET title = $1, level = $2, focus = $3, days = $4, notes = $5, exercises = $6, member_id = $7 WHERE id = $8 AND gym_id = $9 RETURNING *', [...(await workoutInput(req, req.body)), toId(req.params.id), req.gymId]);
    res.json(row ?? fail(404, 'Workout not found'));
  });
  api.delete('/workouts/:id', ...staffCoach, async (req, res) => {
    await db.q('DELETE FROM workouts WHERE id = $1 AND gym_id = $2', [toId(req.params.id), req.gymId]);
    res.json({ success: true });
  });

  // ================= notifications & reminders =================
  api.get('/notifications', async (req, res) => {
    if (req.user.role === 'member') {
      return res.json(await db.q('SELECT id, kind, title, body, read_at, created_at FROM notifications WHERE gym_id = $1 AND member_id = $2 ORDER BY id DESC LIMIT 50', [req.gymId, req.user.memberId]));
    }
    if (!can(req.user.role, 'notifications')) fail(403, 'Your role does not allow this.');
    res.json(await db.q("SELECT n.*, m.name AS member_name, d.status AS email_status, d.error AS email_error, w.status AS wa_status, w.error AS wa_error, s.status AS sms_status, s.error AS sms_error FROM notifications n LEFT JOIN members m ON m.id = n.member_id LEFT JOIN deliveries d ON d.notification_id = n.id AND d.channel = 'email' LEFT JOIN deliveries w ON w.notification_id = n.id AND w.channel = 'whatsapp' LEFT JOIN deliveries s ON s.notification_id = n.id AND s.channel = 'sms' WHERE n.gym_id = $1 ORDER BY n.id DESC LIMIT 300", [req.gymId]));
  });
  api.put('/notifications/read', async (req, res) => {
    if (req.user.role === 'member') await db.q('UPDATE notifications SET read_at = $1 WHERE gym_id = $2 AND member_id = $3 AND read_at IS NULL', [now(), req.gymId, req.user.memberId]);
    res.json({ success: true });
  });
  api.post('/reminders/run', requirePerm('notifications'), async (req, res) => {
    const renewed = await runAutoRenewals(db);
    const created = await runReminders(db, req.gymId);
    res.json({ created, renewed, email: await deliverPending(db), whatsapp: await deliverWhatsApp(db), sms: await deliverSms(db) });
  });

  // Send one announcement to every member's app.
  api.post('/announcements', requirePerm('notifications'), async (req, res) => {
    const title = str(req.body?.title, 80) ?? fail(400, 'Add a title');
    const body = str(req.body?.body, 600) ?? fail(400, 'Write the announcement');
    const key = `ann:${Date.now()}`;
    const segment = Object.hasOwn(SEGMENTS, req.body?.segment) ? req.body.segment : 'all';
    const members = (await db.q(`${MEMBER_SELECT} WHERE m.gym_id = $1`, [req.gymId])).map(decorate).filter(SEGMENTS[segment]);
    for (const m of members) await notify(db, req.gymId, m.id, 'announcement', title, body, `${key}:${m.id}`);
    await audit(db, req, 'announcement.sent', `${title} → ${members.length} members (${segment})`);
    res.status(201).json({ sent: members.length });
  });

  // ================= action centre dismissals =================
  api.get('/signals/dismissed', requirePerm('members.read'), async (req, res) => res.json((await db.q('SELECT signal_id FROM dismissed_signals WHERE gym_id = $1', [req.gymId])).map((r) => r.signalId)));
  api.post('/signals/dismissed', requirePerm('members.read'), async (req, res) => {
    await db.q('INSERT INTO dismissed_signals (gym_id, signal_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [req.gymId, str(req.body?.signalId, 120) ?? fail(400, 'signalId is required')]);
    res.status(201).json({ success: true });
  });
  api.delete('/signals/dismissed', requirePerm('members.read'), async (req, res) => {
    await db.q('DELETE FROM dismissed_signals WHERE gym_id = $1', [req.gymId]);
    res.json({ success: true });
  });

  // Unused import guard for MEMBER_SELECT/decorate is intentional: member cards for QR lookups.
  api.get('/members/lookup/:code', requirePerm('attendance'), async (req, res) => {
    const m = await db.one(`${MEMBER_SELECT} WHERE m.gym_id = $1 AND (m.qr_token = $2 OR UPPER(m.code) = UPPER($2))`, [req.gymId, String(req.params.code)]);
    res.json(m ? decorate(m) : fail(404, 'No member matches that card or membership ID'));
  });
}
