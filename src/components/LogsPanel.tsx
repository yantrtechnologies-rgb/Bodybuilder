import { useState } from 'react';
import { Clock, Droplets, Flame, Moon, NotebookPen, Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { useApi, useToast } from '../lib/ctx';
import type { DailyLog, Member } from '../lib/types';
import { fmtDate, today } from '../lib/utils';
import { Button, Empty, Field, Loading, Modal } from './ui';

const MOODS = ['', 'Drained', 'Low', 'Okay', 'Good', 'Great'];
const blank = { memberId: '', date: today(), workout: '', duration: '', calories: '', water: '', sleep: '', mood: '4', notes: '' };

/**
 * Daily training logs. Staff pass the member list (and can filter / log for anyone);
 * members pass their own id and only ever see their own entries.
 */
export default function LogsPanel({ memberId, members }: { memberId?: number; members?: Member[] }) {
  const toast = useToast();
  const [filter, setFilter] = useState('');
  const scope = memberId ?? (filter ? Number(filter) : null);
  const { data, loading, reload } = useApi<DailyLog[]>(`/logs${scope ? `?memberId=${scope}` : ''}`);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);

  const set = (key: keyof typeof blank) => (e: { target: { value: string } }) => setF((prev) => ({ ...prev, [key]: e.target.value }));
  const start = () => { setF({ ...blank, date: today(), memberId: filter }); setOpen(true); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post('/logs', { ...f, memberId: memberId ?? f.memberId });
      toast('Log saved');
      setOpen(false);
      reload();
    } catch (err) {
      toast((err as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id: number) => {
    try { await api.del(`/logs/${id}`); reload(); } catch (err) { toast((err as Error).message, 'bad'); }
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {members && (
          <select className="input max-w-xs flex-1" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter by member">
            <option value="">All members</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        )}
        <Button className="ml-auto" onClick={start}><Plus size={16} /> New log</Button>
      </div>

      {loading ? <Loading /> : !data?.length ? (
        <div className="card"><Empty icon={NotebookPen} title="No logs yet" text="Daily logs capture the workout, food, water and sleep for a day." action={<Button size="sm" onClick={start}>Add the first log</Button>} /></div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {data.map((log) => (
            <article key={log.id} className="card p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{log.workout || 'Rest / general log'}</p>
                  <p className="mt-0.5 text-xs text-muted">{members ? `${log.memberName} · ` : ''}{fmtDate(log.date)}{log.mood ? ` · Felt ${MOODS[log.mood].toLowerCase()}` : ''}</p>
                </div>
                <button onClick={() => remove(log.id)} className="-mr-1 -mt-1 rounded-lg p-2 text-muted hover:bg-white/5 hover:text-bad" aria-label="Delete log"><Trash2 size={15} /></button>
              </div>
              <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
                {log.duration != null && <span className="flex items-center gap-1.5"><Clock size={14} className="text-accent" />{log.duration} min</span>}
                {log.calories != null && <span className="flex items-center gap-1.5"><Flame size={14} className="text-warn" />{log.calories} kcal</span>}
                {log.water != null && <span className="flex items-center gap-1.5"><Droplets size={14} className="text-info" />{log.water} L</span>}
                {log.sleep != null && <span className="flex items-center gap-1.5"><Moon size={14} className="text-[#a78bfa]" />{log.sleep} h</span>}
              </dl>
              {log.notes && <p className="mt-3 border-t border-line pt-3 text-sm text-muted">{log.notes}</p>}
            </article>
          ))}
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="New daily log"
        footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" form="log-form" disabled={busy}>{busy ? 'Saving…' : 'Save log'}</Button></>}
      >
        <form id="log-form" onSubmit={submit} className="grid grid-cols-2 gap-4">
          {members && (
            <Field label="Member" className="col-span-2">
              <select className="input" required value={f.memberId} onChange={set('memberId')}>
                <option value="">Choose a member</option>
                {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </Field>
          )}
          <Field label="Date"><input className="input" type="date" max={today()} required value={f.date} onChange={set('date')} /></Field>
          <Field label="How did it feel?">
            <select className="input" value={f.mood} onChange={set('mood')}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{MOODS[n]}</option>)}</select>
          </Field>
          <Field label="Workout" className="col-span-2"><input className="input" value={f.workout} onChange={set('workout')} placeholder="e.g. Leg day, 5 km run" /></Field>
          <Field label="Duration (min)"><input className="input" type="number" min="0" inputMode="numeric" value={f.duration} onChange={set('duration')} /></Field>
          <Field label="Calories eaten (kcal)"><input className="input" type="number" min="0" inputMode="numeric" value={f.calories} onChange={set('calories')} /></Field>
          <Field label="Water (litres)"><input className="input" type="number" min="0" step="0.1" inputMode="decimal" value={f.water} onChange={set('water')} /></Field>
          <Field label="Sleep (hours)"><input className="input" type="number" min="0" max="24" step="0.5" inputMode="decimal" value={f.sleep} onChange={set('sleep')} /></Field>
          <Field label="Notes" className="col-span-2"><textarea className="input" rows={2} value={f.notes} onChange={set('notes')} /></Field>
        </form>
      </Modal>
    </div>
  );
}
