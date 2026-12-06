import { useEffect, useRef, useState } from 'react';
import { Copy, Eye, EyeOff, KeyRound, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { api } from '../../lib/api';
import { isNativeApp } from '../../lib/native';
import { applyBrand, useApi, useAuth, useMeta, useToast } from '../../lib/ctx';
import type { Branch, GymSettings, Plan, Staff } from '../../lib/types';
import Resource from '../../components/Resource';
import { fmtTime } from '../../lib/utils';
import { ROLE_LABEL, durationText, fileToAvatar, fmtDate } from '../../lib/utils';
import { Badge, Button, Confirm, ErrorNote, Field, Loading, Modal, PageHeader, Segmented } from '../../components/ui';
import PasswordForm, { TwoStepCard } from '../../components/PasswordForm';

type Tab = 'gym' | 'plans' | 'team' | 'branches' | 'rules' | 'subscription' | 'account';
const COLORS = ['#e9b949', '#ff6a2b', '#f25c5c', '#ec4899', '#a78bfa', '#5aa9ff', '#22d3ee', '#3ecf8e', '#a3e635'];
const CATEGORIES = ['Membership', 'Trial', 'Personal training', 'Class pack', 'Student', 'Couple / family', 'Corporate', 'Day pass'];
const OFFSETS = [-7, -3, -1, 0, 3, 7, 14];
const offsetLabel = (n: number) => (n < 0 ? `${-n} day${n === -1 ? '' : 's'} before` : n === 0 ? 'On the due date' : `${n} days after`);

export default function SettingsPage() {
  const { user } = useAuth();
  const owner = user!.role === 'owner';
  const [tab, setTab] = useState<Tab>(owner ? (new URLSearchParams(location.search).get('tab') === 'subscription' ? 'subscription' : 'gym') : 'account');

  return (
    <>
      <PageHeader title="Settings" subtitle={`Signed in as ${user!.email} · ${ROLE_LABEL[user!.role]}`} />
      {owner && (
        <div className="mb-5"><Segmented<Tab> value={tab} onChange={setTab} options={[
          { value: 'gym', label: 'Gym & branding' }, { value: 'plans', label: 'Plans' }, { value: 'team', label: 'Team' }, { value: 'branches', label: 'Branches' }, { value: 'rules', label: 'Rules & payments' },
          { value: 'subscription', label: 'Subscription' }, { value: 'account', label: 'Your account' },
        ]} /></div>
      )}
      {tab === 'account' && <div className="space-y-4"><section className="card p-5"><h2 className="mb-4 font-semibold">Change your password</h2><PasswordForm /></section><TwoStepCard /></div>}
      {owner && tab === 'plans' && <PlansTab />}
      {owner && tab === 'team' && <TeamTab />}
      {owner && tab === 'branches' && <BranchesTab />}
      {owner && ['gym', 'rules', 'subscription'].includes(tab) && <GymTabs tab={tab} />}
    </>
  );
}

function GymTabs({ tab }: { tab: Tab }) {
  const toast = useToast();
  const { reloadMeta } = useMeta();
  const { has } = useAuth();
  const { data: g, error, reload } = useApi<GymSettings>('/gym');
  const [f, setF] = useState<GymSettings | null>(null);
  const [gw, setGw] = useState({ keyId: '', keySecret: '', webhookSecret: '' });
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => { if (g) { setF(g); setGw({ keyId: g.rzpKeyId ?? '', keySecret: '', webhookSecret: '' }); } }, [g]);
  // Live preview of the brand colour while editing; restored if the page is left without saving.
  useEffect(() => { if (f) applyBrand(f.primaryColor); return () => applyBrand(); }, [f?.primaryColor]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <ErrorNote message={error} onRetry={reload} />;
  if (!g || !f) return <Loading />;
  const set = <K extends keyof GymSettings>(key: K, value: GymSettings[K]) => setF({ ...f, [key]: value });
  const text = (key: keyof GymSettings) => ({ value: (f[key] as string | null) ?? '', onChange: (e: { target: { value: string } }) => set(key, e.target.value as never) });
  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    try { await api.put('/gym', f); toast('Settings saved'); await reload(); await reloadMeta(); } catch (err) { toast((err as Error).message, 'bad'); }
  };
  const copy = (value: string, what: string) => { navigator.clipboard?.writeText(value); toast(`${what} copied`); };
  const publicUrl = `${location.origin}/g/${g.slug}`;

  if (tab === 'gym') return (
    <form onSubmit={save} className="space-y-4">
      <section className="card p-5">
        <h2 className="font-semibold">Branding</h2>
        <p className="mb-4 text-xs text-muted">Your staff and members see this name, logo and colour everywhere in the app, on invoices and on your public page.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Gym name"><input className="input" required maxLength={60} {...text('name')} /></Field>
          <Field label="Tagline"><input className="input" maxLength={120} {...text('tagline')} placeholder="e.g. Built rep by rep." /></Field>
          <div>
            <span className="mb-1.5 block text-xs font-medium text-muted">Logo</span>
            <div className="flex items-center gap-3">
              {f.logo ? <img src={f.logo} alt="" className="h-14 w-14 rounded-xl object-cover" /> : <span className="display flex h-14 w-14 items-center justify-center rounded-xl bg-accent text-2xl text-[var(--color-on-accent)]">{f.name[0]}</span>}
              <Button variant="outline" size="sm" onClick={() => file.current?.click()}><Upload size={14} /> Upload</Button>
              {f.logo && <Button variant="ghost" size="sm" onClick={() => set('logo', null)}>Remove</Button>}
              <input ref={file} type="file" accept="image/*" hidden onChange={async (e) => { const c = e.target.files?.[0]; e.target.value = ''; if (c) try { set('logo', await fileToAvatar(c, 256)); } catch (err) { toast((err as Error).message, 'bad'); } }} />
            </div>
          </div>
          <div>
            <span className="mb-1.5 block text-xs font-medium text-muted">Brand colour</span>
            <div className="flex flex-wrap items-center gap-2">
              {COLORS.map((c) => <button type="button" key={c} onClick={() => set('primaryColor', c)} aria-label={c} className={`h-9 w-9 rounded-full border-2 ${f.primaryColor === c ? 'border-white' : 'border-transparent'}`} style={{ background: c }} />)}
              <input type="color" value={f.primaryColor} onChange={(e) => set('primaryColor', e.target.value)} className="h-9 w-12 cursor-pointer rounded-lg border border-line bg-transparent" aria-label="Custom colour" />
            </div>
          </div>
        </div>
      </section>

      <section className="card p-5">
        <h2 className="mb-4 font-semibold">Business details</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Registered business name" hint="Printed on invoices"><input className="input" {...text('businessName')} /></Field>
          <Field label="GSTIN (optional)"><input className="input" maxLength={15} {...text('gstin')} /></Field>
          <Field label="Phone"><input className="input" type="tel" {...text('phone')} /></Field>
          <Field label="City"><input className="input" {...text('city')} /></Field>
          <Field label="Address" className="sm:col-span-2"><input className="input" {...text('address')} /></Field>
          <Field label="Opening hours" className="sm:col-span-2"><input className="input" {...text('hours')} placeholder="Mon–Sat 6 am – 10 pm" /></Field>
          <Field label="About the gym" hint="Shown on your public page" className="sm:col-span-2"><textarea className="input" rows={3} {...text('about')} /></Field>
          <Field label="Currency symbol"><input className="input" maxLength={5} required {...text('currency')} /></Field>
          <Field label="Member ID prefix" hint={`New members get IDs like ${f.memberPrefix || 'M'}-0042`}><input className="input" maxLength={6} {...text('memberPrefix')} /></Field>
          <Field label="Membership terms & refund policy" hint="Printed at the bottom of invoices" className="sm:col-span-2"><textarea className="input" rows={3} {...text('terms')} /></Field>
        </div>
      </section>

      <section className="card p-5">
        <h2 className="font-semibold">Your public page</h2>
        <p className="mb-3 text-xs text-muted">Share it on Instagram or WhatsApp. It shows your plans and collects enquiries straight into Leads.</p>
        <div className="flex gap-2"><input className="input" readOnly value={publicUrl} onFocus={(e) => e.target.select()} /><Button variant="outline" onClick={() => copy(publicUrl, 'Link')}><Copy size={15} /> Copy</Button><a className="btn btn-outline" href={publicUrl} target="_blank" rel="noreferrer">Open</a></div>
        <label className="mt-4 flex items-start gap-3 text-sm"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--color-accent)]" checked={f.listed} onChange={(e) => set('listed', e.target.checked)} /><span><span className="font-medium">List my gym in the public gym directory</span><span className="block text-xs text-muted">People browsing the directory can find your page. Your members' app never shows other gyms either way. Saved with “Save changes”.</span></span></label>
      </section>
      <section className="card flex flex-wrap items-center justify-between gap-3 p-5">
        <div><h2 className="font-semibold">Your data</h2><p className="text-xs text-muted">Download everything this gym has stored — members, invoices, payments, attendance, leads — as one file.</p></div>
        <Button variant="outline" onClick={async () => { try { const data = await api.get<unknown>('/gym/export'); const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })); Object.assign(document.createElement('a'), { href: url, download: `${g.slug}-export.json` }).click(); setTimeout(() => URL.revokeObjectURL(url), 1000); } catch (err) { toast((err as Error).message, 'bad'); } }}>Download export</Button>
      </section>
      <div className="sticky bottom-20 z-10 flex justify-end lg:bottom-4"><Button type="submit" className="shadow-xl">Save changes</Button></div>
    </form>
  );

  if (tab === 'rules') return (
    <div className="space-y-4">
      <form onSubmit={save} className="card space-y-5 p-5">
        <div>
          <h2 className="font-semibold">Payment reminders</h2>
          <p className="mb-3 text-xs text-muted">When members are reminded about an unpaid invoice, relative to its due date.</p>
          <div className="flex flex-wrap gap-2">
            {OFFSETS.map((n) => {
              const on = f.reminderOffsets.includes(n);
              return <button type="button" key={n} onClick={() => set('reminderOffsets', on ? f.reminderOffsets.filter((x) => x !== n) : [...f.reminderOffsets, n])} className={`rounded-full border px-3.5 py-2 text-sm font-medium ${on ? 'border-accent bg-accent/15 text-accent' : 'border-line text-muted'}`}>{offsetLabel(n)}</button>;
            })}
          </div>
        </div>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--color-accent)]" checked={f.blockOverdueCheckin} onChange={(e) => set('blockOverdueCheckin', e.target.checked)} />
          <span><span className="font-medium">Stop check-in when a payment is overdue</span><span className="block text-xs text-muted">Expired, frozen and suspended members are always refused. Owners and managers can override at the desk; every override is logged.</span></span>
        </label>
        <Field label="Create automatic renewal invoices this many days before expiry" hint="Only for members who have automatic renewal switched on" className="max-w-xs"><input className="input" type="number" min="0" max="30" value={f.renewDaysBefore} onChange={(e) => set('renewDaysBefore', Number(e.target.value))} /></Field>
        <Field label="Loyalty points for a successful referral" hint="Given to a member when someone they referred joins. 0 switches it off." className="max-w-xs"><input className="input" type="number" min="0" value={f.referralPoints} onChange={(e) => set('referralPoints', Number(e.target.value))} /></Field>
        <Field label="Largest discount a manager can give (%)" hint="Receptionists cannot give discounts; you can give any amount" className="max-w-xs"><input className="input" type="number" min="0" max="100" value={f.maxStaffDiscount} onChange={(e) => set('maxStaffDiscount', Number(e.target.value))} /></Field>
        <Button type="submit">Save rules</Button>
      </form>

      <DeviceKey set={g.deviceKeySet} onDone={reload} />

      <section className="card p-5">
        <div className="flex items-center justify-between gap-3"><h2 className="font-semibold">Online payments — Razorpay</h2>{g.rzpConfigured ? <Badge tone={g.rzpWebhookConfigured ? 'ok' : 'warn'}>{g.rzpWebhookConfigured ? 'Connected' : 'Webhook secret missing'}</Badge> : <Badge>Not connected</Badge>}</div>
        {!has('online_payments') ? <p className="mt-2 text-sm text-muted">Online payments are not part of your current subscription plan.</p> : (
          <form className="mt-3 space-y-4" onSubmit={async (e) => { e.preventDefault(); try { await api.put('/gym/gateway', gw); toast(gw.keyId ? 'Razorpay details saved' : 'Razorpay disconnected'); reload(); } catch (err) { toast((err as Error).message, 'bad'); } }}>
            <p className="text-sm text-muted">Money goes directly into your own Razorpay account. You need an approved Razorpay account (KYC is done by Razorpay). Paste your API keys, then add the webhook below in the Razorpay dashboard with the event <span className="text-ink">payment_link.paid</span>. Invoices are only marked paid when Razorpay confirms the payment to that webhook.</p>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Key ID"><input className="input" value={gw.keyId} onChange={(e) => setGw({ ...gw, keyId: e.target.value })} placeholder="rzp_live_…" autoComplete="off" /></Field>
              <Field label="Key secret" hint={g.rzpConfigured ? 'Saved — leave blank to keep' : undefined}><input className="input" type="password" value={gw.keySecret} onChange={(e) => setGw({ ...gw, keySecret: e.target.value })} autoComplete="new-password" /></Field>
              <Field label="Webhook secret" hint={g.rzpWebhookConfigured ? 'Saved — leave blank to keep' : undefined}><input className="input" type="password" value={gw.webhookSecret} onChange={(e) => setGw({ ...gw, webhookSecret: e.target.value })} autoComplete="new-password" /></Field>
            </div>
            <Field label="Webhook URL to add in Razorpay"><div className="flex gap-2"><input className="input" readOnly value={`${location.origin}/api/webhooks/razorpay/${g.slug}`} onFocus={(e) => e.target.select()} /><Button variant="outline" onClick={() => copy(`${location.origin}/api/webhooks/razorpay/${g.slug}`, 'Webhook URL')}><Copy size={15} /></Button></div></Field>
            <div className="flex gap-2"><Button type="submit">Save</Button>{g.rzpConfigured && <Button variant="ghost" onClick={async () => { await api.put('/gym/gateway', { keyId: '' }).catch(() => {}); reload(); }}>Disconnect</Button>}</div>
          </form>
        )}
      </section>
    </div>
  );

  const sub = g.subscription;
  const tone = sub.state === 'active' ? 'ok' : sub.state === 'trial' ? 'info' : 'bad';
  return (
    <div className="space-y-4">
      <section className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="eyebrow">Your plan</p><p className="display mt-1 text-2xl">{sub.planName ?? 'No plan'}</p></div>
          <Badge tone={tone}>{{ trial: 'Free trial', active: 'Active', grace: 'Expired — grace period', locked: 'Expired — read-only' }[sub.state]}</Badge>
        </div>
        <p className="mt-2 text-sm text-muted">{sub.state === 'trial' ? 'Trial ends' : sub.state === 'active' ? 'Renews / ends' : 'Ended'} on <span className="text-ink">{fmtDate(sub.ends)}</span>.
          {sub.state === 'grace' && ` You can keep working for ${sub.graceDays} days after that date; then the account becomes read-only. Nothing is deleted.`}
          {sub.state === 'locked' && ' The account is read-only until the subscription is renewed. Your data is safe.'}</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {([['Members', g.usage.members, sub.maxMembers], ['Staff logins', g.usage.staff, sub.maxStaff]] as const).map(([label, used, max]) => (
            <div key={label} className="rounded-xl border border-line p-4">
              <div className="flex justify-between text-sm"><span className="text-muted">{label}</span><span className="font-semibold tabular-nums">{used}{max != null ? ` / ${max}` : ' · unlimited'}</span></div>
              {max != null && <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/8"><div className={`h-full rounded-full ${used >= max ? 'bg-bad' : 'bg-accent'}`} style={{ width: `${Math.min(100, (used / max) * 100)}%` }} /></div>}
            </div>
          ))}
        </div>
        {sub.payments.length > 0 && (
          <div className="mt-4"><p className="eyebrow mb-2">Subscription payments</p>
            <ul className="divide-y divide-line rounded-xl border border-line text-sm">{sub.payments.map((p) => <li key={p.paidAt} className="flex items-center justify-between gap-3 px-4 py-2.5"><span>{p.planName} · {p.cycle}<span className="block text-xs text-muted">{fmtDate(p.periodStart)} – {fmtDate(p.periodEnd)} · {p.method}</span></span><span className="font-semibold tabular-nums">₹{p.amount.toLocaleString('en-IN')}</span></li>)}</ul>
          </div>
        )}
        {/* The Android / iOS app sells nothing: the stores do not allow a software plan to be bought there except through
            their own billing, and do not allow pointing to another place to pay. Owners buy and renew on the website. */}
        {sub.payOnline ? <PayOnline sub={sub} reload={reload} /> : !isNativeApp() && <p className="mt-4 text-xs text-muted">To renew or change plan, contact the platform team — subscription payments are recorded by them (online subscription payment is not connected yet).</p>}
      </section>

      <section className="card p-5">
        <h2 className="font-semibold">Refer another gym</h2>
        <p className="mb-3 text-sm text-muted">Share your code with another gym owner. When they sign up with it and pay for their first subscription, you get <span className="text-ink">{g.referral.rewardDays} extra days</span> free. You never see their data and they never see yours.</p>
        <div className="flex flex-wrap gap-2">
          <div className="input flex w-auto items-center font-mono text-base tracking-widest">{g.referral.code}</div>
          <Button variant="outline" onClick={() => copy(`${location.origin}/register?ref=${g.referral.code}`, 'Referral link')}><Copy size={15} /> Copy referral link</Button>
        </div>
        {g.referral.referred.length > 0 && (
          <ul className="mt-4 divide-y divide-line border-t border-line text-sm">
            {g.referral.referred.map((r) => <li key={r.name + r.createdAt} className="flex items-center justify-between py-2.5"><span>{r.name} <span className="text-xs text-muted">· joined {fmtDate(r.createdAt.slice(0, 10))}</span></span><Badge tone={r.status === 'rewarded' ? 'ok' : 'muted'}>{r.status === 'rewarded' ? `+${r.rewardDays} days earned` : 'Waiting for first payment'}</Badge></li>)}
          </ul>
        )}
      </section>
    </div>
  );
}

