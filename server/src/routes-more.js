// Phase 2 and 3 modules: branches, classes, personal training, nutrition, staff attendance,
// expenses and profit & loss, coupons, loyalty points, equipment, shop / inventory, analytics.
import crypto from 'node:crypto';
import { can, randomToken } from './auth.js';
import { today, now, nowTime, addDays, addMonths, diffDays, isDate } from './dates.js';
import { fail, str, num, money, toId, dateOr, requirePerm, requireRole, requireFeature, audit, notify, getMember, scope, MEMBER_SELECT, decorate, simpleInvoice, recordPayment } from './lib.js';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const toTime = (v, label) => (TIME.test(String(v ?? '')) ? String(v) : fail(400, `${label} must be a time like 18:30`));
const snake = (k) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/**
 * Standard list / create / update / delete for a simple gym-owned table.
 * Every statement is filtered by gym_id, so one gym can never touch another's rows.
 */
function crud(api, db, { path, table, read = [], write = [], fields, order = 'id DESC', label, onChange }) {
  const input = async (req, body) => {
    const out = {};
    for (const [key, spec] of Object.entries(fields)) {
      const [type, required] = spec.split('!').length > 1 ? [spec.replace('!', ''), true] : [spec, false];
      const v = body?.[key];
      let val;
      if (type === 'num') val = num(v);
      else if (type === 'int') val = num(v) == null ? null : Math.round(num(v));
      else if (type === 'date') val = dateOr(v, null);
      else if (type === 'bool') val = v !== false && v !== 0 && v !== 'false';
      else if (type === 'text') val = str(v, 2000);
      else if (type.startsWith('ref:')) {
        val = num(v) || null;
        if (val && !(await db.one(`SELECT id FROM ${type.slice(4)} WHERE id = $1 AND gym_id = $2`, [val, req.gymId]))) fail(400, `Unknown ${key.replace(/Id$/, '')}`);
      } else val = str(v, 200);
      if (required && (val == null || val === '')) fail(400, `${key[0].toUpperCase()}${key.slice(1).replace(/([A-Z])/g, ' $1').toLowerCase()} is required`);
      if ((type === 'num' || type === 'int') && val != null && val < 0) fail(400, 'Amounts cannot be negative');
      out[key] = val;
    }
    return out;
  };
  const keys = Object.keys(fields);
  api.get(path, ...read, async (req, res) => res.json(await db.q(`SELECT * FROM ${table} WHERE gym_id = $1 ORDER BY ${order} LIMIT 2000`, [req.gymId])));
  api.post(path, ...write, async (req, res) => {
    const v = await input(req, req.body);
    const row = await db.one(`INSERT INTO ${table} (gym_id, ${keys.map(snake).join(', ')}) VALUES ($1, ${keys.map((_, i) => `$${i + 2}`).join(', ')}) RETURNING *`, [req.gymId, ...keys.map((k) => v[k])]);
    await onChange?.(req, 'created', row);
    res.status(201).json(row);
  });
  api.put(`${path}/:id`, ...write, async (req, res) => {
    const v = await input(req, req.body);
    const row = await db.one(`UPDATE ${table} SET ${keys.map((k, i) => `${snake(k)} = $${i + 1}`).join(', ')} WHERE id = $${keys.length + 1} AND gym_id = $${keys.length + 2} RETURNING *`, [...keys.map((k) => v[k]), toId(req.params.id), req.gymId]);
    if (!row) fail(404, `${label} not found`);
    await onChange?.(req, 'updated', row);
    res.json(row);
  });
  api.delete(`${path}/:id`, ...write, async (req, res) => {
    const row = await db.one(`DELETE FROM ${table} WHERE id = $1 AND gym_id = $2 RETURNING *`, [toId(req.params.id), req.gymId]);
    if (row) await onChange?.(req, 'deleted', row);
    res.json({ success: true });
  });
}

