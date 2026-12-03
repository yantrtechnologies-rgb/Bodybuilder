import { useState } from 'react';
import { Building2, CreditCard, Pencil, Plus, Users, Wallet } from 'lucide-react';
import { api } from '../lib/api';
import { useApi, useMeta, useToast } from '../lib/ctx';
import type { SaasPlan } from '../lib/types';
import { fmtDate, fmtDateTime } from '../lib/utils';
import { Badge, Button, Empty, ErrorNote, Field, Loading, Modal, PageHeader, Segmented, Stat } from '../components/ui';
import PasswordForm, { TwoStepCard } from '../components/PasswordForm';
import WhatsAppCard from '../components/WhatsAppCard';
import SmsCard from '../components/SmsCard';
import SubscriptionGatewayCard from '../components/SubscriptionGatewayCard';

interface GymRow {
  id: number; name: string; slug: string; ownerName: string; email: string; phone: string | null; city: string | null; status: 'pending' | 'active' | 'suspended';
  subscription: 'trial' | 'active' | 'grace' | 'locked'; subscriptionEnds: string | null; saasPlanId: number | null; saasPlanName: string | null;
  priceMonthly: number | null; priceYearly: number | null; referredByName: string | null; members: number; staff: number; createdAt: string;
}
interface Overview {
  gyms: number; trial: number; paying: number; lapsed: number; pending: number; members: number; mrr: number; collected: number;
  payments: { id: number; gymName: string; planName: string; cycle: string; amount: number; periodEnd: string; method: string | null; paidAt: string }[];
  referrals: { id: number; referrerName: string; referredName: string; status: string; rewardDays: number; createdAt: string }[];
}
interface Settings { platformName: string; trialDays: number; graceDays: number; referralRewardDays: number; requireApproval: boolean }
interface Audit { id: number; gymName: string | null; userName: string | null; action: string; detail: string | null; at: string }

const FEATURES = [['leads', 'Sales CRM'], ['online_payments', 'Online payments'], ['coaching', 'Workouts, nutrition & progress'], ['reports', 'Reports & analytics'], ['bulk_import', 'Bulk import'], ['classes', 'Classes & bookings'], ['pt', 'Personal training'], ['finance', 'Expenses and profit & loss'], ['marketing', 'Coupons, campaigns & points'], ['shop', 'Shop & inventory'], ['equipment', 'Equipment maintenance'], ['multi_branch', 'Multiple branches'], ['whatsapp', 'WhatsApp reminders'], ['sms', 'SMS reminders']];
const SUB_TONE = { trial: 'info', active: 'ok', grace: 'warn', locked: 'bad' } as const;
const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
type Tab = 'gyms' | 'plans' | 'money' | 'settings' | 'audit';

