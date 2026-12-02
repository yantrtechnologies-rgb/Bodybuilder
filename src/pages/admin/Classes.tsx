import { useMemo, useState } from 'react';
import { CalendarDays, Clock, Plus, Trash2, Users } from 'lucide-react';
import { api } from '../../lib/api';
import { useApi, useAuth, useToast } from '../../lib/ctx';
import type { Member, Staff } from '../../lib/types';
import { addDays, fmtDate, fmtTime, fmtWeekday, today } from '../../lib/utils';
import { Badge, Button, Empty, ErrorNote, Field, Loading, Modal, PageHeader } from '../../components/ui';

export interface ClassSession {
  id: number; name: string; date: string; startTime: string; endTime: string; capacity: number; location: string | null; notes: string | null;
  instructorId: number | null; instructorName: string | null; branchId: number | null; branchName: string | null; seriesId: string | null;
  booked: number; waiting: number; myStatus?: string | null;
}
interface Booking { id: number; memberId: number; memberName: string; memberCode: string; status: string }
const blank = { name: '', date: today(), startTime: '18:00', endTime: '19:00', capacity: '15', instructorId: '', location: '', repeatWeeks: '0', notes: '' };
const SUGGESTED = ['Yoga', 'Zumba', 'HIIT', 'Strength training', 'CrossFit', 'Pilates', 'Spinning', 'Aerobics', 'Meditation'];

