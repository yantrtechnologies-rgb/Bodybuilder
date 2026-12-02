import { useState } from 'react';
import { Dumbbell, Plus, Star } from 'lucide-react';
import { api } from '../../lib/api';
import { useApi, useAuth, useMeta, useToast } from '../../lib/ctx';
import type { Member, Staff } from '../../lib/types';
import { addDays, fmtDate, fmtTime, today } from '../../lib/utils';
import { Badge, Button, Empty, ErrorNote, Field, Loading, Modal, PageHeader, Segmented } from '../../components/ui';
import Resource from '../../components/Resource';
import { PAYMENT_METHODS } from '../../components/RenewModal';

export interface PtPackage { id: number; memberId: number; memberName: string; memberCode: string; trainerId: number | null; trainerName: string | null; name: string; sessionsTotal: number; used: number; scheduled: number; price: number; expires: string | null }
export interface PtSession { id: number; packageId: number; packageName: string; memberId: number; memberName: string; trainerName: string | null; date: string; time: string | null; status: string; notes: string | null; rating: number | null }
export interface NutritionPlan { id: number; memberId: number; memberName: string; title: string; calories: number | null; protein: number | null; carbs: number | null; fat: number | null; water: number | null; meals: string | null; notes: string | null; createdBy: string | null }

const STATUS = { scheduled: ['Scheduled', 'accent'], completed: ['Completed', 'ok'], cancelled: ['Cancelled', 'muted'], no_show: ['No-show', 'bad'] } as const;
type Tab = 'sessions' | 'packages' | 'nutrition';