function PlansTab() {
  const { plans, money, currency, reloadMeta } = useMeta();
  const toast = useToast();
  const [draft, setDraft] = useState<(Omit<Plan, 'id'> & { id?: number }) | null>(null);
  const [removing, setRemoving] = useState<Plan | null>(null);
  const run = async (fn: () => Promise<unknown>, message: string, after?: () => void) => { try { await fn(); await reloadMeta(); toast(message); after?.(); } catch (e) { toast((e as Error).message, 'bad'); } };
  const blank = { name: '', category: 'Membership', durationValue: 1, durationUnit: 'month' as const, price: 0, admissionFee: 0, taxPercent: 0, description: '', active: true };

  return (
    <section className="card">
      <div className="flex items-center justify-between gap-3 p-5">
        <div><h2 className="font-semibold">Membership plans</h2><p className="text-xs text-muted">Changing a plan only affects future invoices — existing memberships keep the price they were sold at.</p></div>
        <Button size="sm" onClick={() => setDraft(blank)}><Plus size={14} /> Add plan</Button>
      </div>
      <ul className="divide-y divide-line border-t border-line">
        {plans.map((p) => (
          <li key={p.id} className="flex items-center gap-3 px-5 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{p.name} {!p.active && <Badge>Hidden</Badge>}</p>
              <p className="truncate text-xs text-muted">{p.category} · {durationText(p.durationValue, p.durationUnit)}{p.admissionFee ? ` · admission ${money(p.admissionFee)}` : ''}{p.taxPercent ? ` · +${p.taxPercent}% tax` : ''}</p>
            </div>
            <span className="font-semibold tabular-nums">{p.price ? money(p.price) : 'Free'}</span>
            <div className="flex">
              <button onClick={() => run(() => api.put(`/plans/${p.id}`, { ...p, active: !p.active }), p.active ? 'Plan hidden' : 'Plan visible')} className="rounded-lg p-2 text-muted hover:bg-white/5 hover:text-ink" title={p.active ? 'Hide plan' : 'Show plan'} aria-label={p.active ? 'Hide plan' : 'Show plan'}>{p.active ? <Eye size={15} /> : <EyeOff size={15} />}</button>
              <button onClick={() => setDraft({ ...p, description: p.description ?? '' })} className="rounded-lg p-2 text-muted hover:bg-white/5 hover:text-ink" aria-label="Edit plan"><Pencil size={15} /></button>
              <button onClick={() => setRemoving(p)} className="rounded-lg p-2 text-muted hover:bg-white/5 hover:text-bad" aria-label="Delete plan"><Trash2 size={15} /></button>
            </div>
          </li>
        ))}
        {plans.length === 0 && <li className="px-5 py-8 text-center text-sm text-muted">No plans yet. Add your first plan to start memberships.</li>}
      </ul>

      <Modal open={Boolean(draft)} onClose={() => setDraft(null)} title={draft?.id ? 'Edit plan' : 'Add plan'} footer={<><Button variant="outline" onClick={() => setDraft(null)}>Cancel</Button><Button type="submit" form="plan-form">Save plan</Button></>}>
        {draft && (
          <form id="plan-form" className="grid grid-cols-2 gap-4" onSubmit={(e) => { e.preventDefault(); run(() => (draft.id ? api.put(`/plans/${draft.id}`, draft) : api.post('/plans', draft)), 'Plan saved', () => setDraft(null)); }}>
            <Field label="Plan name" className="col-span-2"><input className="input" required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Quarterly" autoFocus /></Field>
            <Field label="Type" className="col-span-2"><select className="input" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })}>{[...new Set([...CATEGORIES, draft.category])].map((c) => <option key={c}>{c}</option>)}</select></Field>
            <Field label="Duration"><input className="input" type="number" min="1" required value={draft.durationValue} onChange={(e) => setDraft({ ...draft, durationValue: Number(e.target.value) })} /></Field>
            <Field label="Unit"><select className="input" value={draft.durationUnit} onChange={(e) => setDraft({ ...draft, durationUnit: e.target.value as Plan['durationUnit'] })}><option value="day">Days</option><option value="week">Weeks</option><option value="month">Months</option><option value="year">Years</option></select></Field>
            <Field label={`Price (${currency})`}><input className="input" type="number" min="0" required inputMode="decimal" value={draft.price} onChange={(e) => setDraft({ ...draft, price: Number(e.target.value) })} /></Field>
            <Field label={`Admission fee (${currency})`}><input className="input" type="number" min="0" inputMode="decimal" value={draft.admissionFee} onChange={(e) => setDraft({ ...draft, admissionFee: Number(e.target.value) })} /></Field>
            <Field label="Tax added on top (%)" hint="e.g. 18 for GST; 0 if prices already include tax" className="col-span-2"><input className="input" type="number" min="0" max="100" step="0.01" value={draft.taxPercent} onChange={(e) => setDraft({ ...draft, taxPercent: Number(e.target.value) })} /></Field>
            <Field label="Description" className="col-span-2"><input className="input" value={draft.description ?? ''} onChange={(e) => setDraft({ ...draft, description: e.target.value })} placeholder="Shown on your public page" /></Field>
          </form>
        )}
      </Modal>
      <Confirm open={Boolean(removing)} onClose={() => setRemoving(null)} title={`Delete the ${removing?.name ?? ''} plan?`} message="Plans that members are currently on can't be deleted — hide them instead."
        onConfirm={() => run(() => api.del(`/plans/${removing!.id}`), 'Plan deleted').finally(() => setRemoving(null))} />
    </section>
  );
}

