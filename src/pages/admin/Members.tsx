import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarCheck, ChevronRight, Download, KeyRound, Mail, Pencil, Phone, RefreshCw, Search, Trash2, Upload, UserPlus, Users, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useApi, useAuth, useMeta, useToast } from '../../lib/ctx';
import type { Attendance, Invoice, Member, StatusKey } from '../../lib/types';
import { STATUS_OPTIONS, addDays, downloadCsv, fmtDate, fmtTime, memberStatus, parseCsv, relativeDay, streak, today } from '../../lib/utils';
import { Avatar, Badge, Button, Confirm, Empty, ErrorNote, Field, Loading, Modal, PageHeader } from '../../components/ui';
import MemberForm from '../../components/MemberForm';
import RenewModal from '../../components/RenewModal';

type Sort = 'name' | 'expiry' | 'joined' | 'visit' | 'balance';

export default function Members() {
  const { plans } = useMeta();
  const { can, has } = useAuth();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<Member[]>('/members');
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<StatusKey | 'all'>('all');
  const [plan, setPlan] = useState('all');
  const [sort, setSort] = useState<Sort>('name');
  const [form, setForm] = useState<Member | 'new' | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [renewing, setRenewing] = useState<Member | null>(null);
  const [imported, setImported] = useState<{ created: number; skipped: { row: number; name: string; reason: string }[] } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const write = can('members.write');

  // Deep links from the dashboard and the search palette: ?new=1 and ?open=<id>
  useEffect(() => {
    if (params.get('new')) setForm('new');
    if (params.get('open')) setOpenId(Number(params.get('open')));
    if (params.size) setParams({}, { replace: true });
  }, [params, setParams]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = (data ?? []).filter((m) =>
      (!term || [m.name, m.email, m.phone, m.code].some((v) => v?.toLowerCase().includes(term)))
      && (status === 'all' || m.status === status)
      && (plan === 'all' || String(m.planId) === plan));
    const by: Record<Sort, (a: Member, b: Member) => number> = {
      name: (a, b) => a.name.localeCompare(b.name),
      expiry: (a, b) => (a.endDate ?? '9999').localeCompare(b.endDate ?? '9999'),
      joined: (a, b) => b.joinedAt.localeCompare(a.joinedAt),
      visit: (a, b) => (b.lastVisit ?? '').localeCompare(a.lastVisit ?? ''),
      balance: (a, b) => b.balance - a.balance,
    };
    return list.sort(by[sort]);
  }, [data, q, status, plan, sort]);

  const exportCsv = () => downloadCsv(`members-${today()}.csv`, rows.map((m) => ({
    'Member ID': m.code, Name: m.name, Phone: m.phone, Email: m.email, Gender: m.gender, 'Date of birth': m.dob, Goal: m.goal, Plan: m.planName, Trainer: m.trainerName,
    Status: memberStatus(m).label, 'Start date': m.startDate, 'Expiry date': m.endDate, Outstanding: m.balance, Joined: m.joinedAt, 'Last visit': m.lastVisit, 'Total visits': m.visits,
  })));

  const importCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0];
    e.target.value = '';
    if (!chosen) return;
    try {
      const pick = (r: Record<string, string>, ...keys: string[]) => keys.map((k) => r[k]).find(Boolean) ?? '';
      const parsed = parseCsv(await chosen.text()).map((r) => ({
        name: pick(r, 'name', 'full name', 'member name'), phone: pick(r, 'phone', 'mobile', 'mobile number'), email: pick(r, 'email', 'email address'),
        gender: pick(r, 'gender'), dob: pick(r, 'date of birth', 'dob'), address: pick(r, 'address'), goal: pick(r, 'goal'), joinedAt: pick(r, 'joined', 'joining date'),
      }));
      if (!parsed.length) throw new Error('No rows found. The first line must be a header row that includes “Name”.');
      setImported(await api.post('/members/import', { rows: parsed }));
      reload();
    } catch (err) {
      toast((err as Error).message, 'bad');
    }
  };

  if (error) return <ErrorNote message={error} onRetry={reload} />;

  return (
    <>
      <PageHeader title="Members" subtitle={data ? `${data.length} on record · ${rows.length} shown` : undefined}
        actions={<>
          {write && has('bulk_import') && <Button variant="outline" onClick={() => file.current?.click()}><Upload size={16} /> Import</Button>}
          {can('reports') && <Button variant="outline" onClick={exportCsv} disabled={!rows.length}><Download size={16} /> CSV</Button>}
          {write && <Button onClick={() => setForm('new')}><UserPlus size={16} /> Add member</Button>}
        </>}
      />
      <input ref={file} type="file" accept=".csv,text/csv" hidden onChange={importCsv} />

      <div className="mb-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <div className="relative col-span-2 sm:min-w-64 sm:flex-1">
          <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input className="input pl-10" placeholder="Search name, phone, email or member ID" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="input sm:w-44" value={status} onChange={(e) => setStatus(e.target.value as StatusKey | 'all')} aria-label="Status">
          <option value="all">All statuses</option>{STATUS_OPTIONS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
        <select className="input sm:w-40" value={plan} onChange={(e) => setPlan(e.target.value)} aria-label="Plan">
          <option value="all">All plans</option>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select className="input col-span-2 sm:w-48" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
          <option value="name">Sort: Name</option><option value="expiry">Sort: Expiring soonest</option><option value="joined">Sort: Newest</option><option value="visit">Sort: Last visit</option><option value="balance">Sort: Amount due</option>
        </select>
      </div>

      {loading ? <Loading /> : rows.length === 0 ? (
        <div className="card"><Empty icon={Users} title={data?.length ? 'No members match these filters' : 'No members yet'} text={data?.length ? 'Try a different search or clear the filters.' : 'Add your first member, or import a CSV file.'} action={!data?.length && write && <Button onClick={() => setForm('new')}>Add member</Button>} /></div>
      ) : (
        <>
          <div className="card hidden overflow-hidden md:block">
            <table className="w-full">
              <thead><tr><th className="th">Member</th><th className="th">Plan</th><th className="th">Status</th><th className="th">Expires</th><th className="th">Last visit</th><th className="th" /></tr></thead>
              <tbody>
                {rows.map((m) => {
                  const s = memberStatus(m);
                  return (
                    <tr key={m.id} onClick={() => setOpenId(m.id)} className="cursor-pointer hover:bg-white/[0.03]">
                      <td className="td"><div className="flex items-center gap-3"><Avatar name={m.name} src={m.avatar} size={36} /><div className="min-w-0"><p className="truncate font-medium">{m.name}</p><p className="truncate text-xs text-muted">{m.code} · {m.phone || m.email || '—'}</p></div></div></td>
                      <td className="td text-muted">{m.planName ?? '—'}</td>
                      <td className="td"><Badge tone={s.tone}>{s.label}</Badge></td>
                      <td className="td"><span className="tabular-nums">{fmtDate(m.endDate)}</span>{s.daysLeft != null && <span className="block text-xs text-muted">{s.detail}</span>}</td>
                      <td className="td text-muted">{relativeDay(m.lastVisit)}</td>
                      <td className="td w-8 text-muted"><ChevronRight size={16} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <ul className="space-y-2 md:hidden">
            {rows.map((m) => {
              const s = memberStatus(m);
              return (
                <li key={m.id}>
                  <button onClick={() => setOpenId(m.id)} className="card flex w-full items-center gap-3 p-3.5 text-left active:bg-white/5">
                    <Avatar name={m.name} src={m.avatar} size={44} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{m.name}</span>
                      <span className="block truncate text-xs text-muted">{m.code} · {m.planName ?? 'No plan'}{s.daysLeft != null ? ` · ${s.detail}` : ''}</span>
                    </span>
                    <Badge tone={s.tone}>{s.label}</Badge>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <MemberForm target={form} onClose={() => setForm(null)} onSaved={(m, created) => { reload(); if (created && can('billing.write')) setRenewing(m); else setOpenId(m.id); }} />
      <RenewModal member={renewing} onClose={() => { if (renewing) setOpenId(renewing.id); setRenewing(null); }} onDone={reload} />
      {openId != null && <MemberPanel id={openId} onClose={() => setOpenId(null)} onChanged={reload} onEdit={(m) => setForm(m)} listVersion={data} />}

      <Modal open={Boolean(imported)} onClose={() => setImported(null)} title="Import finished" footer={<Button onClick={() => setImported(null)}>Done</Button>}>
        <p className="text-sm"><span className="font-semibold text-ok">{imported?.created} member{imported?.created === 1 ? '' : 's'} added.</span> {imported?.skipped.length ? `${imported.skipped.length} row${imported.skipped.length === 1 ? ' was' : 's were'} skipped:` : 'Nothing was skipped.'}</p>
        {imported && imported.skipped.length > 0 && (
          <ul className="mt-3 max-h-60 space-y-1 overflow-y-auto text-sm text-muted">{imported.skipped.map((s) => <li key={s.row}>Row {s.row}{s.name ? ` (${s.name})` : ''}: {s.reason}</li>)}</ul>
        )}
      </Modal>
    </>
  );
}

/** Slide-over with everything about one member and the actions staff take most. */
function MemberPanel({ id, onClose, onChanged, onEdit, listVersion }: { id: number; onClose: () => void; onChanged: () => void; onEdit: (m: Member) => void; listVersion: unknown }) {
  const { money } = useMeta();
  const { can, has } = useAuth();
  const toast = useToast();
  const billing = can('billing.read');
  const member = useApi<Member>(`/members/${id}`, [listVersion]);
  const attendance = useApi<Attendance[]>(`/attendance?memberId=${id}&from=${addDays(today(), -89)}`);
  const invoices = useApi<Invoice[]>(billing ? `/invoices?memberId=${id}` : null, [listVersion]);
  const [renewing, setRenewing] = useState<Member | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [pw, setPw] = useState('');
  const modalOpen = Boolean(renewing) || confirming || pwOpen;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !modalOpen && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, modalOpen]);

  const m = member.data;
  const refresh = () => { member.reload(); attendance.reload(); invoices.reload(); onChanged(); };
  const dates = (attendance.data ?? []).map((a) => a.date);
  const inToday = dates.includes(today());
  const run = async (fn: () => Promise<unknown>, message: string) => { try { await fn(); toast(message); refresh(); } catch (e) { toast((e as Error).message, 'bad'); } };

  const checkIn = async () => {
    try { await api.post('/attendance', { memberId: id }); toast('Checked in'); refresh(); } catch (e) {
      const msg = (e as Error).message;
      if (can('attendance.override') && window.confirm(`${msg}\n\nCheck in anyway? This is recorded in the audit log.`)) run(() => api.post('/attendance', { memberId: id, override: true }), 'Checked in (override)');
      else toast(msg, 'bad');
    }
  };
  const remove = async () => { try { await api.del(`/members/${id}`); toast('Member deleted'); onChanged(); onClose(); } catch (e) { toast((e as Error).message, 'bad'); } };
  const savePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    await run(() => api.put(`/members/${id}/password`, { password: pw }), 'App password set');
    setPwOpen(false); setPw('');
  };

  const s = m ? memberStatus(m) : null;
  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div className="animate-fade absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <aside className="animate-sheet relative flex h-full w-full max-w-md flex-col border-l border-line bg-surface shadow-2xl">
        <div className="safe-top flex items-center justify-between border-b border-line px-5 py-3">
          <p className="eyebrow">Member {m ? `· ${m.code}` : ''}</p>
          <button onClick={onClose} className="-mr-2 rounded-lg p-2 text-muted hover:bg-white/5 hover:text-ink" aria-label="Close"><X size={18} /></button>
        </div>

        {member.error ? <div className="p-5"><ErrorNote message={member.error} /></div> : !m || !s ? <Loading /> : (
          <div className="flex-1 overflow-y-auto">
            <div className="flex items-center gap-4 px-5 py-5">
              <Avatar name={m.name} src={m.avatar} size={64} />
              <div className="min-w-0">
                <h2 className="display truncate text-xl">{m.name}</h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-2"><Badge tone={s.tone}>{s.label}</Badge>{m.goal && <Badge>{m.goal}</Badge>}</div>
              </div>
            </div>

            {(can('attendance') || can('billing.write')) && (
              <div className="grid grid-cols-2 gap-2 px-5">
                {can('attendance') && <Button onClick={checkIn} disabled={inToday}><CalendarCheck size={16} /> {inToday ? 'Checked in' : 'Check in'}</Button>}
                {can('billing.write') && <Button variant="outline" onClick={() => setRenewing(m)}><RefreshCw size={16} /> {m.planId ? 'Renew' : 'Start plan'}</Button>}
              </div>
            )}

            <div className="mx-5 mt-4 rounded-xl border border-line bg-bg p-4">
              <div className="flex items-center justify-between"><p className="text-sm font-semibold">{m.planName ?? 'No membership'}</p><p className={`text-xs font-medium ${s.tone === 'bad' ? 'text-bad' : s.tone === 'warn' ? 'text-warn' : 'text-muted'}`}>{s.detail}</p></div>
              {m.endDate && <p className="mt-1 text-xs text-muted">{fmtDate(m.startDate)} → {fmtDate(m.endDate)}</p>}
              {billing && m.balance > 0 && <p className="mt-2 border-t border-line pt-2 text-sm text-bad">{money(m.balance)} outstanding{m.nextDue ? ` · due ${fmtDate(m.nextDue)}` : ''}</p>}
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 px-5 text-center">
              {[[m.visits, 'Total visits'], [streak(dates), 'Day streak'], [dates.filter((d) => d >= addDays(today(), -29)).length, 'Last 30 days']].map(([value, label]) => (
                <div key={label as string} className="rounded-xl border border-line py-3"><p className="display text-xl tabular-nums">{value}</p><p className="text-[11px] text-muted">{label}</p></div>
              ))}
            </div>

            <dl className="mt-5 space-y-2.5 px-5 text-sm">
              {m.phone && <a href={`tel:${m.phone.replace(/\s/g, '')}`} className="flex items-center gap-3 hover:text-accent"><Phone size={15} className="text-muted" />{m.phone}</a>}
              {m.email && <a href={`mailto:${m.email}`} className="flex items-center gap-3 break-all hover:text-accent"><Mail size={15} className="shrink-0 text-muted" />{m.email}</a>}
              <Row label="Joined" value={fmtDate(m.joinedAt)} />
              {m.trainerName && <Row label="Trainer" value={m.trainerName} />}
              {m.branchName && <Row label="Branch" value={m.branchName} />}
              {m.dob && <Row label="Date of birth" value={fmtDate(m.dob)} />}
              {m.gender && <Row label="Gender" value={m.gender} />}
              {m.height && <Row label="Height" value={`${m.height} cm`} />}
              {m.goalWeight && <Row label="Goal weight" value={`${m.goalWeight} kg`} />}
              {m.address && <Row label="Address" value={m.address} />}
              {m.emergencyContact && <Row label="Emergency contact" value={m.emergencyContact} />}
              <Row label="App login" value={m.hasAccount ? 'Active' : m.email ? 'Not activated' : 'Needs an email'} />
            </dl>
            {m.healthNotes && <p className="mx-5 mt-4 rounded-xl border border-warn/25 bg-warn/5 p-3 text-sm"><span className="eyebrow mb-1 block text-warn">Health declaration</span>{m.healthNotes}</p>}
            {m.notes && <p className="mx-5 mt-3 rounded-xl border border-line bg-bg p-3 text-sm text-muted">{m.notes}</p>}

            <Section title="Recent visits">
              {!attendance.data?.length ? <p className="text-sm text-muted">No visits in the last 90 days.</p> : (
                <ul className="space-y-1.5 text-sm">{attendance.data.slice(0, 6).map((a) => <li key={a.id} className="flex justify-between"><span>{fmtDate(a.date)}</span><span className="tabular-nums text-muted">{fmtTime(a.checkIn)}{a.checkOut ? ` – ${fmtTime(a.checkOut)}` : ''}</span></li>)}</ul>
              )}
            </Section>

            {billing && (
              <Section title="Invoices">
                {!invoices.data?.length ? <p className="text-sm text-muted">No invoices yet.</p> : (
                  <ul className="space-y-1.5 text-sm">{invoices.data.slice(0, 6).map((i) => (
                    <li key={i.id}><Link to={`/invoice/${i.id}`} className="flex items-center justify-between gap-3 hover:text-accent">
                      <span className="min-w-0 truncate">{i.number} <span className="text-muted">· {fmtDate(i.issueDate)}</span></span>
                      <span className="flex items-center gap-2"><span className="font-semibold tabular-nums">{money(i.total)}</span><Badge tone={i.status === 'paid' ? 'ok' : i.status === 'void' ? 'muted' : 'warn'}>{i.status}</Badge></span>
                    </Link></li>
                  ))}</ul>
                )}
              </Section>
            )}

            {can('members.write') && (
              <>
                {m.planId && can('billing.write') && (
                  <Section title="Automatic renewal">
                    <label className="flex items-start gap-3 text-sm">
                      <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--color-accent)]" checked={m.autoRenew} onChange={(e) => run(() => api.put(`/members/${id}`, { autoRenew: e.target.checked }), e.target.checked ? 'Automatic renewal on' : 'Automatic renewal off')} />
                      <span>Create the next {m.planName} invoice automatically<span className="block text-xs text-muted">A few days before expiry the next term and its invoice are created at the plan's current price. The member is reminded and pays online or at the desk — no money is taken automatically.</span></span>
                    </label>
                  </Section>
                )}
                <Section title="Membership hold">
                  <div className="flex flex-wrap gap-2">
                    {m.hold
                      ? <Button size="sm" variant="outline" onClick={() => run(() => api.put(`/members/${id}`, { hold: null }), 'Membership reactivated')}>Remove {m.hold} status</Button>
                      : (['frozen', 'suspended', 'cancelled'] as const).map((h) => <Button key={h} size="sm" variant="outline" onClick={() => run(() => api.put(`/members/${id}`, { hold: h }), `Membership ${h}`)}>{{ frozen: 'Freeze', suspended: 'Suspend', cancelled: 'Cancel' }[h]}</Button>)}
                  </div>
                  <p className="mt-2 text-xs text-muted">Frozen, suspended and cancelled members can't check in. Changes are logged.</p>
                </Section>
                <div className="mt-6 grid grid-cols-3 gap-2 border-t border-line px-5 py-4">
                  <Button size="sm" variant="outline" onClick={() => onEdit(m)}><Pencil size={14} /> Edit</Button>
                  <Button size="sm" variant="outline" onClick={() => setPwOpen(true)}><KeyRound size={14} /> Login</Button>
                  {can('members.delete') && <Button size="sm" variant="danger" onClick={() => setConfirming(true)}><Trash2 size={14} /> Delete</Button>}
                </div>
              </>
            )}
            {has('coaching') && !can('members.write') && <p className="px-5 py-5 text-xs text-muted">Use Workouts, Daily logs and Weight to coach this member.</p>}
          </div>
        )}
      </aside>

      <RenewModal member={renewing} onClose={() => setRenewing(null)} onDone={refresh} />
      <Confirm open={confirming} onClose={() => setConfirming(false)} onConfirm={remove} title={`Delete ${m?.name ?? 'member'}?`}
        message="This permanently removes the member with their attendance, weight history, logs and app login. Invoices and payments are kept for your accounts. This cannot be undone." />
      <Modal open={pwOpen} onClose={() => setPwOpen(false)} title="Member app login"
        footer={<><Button variant="outline" onClick={() => setPwOpen(false)}>Cancel</Button><Button type="submit" form="pw-form" disabled={!m?.email}>Set password</Button></>}
      >
        {m?.email ? (
          <form id="pw-form" onSubmit={savePassword} className="space-y-4">
            <p className="text-sm text-muted">{m.name} signs in with <span className="text-ink">{m.email}</span>. {m.hasAccount ? 'Setting a new password replaces their current one.' : 'They can also activate the account themselves from the sign-in page.'}</p>
            <Field label="New password" hint="At least 8 characters"><input className="input" type="text" minLength={8} required value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="off" /></Field>
          </form>
        ) : <p className="text-sm text-muted">Add an email address to this member first — it becomes their login.</p>}
      </Modal>
    </div>
  );
}

const Row = ({ label, value }: { label: string; value: string }) => (
  <div className="flex justify-between gap-4"><dt className="text-muted">{label}</dt><dd className="text-right">{value}</dd></div>
);
const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="mt-5 border-t border-line px-5 pt-4"><h3 className="eyebrow mb-3">{title}</h3>{children}</section>
);
