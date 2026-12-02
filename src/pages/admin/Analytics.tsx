import { useNavigate } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Info, ShieldAlert } from 'lucide-react';
import { useApi, useMeta } from '../../lib/ctx';
import { Badge, Button, Empty, ErrorNote, Loading, PageHeader, chart } from '../../components/ui';

interface Analytics {
  kpis: { key: string; label: string; value: number | null; unit?: string; money?: boolean; formula: string }[];
  hours: { hour: number; visits: number }[];
  weekdays: { day: string; visits: number }[];
  planRevenue: { name: string; total: number }[];
  trainers: { id: number; name: string; members: number; sessions: number; ptRevenue: number; rating: number | null }[];
  branches: { id: number; name: string; members: number; active: number; visits: number }[];
  atRisk: { id: number; name: string; code: string; phone: string | null; score: number; reasons: string[] }[];
}
const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 ? 'a' : 'p'}`;

export default function AnalyticsPage() {
  const { money } = useMeta();
  const navigate = useNavigate();
  const { data: a, error, reload } = useApi<Analytics>('/analytics');
  if (error) return <ErrorNote message={error} onRetry={reload} />;
  if (!a) return <Loading />;
  const peak = [...a.hours].sort((x, y) => y.visits - x.visits)[0];

  return (
    <>
      <PageHeader title="Analytics" subtitle="Every figure is calculated from your own records — tap ⓘ to see how" />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {a.kpis.map((k) => (
          <div key={k.key} className="card group relative p-4 sm:p-5">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs font-medium text-muted">{k.label}</p>
              <span tabIndex={0} className="peer cursor-help text-muted/60 hover:text-ink" aria-label={`How ${k.label} is calculated: ${k.formula}`}><Info size={14} /></span>
              <p className="pointer-events-none absolute inset-x-3 top-11 z-10 hidden rounded-xl border border-line bg-raised p-3 text-xs leading-relaxed text-ink shadow-2xl peer-hover:block peer-focus:block">{k.formula}</p>
            </div>
            <p className="display mt-2 text-2xl tabular-nums sm:text-3xl">{k.value == null ? '—' : k.money ? money(Math.round(k.value)) : `${k.value}${k.unit ?? ''}`}</p>
            {k.value == null && <p className="mt-1 text-xs text-muted">Not enough data yet</p>}
          </div>
        ))}
      </div>

      <section className="card mt-4">
        <div className="border-b border-line px-5 py-4">
          <h2 className="flex items-center gap-2 font-semibold"><ShieldAlert size={18} className="text-warn" /> Members at risk of leaving</h2>
          <p className="text-xs text-muted">Scored by fixed rules: no visit for 14+ days (40), visits halved (20), expiring without auto-renewal (20), payment overdue (20), missed training session (10). It is not a prediction model.</p>
        </div>
        {!a.atRisk.length ? <Empty title="Nobody is flagged right now" /> : (
          <ul className="divide-y divide-line">
            {a.atRisk.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold ${m.score >= 60 ? 'bg-bad/15 text-bad' : m.score >= 40 ? 'bg-warn/15 text-warn' : 'bg-white/8 text-muted'}`}>{m.score}</span>
                <div className="min-w-0 flex-1 basis-56"><p className="text-sm font-semibold">{m.name} <span className="text-xs font-normal text-muted">{m.code}{m.phone ? ` · ${m.phone}` : ''}</span></p><p className="text-xs text-muted">{m.reasons.join(' · ')}</p></div>
                <Button size="sm" variant="outline" onClick={() => navigate(`/members?open=${m.id}`)}>Open</Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <section className="card p-4 sm:p-5">
          <h2 className="font-semibold">Busiest hours</h2>
          <p className="mb-4 text-xs text-muted">Check-ins by hour, last 30 days{peak?.visits ? ` · peak around ${hourLabel(peak.hour)}m` : ''}</p>
          <div className="h-52"><ResponsiveContainer><BarChart data={a.hours.map((h) => ({ ...h, label: hourLabel(h.hour) }))} margin={{ top: 4, right: 0, left: -28, bottom: 0 }}>
            <CartesianGrid stroke={chart.grid} vertical={false} /><XAxis dataKey="label" tick={chart.axis} tickLine={false} axisLine={false} interval={1} /><YAxis tick={chart.axis} tickLine={false} axisLine={false} allowDecimals={false} />
            <Tooltip {...chart.tooltip} formatter={(v) => [v, 'Check-ins']} /><Bar dataKey="visits" fill={chart.accent} radius={[4, 4, 0, 0]} />
          </BarChart></ResponsiveContainer></div>
        </section>
        <section className="card p-4 sm:p-5">
          <h2 className="font-semibold">Busiest days</h2>
          <p className="mb-4 text-xs text-muted">Check-ins by weekday, last 30 days</p>
          <div className="h-52"><ResponsiveContainer><BarChart data={a.weekdays} margin={{ top: 4, right: 0, left: -28, bottom: 0 }}>
            <CartesianGrid stroke={chart.grid} vertical={false} /><XAxis dataKey="day" tick={chart.axis} tickLine={false} axisLine={false} /><YAxis tick={chart.axis} tickLine={false} axisLine={false} allowDecimals={false} />
            <Tooltip {...chart.tooltip} formatter={(v) => [v, 'Check-ins']} /><Bar dataKey="visits" fill={chart.info} radius={[4, 4, 0, 0]} maxBarSize={36} />
          </BarChart></ResponsiveContainer></div>
        </section>

        <Table title="Collections by plan" note="Paid on membership invoices issued in the last 90 days" head={['Plan', 'Collected']} rows={a.planRevenue.map((p) => [p.name, money(p.total)])} />
        <Table title="Trainers" note="Assigned members now · PT sessions completed in 30 days · PT packages sold in 90 days" head={['Trainer', 'Members', 'Sessions', 'PT sales', 'Rating']} rows={a.trainers.map((t) => [t.name, t.members, t.sessions, money(t.ptRevenue), t.rating ?? '—'])} />
        {a.branches.length > 1 && <Table title="Branches" note="Members on record · with a running membership · check-ins in 30 days" head={['Branch', 'Members', 'Active', 'Check-ins']} rows={a.branches.map((b) => [b.name, b.members, b.active, b.visits])} />}
      </div>
      <p className="mt-4 text-xs text-muted"><Badge>Note</Badge> Percentages show “—” until there is something to divide by — for example, renewal rate needs memberships that have already ended.</p>
    </>
  );
}

function Table({ title, note, head, rows }: { title: string; note: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <section className="card overflow-hidden">
      <div className="px-5 py-4"><h2 className="font-semibold">{title}</h2><p className="text-xs text-muted">{note}</p></div>
      {!rows.length ? <p className="border-t border-line px-5 py-6 text-center text-sm text-muted">Nothing to show yet.</p> : (
        <div className="overflow-x-auto"><table className="w-full"><thead><tr>{head.map((h, i) => <th key={h} className={`th ${i ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, n) => <tr key={n}>{r.map((c, i) => <td key={i} className={`td ${i ? 'text-right tabular-nums' : 'font-medium'}`}>{c}</td>)}</tr>)}</tbody></table></div>
      )}
    </section>
  );
}
