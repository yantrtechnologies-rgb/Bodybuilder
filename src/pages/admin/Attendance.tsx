import { useMemo, useState } from 'react';
import { CalendarCheck, LogOut, QrCode, ScanLine, Search, Trash2, UserCheck } from 'lucide-react';
import { api } from '../../lib/api';
import { buzz, canScan, scanCode } from '../../lib/native';
import { useApi, useAuth, useToast } from '../../lib/ctx';
import type { Attendance, GymSettings, Member } from '../../lib/types';
import { addDays, fmtDate, fmtTime, memberStatus, today } from '../../lib/utils';
import { Avatar, Badge, Button, Empty, ErrorNote, Loading, Modal, PageHeader } from '../../components/ui';
import QR from '../../components/QR';

const METHOD: Record<string, string> = { qr: 'Card scan', self: 'Self check-in', override: 'Override', desk: 'Front desk' };

export default function AttendancePage() {
  const toast = useToast();
  const { can } = useAuth();
  const [date, setDate] = useState(today());
  const [q, setQ] = useState('');
  const [code, setCode] = useState('');
  const [poster, setPoster] = useState(false);
  const gym = useApi<GymSettings>('/gym');
  const members = useApi<Member[]>('/members');
  const rows = useApi<Attendance[]>(`/attendance?from=${date}&to=${date}`);
  const isToday = date === today();

  const present = useMemo(() => new Set((rows.data ?? []).map((a) => a.memberId)), [rows.data]);
  const waiting = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (members.data ?? [])
      .filter((m) => !present.has(m.id) && m.status !== 'cancelled' && (!term || [m.name, m.phone, m.email, m.code].some((v) => v?.toLowerCase().includes(term))))
      .sort((a, b) => Number(!memberStatus(a).current) - Number(!memberStatus(b).current) || a.name.localeCompare(b.name));
  }, [members.data, present, q]);

  const reload = () => { rows.reload(); members.reload(); };
  // Tries a normal check-in; if the access rules refuse it, staff who are allowed to can override (audited).
  const checkIn = async (body: Record<string, unknown>, name?: string) => {
    try {
      const row = await api.post<Attendance>('/attendance', { ...body, date });
      toast(`${row.memberName} checked in`);
      buzz('SUCCESS');
      reload();
    } catch (e) {
      const msg = (e as Error).message;
      buzz('ERROR');
      if (isToday && /cannot be checked in/.test(msg) && can('attendance.override') && window.confirm(`${msg}\n\nCheck in anyway? This is recorded in the audit log.`)) {
        try { await api.post('/attendance', { ...body, date, override: true }); toast(`${name ?? 'Member'} checked in (override)`); reload(); } catch (err) { toast((err as Error).message, 'bad'); }
      } else toast(msg, 'bad');
    }
  };
  const run = async (fn: () => Promise<unknown>, message?: string) => { try { await fn(); if (message) toast(message); reload(); } catch (e) { toast((e as Error).message, 'bad'); } };

  if (members.error) return <ErrorNote message={members.error} onRetry={members.reload} />;
  const checkinUrl = gym.data?.checkinToken ? `${location.origin}/checkin/${gym.data.checkinToken}` : '';

  return (
    <>
      <PageHeader title="Attendance" subtitle={isToday ? 'Today' : fmtDate(date)}
        actions={<>
          {checkinUrl && <Button variant="outline" size="sm" onClick={() => setPoster(true)}><QrCode size={15} /> Gym QR</Button>}
          <Button variant="outline" size="sm" onClick={() => setDate(addDays(date, -1))}>Previous day</Button>
          <input type="date" className="input w-auto" max={today()} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Date" />
          {!isToday && <Button size="sm" onClick={() => setDate(today())}>Today</Button>}
        </>}
      />

      {isToday && (
        <form className="card mb-4 flex flex-wrap items-center gap-3 p-4" onSubmit={(e) => { e.preventDefault(); if (code.trim()) { checkIn({ code: code.trim() }); setCode(''); } }}>
          <ScanLine size={20} className="text-accent" />
          <input className="input min-w-0 flex-1" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Scan a membership card, or type a member ID (e.g. IF-0001)" autoFocus aria-label="Scan or type member ID" />
          <Button type="submit" disabled={!code.trim()}>Check in</Button>
          {canScan() && <Button type="button" variant="outline" onClick={async () => { const read = await scanCode('Point the camera at the membership card', false); if (read) checkIn({ code: read }); }}><ScanLine size={16} /> Scan with camera</Button>}
          <p className="w-full text-xs text-muted">A USB or Bluetooth barcode/QR scanner types the code here and presses Enter for you.</p>
        </form>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card flex flex-col">
          <div className="border-b border-line p-4">
            <h2 className="mb-3 font-semibold">Check in a member</h2>
            <div className="relative">
              <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
              <input className="input pl-10" placeholder="Search name, phone or ID" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>
          {members.loading ? <Loading /> : waiting.length === 0 ? <Empty icon={UserCheck} title={q ? 'No match' : 'Everyone is checked in'} /> : (
            <ul className="max-h-[55vh] divide-y divide-line overflow-y-auto">
              {waiting.map((m) => {
                const s = memberStatus(m);
                return (
                  <li key={m.id} className="flex items-center gap-3 px-4 py-2.5">
                    <Avatar name={m.name} src={m.avatar} size={36} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{m.name}</p>
                      <p className={`truncate text-xs ${s.tone === 'bad' ? 'text-bad' : s.tone === 'warn' ? 'text-warn' : 'text-muted'}`}>{s.key === 'active' ? `${m.code} · ${m.planName}` : s.daysLeft != null && s.current ? `${s.label} · ${s.detail}` : s.label}</p>
                    </div>
                    <Button size="sm" variant={s.current ? 'primary' : 'outline'} onClick={() => checkIn({ memberId: m.id }, m.name)}>Check in</Button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="card flex flex-col">
          <div className="flex items-center justify-between border-b border-line p-4"><h2 className="font-semibold">Checked in</h2><Badge tone="accent">{rows.data?.length ?? 0}</Badge></div>
          {rows.loading ? <Loading /> : !rows.data?.length ? <Empty icon={CalendarCheck} title="No check-ins" text={isToday ? 'Members appear here as they arrive.' : 'Nobody was checked in on this day.'} /> : (
            <ul className="max-h-[55vh] divide-y divide-line overflow-y-auto">
              {rows.data.map((a) => (
                <li key={a.id} className="flex items-center gap-3 px-4 py-2.5">
                  <Avatar name={a.memberName} size={36} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{a.memberName}</p>
                    <p className="truncate text-xs tabular-nums text-muted">{a.checkIn ? `In ${fmtTime(a.checkIn)}` : 'Marked present'}{a.checkOut ? ` · Out ${fmtTime(a.checkOut)}` : ''} · {METHOD[a.method] ?? a.method}</p>
                  </div>
                  {isToday && !a.checkOut && <Button size="sm" variant="outline" onClick={() => run(() => api.put(`/attendance/${a.id}/checkout`))}><LogOut size={14} /> Out</Button>}
                  <button onClick={() => run(() => api.del(`/attendance/${a.id}`), 'Check-in removed')} className="rounded-lg p-2 text-muted hover:bg-white/5 hover:text-bad" aria-label="Remove check-in"><Trash2 size={15} /></button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <Modal open={poster} onClose={() => setPoster(false)} title="Gym check-in QR" footer={<><Button variant="outline" onClick={() => window.print()}>Print</Button><Button onClick={() => setPoster(false)}>Done</Button></>}>
        <div className="flex flex-col items-center text-center">
          <QR value={checkinUrl} size={220} />
          <p className="display mt-4 text-xl">{gym.data?.name}</p>
          <p className="mt-1 max-w-xs text-sm text-muted">Print this and place it at the entrance. Members scan it with their phone camera to check themselves in — the same access rules apply.</p>
        </div>
      </Modal>
    </>
  );
}