function TeamTab() {
  const toast = useToast();
  const { user } = useAuth();
  const { data, error, loading, reload } = useApi<Staff[]>('/staff');
  const [draft, setDraft] = useState<{ id?: number; name: string; email: string; phone: string; role: string; password: string; active: boolean; branchId: string; salary: string; shift: string } | null>(null);
  const branches = useApi<Branch[]>('/branches');
  const hours = useApi<{ id: number; name: string; date: string; checkIn: string | null; checkOut: string | null }[]>('/staff-attendance');
  const [removing, setRemoving] = useState<Staff | null>(null);
  const [link, setLink] = useState<{ name: string; url: string } | null>(null);
  const run = async (fn: () => Promise<unknown>, message: string, after?: () => void) => { try { await fn(); toast(message); reload(); after?.(); } catch (e) { toast((e as Error).message, 'bad'); } };
  const resetLink = async (s: Staff) => { try { const r = await api.post<{ token: string; name: string }>(`/staff/${s.id}/reset-link`); setLink({ name: r.name, url: `${location.origin}/reset?token=${r.token}` }); } catch (e) { toast((e as Error).message, 'bad'); } };

  if (error) return <ErrorNote message={error} onRetry={reload} />;
  return (
    <section className="card">
      <div className="flex items-center justify-between gap-3 p-5">
        <div><h2 className="font-semibold">Team</h2><p className="text-xs text-muted">Managers run daily operations. Receptionists handle members, check-ins and payments. Trainers see only the members assigned to them.</p></div>
        <Button size="sm" onClick={() => setDraft({ name: '', email: '', phone: '', role: 'receptionist', password: '', active: true, branchId: '', salary: '', shift: '' })}><Plus size={14} /> Add staff</Button>
      </div>
      {loading ? <Loading /> : (
        <ul className="divide-y divide-line border-t border-line">
          {(data ?? []).map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-5 py-3">
              <div className="min-w-0 flex-1"><p className="truncate font-medium">{s.name}{s.id === user!.id ? ' (you)' : ''}</p><p className="truncate text-xs text-muted">{[s.email, s.shift, s.branchId && branches.data?.find((b) => b.id === s.branchId)?.name].filter(Boolean).join(' · ')}</p></div>
              {s.active === false && <Badge tone="bad">Deactivated</Badge>}
              {s.mfa && <Badge tone="ok">2-step</Badge>}
              <Badge tone={s.role === 'owner' ? 'accent' : 'muted'}>{ROLE_LABEL[s.role]}</Badge>
              {s.role !== 'owner' && (
                <div className="flex">
                  <button onClick={() => resetLink(s)} className="rounded-lg p-2 text-muted hover:bg-white/5 hover:text-ink" aria-label="Password reset link" title="Password reset link"><KeyRound size={15} /></button>
                  <button onClick={() => setDraft({ id: s.id, name: s.name, email: s.email ?? '', phone: s.phone ?? '', role: s.role, password: '', active: s.active !== false, branchId: s.branchId ? String(s.branchId) : '', salary: s.salary != null ? String(s.salary) : '', shift: s.shift ?? '' })} className="rounded-lg p-2 text-muted hover:bg-white/5 hover:text-ink" aria-label="Edit"><Pencil size={15} /></button>
                  <button onClick={() => setRemoving(s)} className="rounded-lg p-2 text-muted hover:bg-white/5 hover:text-bad" aria-label="Remove"><Trash2 size={15} /></button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <Modal open={Boolean(draft)} onClose={() => setDraft(null)} title={draft?.id ? `Edit ${draft.name}` : 'Add staff'} footer={<><Button variant="outline" onClick={() => setDraft(null)}>Cancel</Button><Button type="submit" form="staff-form">Save</Button></>}>
        {draft && (
          <form id="staff-form" className="grid grid-cols-2 gap-4" onSubmit={(e) => { e.preventDefault(); run(() => (draft.id ? api.put(`/staff/${draft.id}`, draft) : api.post('/staff', draft)), draft.id ? 'Staff updated' : 'Staff added', () => setDraft(null)); }}>
            <Field label="Name" className="col-span-2 sm:col-span-1"><input className="input" required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} autoFocus /></Field>
            <Field label="Role" className="col-span-2 sm:col-span-1"><select className="input" value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })}><option value="manager">Manager</option><option value="receptionist">Receptionist</option><option value="trainer">Trainer</option></select></Field>
            <Field label="Email (their login)" className="col-span-2"><input className="input" type="email" required disabled={Boolean(draft.id)} value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} /></Field>
            <Field label="Phone"><input className="input" type="tel" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} /></Field>
            <Field label="Monthly salary" hint="Used for the profit estimate in Finance"><input className="input" type="number" min="0" value={draft.salary} onChange={(e) => setDraft({ ...draft, salary: e.target.value })} /></Field>
            <Field label="Shift"><input className="input" value={draft.shift} onChange={(e) => setDraft({ ...draft, shift: e.target.value })} placeholder="e.g. 6 am – 2 pm, Mon–Sat" /></Field>
            {(branches.data?.length ?? 0) > 1 && <Field label="Branch" hint="Staff tied to a branch only see that branch's members" className="col-span-2"><select className="input" value={draft.branchId} onChange={(e) => setDraft({ ...draft, branchId: e.target.value })}><option value="">All branches</option>{branches.data!.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>}
            <Field label={draft.id ? 'New password (optional)' : 'Password'} hint="At least 8 characters"><input className="input" type="text" minLength={8} required={!draft.id} value={draft.password} onChange={(e) => setDraft({ ...draft, password: e.target.value })} autoComplete="off" /></Field>
            {draft.id && <label className="col-span-2 flex items-center gap-3 text-sm"><input type="checkbox" className="h-4 w-4 accent-[var(--color-accent)]" checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} /> Can sign in</label>}
            {draft.id && data?.find((x) => x.id === draft.id)?.mfa && <div className="col-span-2"><Button size="sm" variant="outline" onClick={() => run(() => api.put(`/staff/${draft.id}`, { resetMfa: true }), 'Two-step login reset', () => setDraft(null))}>Reset their two-step login (lost phone)</Button></div>}
          </form>
        )}
      </Modal>
      {(hours.data?.length ?? 0) > 0 && (
        <div className="border-t border-line p-5">
          <h3 className="eyebrow mb-2">Staff attendance — last 30 days</h3>
          <ul className="max-h-56 divide-y divide-line overflow-y-auto text-sm">{hours.data!.map((h) => <li key={h.id} className="flex justify-between gap-3 py-2"><span>{h.name} <span className="text-xs text-muted">· {fmtDate(h.date)}</span></span><span className="tabular-nums text-muted">{fmtTime(h.checkIn)}{h.checkOut ? ` – ${fmtTime(h.checkOut)}` : ' – still in'}</span></li>)}</ul>
        </div>
      )}
      <Modal open={Boolean(link)} onClose={() => setLink(null)} title={`Reset link for ${link?.name ?? ''}`} footer={<Button onClick={() => setLink(null)}>Done</Button>}>
        <p className="text-sm text-muted">Send this link to {link?.name} privately. It lets them choose a new password, works once and expires in 24 hours.</p>
        <div className="mt-4 flex gap-2"><input className="input" readOnly value={link?.url ?? ''} onFocus={(e) => e.target.select()} /><Button variant="outline" onClick={() => { navigator.clipboard?.writeText(link!.url); toast('Link copied'); }}>Copy</Button></div>
      </Modal>
      <Confirm open={Boolean(removing)} onClose={() => setRemoving(null)} title={`Remove ${removing?.name ?? ''}?`} confirmLabel="Remove" message="Their login is deleted immediately. Members assigned to them become unassigned."
        onConfirm={() => run(() => api.del(`/staff/${removing!.id}`), 'Staff removed').finally(() => setRemoving(null))} />
    </section>
  );
}

