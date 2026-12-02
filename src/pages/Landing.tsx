import { Link } from 'react-router-dom';
import { ArrowRight, CalendarCheck, ChartColumn, Check, CreditCard, Dumbbell, Scale, Smartphone, Users } from 'lucide-react';
import { useAuth, useMeta } from '../lib/ctx';
import { homeFor } from '../App';
import { Logo } from '../components/Layout';

const FEATURES = [
  { icon: Users, title: 'Members in one place', text: 'Profiles with automatic member IDs, searchable in a second. Import your existing list from a spreadsheet.' },
  { icon: CreditCard, title: 'Renewals that never slip', text: 'See who expires this week, renew in two taps, and get an invoice, receipt and payment reminders automatically.' },
  { icon: CalendarCheck, title: 'Fast check-ins', text: 'Scan a membership card at the desk or let members scan your entrance QR. Expired and suspended members are stopped.' },
  { icon: Dumbbell, title: 'Leads to members', text: 'A pipeline board for every enquiry, with follow-ups — and one tap to turn a lead into a member.' },
  { icon: Scale, title: 'Progress tracking', text: 'Weigh-ins, BMI and daily logs show members how far they have come.' },
  { icon: ChartColumn, title: 'Honest numbers', text: 'Revenue, attendance and growth computed from your own records. Nothing estimated.' },
];

const STEPS = [
  ['Set up your gym in minutes', 'Pick your colours and logo, add your plans, import your members. Your data stays separate from every other gym.'],
  ['Run the day', 'Check people in, act on the renewals and absences the Action Centre surfaces, publish workouts.'],
  ['Members stay in the loop', 'Each member gets a portal for check-ins, progress, workouts and their membership status.'],
];

