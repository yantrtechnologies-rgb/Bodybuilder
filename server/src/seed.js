import { hashPassword, randomToken } from './auth.js';
import { today, now, addDays, addMonths, periodEnd } from './dates.js';

export const FEATURES = [
  { key: 'leads', label: 'Sales CRM (leads pipeline)' },
  { key: 'online_payments', label: 'Online payments (Razorpay links)' },
  { key: 'coaching', label: 'Workouts, daily logs and weight tracking' },
  { key: 'reports', label: 'Reports and CSV exports' },
  { key: 'bulk_import', label: 'Bulk member import' },
  { key: 'classes', label: 'Classes and bookings' },
  { key: 'pt', label: 'Personal training' },
  { key: 'finance', label: 'Expenses and profit & loss' },
  { key: 'marketing', label: 'Coupons, campaigns and loyalty points' },
  { key: 'shop', label: 'Shop and inventory' },
  { key: 'equipment', label: 'Equipment maintenance' },
  { key: 'multi_branch', label: 'Multiple branches' },
  { key: 'whatsapp', label: 'WhatsApp reminders and receipts' },
  { key: 'sms', label: 'SMS reminders and receipts' },
];
const PRO = ['leads', 'online_payments', 'coaching', 'reports', 'bulk_import', 'classes', 'pt', 'finance', 'marketing', 'whatsapp', 'sms'];
/**
 * Monthly and yearly price of each built-in plan, in rupees. Set 3 December 2026.
 * Starter monthly went from 1,499 to 1,500 on 4 December 2026: card EMI starts at 1,500.
 */
const PRICES = { starter: [1500, 11999], professional: [2999, 28999], premium: [6999, 66999] };

/** Member and staff-login limits of the built-in plans. Set 3 December 2026. Premium stays unlimited. */
const LIMITS = { starter: [100, 4], professional: [400, 10] };

/** Brings plans created by an earlier version up to date with features added since. Runs once per version. */
export async function upgrade(db) {
  // Price change of 3 December 2026, applied once to the built-in plans. Later edits in the Platform console are kept.
  if (!(await db.one("SELECT 1 AS x FROM platform_settings WHERE key = 'pricesV2'"))) {
    for (const [code, [monthly, yearly]] of Object.entries(PRICES)) await db.q('UPDATE saas_plans SET price_monthly = $1, price_yearly = $2 WHERE code = $3', [monthly, yearly, code]);
    await db.q("INSERT INTO platform_settings (key, value) VALUES ('pricesV2', 'done') ON CONFLICT (key) DO NOTHING");
  }
  // Starter monthly 1,499 -> 1,500 (4 December 2026), applied once and only if the price is still the old one.
  if (!(await db.one("SELECT 1 AS x FROM platform_settings WHERE key = 'pricesV3'"))) {
    await db.q("UPDATE saas_plans SET price_monthly = 1500 WHERE code = 'starter' AND price_monthly = 1499");
    await db.q("INSERT INTO platform_settings (key, value) VALUES ('pricesV3', 'done') ON CONFLICT (key) DO NOTHING");
  }
  // Limit change of 3 December 2026, applied once to the built-in plans. Later edits in the Platform console are kept.
  if (!(await db.one("SELECT 1 AS x FROM platform_settings WHERE key = 'limitsV2'"))) {
    for (const [code, [members, staff]] of Object.entries(LIMITS)) await db.q('UPDATE saas_plans SET max_members = $1, max_staff = $2 WHERE code = $3', [members, staff, code]);
    await db.q("INSERT INTO platform_settings (key, value) VALUES ('limitsV2', 'done') ON CONFLICT (key) DO NOTHING");
  }
  if (await db.one("SELECT 1 AS x FROM platform_settings WHERE key = 'featuresV4'")) return;
  const all = FEATURES.map((f) => f.key);
  for (const p of await db.q('SELECT id, code, features FROM saas_plans')) {
    const want = p.code === 'premium' ? all : p.code === 'professional' ? PRO : null;
    if (want) await db.q('UPDATE saas_plans SET features = $1 WHERE id = $2', [JSON.stringify([...new Set([...(p.features ?? []), ...want])]), p.id]);
  }
  await db.q("INSERT INTO platform_settings (key, value) VALUES ('featuresV4', 'done') ON CONFLICT (key) DO NOTHING");
}

