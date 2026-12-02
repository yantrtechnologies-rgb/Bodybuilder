import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CalendarCheck, ChartColumn, CircleCheck, Flame, TriangleAlert, Trophy, Undo2, UserPlus, Users, Wallet, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useApi, useAuth, useMeta, useToast } from '../../lib/ctx';
import type { Attendance, Member, Payment, StatusKey } from '../../lib/types';
import { addDays, addMonths, diffDays, fmtDay, fmtMonth, fmtTime, fmtWeekday, memberStatus, monthStart, streak, today, type Tone } from '../../lib/utils';
import { Avatar, Badge, Button, Empty, ErrorNote, Loading, PageHeader, SERIES, Stat, chart } from '../../components/ui';
import RenewModal from '../../components/RenewModal';

interface Signal { id: string; tone: Tone; title: string; detail: string; member: Member; action: 'renew' | 'view' | 'bill' }
interface Finance { today: number; month: number; outstanding: number; openInvoices: number; overdue: number }

/** The Action Centre is five plain rules over the gym's own records — nothing is estimated. */
function buildSignals(members: Member[]): Signal[] {
  const t = today();
  const out: (Signal & { rank: number })[] = [];
  for (const m of members) {
    const s = memberStatus(m);
    if (s.key === 'expired') out.push({ id: `expired:${m.id}:${m.endDate}`, rank: 0 + Math.min(-s.daysLeft!, 365) / 1000, tone: 'bad', title: `${m.name}'s membership has expired`, detail: `${m.planName ?? 'Plan'} · ${s.detail.toLowerCase()}`, member: m, action: 'renew' });
    else if (s.key === 'expiring') out.push({ id: `expiring:${m.id}:${m.endDate}`, rank: 1 + s.daysLeft! / 10, tone: 'warn', title: `${m.name} is due for renewal`, detail: `${m.planName ?? 'Plan'} · ${s.detail.toLowerCase()}`, member: m, action: 'renew' });
    else if (s.key === 'overdue') out.push({ id: `overdue:${m.id}:${m.nextDue}`, rank: 0.5, tone: 'bad', title: `${m.name} has an overdue payment`, detail: `${m.balance.toLocaleString('en-IN')} outstanding · was due ${fmtDay(m.nextDue ?? today())}`, member: m, action: 'bill' });
    else if (s.key === 'prospect') out.push({ id: `noplan:${m.id}`, rank: 3, tone: 'info', title: `${m.name} has no membership yet`, detail: 'Joined but no plan has been started', member: m, action: 'renew' });
    if (s.current) {
      const since = m.lastVisit ?? m.startDate ?? m.joinedAt;
      const gap = diffDays(t, since);
      if (gap >= 10) out.push({ id: `inactive:${m.id}:${since}`, rank: 2 - Math.min(gap, 99) / 100, tone: 'accent', title: `${m.name} hasn't visited in ${gap} days`, detail: m.phone ? `Worth a call · ${m.phone}` : 'Worth a check-in call', member: m, action: 'view' });
    }
  }
  return out.sort((a, b) => a.rank - b.rank);
}

