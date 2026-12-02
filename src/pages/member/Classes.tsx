import { useMemo, useState } from 'react';
import { CalendarDays, Clock } from 'lucide-react';
import { api } from '../../lib/api';
import { useApi, useToast } from '../../lib/ctx';
import { fmtDate, fmtTime, fmtWeekday, today } from '../../lib/utils';
import { Badge, Button, Empty, ErrorNote, Loading, PageHeader } from '../../components/ui';
import type { ClassSession } from '../admin/Classes';

/** Members browse the next two weeks of classes and book, join the waiting list or cancel. */
export default function MemberClasses() {
  const toast = useToast();
  const { data, error, loading, reload } = useApi<ClassSession[]>('/classes');
  const [busy, setBusy] = useState<number | null>(null);

  const days = useMemo(() => {
    const map = new Map<string, ClassSession[]>();
    (data ?? []).forEach((c) => map.set(c.date, [...(map.get(c.date) ?? []), c]));
    return [...map];
  }, [data]);
  const mine = (data ?? []).filter((c) => c.myStatus === 'booked').length;

  const act = async (c: ClassSession, action: 'book' | 'cancel') => {
    setBusy(c.id);
    try {
      const r = await api.post<{ status?: string }>(`/classes/${c.id}/${action}`);
      toast(action === 'cancel' ? 'Booking cancelled' : r.status === 'waitlist' ? "The class is full — you're on the waiting list" : `You're booked for ${c.name}`);
      reload();
    } catch (e) { toast((e as Error).message, 'bad'); } finally { setBusy(null); }
  };

  if (error) return <ErrorNote message={error} onRetry={reload} />;
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Classes" subtitle={mine ? `You have ${mine} class${mine > 1 ? 'es' : ''} booked` : 'Book a place in the next two weeks'} />
      {loading ? <Loading /> : !days.length ? <div className="card"><Empty icon={CalendarDays} title="No classes scheduled" text="Your gym hasn't published classes for the next two weeks." /></div> : (
        <div className="space-y-5">
          {days.map(([date, list]) => (
            <section key={date}>
              <h2 className="mb-2 text-sm font-semibold">{date === today() ? 'Today' : `${fmtWeekday(date)}, ${fmtDate(date)}`}</h2>
              <ul className="space-y-2">
                {list.map((c) => {
                  const left = c.capacity - c.booked;
                  const started = c.date === today() && c.startTime <= new Date().toTimeString().slice(0, 5);
                  return (
                    <li key={c.id} className={`card flex items-center gap-3 p-4 ${c.myStatus === 'booked' ? 'border-accent/50' : ''}`}>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">{c.name}</p>
                        <p className="flex items-center gap-1.5 text-sm text-muted"><Clock size={13} />{fmtTime(c.startTime)} – {fmtTime(c.endTime)}</p>
                        <p className="truncate text-xs text-muted">{[c.instructorName, c.location, c.branchName].filter(Boolean).join(' · ')}</p>
                        <div className="mt-1.5">{c.myStatus === 'booked' ? <Badge tone="accent">Booked</Badge> : c.myStatus === 'waitlist' ? <Badge tone="warn">On the waiting list</Badge> : c.myStatus === 'attended' ? <Badge tone="ok">Attended</Badge> : left > 0 ? <Badge tone="ok">{left} place{left > 1 ? 's' : ''} left</Badge> : <Badge tone="warn">Full</Badge>}</div>
                      </div>
                      {started ? <span className="text-xs text-muted">Started</span> : c.myStatus === 'booked' || c.myStatus === 'waitlist'
                        ? <Button size="sm" variant="outline" disabled={busy === c.id} onClick={() => act(c, 'cancel')}>Cancel</Button>
                        : !c.myStatus && !started && <Button size="sm" disabled={busy === c.id} onClick={() => act(c, 'book')}>{left > 0 ? 'Book' : 'Join waiting list'}</Button>}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