/**
 * First boot only. Always creates the platform admin and the SaaS plans;
 * unless SEED_DEMO=false it also creates two sample gyms so every screen has data
 * (two, so that tenant isolation and per-gym branding can be seen straight away).
 */
export async function seed(db) {
  if ((await db.one('SELECT COUNT(*)::int AS n FROM users')).n > 0) return;
  const production = process.env.NODE_ENV === 'production';
  // A live server never starts with a well-known admin password or sample gyms by accident.
  if (production && !(process.env.ADMIN_PASSWORD?.length >= 10)) throw new Error('Set ADMIN_PASSWORD (10+ characters) before the first production start');
  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@bodybuilder.app').toLowerCase();
  const adminPw = hashPassword(process.env.ADMIN_PASSWORD || 'admin1234');
  const demoPw = hashPassword(process.env.DEMO_PASSWORD || 'demo1234');
  const withDemo = production ? process.env.SEED_DEMO === 'true' : process.env.SEED_DEMO !== 'false';
  const t = today();
  const all = FEATURES.map((f) => f.key);

  await db.tx(async (tx) => {
    await tx.q('INSERT INTO users (name, email, password_hash, salt, role, created_at) VALUES ($1, $2, $3, $4, $5, $6)', ['Platform Admin', adminEmail, adminPw.hash, adminPw.salt, 'super_admin', now()]);
    const saas = {};
    for (const [i, [code, name, monthly, yearly, members, staff, features]] of [
      ['starter', 'Starter', ...PRICES.starter, ...LIMITS.starter, []],
      ['professional', 'Professional', ...PRICES.professional, ...LIMITS.professional, PRO],
      ['premium', 'Premium', ...PRICES.premium, null, null, all],
    ].entries()) {
      saas[code] = (await tx.one('INSERT INTO saas_plans (code, name, price_monthly, price_yearly, max_members, max_staff, features, sort) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id', [code, name, monthly, yearly, members, staff, JSON.stringify(features), i])).id;
    }
    await tx.q("INSERT INTO platform_settings (key, value) VALUES ('featuresV4', 'done') ON CONFLICT (key) DO NOTHING");
    if (!withDemo) return;

    // Small deterministic generator so every fresh install gets the same sample data.
    let s = 20261201;
    const rand = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
    const between = (a, b) => a + Math.floor(rand() * (b - a + 1));
    const pad = (n, w = 2) => String(n).padStart(w, '0');
    const clock = new Date();
    const methods = ['UPI', 'Cash', 'UPI', 'Card', 'UPI', 'Bank transfer'];

    const makeGym = async ({ name, slug, color, tagline, city, prefix, ownerName, ownerEmail, plan, status, ends, code, referredBy }) => {
      const gym = await tx.one(
        `INSERT INTO gyms (name, slug, business_name, owner_name, email, phone, address, city, tagline, about, hours, primary_color, member_prefix, saas_plan_id, subscription_status, subscription_ends, referral_code, referred_by, checkin_token, terms, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21) RETURNING *`,
        [name, slug, `${name} Pvt Ltd`, ownerName, ownerEmail, `+91 98${between(10000000, 99999999)}`, '12 MG Road', city, tagline,
          'Strength floor, cardio zone, group classes and certified trainers under one roof.', 'Mon–Sat 5:30 am – 10:30 pm · Sun 7 am – 1 pm', color, prefix, plan, 'trial', ends, code, referredBy ?? null, randomToken(12),
          'Memberships are non-transferable. Fees once paid are refundable only as per the gym’s refund policy.', now()],
      );
      await tx.q('INSERT INTO branches (gym_id, name, address) VALUES ($1, $2, $3)', [gym.id, 'Main branch', `12 MG Road, ${city}`]);
      const user = async (uname, email, role, memberId = null) => (await tx.one('INSERT INTO users (name, email, password_hash, salt, role, gym_id, member_id, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id', [uname, email, demoPw.hash, demoPw.salt, role, gym.id, memberId, now()])).id;
      await user(ownerName, ownerEmail, 'owner');
      const plans = [];
      for (const [pname, category, value, unit, price, fee] of [['Monthly', 'Membership', 1, 'month', 1500, 500], ['Quarterly', 'Membership', 3, 'month', 4000, 500], ['Half-Yearly', 'Membership', 6, 'month', 7000, 0], ['Annual', 'Membership', 12, 'month', 12000, 0], ['7-Day Trial', 'Trial', 7, 'day', 0, 0]]) {
        plans.push(await tx.one('INSERT INTO plans (gym_id, name, category, duration_value, duration_unit, price, admission_fee) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *', [gym.id, pname, category, value, unit, price, fee]));
      }
      return { gym, plans, user };
    };

    let seq = { member: 0, invoice: 0, receipt: 0 };
    const addMember = async (g, plans, i, [name, gender, planIdx, expiresIn, rate, goal, weight, goalWeight, height, absent, pay = 'full'], trainerId, email) => {
      const plan = planIdx == null ? null : plans[planIdx];
      const endDate = plan ? addDays(t, expiresIn) : null;
      const startDate = plan ? addMonths(addDays(endDate, 1), -plan.durationValue) : null;
      const earlier = plan && plan.durationValue <= 3 ? between(0, 2) : 0;
      const joinedAt = plan ? addMonths(startDate, -plan.durationValue * earlier) : addDays(t, -3);
      const member = await tx.one(
        `INSERT INTO members (gym_id, code, qr_token, name, email, phone, gender, dob, goal, height, goal_weight, trainer_id, plan_id, start_date, end_date, joined_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) RETURNING id`,
        [g.id, `${g.memberPrefix}-${pad(++seq.member, 4)}`, randomToken(12), name, email ?? `${name.toLowerCase().replace(' ', '.')}@example.com`, `+91 9${between(100000000, 999999999)}`, gender,
          `${between(1984, 2004)}-${pad(between(1, 12))}-${pad(between(1, 28))}`, goal, height, goalWeight, trainerId, plan?.id ?? null, startDate, endDate, joinedAt],
      );
      // One membership + invoice per term back to the joining date; the current term may be unpaid or part-paid.
      for (let term = earlier; plan && term >= 0; term--) {
        const ps = addMonths(startDate, -plan.durationValue * term);
        const pe = periodEnd(ps, plan.durationValue, plan.durationUnit);
        const ms = await tx.one('INSERT INTO memberships (gym_id, member_id, plan_id, plan_name, price, start_date, end_date, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id', [g.id, member.id, plan.id, plan.name, plan.price, ps, pe, now()]);
        const paid = term > 0 || pay === 'full' ? plan.price : pay === 'part' ? Math.round(plan.price * 0.4) : 0;
        const number = `INV-${pad(++seq.invoice, 5)}`;
        const inv = await tx.one(
          'INSERT INTO invoices (gym_id, number, member_id, member_name, membership_id, issue_date, due_date, subtotal, total, amount_paid, status, created_at) VALUES ($1, $2, $3, $4, $5, $6, $6, $7, $7, $8, $9, $10) RETURNING id',
          [g.id, number, member.id, name, ms.id, ps, plan.price, paid, paid >= plan.price ? 'paid' : paid > 0 ? 'partial' : 'unpaid', now()],
        );
        await tx.q('INSERT INTO invoice_items (gym_id, invoice_id, description, amount) VALUES ($1, $2, $3, $4)', [g.id, inv.id, `${plan.name} (${ps} to ${pe})`, plan.price]);
        if (paid > 0) {
          await tx.q("INSERT INTO payments (gym_id, invoice_id, member_id, member_name, receipt_no, kind, amount, method, date, created_by, created_at) VALUES ($1, $2, $3, $4, $5, 'payment', $6, $7, $8, 'Sample data', $9)",
            [g.id, inv.id, member.id, name, `RCP-${pad(++seq.receipt, 5)}`, paid, methods[between(0, methods.length - 1)], ps, now()]);
        }
      }
      const attended = [];
      for (let ago = 59; ago >= 0; ago--) {
        const date = addDays(t, -ago);
        if (!plan || date < joinedAt || date > endDate || ago < absent) continue;
        const sunday = new Date(clock.getFullYear(), clock.getMonth(), clock.getDate() - ago).getDay() === 0;
        if (rand() > (sunday ? rate * 0.3 : rate)) continue;
        let checkIn; let checkOut = null;
        if (ago === 0) {
          const latest = Math.min(clock.getHours() * 60 + clock.getMinutes(), 20 * 60);
          if (latest < 6 * 60 + 15) continue;
          const mins = between(6 * 60, latest - 10);
          checkIn = `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`;
        } else {
          const mins = rand() < 0.55 ? between(6 * 60, 9 * 60) : between(17 * 60, 20 * 60);
          const out = mins + between(50, 100);
          checkIn = `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`;
          checkOut = `${pad(Math.floor(out / 60))}:${pad(out % 60)}`;
        }
        await tx.q('INSERT INTO attendance (gym_id, member_id, date, check_in, check_out) VALUES ($1, $2, $3, $4, $5)', [g.id, member.id, date, checkIn, checkOut]);
        attended.push(date);
      }
      for (let week = 9; week >= 0; week--) {
        const date = addDays(t, -week * 7 - (i % 4));
        if (date < joinedAt) continue;
        const value = weight + (goalWeight - weight) * ((9 - week) / 9) * 0.55 + (rand() - 0.5) * 0.8;
        await tx.q('INSERT INTO weights (gym_id, member_id, date, weight) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [g.id, member.id, date, Math.round(value * 10) / 10]);
      }
      if (i < 4) {
        const sessions = ['Chest & triceps', 'Back & biceps', 'Leg day', 'Shoulders & core', 'Full body circuit', 'Cardio + mobility'];
        for (const [n, date] of attended.slice(-5).entries()) {
          await tx.q('INSERT INTO daily_logs (gym_id, member_id, date, workout, duration, calories, water, sleep, mood) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [g.id, member.id, date, sessions[(n + i) % sessions.length], between(45, 90), between(1900, 2700), between(20, 40) / 10, between(60, 85) / 10, between(3, 5)]);
        }
      }
      return member.id;
    };
    const closeGym = async (g) => { await tx.q('UPDATE gyms SET member_seq = $1, invoice_seq = $2, receipt_seq = $3 WHERE id = $4', [seq.member, seq.invoice, seq.receipt, g.id]); seq = { member: 0, invoice: 0, receipt: 0 }; };

    // ---------- Gym 1: Iron Forge (paying, Professional) ----------
    const a = await makeGym({ name: 'Iron Forge Fitness', slug: 'iron-forge', color: '#e9b949', tagline: 'Built rep by rep.', city: 'Bhubaneswar', prefix: 'IF', ownerName: 'Rahul Khanna', ownerEmail: 'owner@ironforge.demo', plan: saas.premium, status: 'active', ends: addDays(t, 21), code: 'IRONFORGE' });
    await tx.q("UPDATE gyms SET subscription_status = 'active' WHERE id = $1", [a.gym.id]);
    await tx.q("INSERT INTO saas_invoices (gym_id, plan_name, cycle, amount, period_start, period_end, method, paid_at) VALUES ($1, 'Premium', 'monthly', 4999, $2, $3, 'UPI', $4)", [a.gym.id, addDays(t, -9), addDays(t, 21), now()]);
    await a.user('Meena Das', 'manager@ironforge.demo', 'manager');
    await a.user('Sunita Rao', 'desk@ironforge.demo', 'receptionist');
    const trainer = await a.user('Vikas Nair', 'trainer@ironforge.demo', 'trainer');
    const people = [
      ['Arjun Mehta', 'Male', 3, 142, 0.8, 'Muscle gain', 72, 78, 176, 0],
      ['Priya Sharma', 'Female', 1, 38, 0.7, 'Fat loss', 68, 60, 162, 0],
      ['Rohan Verma', 'Male', 0, 4, 0.6, 'General fitness', 81, 76, 174, 0, 'part'],
      ['Sneha Iyer', 'Female', 2, 96, 0.75, 'Strength', 58, 60, 165, 0],
      ['Vikram Singh', 'Male', 3, 231, 0.85, 'Powerlifting', 92, 95, 181, 0],
      ['Ananya Gupta', 'Female', 0, 2, 0.5, 'Fat loss', 74, 65, 160, 0],
      ['Karan Malhotra', 'Male', 1, -6, 0.4, 'Muscle gain', 66, 72, 172, 0],
      ['Neha Joshi', 'Female', 0, 19, 0.65, 'Toning', 61, 57, 158, 0, 'none'],
      ['Aditya Rao', 'Male', 2, 61, 0.7, 'Endurance', 78, 74, 178, 0],
      ['Kavya Nair', 'Female', 1, 6, 0.55, 'General fitness', 55, 55, 163, 0],
      ['Rahul Desai', 'Male', 0, -15, 0.3, 'Fat loss', 96, 84, 175, 0],
      ['Ishita Kapoor', 'Female', 3, 305, 0.8, 'Strength', 63, 64, 167, 0],
      ['Manish Patel', 'Male', 1, 52, 0.6, 'Fat loss', 88, 80, 170, 16],
      ['Divya Reddy', 'Female', 0, 11, 0.7, 'Toning', 59, 56, 161, 0],
      ['Siddharth Jain', 'Male', 2, 128, 0.45, 'Muscle gain', 70, 76, 179, 12],
      ['Pooja Bhatt', 'Female', 1, 73, 0.7, 'Fat loss', 71, 63, 159, 0, 'none'],
      ['Amit Chaudhary', 'Male', 0, -41, 0.35, 'General fitness', 84, 80, 173, 0],
      ['Riya Sen', 'Female', 0, 24, 0.6, 'Endurance', 54, 54, 164, 0],
      ['Nikhil Kulkarni', 'Male', 3, 188, 0.75, 'Strength', 80, 82, 182, 0],
      ['Meera Pillai', 'Female', 1, 7, 0.5, 'Fat loss', 66, 60, 157, 0],
      ['Harsh Agarwal', 'Male', null, null, 0, 'Muscle gain', 69, 75, 175, 0],
      ['Tanvi Deshmukh', 'Female', 0, 27, 0.8, 'Toning', 60, 57, 166, 0],
      ['Yash Thakur', 'Male', 2, 15, 0.65, 'Muscle gain', 64, 70, 177, 0],
      ['Simran Kaur', 'Female', 3, 264, 0.7, 'General fitness', 62, 60, 168, 0],
    ];
    for (const [i, p] of people.entries()) {
      const id = await addMember(a.gym, a.plans, i, p, i < 8 ? trainer : null, i === 0 ? 'member@ironforge.demo' : undefined);
      if (i === 0) await a.user(p[0], 'member@ironforge.demo', 'member', id);
      if (i === 20) await tx.q("UPDATE members SET hold = NULL WHERE id = $1", [id]);
    }
    await tx.q("UPDATE members SET hold = 'frozen' WHERE gym_id = $1 AND name = 'Siddharth Jain'", [a.gym.id]);
    await closeGym(a.gym);

    const ex = (name, sets, reps) => ({ name, sets, reps });
    for (const [title, level, focus, days, exercises] of [
      ['Push day', 'Intermediate', 'Chest, shoulders, triceps', 'Mon,Thu', [ex('Bench press', 4, '6-8'), ex('Incline dumbbell press', 3, '8-10'), ex('Overhead press', 3, '8'), ex('Lateral raise', 3, '12-15'), ex('Triceps pushdown', 3, '12')]],
      ['Pull day', 'Intermediate', 'Back, biceps', 'Tue,Fri', [ex('Deadlift', 3, '5'), ex('Pull-ups', 4, 'To failure'), ex('Barbell row', 3, '8'), ex('Face pull', 3, '15'), ex('Barbell curl', 3, '10')]],
      ['Leg day', 'Intermediate', 'Quads, hamstrings, glutes', 'Wed,Sat', [ex('Back squat', 4, '6-8'), ex('Romanian deadlift', 3, '8-10'), ex('Leg press', 3, '12'), ex('Walking lunges', 3, '12 each'), ex('Calf raise', 4, '15')]],
      ['Beginner full body', 'Beginner', 'Whole body, 3 days a week', 'Mon,Wed,Fri', [ex('Goblet squat', 3, '10'), ex('Push-ups', 3, '8-12'), ex('Lat pulldown', 3, '10'), ex('Dumbbell shoulder press', 3, '10'), ex('Plank', 3, '30-45 sec')]],
    ]) await tx.q('INSERT INTO workouts (gym_id, title, level, focus, days, exercises) VALUES ($1, $2, $3, $4, $5, $6)', [a.gym.id, title, level, focus, days, JSON.stringify(exercises)]);

    for (const [name, source, stage, interest, follow, daysAgo] of [
      ['Isha Bansal', 'Walk-in', 'new', 'Weight loss, evenings', 1, 0], ['Dev Malhotra', 'Instagram', 'new', 'Personal training', 0, 1], ['Farhan Qureshi', 'Website', 'new', 'Annual plan pricing', 2, 1],
      ['Ritika Bose', 'Referral', 'attempted', 'Couple membership', 0, 3], ['Sameer Kohli', 'Walk-in', 'contacted', 'Morning batch', 2, 4], ['Nandini Rao', 'Instagram', 'visit', 'Wants a tour on Saturday', 3, 5],
      ['Gaurav Sethi', 'Referral', 'trial_booked', '7-day trial', 1, 6], ['Lakshmi Menon', 'Walk-in', 'trial_done', 'Liked the strength floor', 0, 9], ['Tarun Ahuja', 'Website', 'proposal', 'Quarterly, asked for discount', 1, 10],
      ['Zoya Khan', 'Corporate', 'negotiation', '12 staff memberships', 4, 12], ['Pankaj Tiwari', 'Walk-in', 'lost', 'Joined a gym nearer home', null, 20],
    ]) {
      const at = new Date(Date.now() - daysAgo * 864e5).toISOString();
      const lead = await tx.one('INSERT INTO leads (gym_id, name, phone, source, interest, stage, follow_up, lost_reason, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9) RETURNING id',
        [a.gym.id, name, `+91 9${between(100000000, 999999999)}`, source, interest, stage, follow == null ? null : addDays(t, follow), stage === 'lost' ? 'Location' : null, at]);
      await tx.q("INSERT INTO lead_activities (gym_id, lead_id, kind, note, by_name, at) VALUES ($1, $2, 'created', 'Lead added', 'Sunita Rao', $3)", [a.gym.id, lead.id, at]);
    }

    // Sample data for the Phase 2 and 3 modules.
    const G = a.gym.id;
    await tx.q("UPDATE gyms SET listed = TRUE WHERE id = $1", [G]);
    await tx.q("UPDATE users SET salary = CASE role WHEN 'manager' THEN 28000 WHEN 'receptionist' THEN 16000 WHEN 'trainer' THEN 22000 ELSE NULL END WHERE gym_id = $1", [G]);
    for (const [day, cname, start, end, cap] of [[0, 'Morning HIIT', '06:30', '07:15', 12], [0, 'Evening Yoga', '18:30', '19:30', 15], [1, 'Zumba', '18:00', '19:00', 20], [1, 'Strength Basics', '07:00', '08:00', 10], [2, 'Morning HIIT', '06:30', '07:15', 12], [3, 'Spin Class', '19:00', '19:45', 8], [4, 'Evening Yoga', '18:30', '19:30', 15], [5, 'Zumba', '10:00', '11:00', 20]]) {
      await tx.q("INSERT INTO class_sessions (gym_id, name, instructor_id, date, start_time, end_time, capacity, location) VALUES ($1, $2, $3, $4, $5, $6, $7, 'Studio 1')", [G, cname, trainer, addDays(t, day), start, end, cap]);
    }
    for (const [ago, category, amount, vendor] of [[2, 'Rent', 45000, 'Landlord'], [5, 'Electricity', 9200, 'TPCODL'], [9, 'Cleaning', 3500, 'CleanCo'], [12, 'Marketing', 6000, 'Instagram ads'], [33, 'Rent', 45000, 'Landlord'], [36, 'Electricity', 8700, 'TPCODL'], [40, 'Repairs', 2400, 'FitServ']]) {
      await tx.q("INSERT INTO expenses (gym_id, date, category, amount, vendor, method, created_by) VALUES ($1, $2, $3, $4, $5, 'Bank transfer', 'Sample data')", [G, addDays(t, -ago), category, amount, vendor]);
    }
    for (const [pname, category, cost, price, stock, low] of [['Whey Protein 1 kg', 'Supplements', 1900, 2499, 14, 5], ['Protein Bar', 'Supplements', 55, 90, 3, 10], ['Shaker Bottle', 'Accessories', 120, 249, 22, 5], ['Gym Towel', 'Merchandise', 90, 199, 18, 5], ['Water 1 L', 'Beverages', 12, 20, 60, 20], ['Lifting Straps', 'Accessories', 150, 349, 7, 4]]) {
      await tx.q('INSERT INTO products (gym_id, name, category, cost, price, stock, low_stock_at) VALUES ($1, $2, $3, $4, $5, $6, $7)', [G, pname, category, cost, price, stock, low]);
    }
    for (const [ename, code2, brand, status, every, last] of [['Treadmill 1', 'EQ-001', 'Cosco', 'ok', 90, 20], ['Treadmill 2', 'EQ-002', 'Cosco', 'needs_service', 90, 120], ['Spin Bike 3', 'EQ-007', 'Powermax', 'ok', 60, 75], ['Cable Crossover', 'EQ-011', 'Jerai', 'ok', 180, 40], ['Leg Press', 'EQ-014', 'Jerai', 'out_of_order', 180, 200]]) {
      const eq = await tx.one('INSERT INTO equipment (gym_id, name, asset_code, brand, purchase_date, warranty_until, status, service_every_days, last_service) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id', [G, ename, code2, brand, addDays(t, -500), addDays(t, 230), status, every, addDays(t, -last)]);
      if (status !== 'ok') await tx.q("INSERT INTO maintenance_logs (gym_id, equipment_id, date, kind, note, by_name) VALUES ($1, $2, $3, 'fault', $4, 'Sunita Rao')", [G, eq.id, addDays(t, -2), status === 'out_of_order' ? 'Seat rail jammed' : 'Belt slipping at higher speeds']);
    }
    await tx.q("INSERT INTO coupons (gym_id, code, kind, value, valid_to, max_uses) VALUES ($1, 'NEWYEAR20', 'percent', 20, $2, 50), ($1, 'FLAT500', 'flat', 500, NULL, NULL)", [G, addDays(t, 45)]);

    // ---------- Gym 2: ZenFlow (on trial, referred by Iron Forge) ----------
    const b = await makeGym({ name: 'ZenFlow Yoga Studio', slug: 'zenflow', color: '#3ecf8e', tagline: 'Breathe. Move. Be.', city: 'Cuttack', prefix: 'ZF', ownerName: 'Aparna Mishra', ownerEmail: 'owner@zenflow.demo', plan: saas.professional, status: 'active', ends: addDays(t, 9), code: 'ZENFLOW1', referredBy: a.gym.id });
    await tx.q('INSERT INTO referral_rewards (referrer_gym_id, referred_gym_id, reward_days, created_at) VALUES ($1, $2, 30, $3)', [a.gym.id, b.gym.id, now()]);
    for (const [i, p] of [
      ['Lata Mohanty', 'Female', 0, 12, 0.7, 'Flexibility', 58, 56, 160, 0], ['Suresh Panda', 'Male', 1, 44, 0.6, 'Stress relief', 76, 72, 171, 0],
      ['Gita Sahoo', 'Female', 0, 3, 0.5, 'General fitness', 63, 60, 158, 0], ['Rakesh Jena', 'Male', 0, -4, 0.4, 'Back pain relief', 82, 78, 174, 0], ['Anu Tripathy', 'Female', 3, 200, 0.8, 'Flexibility', 55, 55, 163, 0],
    ].entries()) await addMember(b.gym, b.plans, i + 10, p, null);
    await closeGym(b.gym);
    await tx.q('UPDATE members SET branch_id = (SELECT MIN(br.id) FROM branches br WHERE br.gym_id = members.gym_id) WHERE branch_id IS NULL');
  });

  console.log(`[seed] Created platform admin ${adminEmail}${withDemo ? ' and two sample gyms' : ''}.`);
}
