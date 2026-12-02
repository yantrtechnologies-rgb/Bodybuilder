import { useMemo, useState } from 'react';
import { CalendarCheck } from 'lucide-react';
import { useApi, useAuth } from '../../lib/ctx';
import type { Attendance } from '../../lib/types';
import { addDays, fmtDate, fmtTime, fmtWeekday, parseISO, streak, today } from '../../lib/utils';
import { Empty, Loading, PageHeader, Segmented } from '../../components/ui';
import LogsPanel from '../../components/LogsPanel';

export default function MemberActivity() {
  const { user } = useAuth();
  const [tab, setTab] = useState<'visits' | 'logs'>('visits');
  const t = today();
  const { data, loading } = useApi<Attendance[]>(`/attendance?from=${addDays(t, -180)}`);

  // Five full weeks, Monday to Sunday, ending with the current week.
  const grid = useMemo(() => {
    const dow = (parseISO(t).getDay() + 6) % 7;
    const start = addDays(t, -dow - 28);
    return Array.from({ length: 35 }, (_, i) => addDays(start, i));
  }, [t]);
  const dates = useMemo(() => new Set((data ?? []).map((a) => a.date)), [data]);
  const last30 = [...dates].filter((d) => d >= addDays(t, -29)).length;

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Activity" />
      <div className="mb-4"><Segmented value={tab} onChange={setTab} options={[{ value: 'visits', label: 'Gym visits' }, { value: 'logs', label: 'Daily logs' }]} /></div>

      {tab === 'logs' ? <LogsPanel memberId={user!.memberId!} /> : loading ? <Loading /> : (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            {[[streak(dates), 'Day streak'], [last30, 'Last 30 days'], [dates.size, 'Last 6 months']].map(([value, label]) => (
              <div key={label} className="card p-4 text-center"><p className="display text-2xl tabular-nums">{value}</p><p className="mt-0.5 text-xs text-muted">{label}</p></div>
            ))}
          </div>

          <section className="card p-4 sm:p-5">
            <h2 className="mb-3 font-semibold">Last 5 weeks</h2>
            <div className="grid grid-cols-7 gap-1.5 text-center">
              {grid.slice(0, 7).map((d) => <span key={d} className="pb-1 text-[10px] font-medium text-muted">{fmtWeekday(d)}</span>)}
              {grid.map((d) => (
                <span key={d} title={fmtDate(d)} className={`flex aspect-square items-center justify-center rounded-lg text-xs font-medium ${dates.has(d) ? 'bg-accent text-[var(--color-on-accent)]' : d > t ? 'text-muted/30' : d === t ? 'border border-dashed border-accent/50 text-muted' : 'bg-white/5 text-muted/70'}`}>{Number(d.slice(8))}</span>
              ))}
            </div>
          </section>

          <section className="card">
            <h2 className="border-b border-line px-5 py-4 font-semibold">Visit history</h2>
            {!data?.length ? <Empty icon={CalendarCheck} title="No visits yet" text="Check in from the home screen when you arrive at the gym." /> : (
              <ul className="divide-y divide-line">
                {data.slice(0, 40).map((a) => (
                  <li key={a.id} className="flex items-center justify-between px-5 py-3 text-sm">
                    <span><span className="font-medium">{fmtDate(a.date)}</span><span className="ml-2 text-xs text-muted">{fmtWeekday(a.date)}</span></span>
                    <span className="tabular-nums text-muted">{fmtTime(a.checkIn)}{a.checkOut ? ` – ${fmtTime(a.checkOut)}` : ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
