import { useMemo, useState } from 'react';
import { Download, FileText } from 'lucide-react';
import { useApi, useMeta } from '../../lib/ctx';
import type { Attendance, DailyLog, Member, Payment } from '../../lib/types';
import { addDays, addMonths, downloadCsv, fmtDate, memberStatus, monthStart, today } from '../../lib/utils';
import { Button, Empty, Field, Loading, PageHeader, Segmented } from '../../components/ui';

type Dataset = 'payments' | 'attendance' | 'joined' | 'ending' | 'logs';
type Row = Record<string, string | number | null>;

const PRESETS = [
  { label: 'Last 7 days', range: () => [addDays(today(), -6), today()] },
  { label: 'Last 30 days', range: () => [addDays(today(), -29), today()] },
  { label: 'This month', range: () => [monthStart(today()), today()] },
  { label: 'Last month', range: () => [addMonths(monthStart(today()), -1), addDays(monthStart(today()), -1)] },
  { label: 'Next 30 days', range: () => [today(), addDays(today(), 30)] },
];

export default function Reports() {
  const { money } = useMeta();
  const [dataset, setDataset] = useState<Dataset>('payments');
  const [from, setFrom] = useState(addDays(today(), -29));
  const [to, setTo] = useState(today());
  const range = `from=${from}&to=${to}`;
  const valid = from && to && from <= to;

  const members = useApi<Member[]>('/members');
  const payments = useApi<Payment[]>(valid && dataset === 'payments' ? `/payments?${range}` : null);
  const attendance = useApi<Attendance[]>(valid && dataset === 'attendance' ? `/attendance?${range}` : null);
  const logs = useApi<DailyLog[]>(valid && dataset === 'logs' ? `/logs?${range}` : null);

  const { rows, summary } = useMemo((): { rows: Row[]; summary: [string, string][] } => {
    const ms = members.data ?? [];
    if (dataset === 'payments') {
      const data = payments.data ?? [];
      const signed = (p: Payment) => (p.kind === 'refund' ? -p.amount : p.amount);
      const total = data.reduce((s, p) => s + signed(p), 0);
      const byMethod = new Map<string, number>();
      data.forEach((p) => byMethod.set(p.method ?? 'Other', (byMethod.get(p.method ?? 'Other') ?? 0) + signed(p)));
      return {
        rows: data.map((p) => ({ Date: p.date, Receipt: p.receiptNo, Type: p.kind === 'refund' ? 'Refund' : 'Payment', Member: p.memberName, Invoice: p.invoiceNumber, Method: p.method, Amount: signed(p), Reference: p.reference })),
        summary: [['Net collected', money(total)], ['Transactions', String(data.length)], ...[...byMethod].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([m, v]) => [m, money(v)] as [string, string])],
      };
    }
    if (dataset === 'attendance') {
      const data = attendance.data ?? [];
      const days = new Set(data.map((a) => a.date)).size;
      return {
        rows: data.map((a) => ({ Date: a.date, Member: a.memberName, 'Check in': a.checkIn, 'Check out': a.checkOut })),
        summary: [['Check-ins', String(data.length)], ['Members who visited', String(new Set(data.map((a) => a.memberId)).size)], ['Average per open day', days ? (data.length / days).toFixed(1) : '—']],
      };
    }
    if (dataset === 'logs') {
      const data = logs.data ?? [];
      return {
        rows: data.map((l) => ({ Date: l.date, Member: l.memberName, Workout: l.workout, 'Duration (min)': l.duration, 'Calories (kcal)': l.calories, 'Water (L)': l.water, 'Sleep (h)': l.sleep, 'Mood (1-5)': l.mood, Notes: l.notes })),
        summary: [['Logs', String(data.length)], ['Members logging', String(new Set(data.map((l) => l.memberId)).size)]],
      };
    }
    const key = dataset === 'joined' ? 'joinedAt' : 'endDate';
    const data = ms.filter((m) => { const v = m[key]; return v != null && v >= from && v <= to; }).sort((a, b) => (a[key] ?? '').localeCompare(b[key] ?? ''));
    return {
      rows: data.map((m) => ({ 'Member ID': m.code, Name: m.name, Phone: m.phone, Email: m.email, Plan: m.planName, Status: memberStatus(m).label, Joined: m.joinedAt, 'Expiry date': m.endDate })),
      summary: [[dataset === 'joined' ? 'New members' : 'Memberships ending', String(data.length)]],
    };
  }, [dataset, members.data, payments.data, attendance.data, logs.data, from, to, money]);

  const loading = members.loading || payments.loading || attendance.loading || logs.loading;
  const columns = rows.length ? Object.keys(rows[0]) : [];
  const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

  return (
    <>
      <PageHeader title="Reports" subtitle="Pick a dataset and a date range, preview it, then download as CSV"
        actions={<Button onClick={() => downloadCsv(`${dataset}-${from}-to-${to}.csv`, rows)} disabled={!rows.length}><Download size={16} /> Download CSV</Button>} />

      <div className="mb-4">
        <Segmented<Dataset> value={dataset} onChange={setDataset} options={[
          { value: 'payments', label: 'Payments' }, { value: 'attendance', label: 'Attendance' }, { value: 'joined', label: 'New members' },
          { value: 'ending', label: 'Memberships ending' }, { value: 'logs', label: 'Daily logs' },
        ]} />
      </div>

      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <Field label="From" className="min-w-36 flex-1 sm:flex-none"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To" className="min-w-36 flex-1 sm:flex-none"><input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <div className="flex flex-wrap gap-1.5">
          {PRESETS.map((p) => {
            const [a, b] = p.range();
            return <Button key={p.label} size="sm" variant={a === from && b === to ? 'primary' : 'outline'} onClick={() => { setFrom(a); setTo(b); }}>{p.label}</Button>;
          })}
        </div>
      </div>

      {!valid ? <div className="card p-4 text-sm text-warn">The “From” date must be on or before the “To” date.</div> : loading ? <Loading /> : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {summary.map(([label, value]) => (
              <div key={label} className="card p-4"><p className="text-xs font-medium text-muted">{label}</p><p className="display mt-1.5 text-xl tabular-nums sm:text-2xl">{value}</p></div>
            ))}
          </div>
          {rows.length === 0 ? <div className="card"><Empty icon={FileText} title="Nothing in this range" text={`No records between ${fmtDate(from)} and ${fmtDate(to)}.`} /></div> : (
            <div className="card overflow-x-auto">
              <table className="w-full">
                <thead><tr>{columns.map((c) => <th key={c} className="th">{c}</th>)}</tr></thead>
                <tbody>
                  {rows.slice(0, 50).map((r, i) => (
                    <tr key={i}>{columns.map((c) => <td key={c} className="td max-w-56 truncate whitespace-nowrap">{r[c] == null || r[c] === '' ? <span className="text-muted">—</span> : c === 'Amount' ? money(Number(r[c])) : isDate(r[c]) ? fmtDate(r[c] as string) : r[c]}</td>)}</tr>
                  ))}
                </tbody>
              </table>
              {rows.length > 50 && <p className="border-t border-line px-4 py-3 text-xs text-muted">Showing the first 50 of {rows.length} rows. The CSV contains all of them.</p>}
            </div>
          )}
        </>
      )}
    </>
  );
}