/** Personal training (packages and sessions) and nutrition plans. */
export default function Training() {
  const { can, has } = useAuth();
  const { money, currency } = useMeta();
  const toast = useToast();
  const ptOn = has('pt') && can('pt');
  const [tab, setTab] = useState<Tab>(ptOn ? 'sessions' : 'nutrition');
  const packages = useApi<PtPackage[]>(ptOn ? '/pt/packages' : null);
  const sessions = useApi<PtSession[]>(ptOn ? `/pt/sessions?from=${addDays(today(), -30)}` : null);
  const members = useApi<Member[]>('/members');
  const staff = useApi<Staff[]>('/staff');
  const [selling, setSelling] = useState<{ memberId: string; trainerId: string; name: string; sessionsTotal: string; price: string; amountPaid: string; method: string; expires: string } | null>(null);
  const [booking, setBooking] = useState<{ packageId: string; date: string; time: string } | null>(null);

  const reload = () => { packages.reload(); sessions.reload(); };
  const run = async (fn: () => Promise<unknown>, message: string, after?: () => void) => { try { await fn(); toast(message); reload(); after?.(); } catch (e) { toast((e as Error).message, 'bad'); } };
  const open = (packages.data ?? []).filter((p) => p.used + p.scheduled < p.sessionsTotal && (!p.expires || p.expires >= today()));
  const memberOptions = (members.data ?? []).map((m) => ({ value: m.id, label: `${m.name} · ${m.code}` }));

  if (packages.error) return <ErrorNote message={packages.error} onRetry={packages.reload} />;
  return (
    <>
      <PageHeader title="Training" subtitle="Personal training sessions, packages and nutrition plans"
        actions={ptOn && <>
          {can('billing.write') && <Button variant="outline" onClick={() => setSelling({ memberId: '', trainerId: '', name: '', sessionsTotal: '10', price: '', amountPaid: '', method: 'Cash', expires: '' })}>Sell package</Button>}
          <Button disabled={!open.length} onClick={() => setBooking({ packageId: String(open[0]?.id ?? ''), date: today(), time: '07:00' })}><Plus size={16} /> Book session</Button>
        </>} />
      <div className="mb-4"><Segmented<Tab> value={tab} onChange={setTab} options={[...(ptOn ? [{ value: 'sessions' as Tab, label: 'Sessions' }, { value: 'packages' as Tab, label: 'Packages' }] : []), ...(can('coaching') && has('coaching') ? [{ value: 'nutrition' as Tab, label: 'Nutrition plans' }] : [])]} /></div>

      {tab === 'sessions' && (sessions.loading ? <Loading /> : !sessions.data?.length ? <div className="card"><Empty icon={Dumbbell} title="No sessions yet" text="Sell a package, then book sessions against it. Each completed session comes off the package." /></div> : (
        <ul className="card divide-y divide-line">
          {sessions.data.map((s) => {
            const [label, tone] = STATUS[s.status as keyof typeof STATUS] ?? [s.status, 'muted'];
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="font-semibold">{s.memberName}</p>
                  <p className="text-xs text-muted">{fmtDate(s.date)}{s.time ? ` · ${fmtTime(s.time)}` : ''} · {s.trainerName ?? 'No trainer'} · {s.packageName}</p>
                  {s.notes && <p className="mt-1 text-sm text-muted">{s.notes}</p>}
                </div>
                {s.rating && <span className="flex items-center gap-1 text-sm text-warn"><Star size={14} fill="currentColor" />{s.rating}</span>}
                <Badge tone={tone}>{label}</Badge>
                {s.status === 'scheduled' && <div className="flex gap-1.5">
                  <Button size="sm" onClick={() => { const notes = window.prompt('Session notes for the member (optional)') ?? undefined; run(() => api.put(`/pt/sessions/${s.id}`, { status: 'completed', notes }), 'Session completed'); }}>Complete</Button>
                  <Button size="sm" variant="outline" onClick={() => run(() => api.put(`/pt/sessions/${s.id}`, { status: 'no_show' }), 'Marked as no-show')}>No-show</Button>
                  <Button size="sm" variant="ghost" onClick={() => run(() => api.put(`/pt/sessions/${s.id}`, { status: 'cancelled' }), 'Session cancelled')}>Cancel</Button>
                </div>}
              </li>
            );
          })}
        </ul>
      ))}

      {tab === 'packages' && (packages.loading ? <Loading /> : !packages.data?.length ? <div className="card"><Empty icon={Dumbbell} title="No packages sold yet" /></div> : (
        <ul className="grid gap-3 md:grid-cols-2">
          {packages.data.map((p) => {
            const left = p.sessionsTotal - p.used;
            return (
              <li key={p.id} className="card p-4">
                <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="truncate font-semibold">{p.memberName}</p><p className="truncate text-xs text-muted">{p.name} · {p.trainerName ?? 'No trainer'}{p.expires ? ` · valid to ${fmtDate(p.expires)}` : ''}</p></div><p className="text-sm font-semibold tabular-nums">{money(p.price)}</p></div>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/8"><div className="h-full rounded-full bg-accent" style={{ width: `${(p.used / p.sessionsTotal) * 100}%` }} /></div>
                <p className="mt-1.5 text-xs text-muted"><span className="font-semibold text-ink">{left}</span> of {p.sessionsTotal} sessions left{p.scheduled ? ` · ${p.scheduled} booked` : ''}</p>
              </li>
            );
          })}
        </ul>
      ))}

      {tab === 'nutrition' && (
        <Resource<NutritionPlan> path="/nutrition" noun="Nutrition plan" icon={Dumbbell} emptyText="Share calorie and macro targets and a meal outline with a member."
          header={() => <p className="text-xs text-muted">Nutrition plans are general fitness guidance from your staff, not medical advice. Members with a health condition should follow their doctor.</p>}
          columns={[
            { label: 'Member', render: (n) => <><span className="font-medium">{n.memberName}</span><span className="block text-xs text-muted">{n.title}</span></> },
            { label: 'Targets', render: (n) => <span className="text-muted">{[n.calories && `${n.calories} kcal`, n.protein && `P ${n.protein} g`, n.carbs && `C ${n.carbs} g`, n.fat && `F ${n.fat} g`, n.water && `${n.water} L water`].filter(Boolean).join(' · ') || '—'}</span> },
            { label: 'By', render: (n) => <span className="text-muted">{n.createdBy}</span> },
          ]}
          fields={[
            { key: 'memberId', label: 'Member', type: 'select', options: memberOptions, required: true, wide: true },
            { key: 'title', label: 'Title', required: true, wide: true, initial: 'Fat-loss plan' },
            { key: 'calories', label: 'Calories (kcal/day)', type: 'number' }, { key: 'protein', label: 'Protein (g)', type: 'number' },
            { key: 'carbs', label: 'Carbs (g)', type: 'number' }, { key: 'fat', label: 'Fat (g)', type: 'number' },
            { key: 'water', label: 'Water (litres)', type: 'number' },
            { key: 'meals', label: 'Meals', type: 'textarea', hint: 'One meal per line, e.g. “8 am — Oats, 2 eggs, fruit”' },
            { key: 'notes', label: 'Notes', type: 'textarea' },
          ]} />
      )}

      <Modal open={Boolean(selling)} onClose={() => setSelling(null)} title="Sell a training package" footer={<><Button variant="outline" onClick={() => setSelling(null)}>Cancel</Button><Button type="submit" form="pkg-form">Create package</Button></>}>
        {selling && (
          <form id="pkg-form" className="grid grid-cols-2 gap-4" onSubmit={(e) => { e.preventDefault(); run(() => api.post('/pt/packages', selling), 'Package created and invoiced', () => setSelling(null)); }}>
            <Field label="Member" className="col-span-2"><select className="input" required value={selling.memberId} onChange={(e) => setSelling({ ...selling, memberId: e.target.value })}><option value="">Choose…</option>{memberOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></Field>
            <Field label="Trainer" className="col-span-2"><select className="input" value={selling.trainerId} onChange={(e) => setSelling({ ...selling, trainerId: e.target.value })}><option value="">Decide later</option>{(staff.data ?? []).filter((s) => s.role === 'trainer').map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
            <Field label="Sessions"><input className="input" type="number" min="1" max="500" required value={selling.sessionsTotal} onChange={(e) => setSelling({ ...selling, sessionsTotal: e.target.value })} /></Field>
            <Field label={`Price (${currency})`}><input className="input" type="number" min="0" required value={selling.price} onChange={(e) => setSelling({ ...selling, price: e.target.value })} /></Field>
            <Field label={`Received now (${currency})`} hint="The rest stays due on the invoice"><input className="input" type="number" min="0" value={selling.amountPaid} onChange={(e) => setSelling({ ...selling, amountPaid: e.target.value })} /></Field>
            <Field label="Paid by"><select className="input" value={selling.method} onChange={(e) => setSelling({ ...selling, method: e.target.value })}>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select></Field>
            <Field label="Package name (optional)"><input className="input" value={selling.name} onChange={(e) => setSelling({ ...selling, name: e.target.value })} placeholder="e.g. 10 PT sessions" /></Field>
            <Field label="Valid until (optional)"><input className="input" type="date" value={selling.expires} onChange={(e) => setSelling({ ...selling, expires: e.target.value })} /></Field>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(booking)} onClose={() => setBooking(null)} title="Book a training session" footer={<><Button variant="outline" onClick={() => setBooking(null)}>Cancel</Button><Button type="submit" form="pts-form">Book</Button></>}>
        {booking && (
          <form id="pts-form" className="grid grid-cols-2 gap-4" onSubmit={(e) => { e.preventDefault(); run(() => api.post('/pt/sessions', { ...booking, packageId: Number(booking.packageId) }), 'Session booked — the member has been told', () => setBooking(null)); }}>
            <Field label="Package" className="col-span-2"><select className="input" required value={booking.packageId} onChange={(e) => setBooking({ ...booking, packageId: e.target.value })}>{open.map((p) => <option key={p.id} value={p.id}>{p.memberName} — {p.name} ({p.sessionsTotal - p.used - p.scheduled} unbooked)</option>)}</select></Field>
            <Field label="Date"><input className="input" type="date" required value={booking.date} onChange={(e) => setBooking({ ...booking, date: e.target.value })} /></Field>
            <Field label="Time"><input className="input" type="time" value={booking.time} onChange={(e) => setBooking({ ...booking, time: e.target.value })} /></Field>
          </form>
        )}
      </Modal>
    </>
  );
}