export default function Classes() {
  const toast = useToast();
  const { can } = useAuth();
  const [from, setFrom] = useState(today());
  const { data, error, loading, reload } = useApi<ClassSession[]>(`/classes?from=${from}&to=${addDays(from, 13)}`);
  const staff = useApi<Staff[]>('/staff');
  const [f, setF] = useState<typeof blank | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const manage = can('classes');

  const days = useMemo(() => {
    const map = new Map<string, ClassSession[]>();
    (data ?? []).forEach((c) => map.set(c.date, [...(map.get(c.date) ?? []), c]));
    return [...map];
  }, [data]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try { const r = await api.post<{ created: number }>('/classes', f); toast(r.created > 1 ? `${r.created} weekly sessions created` : 'Class created'); setF(null); reload(); } catch (err) { toast((err as Error).message, 'bad'); }
  };
  const set = (key: keyof typeof blank) => (e: { target: { value: string } }) => setF((prev) => (prev ? { ...prev, [key]: e.target.value } : prev));

  if (error) return <ErrorNote message={error} onRetry={reload} />;
  return (
    <>
      <PageHeader title="Classes" subtitle={`Two weeks from ${fmtDate(from)}`}
        actions={<>
          <Button variant="outline" size="sm" onClick={() => setFrom(addDays(from, -14))}>Earlier</Button>
          <Button variant="outline" size="sm" onClick={() => setFrom(addDays(from, 14))}>Later</Button>
          {manage && <Button onClick={() => setF(blank)}><Plus size={16} /> New class</Button>}
        </>} />

      {loading ? <Loading /> : days.length === 0 ? (
        <div className="card"><Empty icon={CalendarDays} title="No classes in these two weeks" text="Create a class once, or repeat it weekly. Members book from their app." action={manage && <Button onClick={() => setF(blank)}>Create a class</Button>} /></div>
      ) : (
        <div className="space-y-5">
          {days.map(([date, list]) => (
            <section key={date}>
              <h2 className="mb-2 text-sm font-semibold">{date === today() ? 'Today' : `${fmtWeekday(date)}, ${fmtDate(date)}`}</h2>
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {list.map((c) => {
                  const full = c.booked >= c.capacity;
                  return (
                    <li key={c.id}>
                      <button onClick={() => setOpenId(c.id)} className="card w-full p-4 text-left hover:border-white/20">
                        <div className="flex items-start justify-between gap-3"><p className="font-semibold">{c.name}</p>{full ? <Badge tone="warn">Full{c.waiting ? ` +${c.waiting}` : ''}</Badge> : <Badge tone="ok">{c.capacity - c.booked} left</Badge>}</div>
                        <p className="mt-1 flex items-center gap-1.5 text-sm text-muted"><Clock size={13} />{fmtTime(c.startTime)} – {fmtTime(c.endTime)}{c.location ? ` · ${c.location}` : ''}</p>
                        <p className="mt-0.5 text-xs text-muted">{c.instructorName ?? 'No instructor yet'}{c.branchName ? ` · ${c.branchName}` : ''}</p>
                        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/8"><div className={`h-full rounded-full ${full ? 'bg-warn' : 'bg-accent'}`} style={{ width: `${Math.min(100, (c.booked / c.capacity) * 100)}%` }} /></div>
                        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted"><Users size={12} />{c.booked} of {c.capacity} booked</p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      <Modal open={Boolean(f)} onClose={() => setF(null)} title="New class" footer={<><Button variant="outline" onClick={() => setF(null)}>Cancel</Button><Button type="submit" form="class-form">Create</Button></>}>
        {f && (
          <form id="class-form" onSubmit={save} className="grid grid-cols-2 gap-4">
            <Field label="Class name" className="col-span-2"><input className="input" required list="class-names" value={f.name} onChange={set('name')} autoFocus /><datalist id="class-names">{SUGGESTED.map((n) => <option key={n} value={n} />)}</datalist></Field>
            <Field label="Date" className="col-span-2 sm:col-span-1"><input className="input" type="date" required min={today()} value={f.date} onChange={set('date')} /></Field>
            <Field label="Repeat weekly" className="col-span-2 sm:col-span-1">
              <select className="input" value={f.repeatWeeks} onChange={set('repeatWeeks')}><option value="0">Just this once</option>{[3, 7, 11, 25].map((n) => <option key={n} value={n}>For {n + 1} weeks</option>)}</select>
            </Field>
            <Field label="Starts"><input className="input" type="time" required value={f.startTime} onChange={set('startTime')} /></Field>
            <Field label="Ends"><input className="input" type="time" required value={f.endTime} onChange={set('endTime')} /></Field>
            <Field label="Places"><input className="input" type="number" min="1" max="500" required value={f.capacity} onChange={set('capacity')} /></Field>
            <Field label="Room / area"><input className="input" value={f.location} onChange={set('location')} placeholder="Studio 1" /></Field>
            <Field label="Instructor" className="col-span-2"><select className="input" value={f.instructorId} onChange={set('instructorId')}><option value="">Decide later</option>{(staff.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
          </form>
        )}
      </Modal>

      {openId != null && <Roster session={(data ?? []).find((c) => c.id === openId)} onClose={() => setOpenId(null)} onChanged={reload} manage={manage} />}
    </>
  );
}

function Roster({ session: c, onClose, onChanged, manage }: { session?: ClassSession; onClose: () => void; onChanged: () => void; manage: boolean }) {
  const toast = useToast();
  const roster = useApi<Booking[]>(c ? `/classes/${c.id}/bookings` : null);
  const members = useApi<Member[]>('/members');
  const [memberId, setMemberId] = useState('');
  if (!c) return null;
  const run = async (fn: () => Promise<unknown>, message?: string) => { try { await fn(); if (message) toast(message); roster.reload(); onChanged(); } catch (e) { toast((e as Error).message, 'bad'); } };
  const taken = new Set((roster.data ?? []).map((b) => b.memberId));
  const past = c.date < today();

  return (
    <Modal open onClose={onClose} wide title={`${c.name} — ${fmtDate(c.date)}, ${fmtTime(c.startTime)}`}
      footer={<>
        {manage && <Button variant="ghost" className="mr-auto" onClick={() => { if (window.confirm(c.seriesId ? 'Cancel this class? OK cancels only this date. Members who booked are told.' : 'Cancel this class? Members who booked are told.')) run(() => api.del(`/classes/${c.id}`), 'Class cancelled').then(onClose); }}><Trash2 size={15} /> Cancel class</Button>}
        {manage && c.seriesId && <Button variant="ghost" onClick={() => { if (window.confirm('Cancel this and every later class in the weekly series?')) run(() => api.del(`/classes/${c.id}?series=1`), 'Series cancelled').then(onClose); }}>Cancel series</Button>}
        <Button onClick={onClose}>Done</Button>
      </>}
    >
      {manage && !past && (
        <form className="mb-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (memberId) run(async () => { const r = await api.post<{ status: string }>(`/classes/${c.id}/book`, { memberId: Number(memberId) }); toast(r.status === 'booked' ? 'Booked' : 'Class is full — added to the waiting list'); setMemberId(''); }); }}>
          <select className="input min-w-0 flex-1" value={memberId} onChange={(e) => setMemberId(e.target.value)} aria-label="Member"><option value="">Book a member…</option>{(members.data ?? []).filter((m) => !taken.has(m.id)).map((m) => <option key={m.id} value={m.id}>{m.name} · {m.code}</option>)}</select>
          <Button type="submit" disabled={!memberId}>Book</Button>
        </form>
      )}
      {roster.loading ? <Loading /> : !roster.data?.length ? <p className="py-6 text-center text-sm text-muted">Nobody has booked yet.</p> : (
        <ul className="divide-y divide-line">
          {roster.data.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-2 py-2.5">
              <span className="min-w-0 flex-1"><span className="font-medium">{b.memberName}</span> <span className="text-xs text-muted">{b.memberCode}</span></span>
              {b.status === 'waitlist' ? <Badge tone="warn">Waiting</Badge> : b.status === 'attended' ? <Badge tone="ok">Attended</Badge> : b.status === 'no_show' ? <Badge tone="bad">No-show</Badge> : <Badge tone="accent">Booked</Badge>}
              {manage && b.status !== 'waitlist' && c.date <= today() && <>
                <Button size="sm" variant="outline" onClick={() => run(() => api.put(`/bookings/${b.id}`, { status: 'attended' }))}>Attended</Button>
                <Button size="sm" variant="ghost" onClick={() => run(() => api.put(`/bookings/${b.id}`, { status: 'no_show' }))}>No-show</Button>
              </>}
              {manage && !past && <Button size="sm" variant="ghost" onClick={() => run(() => api.post(`/classes/${c.id}/cancel`, { memberId: b.memberId }), 'Booking cancelled')}>Remove</Button>}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