export default function Landing() {
  const { user } = useAuth();
  const { platformName: gymName, saasPlans, trialDays } = useMeta();
  const entry = user ? homeFor(user.role) : '/register';
  const visible = saasPlans;
  const best = visible.length > 2 ? visible[1] : null;
  const money = (n: number) => `₹${n.toLocaleString('en-IN')}`;

  return (
    <div className="min-h-dvh overflow-x-clip">
      <header className="safe-top sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
          <Logo name={gymName} />
          <nav className="flex items-center gap-1 sm:gap-2">
            <a href="#features" className="hidden rounded-lg px-3 py-2 text-sm text-muted hover:text-ink sm:block">Features</a>
            <a href="#plans" className="hidden rounded-lg px-3 py-2 text-sm text-muted hover:text-ink sm:block">Plans</a>
            <Link to="/gyms" className="hidden rounded-lg px-3 py-2 text-sm text-muted hover:text-ink sm:block">Find a gym</Link>
            {!user && <Link to="/login" className="rounded-lg px-3 py-2 text-sm text-muted hover:text-ink">Sign in</Link>}
            <Link to={entry} className="btn btn-primary btn-sm">{user ? 'Open app' : 'Start free'}</Link>
          </nav>
        </div>
      </header>

      {/* Hero */}
      <section className="relative mx-auto grid max-w-6xl items-center gap-12 px-5 pb-20 pt-14 sm:pt-20 lg:grid-cols-[1.1fr_1fr] lg:pb-28">
        <div className="pointer-events-none absolute -top-40 left-1/2 h-[28rem] w-[28rem] -translate-x-1/2 rounded-full bg-accent/15 blur-[130px]" />
        <div className="animate-rise relative">
          <p className="eyebrow mb-5 flex items-center gap-2 text-accent"><span className="h-px w-8 bg-accent" /> Gym management, simplified</p>
          <h1 className="display text-[2.75rem] uppercase leading-[0.92] sm:text-6xl lg:text-7xl">Run the gym.<br /><span className="text-accent">Not the paperwork.</span></h1>
          <p className="mt-6 max-w-md text-base leading-relaxed text-muted sm:text-lg">{gymName} gives your gym its own branded workspace: memberships, invoices, check-ins, leads and member progress — at the front desk and in every member's pocket.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to={entry} className="btn btn-primary">{user ? 'Open the app' : `Start ${trialDays}-day free trial`} <ArrowRight size={16} /></Link>
            <a href="#features" className="btn btn-outline">See what it does</a>
          </div>
          <p className="mt-8 flex items-center gap-2 text-sm text-muted"><Smartphone size={16} className="text-accent" /> Works on phone, tablet and desktop. Installable as an app.</p>
        </div>

        {/* Illustrative preview */}
        <div className="animate-rise relative [animation-delay:120ms]" aria-hidden>
          <div className="card rotate-1 p-5 shadow-2xl shadow-black/60 sm:p-6">
            <div className="mb-5 flex items-center justify-between"><p className="text-sm font-semibold">Today at the gym</p><span className="rounded-full bg-white/8 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted">Sample data</span></div>
            <div className="grid grid-cols-3 gap-3">
              {[['Active', '128'], ['Check-ins', '46'], ['Renewals due', '7']].map(([l, v]) => (
                <div key={l} className="rounded-xl border border-line bg-bg p-3"><p className="text-[11px] text-muted">{l}</p><p className="display mt-1 text-2xl">{v}</p></div>
              ))}
            </div>
            <div className="mt-5 flex h-28 items-end gap-1.5">
              {[38, 52, 44, 61, 48, 70, 30, 42, 58, 49, 66, 54, 74, 46].map((h, i) => <span key={i} className="flex-1 rounded-t-md bg-accent" style={{ height: `${h}%`, opacity: 0.35 + (i / 14) * 0.65 }} />)}
            </div>
            <div className="mt-5 space-y-2">
              {[['Membership expires in 2 days', 'bg-warn'], ['No visit in 14 days — worth a call', 'bg-accent'], ['New member has no plan yet', 'bg-info']].map(([t, c]) => (
                <div key={t} className="flex items-center gap-3 rounded-xl border border-line bg-bg px-3 py-2.5 text-xs"><span className={`h-2 w-2 rounded-full ${c}`} />{t}</div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="border-t border-line bg-surface/50">
        <div className="mx-auto max-w-6xl px-5 py-20">
          <p className="eyebrow text-accent">What's inside</p>
          <h2 className="display mt-3 max-w-xl text-3xl uppercase sm:text-4xl">Everything the front desk does, minus the registers.</h2>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <div key={f.title} className="card p-6">
                <span className="inline-flex rounded-xl bg-accent/15 p-2.5 text-accent"><f.icon size={20} /></span>
                <h3 className="mt-4 font-semibold">{f.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{f.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="mx-auto max-w-6xl px-5 py-20">
        <p className="eyebrow text-accent">How it works</p>
        <div className="mt-8 grid gap-8 md:grid-cols-3">
          {STEPS.map(([title, text], i) => (
            <div key={title} className="border-t border-line pt-6">
              <p className="display text-5xl text-white/10">0{i + 1}</p>
              <h3 className="mt-3 text-lg font-semibold">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Plans */}
      {visible.length > 0 && (
        <section id="plans" className="border-t border-line bg-surface/50">
          <div className="mx-auto max-w-6xl px-5 py-20">
            <p className="eyebrow text-accent">Pricing</p>
            <h2 className="display mt-3 text-3xl uppercase sm:text-4xl">Simple pricing for gyms</h2>
            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {visible.map((p) => (
                <div key={p.id} className={`card relative p-6 ${best?.id === p.id ? 'border-accent/50' : ''}`}>
                  {best?.id === p.id && <span className="absolute -top-2.5 left-6 rounded-full bg-accent px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--color-on-accent)]">Most popular</span>}
                  <p className="text-sm font-medium text-muted">{p.name}</p>
                  <p className="display mt-2 text-3xl">{money(p.priceMonthly)}<span className="text-sm font-normal text-muted"> /month</span></p>
                  <p className="mt-1 text-xs text-muted">or {money(p.priceYearly)} a year</p>
                  <ul className="mt-5 space-y-2 text-sm text-muted">
                    {[`${p.maxMembers ? `Up to ${p.maxMembers}` : 'Unlimited'} members`, p.maxStaff ? `${p.maxStaff} staff logins` : 'Unlimited staff logins', 'Billing, check-in & member app', ...(p.features.includes('leads') ? ['Leads pipeline'] : []), ...(p.features.includes('online_payments') ? ['Online payments via Razorpay'] : []), ...(p.features.includes('coaching') ? ['Workouts & progress tracking'] : [])].map((x) => <li key={x} className="flex items-center gap-2"><Check size={14} className="text-ok" />{x}</li>)}
                  </ul>
                </div>
              ))}
            </div>
            <p className="mt-6 text-sm text-muted">Every plan starts with a {trialDays}-day free trial. Are you a gym member? <Link to="/login" className="font-medium text-accent">Sign in here</Link>.</p>
          </div>
        </section>
      )}

      {/* Final call to action */}
      <section className="mx-auto max-w-6xl px-5 py-20">
        <div className="relative overflow-hidden rounded-3xl border border-accent/25 bg-gradient-to-br from-accent/20 to-surface px-6 py-14 text-center sm:px-12">
          <div className="pointer-events-none absolute -bottom-24 left-1/2 h-64 w-64 -translate-x-1/2 rounded-full bg-accent/25 blur-[90px]" />
          <h2 className="display relative text-3xl uppercase sm:text-5xl">Ready when you are.</h2>
          <p className="relative mx-auto mt-4 max-w-md text-muted">Create your gym's workspace in a few minutes. No card needed for the trial.</p>
          <Link to={entry} className="btn btn-primary relative mt-8">{user ? 'Open the app' : 'Create your gym'} <ArrowRight size={16} /></Link>
        </div>
      </section>

      <footer className="safe-bottom border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-8 text-sm text-muted">
          <Logo name={gymName} size={26} />
          <p>© {new Date().getFullYear()} {gymName}. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}