export default function moreRoutes(api, db) {
  const owner = requireRole('owner');
  const staffOnly = (req, res, next) => (req.user.role === 'member' ? next(Object.assign(new Error('Staff only'), { status: 403 })) : next());

  // ================= branches =================
  api.get('/branches', async (req, res) => res.json(await db.q('SELECT * FROM branches WHERE gym_id = $1 ORDER BY id', [req.gymId])));
  const branchInput = (b) => [str(b?.name, 60) ?? fail(400, 'Branch name is required'), str(b?.address, 300), str(b?.phone, 30), b?.active !== false];
  api.post('/branches', owner, requireFeature('multi_branch'), async (req, res) => {
    res.status(201).json(await db.one('INSERT INTO branches (name, address, phone, active, gym_id) VALUES ($1, $2, $3, $4, $5) RETURNING *', [...branchInput(req.body), req.gymId]));
  });
  api.put('/branches/:id', owner, async (req, res) => {
    res.json(await db.one('UPDATE branches SET name = $1, address = $2, phone = $3, active = $4 WHERE id = $5 AND gym_id = $6 RETURNING *', [...branchInput(req.body), toId(req.params.id), req.gymId]) ?? fail(404, 'Branch not found'));
  });
  api.delete('/branches/:id', owner, async (req, res) => {
    const id = toId(req.params.id);
    if ((await db.one('SELECT COUNT(*)::int AS n FROM branches WHERE gym_id = $1', [req.gymId])).n <= 1) fail(400, 'A gym needs at least one branch');
    if (await db.one('SELECT 1 AS x FROM members WHERE branch_id = $1 AND gym_id = $2 LIMIT 1', [id, req.gymId])) fail(409, 'Move this branch’s members to another branch first');
    await db.q('DELETE FROM branches WHERE id = $1 AND gym_id = $2', [id, req.gymId]);
    await db.q('UPDATE users SET branch_id = NULL WHERE branch_id = $1 AND gym_id = $2', [id, req.gymId]);
    res.json({ success: true });
  });

  // ================= classes & bookings =================
  const classes = [requireFeature('classes')];
  const classStaff = [...classes, requirePerm('classes')];
  const SESSIONS = `
    SELECT s.*, u.name AS instructor_name, b.name AS branch_name,
      (SELECT COUNT(*)::int FROM class_bookings k WHERE k.session_id = s.id AND k.status IN ('booked', 'attended', 'no_show')) AS booked,
      (SELECT COUNT(*)::int FROM class_bookings k WHERE k.session_id = s.id AND k.status = 'waitlist') AS waiting
    FROM class_sessions s LEFT JOIN users u ON u.id = s.instructor_id LEFT JOIN branches b ON b.id = s.branch_id`;

  api.get('/classes', ...classes, async (req, res) => {
    const rows = await db.q(`${SESSIONS} WHERE s.gym_id = $1 AND s.date BETWEEN $2 AND $3 ORDER BY s.date, s.start_time`, [req.gymId, dateOr(req.query.from, today()), dateOr(req.query.to, addDays(today(), 13))]);
    if (req.user.role !== 'member') return res.json(rows);
    const mine = await db.q("SELECT session_id, status FROM class_bookings WHERE gym_id = $1 AND member_id = $2 AND status <> 'cancelled'", [req.gymId, req.user.memberId]);
    const map = new Map(mine.map((m) => [m.sessionId, m.status]));
    res.json(rows.map((r) => ({ ...r, myStatus: map.get(r.id) ?? null })));
  });

  const sessionInput = async (req, b) => {
    const start = toTime(b?.startTime, 'Start time');
    const end = toTime(b?.endTime, 'End time');
    if (end <= start) fail(400, 'The class must end after it starts');
    const capacity = Math.round(num(b?.capacity) ?? 20);
    if (capacity < 1 || capacity > 500) fail(400, 'Capacity must be between 1 and 500');
    const instructorId = num(b?.instructorId) || null;
    if (instructorId && !(await db.one("SELECT id FROM users WHERE id = $1 AND gym_id = $2 AND role <> 'member'", [instructorId, req.gymId]))) fail(400, 'Unknown instructor');
    const branchId = num(b?.branchId) || null;
    if (branchId && !(await db.one('SELECT id FROM branches WHERE id = $1 AND gym_id = $2', [branchId, req.gymId]))) fail(400, 'Unknown branch');
    return { name: str(b?.name, 60) ?? fail(400, 'Class name is required'), instructorId, branchId, date: isDate(b?.date) ? b.date : fail(400, 'Choose a date'), start, end, capacity, location: str(b?.location, 80), notes: str(b?.notes, 500) };
  };

  api.post('/classes', ...classStaff, async (req, res) => {
    const s = await sessionInput(req, req.body);
    const weeks = Math.min(Math.max(Math.round(num(req.body?.repeatWeeks) ?? 0), 0), 26);
    const series = weeks ? randomToken(6) : null;
    const ids = [];
    for (let w = 0; w <= weeks; w++) {
      ids.push((await db.one(
        'INSERT INTO class_sessions (gym_id, branch_id, series_id, name, instructor_id, date, start_time, end_time, capacity, location, notes) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id',
        [req.gymId, s.branchId, series, s.name, s.instructorId, addDays(s.date, w * 7), s.start, s.end, s.capacity, s.location, s.notes],
      )).id);
    }
    res.status(201).json({ created: ids.length, id: ids[0] });
  });

  api.put('/classes/:id', ...classStaff, async (req, res) => {
    const s = await sessionInput(req, req.body);
    const row = await db.one('UPDATE class_sessions SET name = $1, instructor_id = $2, branch_id = $3, date = $4, start_time = $5, end_time = $6, capacity = $7, location = $8, notes = $9 WHERE id = $10 AND gym_id = $11 RETURNING id',
      [s.name, s.instructorId, s.branchId, s.date, s.start, s.end, s.capacity, s.location, s.notes, toId(req.params.id), req.gymId]);
    res.json(row ?? fail(404, 'Class not found'));
  });

  // Cancelling a class tells everyone who had booked it.
  api.delete('/classes/:id', ...classStaff, async (req, res) => {
    const s = await db.one('SELECT * FROM class_sessions WHERE id = $1 AND gym_id = $2', [toId(req.params.id), req.gymId]) ?? fail(404, 'Class not found');
    const targets = req.query.series === '1' && s.seriesId
      ? await db.q('SELECT * FROM class_sessions WHERE gym_id = $1 AND series_id = $2 AND date >= $3', [req.gymId, s.seriesId, s.date])
      : [s];
    for (const t of targets) {
      const booked = await db.q("SELECT member_id FROM class_bookings WHERE session_id = $1 AND gym_id = $2 AND status IN ('booked', 'waitlist')", [t.id, req.gymId]);
      if (t.date >= today()) for (const b of booked) await notify(db, req.gymId, b.memberId, 'class', 'Class cancelled', `${t.name} on ${t.date} at ${t.startTime} has been cancelled.`, `class:${t.id}:cancelled:${b.memberId}`);
      await db.q('DELETE FROM class_sessions WHERE id = $1 AND gym_id = $2', [t.id, req.gymId]);
    }
    res.json({ deleted: targets.length });
  });

  api.get('/classes/:id/bookings', ...classStaff, async (req, res) => {
    res.json(await db.q("SELECT k.*, m.name AS member_name, m.code AS member_code FROM class_bookings k JOIN members m ON m.id = k.member_id WHERE k.session_id = $1 AND k.gym_id = $2 AND k.status <> 'cancelled' ORDER BY (k.status = 'waitlist'), k.id", [toId(req.params.id), req.gymId]));
  });

  const bookingMember = async (req) => {
    const s = scope(req, req.body?.memberId);
    if (req.user.role !== 'member' && !can(req.user.role, 'classes')) fail(403, 'Your role does not allow this.');
    return getMember(db, req, s.memberId ?? fail(400, 'Choose a member'));
  };

  api.post('/classes/:id/book', ...classes, async (req, res) => {
    const m = await bookingMember(req);
    if (!['active', 'expiring', 'trial', 'overdue'].includes(m.status)) fail(403, `${m.name} needs an active membership to book classes.`);
    const result = await db.tx(async (tx) => {
      // Locking the session row makes concurrent bookings queue up, so capacity can never be exceeded.
      const s = await tx.one('SELECT * FROM class_sessions WHERE id = $1 AND gym_id = $2 FOR UPDATE', [toId(req.params.id), req.gymId]);
      if (!s) fail(404, 'Class not found');
      if (s.date < today() || (s.date === today() && s.startTime <= nowTime())) fail(400, 'This class has already started');
      const existing = await tx.one('SELECT * FROM class_bookings WHERE session_id = $1 AND member_id = $2', [s.id, m.id]);
      if (existing && existing.status !== 'cancelled') fail(409, existing.status === 'waitlist' ? 'Already on the waiting list' : 'Already booked');
      const clash = await tx.one(
        `SELECT c.name, c.start_time FROM class_bookings k JOIN class_sessions c ON c.id = k.session_id
         WHERE k.member_id = $1 AND k.status = 'booked' AND c.date = $2 AND c.start_time < $3 AND c.end_time > $4 AND c.id <> $5`,
        [m.id, s.date, s.endTime, s.startTime, s.id],
      );
      if (clash) fail(409, `This overlaps with ${clash.name} at ${clash.startTime}.`);
      const taken = (await tx.one("SELECT COUNT(*)::int AS n FROM class_bookings WHERE session_id = $1 AND status IN ('booked', 'attended', 'no_show')", [s.id])).n;
      const status = taken < s.capacity ? 'booked' : 'waitlist';
      await tx.q('INSERT INTO class_bookings (gym_id, session_id, member_id, status, created_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (session_id, member_id) DO UPDATE SET status = EXCLUDED.status, created_at = EXCLUDED.created_at', [req.gymId, s.id, m.id, status, now()]);
      await notify(tx, req.gymId, m.id, 'class', status === 'booked' ? 'Class booked' : 'On the waiting list', `${s.name} on ${s.date} at ${s.startTime}${status === 'waitlist' ? ' — we will move you in if a spot opens.' : '.'}`, `class:${s.id}:${m.id}:${Date.now()}`);
      return { status };
    });
    res.status(201).json(result);
  });

  api.post('/classes/:id/cancel', ...classes, async (req, res) => {
    const m = await bookingMember(req);
    await db.tx(async (tx) => {
      const s = await tx.one('SELECT * FROM class_sessions WHERE id = $1 AND gym_id = $2 FOR UPDATE', [toId(req.params.id), req.gymId]);
      if (!s) fail(404, 'Class not found');
      if (req.user.role === 'member' && (s.date < today() || (s.date === today() && s.startTime <= nowTime()))) fail(400, 'This class has already started');
      const gone = await tx.one("UPDATE class_bookings SET status = 'cancelled' WHERE session_id = $1 AND member_id = $2 AND status IN ('booked', 'waitlist') RETURNING status", [s.id, m.id]);
      if (!gone) fail(404, 'No booking to cancel');
      // The first person on the waiting list takes the freed place.
      const next = await tx.one("SELECT id, member_id FROM class_bookings WHERE session_id = $1 AND status = 'waitlist' ORDER BY created_at, id LIMIT 1", [s.id]);
      const taken = (await tx.one("SELECT COUNT(*)::int AS n FROM class_bookings WHERE session_id = $1 AND status = 'booked'", [s.id])).n;
      if (next && taken < s.capacity) {
        await tx.q("UPDATE class_bookings SET status = 'booked' WHERE id = $1", [next.id]);
        await notify(tx, req.gymId, next.memberId, 'class', 'You are in!', `A place opened in ${s.name} on ${s.date} at ${s.startTime}. You are now booked.`, `class:${s.id}:promoted:${next.memberId}`);
      }
    });
    res.json({ success: true });
  });

  api.put('/bookings/:id', ...classStaff, async (req, res) => {
    const status = ['booked', 'attended', 'no_show'].includes(req.body?.status) ? req.body.status : fail(400, 'Unknown status');
    res.json(await db.one("UPDATE class_bookings SET status = $1 WHERE id = $2 AND gym_id = $3 AND status IN ('booked', 'attended', 'no_show') RETURNING *", [status, toId(req.params.id), req.gymId]) ?? fail(404, 'Booking not found'));
  });

  // ================= personal training =================
  const pt = [requireFeature('pt')];
  const PACKAGES = `
    SELECT p.*, m.name AS member_name, m.code AS member_code, u.name AS trainer_name,
      (SELECT COUNT(*)::int FROM pt_sessions s WHERE s.package_id = p.id AND s.status IN ('completed', 'no_show')) AS used,
      (SELECT COUNT(*)::int FROM pt_sessions s WHERE s.package_id = p.id AND s.status = 'scheduled') AS scheduled
    FROM pt_packages p JOIN members m ON m.id = p.member_id LEFT JOIN users u ON u.id = p.trainer_id`;
  const ptScope = (req) => {
    if (req.user.role === 'member') return { memberId: req.user.memberId, trainerId: null };
    if (!can(req.user.role, 'pt')) fail(403, 'Your role does not allow this.');
    return { memberId: req.query.memberId ? toId(req.query.memberId) : null, trainerId: req.user.role === 'trainer' ? req.user.id : null };
  };

  api.get('/pt/packages', ...pt, async (req, res) => {
    const s = ptScope(req);
    res.json(await db.q(`${PACKAGES} WHERE p.gym_id = $1 AND ($2::int IS NULL OR p.member_id = $2) AND ($3::int IS NULL OR p.trainer_id = $3) ORDER BY p.id DESC LIMIT 1000`, [req.gymId, s.memberId, s.trainerId]));
  });

  // Selling a package raises an invoice like any other sale.
  api.post('/pt/packages', ...pt, requirePerm('billing.write'), async (req, res) => {
    const b = req.body ?? {};
    const member = await getMember(db, req, toId(b.memberId));
    const trainerId = num(b.trainerId) || null;
    if (trainerId && !(await db.one("SELECT id FROM users WHERE id = $1 AND gym_id = $2 AND role <> 'member'", [trainerId, req.gymId]))) fail(400, 'Unknown trainer');
    const total = Math.round(num(b.sessionsTotal) ?? 0);
    if (total < 1 || total > 500) fail(400, 'Enter the number of sessions');
    const price = money(Math.max(0, num(b.price) ?? 0));
    const name = str(b.name, 60) ?? `${total} PT sessions`;
    const row = await db.tx(async (tx) => {
      const invoice = price > 0 ? await simpleInvoice(tx, { gymId: req.gymId, member, description: `Personal training — ${name}`, amount: price, kind: 'pt' }) : null;
      const paid = money(Math.max(0, num(b.amountPaid) ?? 0));
      if (invoice && paid > 0) await recordPayment(tx, { gymId: req.gymId, invoiceId: invoice.id, amount: paid, method: str(b.method, 40), createdBy: req.user.name });
      return tx.one('INSERT INTO pt_packages (gym_id, member_id, trainer_id, name, sessions_total, price, commission_percent, invoice_id, expires, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *',
        [req.gymId, member.id, trainerId, name, total, price, Math.min(100, Math.max(0, num(b.commissionPercent) ?? 0)), invoice?.id ?? null, dateOr(b.expires, null), now()]);
    });
    await audit(db, req, 'pt.package_sold', `${member.name}: ${name}, ${price}`);
    res.status(201).json(row);
  });

  api.delete('/pt/packages/:id', ...pt, requirePerm('billing.refund'), async (req, res) => {
    await db.q('DELETE FROM pt_packages WHERE id = $1 AND gym_id = $2', [toId(req.params.id), req.gymId]);
    res.json({ success: true });
  });

  const getPackage = async (req, id) => {
    const p = await db.one(`${PACKAGES} WHERE p.id = $1 AND p.gym_id = $2`, [id, req.gymId]) ?? fail(404, 'Package not found');
    if (req.user.role === 'trainer' && p.trainerId !== req.user.id) fail(403, 'This package belongs to another trainer');
    return p;
  };

  api.get('/pt/sessions', ...pt, async (req, res) => {
    const s = ptScope(req);
    res.json(await db.q(
      `SELECT s.*, m.name AS member_name, u.name AS trainer_name, p.name AS package_name FROM pt_sessions s JOIN members m ON m.id = s.member_id JOIN pt_packages p ON p.id = s.package_id LEFT JOIN users u ON u.id = s.trainer_id
       WHERE s.gym_id = $1 AND s.date BETWEEN $2 AND $3 AND ($4::int IS NULL OR s.member_id = $4) AND ($5::int IS NULL OR s.trainer_id = $5) ORDER BY s.date DESC, s.time DESC NULLS LAST LIMIT 1000`,
      [req.gymId, dateOr(req.query.from, '0000-01-01'), dateOr(req.query.to, '9999-12-31'), s.memberId, s.trainerId],
    ));
  });

  api.post('/pt/sessions', ...pt, requirePerm('pt'), async (req, res) => {
    const p = await getPackage(req, toId(req.body?.packageId));
    if (p.expires && p.expires < today()) fail(400, 'This package has expired');
    if (p.used + p.scheduled >= p.sessionsTotal) fail(400, `All ${p.sessionsTotal} sessions in this package are used or already scheduled`);
    const date = isDate(req.body?.date) ? req.body.date : fail(400, 'Choose a date');
    const time = req.body?.time ? toTime(req.body.time, 'Time') : null;
    const row = await db.one('INSERT INTO pt_sessions (gym_id, package_id, member_id, trainer_id, date, time) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *', [req.gymId, p.id, p.memberId, p.trainerId, date, time]);
    await notify(db, req.gymId, p.memberId, 'pt', 'Training session booked', `With ${p.trainerName ?? 'your trainer'} on ${date}${time ? ` at ${time}` : ''}.`, `pt:${row.id}`);
    res.status(201).json(row);
  });

  // Completing (or a no-show) uses up one session from the package; cancelling gives it back.
  api.put('/pt/sessions/:id', ...pt, async (req, res) => {
    const s = await db.one('SELECT * FROM pt_sessions WHERE id = $1 AND gym_id = $2', [toId(req.params.id), req.gymId]) ?? fail(404, 'Session not found');
    if (req.user.role === 'member') {
      if (s.memberId !== req.user.memberId || s.status !== 'completed') fail(403, 'You can rate your own completed sessions');
      const rating = Math.min(5, Math.max(1, Math.round(num(req.body?.rating) ?? 0))) || fail(400, 'Choose a rating');
      return res.json(await db.one('UPDATE pt_sessions SET rating = $1 WHERE id = $2 RETURNING *', [rating, s.id]));
    }
    if (!can(req.user.role, 'pt')) fail(403, 'Your role does not allow this.');
    await getPackage(req, s.packageId);
    const status = ['scheduled', 'completed', 'cancelled', 'no_show'].includes(req.body?.status) ? req.body.status : s.status;
    res.json(await db.one('UPDATE pt_sessions SET status = $1, notes = $2 WHERE id = $3 AND gym_id = $4 RETURNING *', [status, 'notes' in (req.body ?? {}) ? str(req.body.notes, 500) : s.notes, s.id, req.gymId]));
  });

  // ================= nutrition plans =================
  const coaching = [requireFeature('coaching')];
  api.get('/nutrition', ...coaching, async (req, res) => {
    const s = scope(req, req.query.memberId);
    if (req.user.role !== 'member' && !can(req.user.role, 'coaching')) fail(403, 'Your role does not allow this.');
    res.json(await db.q('SELECT n.*, m.name AS member_name FROM nutrition_plans n JOIN members m ON m.id = n.member_id WHERE n.gym_id = $1 AND ($2::int IS NULL OR n.member_id = $2) AND ($3::int IS NULL OR m.trainer_id = $3) ORDER BY n.id DESC LIMIT 500', [req.gymId, s.memberId, s.trainerId]));
  });
  const nutritionInput = async (req, b) => {
    const m = await getMember(db, req, toId(b?.memberId));
    return [m.id, str(b?.title, 80) ?? fail(400, 'Give the plan a title'), num(b?.calories), num(b?.protein), num(b?.carbs), num(b?.fat), num(b?.water), str(b?.meals, 3000), str(b?.notes, 1000)];
  };
  api.post('/nutrition', ...coaching, requirePerm('coaching'), async (req, res) => {
    const v = await nutritionInput(req, req.body);
    const row = await db.one('INSERT INTO nutrition_plans (member_id, title, calories, protein, carbs, fat, water, meals, notes, gym_id, created_by, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *', [...v, req.gymId, req.user.name, now()]);
    await notify(db, req.gymId, v[0], 'nutrition', 'New nutrition plan', `${req.user.name} shared “${v[1]}” with you.`, `nutrition:${row.id}`);
    res.status(201).json(row);
  });
  api.put('/nutrition/:id', ...coaching, requirePerm('coaching'), async (req, res) => {
    const v = await nutritionInput(req, req.body);
    res.json(await db.one('UPDATE nutrition_plans SET member_id = $1, title = $2, calories = $3, protein = $4, carbs = $5, fat = $6, water = $7, meals = $8, notes = $9 WHERE id = $10 AND gym_id = $11 RETURNING *', [...v, toId(req.params.id), req.gymId]) ?? fail(404, 'Plan not found'));
  });
  api.delete('/nutrition/:id', ...coaching, requirePerm('coaching'), async (req, res) => {
    await db.q('DELETE FROM nutrition_plans WHERE id = $1 AND gym_id = $2', [toId(req.params.id), req.gymId]);
    res.json({ success: true });
  });

  // ================= staff attendance =================
  api.post('/staff-attendance/clock', staffOnly, async (req, res) => {
    const t = today();
    const row = await db.one('SELECT * FROM staff_attendance WHERE user_id = $1 AND date = $2', [req.user.id, t]);
    if (!row) return res.status(201).json(await db.one('INSERT INTO staff_attendance (gym_id, user_id, date, check_in) VALUES ($1, $2, $3, $4) RETURNING *', [req.gymId, req.user.id, t, nowTime()]));
    if (row.checkOut) fail(400, 'You have already clocked out today');
    res.json(await db.one('UPDATE staff_attendance SET check_out = $1 WHERE id = $2 RETURNING *', [nowTime(), row.id]));
  });
  api.get('/staff-attendance', staffOnly, async (req, res) => {
    const all = req.user.role === 'owner' || req.user.role === 'manager';
    res.json(await db.q('SELECT a.*, u.name, u.role FROM staff_attendance a JOIN users u ON u.id = a.user_id WHERE a.gym_id = $1 AND a.date BETWEEN $2 AND $3 AND ($4::int IS NULL OR a.user_id = $4) ORDER BY a.date DESC, a.check_in DESC',
      [req.gymId, dateOr(req.query.from, addDays(today(), -30)), dateOr(req.query.to, today()), all ? null : req.user.id]));
  });

  // ================= expenses, coupons, equipment, products (standard tables) =================
  const finance = [requireFeature('finance'), requirePerm('finance')];
  crud(api, db, { path: '/expenses', table: 'expenses', label: 'Expense', read: finance, write: finance, order: 'date DESC, id DESC',
    fields: { date: 'date!', category: 'str!', amount: 'num!', vendor: 'str', method: 'str', note: 'text', branchId: 'ref:branches' },
    onChange: (req, what, row) => audit(db, req, `expense.${what}`, `${row.category}: ${row.amount}`) });

  const marketing = [requireFeature('marketing'), requirePerm('marketing')];
  crud(api, db, { path: '/coupons', table: 'coupons', label: 'Coupon', read: marketing, write: marketing,
    fields: { code: 'str!', kind: 'str!', value: 'num!', validTo: 'date', maxUses: 'int', active: 'bool' } });

  const equip = [requireFeature('equipment'), requirePerm('equipment')];
  const equipManage = [requireFeature('equipment'), requirePerm('finance')];
  api.get('/equipment', requireFeature('equipment'), async (req, res) => {
    const rows = await db.q('SELECT e.*, b.name AS branch_name FROM equipment e LEFT JOIN branches b ON b.id = e.branch_id WHERE e.gym_id = $1 ORDER BY e.name', [req.gymId]);
    // Members only need names, to say what is broken.
    res.json(req.user.role === 'member' ? rows.map(({ id, name, status }) => ({ id, name, status })) : can(req.user.role, 'equipment') ? rows : fail(403, 'Your role does not allow this.'));
  });
  crud(api, db, { path: '/equipment-items', table: 'equipment', label: 'Equipment', read: equip, write: equipManage, order: 'name',
    fields: { name: 'str!', assetCode: 'str', brand: 'str', model: 'str', purchaseDate: 'date', warrantyUntil: 'date', status: 'str!', serviceEveryDays: 'int', lastService: 'date', notes: 'text', branchId: 'ref:branches' } });

  api.get('/equipment/:id/logs', ...equip, async (req, res) => res.json(await db.q('SELECT * FROM maintenance_logs WHERE equipment_id = $1 AND gym_id = $2 ORDER BY date DESC, id DESC', [toId(req.params.id), req.gymId])));
  // Service, repair or fault. Members and staff can report a fault; only staff record service and costs.
  api.post('/equipment/:id/logs', requireFeature('equipment'), async (req, res) => {
    const e = await db.one('SELECT * FROM equipment WHERE id = $1 AND gym_id = $2', [toId(req.params.id), req.gymId]) ?? fail(404, 'Equipment not found');
    const member = req.user.role === 'member';
    if (!member && !can(req.user.role, 'equipment')) fail(403, 'Your role does not allow this.');
    const kind = member ? 'fault' : ['service', 'repair', 'fault'].includes(req.body?.kind) ? req.body.kind : fail(400, 'Choose what happened');
    const cost = member ? 0 : money(Math.max(0, num(req.body?.cost) ?? 0));
    const date = member ? today() : dateOr(req.body?.date, today());
    const note = str(req.body?.note, 500) ?? (kind === 'fault' ? fail(400, 'Describe the problem') : null);
    await db.tx(async (tx) => {
      await tx.q('INSERT INTO maintenance_logs (gym_id, equipment_id, date, kind, cost, note, by_name) VALUES ($1, $2, $3, $4, $5, $6, $7)', [req.gymId, e.id, date, kind, cost, note, member ? `${req.user.name} (member)` : req.user.name]);
      if (kind === 'fault') await tx.q('UPDATE equipment SET status = $1 WHERE id = $2', [!member && req.body?.status === 'out_of_order' ? 'out_of_order' : 'needs_service', e.id]);
      else await tx.q("UPDATE equipment SET status = 'ok', last_service = CASE WHEN $1 = 'service' THEN $2 ELSE last_service END WHERE id = $3", [kind, date, e.id]);
      if (cost > 0 && req.features.includes('finance')) await tx.q("INSERT INTO expenses (gym_id, branch_id, date, category, amount, note, created_by) VALUES ($1, $2, $3, 'Equipment maintenance', $4, $5, $6)", [req.gymId, e.branchId, date, cost, `${e.name}: ${note ?? kind}`, req.user.name]);
    });
    res.status(201).json({ success: true });
  });

  const shop = [requireFeature('shop'), requirePerm('shop')];
  const shopManage = [requireFeature('shop'), requirePerm('shop.manage')];
  crud(api, db, { path: '/products', table: 'products', label: 'Product', read: shop, write: shopManage, order: 'active DESC, name',
    fields: { name: 'str!', sku: 'str', category: 'str', cost: 'num', price: 'num!', stock: 'int', lowStockAt: 'int', active: 'bool' } });

  // A sale: stock comes down and the sale is recorded in one transaction, or neither happens.
  api.post('/sales', ...shop, async (req, res) => {
    const lines = (Array.isArray(req.body?.items) ? req.body.items : []).map((i) => ({ productId: toId(i?.productId), qty: Math.round(num(i?.qty) ?? 0) })).filter((i) => i.qty > 0);
    if (!lines.length) fail(400, 'Add at least one item');
    const member = req.body?.memberId ? await getMember(db, req, toId(req.body.memberId)) : null;
    const sale = await db.tx(async (tx) => {
      const items = []; let total = 0; let cost = 0;
      for (const line of lines) {
        const p = await tx.one('SELECT * FROM products WHERE id = $1 AND gym_id = $2 AND active FOR UPDATE', [line.productId, req.gymId]);
        if (!p) fail(400, 'One of the products is no longer available');
        if (p.stock < line.qty) fail(409, `Only ${p.stock} of ${p.name} in stock`);
        await tx.q('UPDATE products SET stock = stock - $1 WHERE id = $2', [line.qty, p.id]);
        items.push({ productId: p.id, name: p.name, qty: line.qty, price: p.price });
        total += p.price * line.qty; cost += p.cost * line.qty;
      }
      return tx.one('INSERT INTO sales (gym_id, date, member_id, member_name, total, cost, method, items, created_by, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *',
        [req.gymId, today(), member?.id ?? null, member?.name ?? null, money(total), money(cost), str(req.body?.method, 40) ?? 'Cash', JSON.stringify(items), req.user.name, now()]);
    });
    res.status(201).json(sale);
  });
  api.get('/sales', ...shop, async (req, res) => res.json(await db.q('SELECT * FROM sales WHERE gym_id = $1 AND date BETWEEN $2 AND $3 ORDER BY id DESC LIMIT 1000', [req.gymId, dateOr(req.query.from, addDays(today(), -30)), dateOr(req.query.to, today())])));
  // A return puts the stock back.
  api.delete('/sales/:id', ...shopManage, async (req, res) => {
    await db.tx(async (tx) => {
      const sale = await tx.one('DELETE FROM sales WHERE id = $1 AND gym_id = $2 RETURNING *', [toId(req.params.id), req.gymId]);
      if (!sale) fail(404, 'Sale not found');
      for (const i of sale.items) await tx.q('UPDATE products SET stock = stock + $1 WHERE id = $2 AND gym_id = $3', [i.qty, i.productId, req.gymId]);
    });
    await audit(db, req, 'sale.returned', `Sale #${req.params.id}`);
    res.json({ success: true });
  });

  // ================= loyalty points =================
  api.get('/points', async (req, res) => {
    const s = scope(req, req.query.memberId);
    if (req.user.role !== 'member' && !can(req.user.role, 'members.read')) fail(403, 'Your role does not allow this.');
    if (!s.memberId) return res.json(await db.q('SELECT m.id AS member_id, m.name, m.code, SUM(p.points)::int AS balance FROM points p JOIN members m ON m.id = p.member_id WHERE p.gym_id = $1 GROUP BY m.id, m.name, m.code HAVING SUM(p.points) <> 0 ORDER BY balance DESC', [req.gymId]));
    const ledger = await db.q('SELECT points, reason, at FROM points WHERE gym_id = $1 AND member_id = $2 ORDER BY id DESC LIMIT 100', [req.gymId, s.memberId]);
    res.json({ balance: ledger.reduce((t, r) => t + r.points, 0), ledger });
  });
  api.post('/points', requirePerm('billing.write'), async (req, res) => {
    const m = await getMember(db, req, toId(req.body?.memberId));
    const pts = Math.round(num(req.body?.points) ?? 0) || fail(400, 'Enter a number of points');
    const balance = (await db.one('SELECT COALESCE(SUM(points), 0)::int AS n FROM points WHERE gym_id = $1 AND member_id = $2', [req.gymId, m.id])).n;
    if (balance + pts < 0) fail(400, `${m.name} only has ${balance} points`);
    await db.q('INSERT INTO points (gym_id, member_id, points, reason, at) VALUES ($1, $2, $3, $4, $5)', [req.gymId, m.id, pts, str(req.body?.reason, 120) ?? (pts > 0 ? 'Added by staff' : 'Redeemed'), now()]);
    await audit(db, req, 'points.adjusted', `${m.name}: ${pts > 0 ? '+' : ''}${pts}`);
    res.status(201).json({ balance: balance + pts });
  });

  // ================= profit & loss =================
  api.get('/finance/pnl', ...finance, async (req, res) => {
    const t = today();
    const months = Array.from({ length: 6 }, (_, i) => addMonths(`${t.slice(0, 7)}-01`, i - 5).slice(0, 7));
    const from = `${months[0]}-01`;
    const by = async (sql) => new Map((await db.q(sql, [req.gymId, from])).map((r) => [r.month, r.total]));
    const collections = await by("SELECT SUBSTR(date, 1, 7) AS month, SUM(CASE WHEN kind = 'refund' THEN -amount ELSE amount END)::float8 AS total FROM payments WHERE gym_id = $1 AND date >= $2 GROUP BY 1");
    const shopSales = await by('SELECT SUBSTR(date, 1, 7) AS month, SUM(total)::float8 AS total FROM sales WHERE gym_id = $1 AND date >= $2 GROUP BY 1');
    const shopCost = await by('SELECT SUBSTR(date, 1, 7) AS month, SUM(cost)::float8 AS total FROM sales WHERE gym_id = $1 AND date >= $2 GROUP BY 1');
    const expenses = await by('SELECT SUBSTR(date, 1, 7) AS month, SUM(amount)::float8 AS total FROM expenses WHERE gym_id = $1 AND date >= $2 GROUP BY 1');
    const salaries = (await db.one("SELECT COALESCE(SUM(salary), 0)::float8 AS s FROM users WHERE gym_id = $1 AND role <> 'member' AND active", [req.gymId])).s;
    res.json({
      // Estimated profit = member collections + shop sales − cost of goods sold − recorded expenses − current monthly salaries.
      months: months.map((m) => {
        const row = { month: m, collections: money(collections.get(m) ?? 0), shop: money(shopSales.get(m) ?? 0), costOfGoods: money(shopCost.get(m) ?? 0), expenses: money(expenses.get(m) ?? 0), salaries: money(salaries) };
        return { ...row, profit: money(row.collections + row.shop - row.costOfGoods - row.expenses - row.salaries) };
      }),
      byCategory: await db.q('SELECT category, SUM(amount)::float8 AS total FROM expenses WHERE gym_id = $1 AND date >= $2 GROUP BY category ORDER BY total DESC', [req.gymId, addDays(t, -89)]),
    });
  });

  // ================= analytics =================
  // Every figure carries the formula that produced it, so nothing on the page is a black box.
  api.get('/analytics', requireFeature('reports'), requirePerm('analytics'), async (req, res) => {
    const t = today();
    const g = req.gymId;
    const members = (await db.q(`${MEMBER_SELECT} WHERE m.gym_id = $1`, [g])).map(decorate);
    const current = members.filter((m) => ['active', 'expiring', 'trial', 'overdue'].includes(m.status));
    const plans = new Map((await db.q('SELECT * FROM plans WHERE gym_id = $1', [g])).map((p) => [p.id, p]));
    const monthsOf = (p) => (p.durationUnit === 'year' ? p.durationValue * 12 : p.durationUnit === 'month' ? p.durationValue : (p.durationValue * (p.durationUnit === 'week' ? 7 : 1)) / 30);
    const mrr = current.reduce((s, m) => { const p = plans.get(m.planId); return s + (p && p.price > 0 ? p.price / Math.max(monthsOf(p), 0.03) : 0); }, 0);
    const one = async (sql, params) => db.one(sql, params);

    const collected30 = (await one("SELECT COALESCE(SUM(CASE WHEN kind = 'refund' THEN -amount ELSE amount END), 0)::float8 AS s FROM payments WHERE gym_id = $1 AND date >= $2", [g, addDays(t, -29)])).s;
    const ended = await db.q('SELECT ms.member_id, ms.end_date, EXISTS (SELECT 1 FROM memberships x WHERE x.member_id = ms.member_id AND x.start_date > ms.end_date) AS renewed FROM memberships ms WHERE ms.gym_id = $1 AND ms.end_date BETWEEN $2 AND $3', [g, addDays(t, -90), addDays(t, -1)]);
    const renewed = ended.filter((e) => e.renewed).length;
    const churned30 = members.filter((m) => m.status === 'expired' && m.endDate >= addDays(t, -30)).length;
    const billed = await one("SELECT COALESCE(SUM(total), 0)::float8 AS total, COALESCE(SUM(amount_paid), 0)::float8 AS paid FROM invoices WHERE gym_id = $1 AND status <> 'void' AND issue_date >= $2", [g, addDays(t, -90)]);
    const leads = await one("SELECT COUNT(*) FILTER (WHERE stage = 'converted')::int AS won, COUNT(*) FILTER (WHERE stage = 'lost')::int AS lost, COUNT(*)::int AS total FROM leads WHERE gym_id = $1", [g]);
    const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

    const visits = await db.q('SELECT a.member_id, a.date, a.check_in, m.branch_id FROM attendance a JOIN members m ON m.id = a.member_id WHERE a.gym_id = $1 AND a.date >= $2', [g, addDays(t, -29)]);
    const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, visits: 0 }));
    const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => ({ day, visits: 0 }));
    const recent = new Map(); const earlier = new Map();
    for (const v of visits) {
      if (v.checkIn) hours[Number(v.checkIn.slice(0, 2))].visits++;
      const [y, mo, d] = v.date.split('-').map(Number);
      weekdays[new Date(y, mo - 1, d).getDay()].visits++;
      const bucket = v.date >= addDays(t, -13) ? recent : earlier;
      bucket.set(v.memberId, (bucket.get(v.memberId) ?? 0) + 1);
    }
    const noShows = new Set((await db.q("SELECT DISTINCT member_id FROM pt_sessions WHERE gym_id = $1 AND status = 'no_show' AND date >= $2", [g, addDays(t, -29)])).map((r) => r.memberId));

    // Retention risk: transparent rules, each adding points. No prediction model is involved.
    const atRisk = current.map((m) => {
      const reasons = []; let score = 0;
      const gap = diffDays(t, m.lastVisit ?? m.startDate ?? m.joinedAt);
      if (gap >= 14) { score += 40; reasons.push(`No visit for ${gap} days`); }
      const was = earlier.get(m.id) ?? 0; const is = recent.get(m.id) ?? 0;
      if (was >= 4 && is < was / 2) { score += 20; reasons.push(`Visits fell from ${was} to ${is} (last 2 weeks vs the 2 before)`); }
      if (m.status === 'expiring' && !m.autoRenew) { score += 20; reasons.push(`Membership ends in ${m.daysLeft} day${m.daysLeft === 1 ? '' : 's'}`); }
      if (m.status === 'overdue') { score += 20; reasons.push('Payment overdue'); }
      if (noShows.has(m.id)) { score += 10; reasons.push('Missed a training session'); }
      return { id: m.id, name: m.name, code: m.code, phone: m.phone, score, reasons };
    }).filter((m) => m.score >= 20).sort((a, b) => b.score - a.score).slice(0, 20);

    const branches = await db.q('SELECT id, name FROM branches WHERE gym_id = $1 ORDER BY id', [g]);
    res.json({
      kpis: [
        { key: 'active', label: 'Active members', value: current.length, formula: 'Members whose membership is running today (active, expiring, trial or payment overdue).' },
        { key: 'mrr', label: 'Monthly recurring revenue', value: money(mrr), money: true, formula: "Sum of each active member's plan price ÷ plan length in months." },
        { key: 'arpm', label: 'Revenue per member (30 days)', value: current.length ? money(collected30 / current.length) : null, money: true, formula: 'Payments minus refunds in the last 30 days ÷ active members.' },
        { key: 'renewal', label: 'Renewal rate (90 days)', value: pct(renewed, ended.length), unit: '%', formula: `Memberships that ended in the last 90 days and were followed by another term (${renewed}) ÷ all that ended (${ended.length}).` },
        { key: 'churn', label: 'Churn (30 days)', value: pct(churned30, current.length + churned30), unit: '%', formula: `Members who expired in the last 30 days and have not renewed (${churned30}) ÷ active members plus those (${current.length + churned30}).` },
        { key: 'retention', label: 'Retention (30 days)', value: pct(current.length, current.length + churned30), unit: '%', formula: '100% − churn.' },
        { key: 'collection', label: 'Collection efficiency (90 days)', value: pct(billed.paid, billed.total), unit: '%', formula: 'Amount paid ÷ amount invoiced, for invoices issued in the last 90 days.' },
        { key: 'leads', label: 'Lead conversion', value: pct(leads.won, leads.won + leads.lost), unit: '%', formula: `Leads converted (${leads.won}) ÷ leads closed, i.e. converted + lost (${leads.won + leads.lost}).` },
      ],
      hours: hours.filter((h) => h.hour >= 5 && h.hour <= 22),
      weekdays,
      planRevenue: await db.q("SELECT ms.plan_name AS name, SUM(i.amount_paid)::float8 AS total FROM invoices i JOIN memberships ms ON ms.id = i.membership_id WHERE i.gym_id = $1 AND i.issue_date >= $2 AND i.status <> 'void' GROUP BY ms.plan_name ORDER BY total DESC", [g, addDays(t, -90)]),
      trainers: await db.q(
        `SELECT u.id, u.name, (SELECT COUNT(*)::int FROM members m WHERE m.trainer_id = u.id) AS members,
           (SELECT COUNT(*)::int FROM pt_sessions s WHERE s.trainer_id = u.id AND s.status = 'completed' AND s.date >= $2) AS sessions,
           (SELECT COALESCE(SUM(p.price), 0)::float8 FROM pt_packages p WHERE p.trainer_id = u.id AND p.created_at >= $3) AS pt_revenue,
           (SELECT ROUND(AVG(s.rating)::numeric, 1)::float8 FROM pt_sessions s WHERE s.trainer_id = u.id AND s.rating IS NOT NULL) AS rating
         FROM users u WHERE u.gym_id = $1 AND u.role = 'trainer' ORDER BY u.name`, [g, addDays(t, -29), new Date(Date.now() - 90 * 864e5).toISOString()]),
      branches: branches.map((b) => ({ ...b, members: members.filter((m) => m.branchId === b.id).length, active: current.filter((m) => m.branchId === b.id).length, visits: visits.filter((v) => v.branchId === b.id).length })),
      atRisk,
    });
  });

  // ================= device key for turnstiles and door controllers =================
  api.post('/gym/device-key', owner, async (req, res) => {
    const key = randomToken(24);
    await db.q('UPDATE gyms SET device_key_hash = $1 WHERE id = $2', [crypto.createHash('sha256').update(key).digest('hex'), req.gymId]);
    await audit(db, req, 'gym.device_key_created');
    res.status(201).json({ key });
  });
}