export default function Platform() {
  const toast = useToast();
  const { reloadMeta } = useMeta();
  const [tab, setTab] = useState<Tab>('gyms');
  const overview = useApi<Overview>('/platform/overview');
  const gyms = useApi<GymRow[]>('/platform/gyms');
  const plans = useApi<SaasPlan[]>('/platform/plans');
  const settings = useApi<Settings>(tab === 'settings' ? '/platform/settings' : null);
  const audit = useApi<Audit[]>(tab === 'audit' ? '/platform/audit' : null);
  const [editing, setEditing] = useState<GymRow | null>(null);
  const [gymForm, setGymForm] = useState({ status: 'active', saasPlanId: '', subscriptionEnds: '' });
  const [paying, setPaying] = useState<GymRow | null>(null);
  const [pay, setPay] = useState({ cycle: 'monthly', amount: '', method: 'UPI', note: '' });
  const [plan, setPlan] = useState<(Partial<SaasPlan> & { name: string; features: string[] }) | null>(null);
  const [form, setForm] = useState<Settings | null>(null);
  const [link, setLink] = useState<{ name: string; url: string } | null>(null);

  const reload = () => { overview.reload(); gyms.reload(); plans.reload(); };
  const run = async (fn: () => Promise<unknown>, message: string, after?: () => void) => { try { await fn(); toast(message); reload(); after?.(); } catch (e) { toast((e as Error).message, 'bad'); } };

  if (overview.error) return <ErrorNote message={overview.error} onRetry={overview.reload} />;
  const o = overview.data;
  const s = form ?? settings.data;

  return (
    <>
      <PageHeader title="Platform" subtitle="Gyms, subscriptions and platform settings" />
      {!o ? <Loading /> : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Gyms" icon={Building2} value={o.gyms} hint={`${o.paying} paying · ${o.trial} on trial${o.pending ? ` · ${o.pending} awaiting approval` : ''}`} />
          <Stat label="Monthly recurring revenue" icon={Wallet} tone="ok" value={inr(o.mrr)} hint="Paying gyms' plan price; yearly ÷ 12" />
          <Stat label="Subscriptions lapsed" icon={CreditCard} tone="warn" value={o.lapsed} hint="In grace or read-only" />
          <Stat label="Members across gyms" icon={Users} tone="info" value={o.members} hint="Count only — member data stays with each gym" />
        </div>
      )}

      <div className="my-5"><Segmented<Tab> value={tab} onChange={setTab} options={[{ value: 'gyms', label: 'Gyms' }, { value: 'plans', label: 'Plans' }, { value: 'money', label: 'Payments & referrals' }, { value: 'settings', label: 'Settings' }, { value: 'audit', label: 'Audit log' }]} /></div>

      {tab === 'gyms' && (gyms.loading ? <Loading /> : !gyms.data?.length ? <div className="card"><Empty icon={Building2} title="No gyms have signed up yet" /></div> : (
        <ul className="card divide-y divide-line">
          {gyms.data.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
              <div className="min-w-0 flex-1 basis-56">
                <p className="truncate font-semibold">{g.name} <a href={`/g/${g.slug}`} target="_blank" rel="noreferrer" className="text-xs font-normal text-muted hover:text-accent">/g/{g.slug}</a></p>
                <p className="truncate text-xs text-muted">{g.ownerName} · {g.email}{g.city ? ` · ${g.city}` : ''}{g.referredByName ? ` · referred by ${g.referredByName}` : ''}</p>
              </div>
              <p className="text-xs text-muted"><span className="font-semibold text-ink">{g.members}</span> members · <span className="font-semibold text-ink">{g.staff}</span> staff</p>
              <div className="text-right text-xs text-muted"><p className="font-medium text-ink">{g.saasPlanName ?? 'No plan'}</p><p>{g.subscription === 'trial' ? 'Trial to' : 'Valid to'} {fmtDate(g.subscriptionEnds)}</p></div>
              <div className="flex gap-1.5">{g.status !== 'active' ? <Badge tone={g.status === 'pending' ? 'warn' : 'bad'}>{g.status}</Badge> : <Badge tone={SUB_TONE[g.subscription]}>{{ trial: 'Trial', active: 'Paying', grace: 'Grace', locked: 'Read-only' }[g.subscription]}</Badge>}</div>
              <div className="flex w-full justify-end gap-1.5 sm:w-auto">
                {g.status === 'pending' && <Button size="sm" onClick={() => run(() => api.put(`/platform/gyms/${g.id}`, { status: 'active' }), `${g.name} approved`)}>Approve</Button>}
                <Button size="sm" variant="outline" onClick={() => { setPaying(g); setPay({ cycle: 'monthly', amount: String(g.priceMonthly ?? ''), method: 'UPI', note: '' }); }}>Record payment</Button>
                <Button size="sm" variant="outline" onClick={() => { setEditing(g); setGymForm({ status: g.status, saasPlanId: String(g.saasPlanId ?? ''), subscriptionEnds: g.subscriptionEnds ?? '' }); }}>Manage</Button>
              </div>
            </li>
          ))}
        </ul>
      ))}

      {tab === 'plans' && (
        <section className="card">
          <div className="flex items-center justify-between gap-3 p-5"><div><h2 className="font-semibold">Subscription plans</h2><p className="text-xs text-muted">Prices, limits and features take effect immediately — no code change needed.</p></div><Button size="sm" onClick={() => setPlan({ name: '', priceMonthly: 0, priceYearly: 0, maxMembers: null, maxStaff: null, features: [], active: true })}><Plus size={14} /> Add plan</Button></div>
          <ul className="divide-y divide-line border-t border-line">
            {(plans.data ?? []).map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-medium">{p.name} {!p.active && <Badge>Hidden</Badge>}</p>
                  <p className="text-xs text-muted">{p.maxMembers ?? 'Unlimited'} members · {p.maxStaff ?? 'unlimited'} staff · {p.features.length ? p.features.map((f) => FEATURES.find((x) => x[0] === f)?.[1] ?? f).join(', ') : 'Core features only'}</p>
                </div>
                <p className="text-sm tabular-nums"><span className="font-semibold">{inr(p.priceMonthly)}</span><span className="text-muted">/mo · {inr(p.priceYearly)}/yr</span></p>
                <button onClick={() => setPlan({ ...p })} className="rounded-lg p-2 text-muted hover:bg-white/5 hover:text-ink" aria-label="Edit plan"><Pencil size={15} /></button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {tab === 'money' && o && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="card">
            <h2 className="border-b border-line px-5 py-4 font-semibold">Subscription payments <span className="text-sm font-normal text-muted">· {inr(o.collected)} collected in total</span></h2>
            {!o.payments.length ? <Empty icon={Wallet} title="No subscription payments yet" /> : (
              <ul className="divide-y divide-line">{o.payments.map((p) => <li key={p.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm"><span className="min-w-0"><span className="block truncate font-medium">{p.gymName}</span><span className="block text-xs text-muted">{p.planName} · {p.cycle} · to {fmtDate(p.periodEnd)} · {p.method}</span></span><span className="font-semibold tabular-nums">{inr(p.amount)}</span></li>)}</ul>
            )}
          </section>
          <section className="card">
            <h2 className="border-b border-line px-5 py-4 font-semibold">Gym referrals</h2>
            {!o.referrals.length ? <Empty icon={Users} title="No referrals yet" /> : (
              <ul className="divide-y divide-line">{o.referrals.map((r) => <li key={r.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm"><span className="min-w-0 truncate"><span className="font-medium">{r.referrerName}</span> <span className="text-muted">referred</span> <span className="font-medium">{r.referredName}</span></span><Badge tone={r.status === 'rewarded' ? 'ok' : 'muted'}>{r.status === 'rewarded' ? `${r.rewardDays} days credited` : 'Pending first payment'}</Badge></li>)}</ul>
            )}
          </section>
        </div>
      )}

      {tab === 'settings' && (!s ? <Loading /> : (
        <div className="space-y-4">
          <form className="card grid gap-4 p-5 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run(() => api.put('/platform/settings', s), 'Platform settings saved', () => { setForm(null); settings.reload(); reloadMeta(); }); }}>
            <Field label="Platform name"><input className="input" required value={s.platformName} onChange={(e) => setForm({ ...s, platformName: e.target.value })} /></Field>
            <Field label="Free trial (days)"><input className="input" type="number" min="0" max="90" value={s.trialDays} onChange={(e) => setForm({ ...s, trialDays: Number(e.target.value) })} /></Field>
            <Field label="Grace period after expiry (days)" hint="After this the gym becomes read-only. Data is never deleted."><input className="input" type="number" min="0" max="60" value={s.graceDays} onChange={(e) => setForm({ ...s, graceDays: Number(e.target.value) })} /></Field>
            <Field label="Referral reward (free days)" hint="Credited to the referring gym on the referred gym's first payment"><input className="input" type="number" min="0" max="365" value={s.referralRewardDays} onChange={(e) => setForm({ ...s, referralRewardDays: Number(e.target.value) })} /></Field>
            <label className="flex items-center gap-3 text-sm sm:col-span-2"><input type="checkbox" className="h-4 w-4 accent-[var(--color-accent)]" checked={s.requireApproval} onChange={(e) => setForm({ ...s, requireApproval: e.target.checked })} /> New gyms must be approved before they can use the app</label>
            <div className="sm:col-span-2"><Button type="submit">Save settings</Button></div>
          </form>
          <WhatsAppCard />
          <SubscriptionGatewayCard />
          <SmsCard />
          <section className="card p-5"><h2 className="mb-4 font-semibold">Your password</h2><PasswordForm /></section>
          <TwoStepCard />
        </div>
      ))}

      {tab === 'audit' && (audit.loading ? <Loading /> : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[40rem]">
            <thead><tr><th className="th">When</th><th className="th">Gym</th><th className="th">Who</th><th className="th">Action</th><th className="th">Detail</th></tr></thead>
            <tbody>{(audit.data ?? []).map((a) => <tr key={a.id}><td className="td whitespace-nowrap text-muted">{fmtDateTime(a.at)}</td><td className="td">{a.gymName ?? 'Platform'}</td><td className="td">{a.userName}</td><td className="td font-mono text-xs">{a.action}</td><td className="td text-muted">{a.detail}</td></tr>)}</tbody>
          </table>
        </div>
      ))}

      <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title={`Manage ${editing?.name ?? ''}`} footer={<><Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button><Button type="submit" form="gym-form">Save</Button></>}>
        <form id="gym-form" className="grid grid-cols-2 gap-4" onSubmit={(e) => { e.preventDefault(); run(() => api.put(`/platform/gyms/${editing!.id}`, { ...gymForm, saasPlanId: Number(gymForm.saasPlanId) }), 'Gym updated', () => setEditing(null)); }}>
          <Field label="Account status" hint="Suspended gyms cannot sign in to their workspace" className="col-span-2">
            <select className="input" value={gymForm.status} onChange={(e) => setGymForm({ ...gymForm, status: e.target.value })}><option value="active">Active</option><option value="pending">Pending approval</option><option value="suspended">Suspended</option></select>
          </Field>
          <Field label="Subscription plan" hint="Upgrades and downgrades apply at once"><select className="input" required value={gymForm.saasPlanId} onChange={(e) => setGymForm({ ...gymForm, saasPlanId: e.target.value })}>{(plans.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
          <Field label="Valid until" hint="Extend a trial or correct a date"><input className="input" type="date" value={gymForm.subscriptionEnds} onChange={(e) => setGymForm({ ...gymForm, subscriptionEnds: e.target.value })} /></Field>
          <div className="col-span-2 border-t border-line pt-4">
            <Button size="sm" variant="outline" onClick={async () => { if (!window.confirm(`Create a password reset link for the owner of ${editing!.name}? This also switches off their two-step login and is recorded in the audit log.`)) return; try { const r = await api.post<{ token: string; name: string }>(`/platform/gyms/${editing!.id}/owner-reset`); setEditing(null); setLink({ name: r.name, url: `${location.origin}/reset?token=${r.token}` }); } catch (e) { toast((e as Error).message, 'bad'); } }}>Owner locked out? Create reset link</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(link)} onClose={() => setLink(null)} title={`Reset link for ${link?.name ?? ''}`} footer={<Button onClick={() => setLink(null)}>Done</Button>}>
        <p className="text-sm text-muted">Send this to the owner privately, after confirming it really is them. It works once and expires in 24 hours.</p>
        <div className="mt-4 flex gap-2"><input className="input" readOnly value={link?.url ?? ''} onFocus={(e) => e.target.select()} /><Button variant="outline" onClick={() => { navigator.clipboard?.writeText(link!.url); toast('Link copied'); }}>Copy</Button></div>
      </Modal>

      <Modal open={Boolean(paying)} onClose={() => setPaying(null)} title={`Subscription payment — ${paying?.name ?? ''}`} footer={<><Button variant="outline" onClick={() => setPaying(null)}>Cancel</Button><Button type="submit" form="saas-pay-form">Record payment</Button></>}>
        <form id="saas-pay-form" className="grid grid-cols-2 gap-4" onSubmit={(e) => { e.preventDefault(); run(() => api.post(`/platform/gyms/${paying!.id}/payments`, { ...pay, amount: Number(pay.amount) }), 'Payment recorded and subscription extended', () => setPaying(null)); }}>
          <p className="col-span-2 text-sm text-muted">Records money you have received from this gym for the {paying?.saasPlanName} plan and extends their subscription. Online subscription checkout is not connected yet.</p>
          <Field label="Billing cycle"><select className="input" value={pay.cycle} onChange={(e) => setPay({ ...pay, cycle: e.target.value, amount: String((e.target.value === 'yearly' ? paying?.priceYearly : paying?.priceMonthly) ?? '') })}><option value="monthly">Monthly (+1 month)</option><option value="yearly">Yearly (+12 months)</option></select></Field>
          <Field label="Amount received (₹)"><input className="input" type="number" min="0" required value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></Field>
          <Field label="Method"><select className="input" value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}><option>UPI</option><option>Bank transfer</option><option>Card</option><option>Cash</option></select></Field>
          <Field label="Note"><input className="input" value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} placeholder="Reference" /></Field>
        </form>
      </Modal>

      <Modal open={Boolean(plan)} onClose={() => setPlan(null)} title={plan?.id ? `Edit ${plan.name}` : 'Add subscription plan'} footer={<><Button variant="outline" onClick={() => setPlan(null)}>Cancel</Button><Button type="submit" form="saas-plan-form">Save plan</Button></>}>
        {plan && (
          <form id="saas-plan-form" className="grid grid-cols-2 gap-4" onSubmit={(e) => { e.preventDefault(); run(() => (plan.id ? api.put(`/platform/plans/${plan.id}`, plan) : api.post('/platform/plans', plan)), 'Plan saved', () => { setPlan(null); reloadMeta(); }); }}>
            <Field label="Name" className="col-span-2"><input className="input" required value={plan.name} onChange={(e) => setPlan({ ...plan, name: e.target.value })} /></Field>
            <Field label="Monthly price (₹)"><input className="input" type="number" min="0" required value={plan.priceMonthly ?? 0} onChange={(e) => setPlan({ ...plan, priceMonthly: Number(e.target.value) })} /></Field>
            <Field label="Yearly price (₹)"><input className="input" type="number" min="0" required value={plan.priceYearly ?? 0} onChange={(e) => setPlan({ ...plan, priceYearly: Number(e.target.value) })} /></Field>
            <Field label="Member limit" hint="Blank = unlimited"><input className="input" type="number" min="1" value={plan.maxMembers ?? ''} onChange={(e) => setPlan({ ...plan, maxMembers: e.target.value ? Number(e.target.value) : null })} /></Field>
            <Field label="Staff login limit" hint="Blank = unlimited"><input className="input" type="number" min="1" value={plan.maxStaff ?? ''} onChange={(e) => setPlan({ ...plan, maxStaff: e.target.value ? Number(e.target.value) : null })} /></Field>
            <div className="col-span-2">
              <span className="mb-2 block text-xs font-medium text-muted">Included features</span>
              <div className="space-y-2">{FEATURES.map(([key, label]) => (
                <label key={key} className="flex items-center gap-3 text-sm"><input type="checkbox" className="h-4 w-4 accent-[var(--color-accent)]" checked={plan.features.includes(key)} onChange={(e) => setPlan({ ...plan, features: e.target.checked ? [...plan.features, key] : plan.features.filter((x) => x !== key) })} /> {label}</label>
              ))}</div>
              <p className="mt-2 text-xs text-muted">Members, attendance, plans, invoices and payment recording are in every plan.</p>
            </div>
            <label className="col-span-2 flex items-center gap-3 text-sm"><input type="checkbox" className="h-4 w-4 accent-[var(--color-accent)]" checked={plan.active !== false} onChange={(e) => setPlan({ ...plan, active: e.target.checked })} /> Offered to new gyms</label>
          </form>
        )}
      </Modal>
    </>
  );
}
