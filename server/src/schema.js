// PostgreSQL schema. Every gym-owned table carries gym_id — the tenant boundary.
// Calendar dates are TEXT 'YYYY-MM-DD' and timestamps are ISO strings, so both database
// drivers (embedded PGlite locally, node-postgres in production) return identical values.
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS platform_settings (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS saas_plans (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  price_monthly DOUBLE PRECISION NOT NULL DEFAULT 0,
  price_yearly DOUBLE PRECISION NOT NULL DEFAULT 0,
  max_members INTEGER,            -- NULL = unlimited
  max_staff INTEGER,
  features JSONB NOT NULL DEFAULT '[]',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS gyms (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  business_name TEXT,
  owner_name TEXT,
  email TEXT,
  phone TEXT,
  address TEXT,
  city TEXT,
  gstin TEXT,
  tagline TEXT,
  about TEXT,
  hours TEXT,
  logo TEXT,
  primary_color TEXT NOT NULL DEFAULT '#e9b949',
  currency TEXT NOT NULL DEFAULT '₹',
  member_prefix TEXT NOT NULL DEFAULT 'M',
  terms TEXT,
  status TEXT NOT NULL DEFAULT 'active',            -- pending | active | suspended
  saas_plan_id INTEGER REFERENCES saas_plans(id),
  billing_cycle TEXT NOT NULL DEFAULT 'monthly',
  subscription_status TEXT NOT NULL DEFAULT 'trial', -- trial | active
  subscription_ends TEXT,
  referral_code TEXT NOT NULL UNIQUE,
  referred_by INTEGER REFERENCES gyms(id) ON DELETE SET NULL,
  checkin_token TEXT NOT NULL UNIQUE,
  member_seq INTEGER NOT NULL DEFAULT 0,
  invoice_seq INTEGER NOT NULL DEFAULT 0,
  receipt_seq INTEGER NOT NULL DEFAULT 0,
  reminder_offsets JSONB NOT NULL DEFAULT '[-7,-3,-1,0,3,7]',
  block_overdue_checkin BOOLEAN NOT NULL DEFAULT FALSE,
  max_staff_discount DOUBLE PRECISION NOT NULL DEFAULT 10,
  rzp_key_id TEXT,
  rzp_key_secret TEXT,      -- encrypted
  rzp_webhook_secret TEXT,  -- encrypted
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS saas_invoices (
  id SERIAL PRIMARY KEY,
  gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  plan_name TEXT NOT NULL,
  cycle TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  method TEXT,
  note TEXT,
  paid_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS referral_rewards (
  id SERIAL PRIMARY KEY,
  referrer_gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  referred_gym_id INTEGER NOT NULL UNIQUE REFERENCES gyms(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',   -- pending | rewarded | rejected
  reward_days INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  rewarded_at TEXT
);

CREATE TABLE IF NOT EXISTS plans (
  id SERIAL PRIMARY KEY,
  gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Membership',
  duration_value INTEGER NOT NULL DEFAULT 1,
  duration_unit TEXT NOT NULL DEFAULT 'month',  -- day | week | month | year
  price DOUBLE PRECISION NOT NULL DEFAULT 0,
  admission_fee DOUBLE PRECISION NOT NULL DEFAULT 0,
  tax_percent DOUBLE PRECISION NOT NULL DEFAULT 0,
  description TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE INDEX IF NOT EXISTS idx_plans_gym ON plans (gym_id);

CREATE TABLE IF NOT EXISTS members (
  id SERIAL PRIMARY KEY,
  gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  qr_token TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  gender TEXT,
  dob TEXT,
  address TEXT,
  emergency_contact TEXT,
  goal TEXT,
  notes TEXT,
  health_notes TEXT,
  height DOUBLE PRECISION,
  goal_weight DOUBLE PRECISION,
  avatar TEXT,
  trainer_id INTEGER,
  plan_id INTEGER REFERENCES plans(id) ON DELETE SET NULL,
  start_date TEXT,
  end_date TEXT,
  hold TEXT,                      -- NULL | frozen | suspended | cancelled
  joined_at TEXT NOT NULL,
  UNIQUE (gym_id, code)
);
CREATE INDEX IF NOT EXISTS idx_members_gym ON members (gym_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_members_email ON members (gym_id, email) WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  role TEXT NOT NULL,   -- super_admin | owner | manager | receptionist | trainer | member
  gym_id INTEGER REFERENCES gyms(id) ON DELETE CASCADE,
  member_id INTEGER REFERENCES members(id) ON DELETE CASCADE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_users_gym ON users (gym_id);

CREATE TABLE IF NOT EXISTS memberships (
  id SERIAL PRIMARY KEY,
  gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  plan_id INTEGER REFERENCES plans(id) ON DELETE SET NULL,
  plan_name TEXT NOT NULL,        -- snapshot: later plan edits never change past contracts
  price DOUBLE PRECISION NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_memberships_member ON memberships (gym_id, member_id);

CREATE TABLE IF NOT EXISTS invoices (
  id SERIAL PRIMARY KEY,
  gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  number TEXT NOT NULL,
  member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  member_name TEXT NOT NULL,
  membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
  issue_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  subtotal DOUBLE PRECISION NOT NULL,
  discount DOUBLE PRECISION NOT NULL DEFAULT 0,
  tax DOUBLE PRECISION NOT NULL DEFAULT 0,
  total DOUBLE PRECISION NOT NULL,
  amount_paid DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'unpaid',   -- unpaid | partial | paid | void
  note TEXT,
  pay_link_id TEXT,
  pay_link_url TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (gym_id, number)
);
CREATE INDEX IF NOT EXISTS idx_invoices_member ON invoices (gym_id, member_id);

CREATE TABLE IF NOT EXISTS invoice_items (
  id SERIAL PRIMARY KEY,
  gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id SERIAL PRIMARY KEY,
  gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  member_name TEXT NOT NULL,
  receipt_no TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'payment',    -- payment | refund
  amount DOUBLE PRECISION NOT NULL,        -- always positive; refunds are subtracted in reports
  method TEXT,
  date TEXT NOT NULL,
  reference TEXT,
  note TEXT,
  gateway_payment_id TEXT UNIQUE,          -- makes gateway webhooks idempotent
  refund_of INTEGER REFERENCES payments(id) ON DELETE SET NULL,
  created_by TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payments_gym_date ON payments (gym_id, date);

CREATE TABLE IF NOT EXISTS attendance (
  id SERIAL PRIMARY KEY,
  gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  check_in TEXT,
  check_out TEXT,
  method TEXT NOT NULL DEFAULT 'desk',     -- desk | qr | self | override
  UNIQUE (member_id, date)
);
CREATE INDEX IF NOT EXISTS idx_attendance_gym_date ON attendance (gym_id, date);

CREATE TABLE IF NOT EXISTS leads (
  id SERIAL PRIMARY KEY,
  gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  source TEXT,
  interest TEXT,
  stage TEXT NOT NULL DEFAULT 'new',
  assigned_to INTEGER,
  follow_up TEXT,
  lost_reason TEXT,
  member_id INTEGER REFERENCES members(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_leads_gym ON leads (gym_id);

CREATE TABLE IF NOT EXISTS lead_activities (
  id SERIAL PRIMARY KEY,
  gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,       -- note | call | stage | created
  note TEXT,
  by_name TEXT,
  at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  member_id INTEGER REFERENCES members(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'in_app',
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'delivered',
  dedupe_key TEXT NOT NULL,
  read_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (gym_id, dedupe_key)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  gym_id INTEGER,
  user_id INTEGER,
  user_name TEXT,
  action TEXT NOT NULL,
  detail TEXT,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_gym ON audit_logs (gym_id, id);

CREATE TABLE IF NOT EXISTS weights (
  id SERIAL PRIMARY KEY,
  gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  weight DOUBLE PRECISION NOT NULL,
  UNIQUE (member_id, date)
);

CREATE TABLE IF NOT EXISTS daily_logs (
  id SERIAL PRIMARY KEY,
  gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  workout TEXT,
  duration INTEGER,
  calories INTEGER,
  water DOUBLE PRECISION,
  sleep DOUBLE PRECISION,
  mood INTEGER,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS workouts (
  id SERIAL PRIMARY KEY,
  gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  level TEXT,
  focus TEXT,
  days TEXT,
  notes TEXT,
  exercises JSONB NOT NULL DEFAULT '[]',
  member_id INTEGER REFERENCES members(id) ON DELETE CASCADE
);

-- ---- added after the first release: columns are added in place so existing databases upgrade on start ----
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret TEXT;            -- encrypted
ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE members ADD COLUMN IF NOT EXISTS auto_renew BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE gyms ADD COLUMN IF NOT EXISTS renew_days_before INTEGER NOT NULL DEFAULT 3;

CREATE TABLE IF NOT EXISTS password_resets (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,   -- only a hash is stored; the link itself is shown or emailed once
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS deliveries (
  id SERIAL PRIMARY KEY,
  gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  notification_id INTEGER NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,             -- email
  recipient TEXT NOT NULL,
  status TEXT NOT NULL,              -- queued | sent | failed
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE (notification_id, channel)
);

CREATE TABLE IF NOT EXISTS dismissed_signals (
  gym_id INTEGER NOT NULL REFERENCES gyms(id) ON DELETE CASCADE,
  signal_id TEXT NOT NULL,
  PRIMARY KEY (gym_id, signal_id)
);
`;