export default function Dashboard() {
  const { user, can } = useAuth();
  const { money } = useMeta();
  const finance = can('dashboard.finance');
  const toast = useToast();
  const navigate = useNavigate();
  const t = today();
  const members = useApi<Member[]>('/members');
  const attendance = useApi<Attendance[]>(`/attendance?from=${addDays(t, -89)}`);
  const payments = useApi<Payment[]>(finance ? `/payments?from=${addMonths(monthStart(t), -5)}` : null);
  const summary = useApi<Finance>(finance ? '/finance/summary' : null);
  const dismissed = useApi<string[]>('/signals/dismissed');
  const [renewing, setRenewing] = useState<Member | null>(null);
  const [showAll, setShowAll] = useState(false);

  const view = useMemo(() => {
    const ms = members.data ?? [];
    const att = attendance.data ?? [];
    const pay = payments.data ?? [];

    const counts = { prospect: 0, trial: 0, active: 0, expiring: 0, overdue: 0, expired: 0, frozen: 0, suspended: 0, cancelled: 0 } as Record<StatusKey, number>;
    ms.forEach((m) => counts[m.status]++);

    const perDay = new Map<string, number>();
    att.forEach((a) => perDay.set(a.date, (perDay.get(a.date) ?? 0) + 1));
    const days = Array.from({ length: 14 }, (_, i) => addDays(t, i - 13)).map((d) => ({ date: d, label: `${fmtWeekday(d)} ${fmtDay(d).split(' ')[0]}`, visits: perDay.get(d) ?? 0 }));
    const sum = (from: number, to: number) => { let n = 0; for (let i = from; i <= to; i++) n += perDay.get(addDays(t, -i)) ?? 0; return n; };
    const thisWeek = sum(0, 6);
    const lastWeek = sum(7, 13);

    const months = Array.from({ length: 6 }, (_, i) => addMonths(monthStart(t), i - 5));
    const revenue = months.map((m) => ({ label: fmtMonth(m), amount: pay.filter((p) => p.date.slice(0, 7) === m.slice(0, 7)).reduce((s, p) => s + (p.kind === 'refund' ? -p.amount : p.amount), 0) }));
    const growth = months.map((m) => ({ label: fmtMonth(m), members: ms.filter((x) => x.joinedAt.slice(0, 7) <= m.slice(0, 7)).length }));

    const mix = new Map<string, number>();
    ms.forEach((m) => { if (m.planName && memberStatus(m).current) mix.set(m.planName, (mix.get(m.planName) ?? 0) + 1); });

    const byMember = new Map<number, string[]>();
    att.forEach((a) => byMember.set(a.memberId, [...(byMember.get(a.memberId) ?? []), a.date]));
    const from30 = addDays(t, -29);
    const board = ms
      .map((m) => { const dates = byMember.get(m.id) ?? []; return { member: m, streak: streak(dates), month: dates.filter((d) => d >= from30).length }; })
      .filter((r) => r.month > 0)
      .sort((a, b) => b.streak - a.streak || b.month - a.month)
      .slice(0, 5);

    return {
      counts, days, thisWeek, lastWeek, revenue, growth, board,
      mix: [...mix].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
      todayRows: att.filter((a) => a.date === t),
      newThisMonth: ms.filter((m) => m.joinedAt >= monthStart(t)).length,
      signals: buildSignals(ms),
    };
  }, [members.data, attendance.data, payments.data, t]);

  if (members.error) return <ErrorNote message={members.error} onRetry={members.reload} />;
  if (members.loading || attendance.loading || payments.loading || summary.loading) return <Loading />;

  const hidden = new Set(dismissed.data ?? []);
  const open = view.signals.filter((s) => !hidden.has(s.id));
  const hiddenCount = view.signals.length - open.length;
  const shown = showAll ? open : open.slice(0, 5);
  const hour = new Date().getHours();

  const dismiss = async (id: string) => { try { await api.post('/signals/dismissed', { signalId: id }); dismissed.reload(); } catch (e) { toast((e as Error).message, 'bad'); } };
  const restore = async () => { try { await api.del('/signals/dismissed'); dismissed.reload(); } catch (e) { toast((e as Error).message, 'bad'); } };

  return (
    <>
      <PageHeader
        title={`Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, ${user!.name.split(' ')[0]}`}
        subtitle={new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
        actions={<>
          <Button variant="outline" onClick={() => navigate('/attendance')}><CalendarCheck size={16} /> Check in</Button>
          {can('members.write') && <Button onClick={() => navigate('/members?new=1')}><UserPlus size={16} /> Add member</Button>}
        </>}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Active members" icon={Users} tone="ok" value={view.counts.active + view.counts.expiring + view.counts.overdue + view.counts.trial} hint={view.newThisMonth ? `${view.newThisMonth} joined this month` : `${(members.data ?? []).length} on record`} />
        <Stat label="Check-ins today" icon={CalendarCheck} tone="accent" value={view.todayRows.length}
          hint={view.lastWeek > 0 ? `This week ${view.thisWeek} vs ${view.lastWeek} last week` : `${view.thisWeek} in the last 7 days`} />
        <Stat label="Renewals due" icon={TriangleAlert} tone="warn" value={view.counts.expiring} hint={`${view.counts.expired} already expired`} />
        {finance && summary.data
          ? <Stat label="Collected this month" icon={Wallet} tone="info" value={money(summary.data.month)} hint={`${money(summary.data.today)} today · ${money(summary.data.outstanding)} outstanding`} />
          : <Stat label="Frozen or on hold" icon={Users} tone="info" value={view.counts.frozen + view.counts.suspended} hint={`${view.counts.prospect} without a plan`} />}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-5">
        {/* Action centre */}
        <section className="card lg:col-span-3">
          <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <h2 className="font-semibold">Action centre</h2>
              <p className="text-xs text-muted">{open.length ? `${open.length} thing${open.length > 1 ? 's' : ''} need attention` : 'Nothing needs attention'}</p>
            </div>
            {hiddenCount > 0 && <Button size="sm" variant="ghost" onClick={restore}><Undo2 size={14} /> Restore {hiddenCount} dismissed</Button>}
          </div>
          {open.length === 0 ? (
            <Empty icon={CircleCheck} title="All clear" text="No expired memberships, upcoming renewals or absent members right now." />
          ) : (
            <ul className="divide-y divide-line">
              {shown.map((s) => (
                <li key={s.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${{ bad: 'bg-bad', warn: 'bg-warn', info: 'bg-info', accent: 'bg-accent', ok: 'bg-ok', muted: 'bg-muted' }[s.tone]}`} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{s.title}</p>
                    <p className="truncate text-xs text-muted">{s.detail}</p>
                  </div>
                  {s.action === 'renew'
                    ? can('billing.write') && <Button size="sm" variant="outline" onClick={() => setRenewing(s.member)}>{s.member.planId ? 'Renew' : 'Start plan'}</Button>
                    : s.action === 'bill' ? <Button size="sm" variant="outline" onClick={() => navigate('/billing?tab=invoices')}>Collect</Button>
                    : <Button size="sm" variant="outline" onClick={() => navigate(`/members?open=${s.member.id}`)}>View</Button>}
                  <button onClick={() => dismiss(s.id)} className="rounded-lg p-2 text-muted hover:bg-white/5 hover:text-ink" aria-label="Dismiss" title="Dismiss"><X size={15} /></button>
                </li>
              ))}
            </ul>
          )}
          {open.length > 5 && <button onClick={() => setShowAll((v) => !v)} className="w-full border-t border-line py-3 text-sm font-medium text-accent">{showAll ? 'Show fewer' : `Show all ${open.length}`}</button>}
        </section>

        {/* Today's roster */}
        <section className="card lg:col-span-2">
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <div><h2 className="font-semibold">In the gym today</h2><p className="text-xs text-muted">{view.todayRows.length} check-in{view.todayRows.length === 1 ? '' : 's'}</p></div>
            <Link to="/attendance" className="text-sm font-medium text-accent">Open</Link>
          </div>
          {view.todayRows.length === 0 ? (
            <Empty icon={CalendarCheck} title="No check-ins yet" text="Check-ins recorded today will appear here." />
          ) : (
            <ul className="max-h-80 divide-y divide-line overflow-y-auto">
              {view.todayRows.map((a) => (
                <li key={a.id} className="flex items-center gap-3 px-5 py-2.5">
                  <Avatar name={a.memberName} size={32} />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{a.memberName}</span>
                  <span className="text-xs tabular-nums text-muted">{fmtTime(a.checkIn)}</span>
                  {a.checkOut ? <Badge>Left</Badge> : <Badge tone="ok">In</Badge>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <ChartCard title="Attendance" subtitle="Check-ins per day, last 14 days">
          <ResponsiveContainer>
            <BarChart data={view.days} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
              <CartesianGrid stroke={chart.grid} vertical={false} />
              <XAxis dataKey="label" tick={chart.axis} tickLine={false} axisLine={false} interval={1} />
              <YAxis tick={chart.axis} tickLine={false} axisLine={false} allowDecimals={false} />
              <Tooltip {...chart.tooltip} formatter={(v) => [v, 'Check-ins']} />
              <Bar dataKey="visits" fill={chart.accent} radius={[5, 5, 0, 0]} maxBarSize={28} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        {finance && <ChartCard title="Collections" subtitle="Payments minus refunds, per month">
          <ResponsiveContainer>
            <BarChart data={view.revenue} margin={{ top: 8, right: 4, left: -8, bottom: 0 }}>
              <CartesianGrid stroke={chart.grid} vertical={false} />
              <XAxis dataKey="label" tick={chart.axis} tickLine={false} axisLine={false} />
              <YAxis tick={chart.axis} tickLine={false} axisLine={false} tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
              <Tooltip {...chart.tooltip} formatter={(v) => [money(Number(v)), 'Revenue']} />
              <Bar dataKey="amount" fill={chart.info} radius={[5, 5, 0, 0]} maxBarSize={40} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>}

        <ChartCard title="Member growth" subtitle="Total members on record at each month end">
          <ResponsiveContainer>
            <AreaChart data={view.growth} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
              <defs><linearGradient id="growth" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={chart.ok} stopOpacity={0.35} /><stop offset="100%" stopColor={chart.ok} stopOpacity={0} /></linearGradient></defs>
              <CartesianGrid stroke={chart.grid} vertical={false} />
              <XAxis dataKey="label" tick={chart.axis} tickLine={false} axisLine={false} />
              <YAxis tick={chart.axis} tickLine={false} axisLine={false} allowDecimals={false} />
              <Tooltip {...chart.tooltip} cursor={{ stroke: 'rgba(255,255,255,0.15)' }} formatter={(v) => [v, 'Members']} />
              <Area type="monotone" dataKey="members" stroke={chart.ok} strokeWidth={2.5} fill="url(#growth)" />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Plan mix" subtitle="Members with a current membership, by plan">
          {view.mix.length === 0 ? <Empty icon={ChartColumn} title="No current memberships" /> : (
            <div className="flex h-full items-center gap-4">
              <div className="h-full min-w-0 flex-1">
                <ResponsiveContainer>
                  <PieChart>
                    <Pie data={view.mix} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="88%" paddingAngle={3} stroke="none">
                      {view.mix.map((_, i) => <Cell key={i} fill={SERIES[i % SERIES.length]} />)}
                    </Pie>
                    <Tooltip {...chart.tooltip} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="w-36 shrink-0 space-y-2.5 text-sm">
                {view.mix.map((p, i) => (
                  <li key={p.name} className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ background: SERIES[i % SERIES.length] }} />
                    <span className="min-w-0 flex-1 truncate text-muted">{p.name}</span>
                    <span className="font-semibold tabular-nums">{p.value}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </ChartCard>
      </div>

      <section className="card mt-4">
        <div className="border-b border-line px-5 py-4"><h2 className="font-semibold">Most consistent members</h2><p className="text-xs text-muted">Current streak of consecutive days, and visits in the last 30 days</p></div>
        {view.board.length === 0 ? <Empty icon={Trophy} title="No visits recorded in the last 30 days" /> : (
          <ul className="grid divide-y divide-line sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-5">
            {view.board.map((r, i) => (
              <li key={r.member.id} className="flex items-center gap-3 px-5 py-4 lg:flex-col lg:text-center">
                <div className="relative"><Avatar name={r.member.name} src={r.member.avatar} size={44} />{i === 0 && <span className="absolute -right-1 -top-1 rounded-full bg-warn p-1 text-[#14110a]"><Trophy size={10} /></span>}</div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{r.member.name}</p>
                  <p className="mt-0.5 flex items-center gap-1 text-xs text-muted lg:justify-center"><Flame size={12} className="text-accent" />{r.streak}-day streak · {r.month} visits</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <RenewModal member={renewing} onClose={() => setRenewing(null)} onDone={() => { members.reload(); payments.reload(); summary.reload(); }} />
    </>
  );
}

function ChartCard({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <section className="card p-4 sm:p-5">
      <h2 className="font-semibold">{title}</h2>
      <p className="mb-4 text-xs text-muted">{subtitle}</p>
      <div className="h-56">{children}</div>
    </section>
  );
}
