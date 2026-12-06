import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, ChevronRight, CircleCheck, Flame, LogOut, QrCode, ScanLine, Wallet } from 'lucide-react';
import { api } from '../../lib/api';
import { appPath, canScan, scanCode, shareLink } from '../../lib/native';
import { useApi, useAuth, useMeta, useToast } from '../../lib/ctx';
import type { Attendance, Member, Notice, WeightEntry, Workout } from '../../lib/types';
import { addDays, diffDays, fmtDate, fmtDateTime, fmtTime, fmtWeekday, memberStatus, monthStart, streak, today } from '../../lib/utils';
import { Badge, Button, ErrorNote, Loading, Modal } from '../../components/ui';
import WorkoutCard from '../../components/WorkoutCard';
import QR from '../../components/QR';

export default function MemberHome() {
  const { user, has, gym } = useAuth();
  const { gymName, money } = useMeta();
  const toast = useToast();
  const navigate = useNavigate();
  // The app only: scan the gym's entrance QR with the phone's camera, without leaving the app.
  const scanEntrance = async () => {
    const read = await scanCode('Point the camera at the QR code at the gym entrance');
    if (!read) return;
    const path = appPath(read);
    if (path?.startsWith('/checkin/')) navigate(path); else toast('That is not a gym check-in code.', 'bad');
  };
  const t = today();
  const coaching = has('coaching');
  const me = useApi<Member>(`/members/${user!.memberId}`);
  const attendance = useApi<Attendance[]>(`/attendance?from=${addDays(t, -89)}`);
  const notices = useApi<Notice[]>('/notifications');
  const weights = useApi<WeightEntry[]>(coaching ? '/weights' : null);
  const workouts = useApi<Workout[]>(coaching ? '/workouts' : null);
  const points = useApi<{ balance: number }>('/points');
  const [card, setCard] = useState(false);
  const [inbox, setInbox] = useState(false);

  const unread = (notices.data ?? []).filter((n) => !n.readAt).length;
  useEffect(() => { if (inbox && unread) api.put('/notifications/read').then(() => notices.reload()).catch(() => {}); }, [inbox]); // eslint-disable-line react-hooks/exhaustive-deps

  if (me.error) return <ErrorNote message={me.error} onRetry={me.reload} />;
  if (!me.data || attendance.loading) return <Loading />;

  const m = me.data;
  const s = memberStatus(m);
  const rows = attendance.data ?? [];
  const dates = rows.map((a) => a.date);
  const todayRow = rows.find((a) => a.date === t);
  const total = m.startDate && m.endDate ? Math.max(1, diffDays(m.endDate, m.startDate) + 1) : 0;
  const used = total && s.daysLeft != null ? Math.min(100, Math.max(0, ((total - Math.max(0, s.daysLeft)) / total) * 100)) : 0;
  const week = Array.from({ length: 7 }, (_, i) => addDays(t, i - 6));
  const weekday = new Date().toLocaleDateString('en-GB', { weekday: 'short' });
  const todays = (workouts.data ?? []).filter((w) => (w.days ?? '').split(',').includes(weekday));
  const latest = weights.data?.[0];
  const hour = new Date().getHours();
  const announcement = (notices.data ?? []).find((n) => n.kind === 'announcement' && diffDays(t, n.createdAt.slice(0, 10)) <= 7);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-end justify-between gap-3">
        <div><p className="text-sm text-muted">Good {hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}</p><h1 className="display text-3xl">{m.name.split(' ')[0]}</h1></div>
        <button onClick={() => setInbox(true)} className="relative rounded-xl border border-line p-2.5 text-muted hover:text-ink" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
          <Bell size={20} />{unread > 0 && <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-[var(--color-on-accent)]">{unread}</span>}
        </button>
      </div>

      {announcement && <div className="card border-accent/30 p-4"><p className="eyebrow text-accent">Announcement</p><p className="mt-1 font-semibold">{announcement.title}</p><p className="mt-0.5 text-sm text-muted">{announcement.body}</p></div>}

      {/* Membership card */}
      <section className="relative overflow-hidden rounded-3xl border border-accent/25 bg-gradient-to-br from-accent/20 via-surface to-surface p-5 sm:p-6">
        <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-accent/20 blur-3xl" />
        <div className="relative flex items-start justify-between gap-3">
          <div><p className="eyebrow">{gymName} · {m.code}</p><p className="display mt-1 text-2xl">{m.planName ?? 'No plan yet'}</p></div>
          <Badge tone={s.tone}>{s.label}</Badge>
        </div>
        {m.endDate ? (
          <div className="relative mt-6">
            <div className="flex items-end justify-between">
              <p><span className="display text-4xl tabular-nums">{Math.max(0, s.daysLeft ?? 0)}</span><span className="ml-2 text-sm text-muted">days left</span></p>
              <p className="text-right text-xs text-muted">Valid until<br /><span className="text-sm font-medium text-ink">{fmtDate(m.endDate)}</span></p>
            </div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10"><div className={`h-full rounded-full ${s.tone === 'bad' ? 'bg-bad' : s.tone === 'warn' ? 'bg-warn' : 'bg-accent'}`} style={{ width: `${s.key === 'expired' ? 100 : used}%` }} /></div>
            {s.key === 'expiring' && <p className="mt-3 text-sm text-warn">Your membership ends soon — renew to keep your streak going.</p>}
            {s.key === 'expired' && <p className="mt-3 text-sm text-bad">Your membership has expired. Renew at the front desk to check in again.</p>}
            {['frozen', 'suspended', 'cancelled'].includes(s.key) && <p className="mt-3 text-sm text-muted">Your membership is {s.key}. Please speak to the front desk.</p>}
          </div>
        ) : <p className="relative mt-4 text-sm text-muted">Ask the front desk to start your membership.</p>}
        <Button variant="outline" className="relative mt-5 w-full bg-bg/40" onClick={() => setCard(true)}><QrCode size={17} /> Show my membership card</Button>
      </section>

      {/* Amount due */}
      {m.balance > 0 && (
        <Link to="/me/payments" className="card flex items-center gap-4 border-bad/30 p-4 sm:p-5">
          <span className="rounded-2xl bg-bad/12 p-3 text-bad"><Wallet size={22} /></span>
          <div className="min-w-0 flex-1"><p className="font-semibold">{money(m.balance)} due</p><p className="text-xs text-muted">{m.nextDue ? (m.nextDue < t ? `Was due on ${fmtDate(m.nextDue)}` : `Due by ${fmtDate(m.nextDue)}`) : 'Tap to see your invoice'}</p></div>
          <span className="btn btn-primary btn-sm">Pay</span>
        </Link>
      )}

      {/* Today's check-in */}
      <section className="card flex items-center gap-4 p-4 sm:p-5">
        <span className={`rounded-2xl p-3 ${todayRow ? 'bg-ok/12 text-ok' : 'bg-accent/15 text-accent'}`}>{todayRow ? <CircleCheck size={24} /> : <QrCode size={24} />}</span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{todayRow ? `Checked in at ${fmtTime(todayRow.checkIn)}` : 'Not checked in today'}</p>
          <p className="text-xs text-muted">{todayRow ? (todayRow.checkOut ? `Checked out at ${fmtTime(todayRow.checkOut)}` : 'Have a great session.') : 'Scan the QR code at the entrance with your phone camera, or show your membership card at the desk.'}</p>
        </div>
        {!todayRow && canScan() && <Button onClick={scanEntrance}><ScanLine size={16} /> Scan</Button>}
        {todayRow && !todayRow.checkOut && <Button variant="outline" onClick={async () => { try { await api.put(`/attendance/${todayRow.id}/checkout`); toast('Checked out. See you next time!'); attendance.reload(); } catch (e) { toast((e as Error).message, 'bad'); } }}><LogOut size={16} /> Out</Button>}
      </section>

      <div className="grid grid-cols-3 gap-3">
        {([[streak(dates), 'Day streak', true], [dates.filter((d) => d >= monthStart(t)).length, 'This month', false], [m.visits, 'All time', false]] as const).map(([value, label, flame]) => (
          <div key={label} className="card p-4 text-center">
            <p className="display flex items-center justify-center gap-1.5 text-2xl tabular-nums">{flame && <Flame size={18} className="text-accent" />}{value}</p>
            <p className="mt-0.5 text-xs text-muted">{label}</p>
          </div>
        ))}
      </div>

      <section className="card flex flex-wrap items-center gap-x-4 gap-y-2 p-4 sm:p-5">
        <div className="min-w-0 flex-1 basis-48"><p className="font-semibold">Refer a friend{points.data?.balance ? <span className="ml-2 rounded-full bg-accent/15 px-2 py-0.5 text-xs text-accent">{points.data.balance} points</span> : null}</p><p className="text-xs text-muted">Share your link. When your friend joins, you earn loyalty points you can redeem at the gym.</p></div>
        <Button size="sm" variant="outline" onClick={async () => { const url = `${location.origin}/g/${gym?.slug}?ref=${m.code}`; if (!(await shareLink(gymName, url))) { navigator.clipboard?.writeText(url); toast('Your referral link is copied'); } }}>Share link</Button>
      </section>

      <section className="card p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">This week</h2><Link to="/me/activity" className="flex items-center text-sm font-medium text-accent">History <ChevronRight size={15} /></Link></div>
        <div className="flex gap-2">
          {week.map((d) => {
            const on = dates.includes(d);
            return (
              <div key={d} className="flex flex-1 flex-col items-center gap-1.5">
                <span className={`flex aspect-square w-full max-w-11 items-center justify-center rounded-xl text-xs font-semibold ${on ? 'bg-accent text-[var(--color-on-accent)]' : d === t ? 'border border-dashed border-accent/50 text-muted' : 'bg-white/5 text-muted/60'}`}>{Number(d.slice(8))}</span>
                <span className="text-[10px] text-muted">{fmtWeekday(d)}</span>
              </div>
            );
          })}
        </div>
      </section>

      {coaching && (
        <Link to="/me/weight" className="card flex items-center gap-4 p-4 sm:p-5">
          <div className="flex-1">
            <p className="text-xs font-medium text-muted">Current weight</p>
            <p className="display mt-1 text-2xl tabular-nums">{latest ? `${latest.weight} kg` : '—'}</p>
            <p className="mt-0.5 text-xs text-muted">{latest ? (m.goalWeight ? `Goal ${m.goalWeight} kg · ${Math.abs(Math.round((m.goalWeight - latest.weight) * 10) / 10)} kg to go` : `Recorded ${fmtDate(latest.date)}`) : 'Record your first weigh-in'}</p>
          </div>
          <ChevronRight size={18} className="text-muted" />
        </Link>
      )}

      {todays.length > 0 && (
        <section>
          <h2 className="mb-3 font-semibold">Today's workout</h2>
          <div className="space-y-3">{todays.map((w) => <WorkoutCard key={w.id} workout={w} highlight />)}</div>
        </section>
      )}

      <Modal open={card} onClose={() => setCard(false)} title="Membership card">
        <div className="flex flex-col items-center pb-2 text-center">
          <QR value={m.qrToken} size={210} />
          <p className="display mt-4 text-xl">{m.name}</p>
          <p className="mt-1 font-mono text-sm tracking-widest text-muted">{m.code}</p>
          <div className="mt-3"><Badge tone={s.tone}>{s.label}{m.endDate ? ` · until ${fmtDate(m.endDate)}` : ''}</Badge></div>
          <p className="mt-4 max-w-xs text-xs text-muted">Show this at the front desk to check in. Turn your screen brightness up if the scanner struggles.</p>
        </div>
      </Modal>

      <Modal open={inbox} onClose={() => setInbox(false)} title="Notifications">
        {!notices.data?.length ? <p className="py-6 text-center text-sm text-muted">Nothing yet. Payment reminders and gym announcements show up here.</p> : (
          <ul className="-my-2 divide-y divide-line">
            {notices.data.map((n) => <li key={n.id} className="py-3"><p className="text-sm font-semibold">{n.title}</p><p className="mt-0.5 text-sm text-muted">{n.body}</p><p className="mt-1 text-xs text-muted/70">{fmtDateTime(n.createdAt)}</p></li>)}
          </ul>
        )}
      </Modal>
    </div>
  );
}