function BranchesTab() {
  const { has } = useAuth();
  return (
    <Resource<Branch> path="/branches" noun="Branch" emptyText="Add your locations."
      header={() => <p className="text-sm text-muted">{has('multi_branch') ? 'Each member belongs to a branch and can check in at any of them. Staff can be tied to one branch under Team.' : 'Your plan includes one branch. Upgrade your subscription to add more.'}</p>}
      columns={[
        { label: 'Branch', render: (b) => <><span className="font-medium">{b.name}</span>{!b.active && <> <Badge>Closed</Badge></>}</> },
        { label: 'Address', render: (b) => <span className="text-muted">{b.address ?? '—'}</span> },
        { label: 'Phone', render: (b) => <span className="text-muted">{b.phone ?? '—'}</span> },
      ]}
      fields={[{ key: 'name', label: 'Branch name', required: true, wide: true }, { key: 'address', label: 'Address', wide: true }, { key: 'phone', label: 'Phone' }, { key: 'active', label: 'Open', type: 'checkbox' }]} />
  );
}

/** A key that lets a turnstile, door controller or card reader ask the server "may this card enter?". */
function DeviceKey({ set, onDone }: { set: boolean; onDone: () => void }) {
  const toast = useToast();
  const [key, setKey] = useState('');
  const create = async () => {
    if (set && !window.confirm('Create a new key? Devices using the current key will stop working until you update them.')) return;
    try { setKey((await api.post<{ key: string }>('/gym/device-key')).key); onDone(); } catch (e) { toast((e as Error).message, 'bad'); }
  };
  return (
    <section className="card p-5">
      <div className="flex items-center justify-between gap-3"><h2 className="font-semibold">Turnstiles and card readers</h2><Badge tone={set ? 'ok' : 'muted'}>{set ? 'Key created' : 'Not set up'}</Badge></div>
      <p className="mt-1 text-sm text-muted">For hardware that should open only for valid members. Your installer configures the device to send each scanned card to <span className="break-all font-mono text-xs text-ink">{location.origin}/api/access/check</span> with this key; the answer is allow or deny, using the same rules as the front desk.</p>
      {key ? (
        <div className="mt-3"><p className="mb-1.5 text-xs font-medium text-warn">Copy this now — it is shown only once.</p><div className="flex gap-2"><input className="input font-mono text-xs" readOnly value={key} onFocus={(e) => e.target.select()} /><Button variant="outline" onClick={() => { navigator.clipboard?.writeText(key); toast('Key copied'); }}><Copy size={15} /></Button></div></div>
      ) : <Button variant="outline" className="mt-3" onClick={create}>{set ? 'Replace key' : 'Create device key'}</Button>}
    </section>
  );
}

