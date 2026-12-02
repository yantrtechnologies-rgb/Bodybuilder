import { Clock } from 'lucide-react';
import { api } from '../lib/api';
import { useApi, useToast } from '../lib/ctx';
import { fmtTime, today } from '../lib/utils';

interface Row { date: string; checkIn: string | null; checkOut: string | null }

/** Staff clock themselves in and out; the owner sees the record under Settings → Team. */
export default function ClockButton({ className = '' }: { className?: string }) {
  const toast = useToast();
  const { data, reload } = useApi<Row[]>(`/staff-attendance?from=${today()}`);
  const mine = data?.find((r) => r.date === today());
  const done = Boolean(mine?.checkOut);
  const clock = async () => {
    try { const r = await api.post<Row>('/staff-attendance/clock'); toast(r.checkOut ? `Clocked out at ${fmtTime(r.checkOut)}` : `Clocked in at ${fmtTime(r.checkIn)}`); reload(); } catch (e) { toast((e as Error).message, 'bad'); }
  };
  return (
    <button onClick={clock} disabled={done} className={`flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-xs font-medium text-muted hover:text-ink disabled:opacity-60 ${className}`}>
      <Clock size={14} className={mine && !done ? 'text-ok' : ''} />
      {done ? `Worked ${fmtTime(mine!.checkIn)} – ${fmtTime(mine!.checkOut)}` : mine ? `On shift since ${fmtTime(mine.checkIn)} · Clock out` : 'Clock in'}
    </button>
  );
}
