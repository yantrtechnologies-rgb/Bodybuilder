import { useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Scale, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { useApi, useToast } from '../lib/ctx';
import type { Member, WeightEntry } from '../lib/types';
import { bmi, fmtDate, fmtDay, today } from '../lib/utils';
import { Button, Empty, Field, Loading, chart } from './ui';

/** Weight history for one member: trend chart, BMI, goal, and entry log. Used by staff and by the member. */
export default function WeightPanel({ member }: { member: Member }) {
  const toast = useToast();
  const { data, loading, reload } = useApi<WeightEntry[]>(`/weights?memberId=${member.id}`);
  const [weight, setWeight] = useState('');
  const [date, setDate] = useState(today());
  const [busy, setBusy] = useState(false);

  const entries = data ?? [];
  const series = useMemo(() => [...entries].reverse().map((e) => ({ date: e.date, label: fmtDay(e.date), weight: e.weight })), [entries]);
  const latest = entries[0];
  const first = entries[entries.length - 1];
  const change = latest && first && latest.id !== first.id ? Math.round((latest.weight - first.weight) * 10) / 10 : null;
  const index = bmi(latest?.weight, member.height);
  const toGoal = latest && member.goalWeight ? Math.round((member.goalWeight - latest.weight) * 10) / 10 : null;

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post('/weights', { memberId: member.id, weight: Number(weight), date });
      setWeight('');
      toast('Weight recorded');
      reload();
    } catch (err) {
      toast((err as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id: number) => {
    try { await api.del(`/weights/${id}`); reload(); } catch (err) { toast((err as Error).message, 'bad'); }
  };

  if (loading) return <Loading />;
  const values = series.map((s) => s.weight).concat(member.goalWeight ? [member.goalWeight] : []);
  const domain: [number, number] = values.length ? [Math.floor(Math.min(...values) - 1), Math.ceil(Math.max(...values) + 1)] : [0, 100];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ['Current', latest ? `${latest.weight} kg` : '—', latest ? fmtDate(latest.date) : 'No entries yet'],
          ['Change', change == null ? '—' : `${change > 0 ? '+' : ''}${change} kg`, first && change != null ? `since ${fmtDate(first.date)}` : 'Needs two entries'],
          ['Goal', member.goalWeight ? `${member.goalWeight} kg` : '—', toGoal == null ? 'No goal set' : toGoal === 0 ? 'Goal reached' : `${Math.abs(toGoal)} kg to ${toGoal < 0 ? 'lose' : 'gain'}`],
          ['BMI', index ? index.value : '—', index ? index.label : member.height ? 'Add a weight entry' : 'Add height to the profile'],
        ].map(([label, value, hint]) => (
          <div key={label as string} className="card p-4">
            <p className="text-xs font-medium text-muted">{label}</p>
            <p className="display mt-1.5 text-xl tabular-nums sm:text-2xl">{value}</p>
            <p className="mt-1 text-xs text-muted">{hint}</p>
          </div>
        ))}
      </div>

      <div className="card p-4 sm:p-5">
        <p className="mb-4 text-sm font-semibold">Weight trend</p>
        {series.length < 2 ? (
          <Empty icon={Scale} title="Not enough data yet" text="Record at least two weigh-ins to see a trend." />
        ) : (
          <div className="h-60">
            <ResponsiveContainer>
              <LineChart data={series} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                <CartesianGrid stroke={chart.grid} vertical={false} />
                <XAxis dataKey="label" tick={chart.axis} tickLine={false} axisLine={false} minTickGap={24} />
                <YAxis domain={domain} tick={chart.axis} tickLine={false} axisLine={false} />
                <Tooltip {...chart.tooltip} cursor={{ stroke: 'rgba(255,255,255,0.15)' }} formatter={(v) => [`${v} kg`, 'Weight']} />
                {member.goalWeight && <ReferenceLine y={member.goalWeight} stroke={chart.ok} strokeDasharray="5 5" label={{ value: 'Goal', fill: chart.ok, fontSize: 11, position: 'insideTopRight' }} />}
                <Line type="monotone" dataKey="weight" stroke={chart.accent} strokeWidth={2.5} isAnimationActive={false} dot={{ r: 3, fill: chart.accent, strokeWidth: 0 }} activeDot={{ r: 5 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      <div className="card p-4 sm:p-5">
        <p className="mb-4 text-sm font-semibold">Record a weigh-in</p>
        <form onSubmit={add} className="flex flex-wrap items-end gap-3">
          <Field label="Weight (kg)" className="min-w-28 flex-1"><input className="input" type="number" step="0.1" min="20" max="400" inputMode="decimal" required value={weight} onChange={(e) => setWeight(e.target.value)} /></Field>
          <Field label="Date" className="min-w-36 flex-1"><input className="input" type="date" max={today()} required value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Button type="submit" disabled={busy}>Save</Button>
        </form>

        {entries.length > 0 && (
          <ul className="mt-5 divide-y divide-line border-t border-line">
            {entries.slice(0, 12).map((e, i) => {
              const prev = entries[i + 1];
              const delta = prev ? Math.round((e.weight - prev.weight) * 10) / 10 : null;
              return (
                <li key={e.id} className="flex items-center gap-3 py-2.5 text-sm">
                  <span className="w-28 text-muted">{fmtDate(e.date)}</span>
                  <span className="font-semibold tabular-nums">{e.weight} kg</span>
                  {delta != null && delta !== 0 && <span className="text-xs tabular-nums text-muted">{delta > 0 ? '+' : ''}{delta}</span>}
                  <button onClick={() => remove(e.id)} className="ml-auto rounded-lg p-2 text-muted hover:bg-white/5 hover:text-bad" aria-label="Delete entry"><Trash2 size={15} /></button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