type RazorpayCheckout = new (options: Record<string, unknown>) => { open: () => void };
let checkoutLoading: Promise<RazorpayCheckout> | null = null;
/** Loads Razorpay's checkout script once. */
function loadCheckout(): Promise<RazorpayCheckout> {
  const w = window as unknown as { Razorpay?: RazorpayCheckout };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  checkoutLoading ??= new Promise<RazorpayCheckout>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error('checkout')));
    s.onerror = () => { checkoutLoading = null; s.remove(); reject(new Error('checkout')); };
    document.head.appendChild(s);
  });
  return checkoutLoading;
}

/** Pay for the subscription online, once or by autopay. The plan is extended only when the payment gateway confirms a payment. */
function PayOnline({ sub, reload }: { sub: GymSettings['subscription']; reload: () => void }) {
  const toast = useToast();
  const { saasPlans } = useMeta();
  const plans = saasPlans.filter((p) => p.priceMonthly > 0 || p.priceYearly > 0);
  const [plan, setPlan] = useState<number | null>(sub.planId);
  const [period, setPeriod] = useState(sub.billingCycle === 'yearly' ? 'yearly' : 'monthly');
  const [busy, setBusy] = useState('');
  const chosen = plans.find((p) => p.id === plan) ?? plans[0];
  if (!chosen) return null;
  const price = period === 'yearly' ? chosen.priceYearly : chosen.priceMonthly;
  const every = period === 'yearly' ? 'year' : 'month';
  const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
  const go = async (path: string, what: string) => {
    setBusy(what);
    try {
      const { url } = await api.post<{ url: string }>(path, { planId: chosen.id, cycle: period });
      window.location.href = url;
    } catch (err) {
      toast((err as Error).message, 'bad');
      setBusy('');
    }
  };
  // Approve the mandate in Razorpay's window on top of this page, so the owner is back here when it is done.
  // Razorpay's own hosted page has no way back, so it is only the fallback when the window cannot load.
  const approve = async (subscriptionId: string, url: string) => {
    try {
      if (!sub.payKeyId) throw new Error('no key');
      const Checkout = await loadCheckout();
      new Checkout({
        key: sub.payKeyId, subscription_id: subscriptionId, name: 'Bodybuilder', description: 'Autopay for your plan',
        handler: () => { toast('Autopay approved'); setBusy(''); reload(); window.setTimeout(reload, 5000); window.setTimeout(reload, 15000); },
        modal: { ondismiss: () => { setBusy(''); reload(); } },
      }).open();
    } catch {
      window.location.href = url;
    }
  };
  const startAutopay = async () => {
    setBusy('auto');
    try {
      const out = await api.post<{ url: string; subscriptionId: string }>('/gym/subscription/autopay', { planId: chosen.id, cycle: period });
      await approve(out.subscriptionId, out.url);
    } catch (err) {
      toast((err as Error).message, 'bad');
      setBusy('');
    }
  };
  const cancel = async () => {
    if (!window.confirm('Stop autopay? No more money is taken automatically. The time you have already paid for stays.')) return;
    setBusy('cancel');
    try { await api.post('/gym/subscription/autopay/cancel'); toast('Autopay stopped'); reload(); } catch (err) { toast((err as Error).message, 'bad'); }
    setBusy('');
  };
  // In the Android / iOS app only an autopay that is already running is shown, so it can be stopped: no prices,
  // no way to pay or approve, and no mention of where to pay (store rules; see docs/MOBILE.md).
  const inApp = isNativeApp();
  const auto = inApp && sub.autopay?.status === 'created' ? null : sub.autopay;
  if (inApp && !auto) return null;
  const firstDebit = sub.ends && sub.ends > new Date().toISOString().slice(0, 10) ? sub.ends : null;
  return (
    <div className="mt-4 space-y-4">
      {auto && (
        <div className="rounded-xl border border-line p-4">
          <div className="flex flex-wrap items-center gap-2">
            <p className="eyebrow">Autopay</p>
            <Badge tone={auto.status === 'active' ? 'ok' : auto.status === 'created' ? 'muted' : 'warn'}>{{ created: 'Waiting for your approval', active: 'On', pending: 'Last debit failed — retrying', halted: 'Stopped — debits failed', paused: 'Paused' }[auto.status]}</Badge>
          </div>
          <p className="mt-2 text-sm">{auto.planName} — {rupees(auto.amount)} every {auto.cycle === 'yearly' ? 'year' : 'month'}</p>
          <p className="mt-1 text-xs text-muted">
            {auto.status === 'created' && `Not approved yet, so nothing will be taken. Approve it on Razorpay's page with UPI or a card${auto.firstCharge ? `; the first debit is on ${fmtDate(auto.firstCharge)}` : ''}.`}
            {auto.status === 'active' && `Razorpay takes the amount from your account on each renewal date${sub.ends ? ` (next: ${fmtDate(sub.ends)})` : ''} and your plan is extended automatically.`}
            {(auto.status === 'pending' || auto.status === 'halted') && (inApp ? 'Your bank declined the debit.' : 'Your bank declined the debit. Pay once below to keep your plan running, then stop autopay and set it up again.')}
            {auto.status === 'paused' && 'No money is taken while autopay is paused.'}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {auto.status === 'created' && <Button onClick={() => { setBusy('auto'); approve(auto.subscriptionId, auto.url); }} disabled={busy !== ''}>Continue to approve</Button>}
            <Button variant="outline" onClick={cancel} disabled={busy !== ''}>{busy === 'cancel' ? 'Stopping…' : auto.status === 'created' ? 'Withdraw' : 'Stop autopay'}</Button>
          </div>
        </div>
      )}
      {!inApp && <div className="rounded-xl border border-line p-4">
        <p className="eyebrow mb-3">{sub.state === 'active' ? 'Extend or change plan' : 'Pay for your plan'}</p>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Plan"><select className="input" value={chosen.id} onChange={(e) => setPlan(Number(e.target.value))}>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
          <Field label="Billing"><select className="input" value={period} onChange={(e) => setPeriod(e.target.value)}><option value="monthly">Monthly — {rupees(chosen.priceMonthly)}</option><option value="yearly">Yearly — {rupees(chosen.priceYearly)}</option></select></Field>
          <Button onClick={() => go('/gym/subscription/pay-link', 'pay')} disabled={busy !== '' || !(price > 0)}>{busy === 'pay' ? 'Opening payment page…' : `Pay ${rupees(price)} once`}</Button>
          {(!auto || auto.status === 'created') && <Button variant="outline" onClick={startAutopay} disabled={busy !== '' || !(price > 0)}>{busy === 'auto' ? 'Opening approval page…' : `Pay automatically every ${every}`}</Button>}
        </div>
        <p className="mt-3 text-xs text-muted">You pay on Razorpay's secure page. <span className="text-ink">Pay once</span> extends your plan by one {every} from its current end date as soon as the payment is confirmed, usually within a minute.{' '}
          {(!auto || auto.status === 'created') && <><span className="text-ink">Pay automatically</span> asks you to approve a mandate once (UPI Autopay or a card); after that {rupees(price)} is taken every {every} without you doing anything{firstDebit ? `, starting on ${fmtDate(firstDebit)} when your current ${sub.state === 'trial' ? 'trial' : 'period'} ends — Razorpay may take a small amount now to confirm the mandate and refund it` : ', starting now'}. You can stop it here at any time.</>}</p>
      </div>}
    </div>
  );
}
