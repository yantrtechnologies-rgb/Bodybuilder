import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarClock, Filter, LayoutGrid, List, Phone, Plus, UserCheck } from 'lucide-react';
import { api } from '../../lib/api';
import { useApi, useAuth, useToast } from '../../lib/ctx';
import type { Lead, Staff } from '../../lib/types';
import { cx, fmtDate, fmtDateTime, today } from '../../lib/utils';
import { Badge, Button, Empty, ErrorNote, Field, Loading, Modal, PageHeader, Segmented } from '../../components/ui';

const STAGES: { key: string; label: string; dot: string }[] = [
  { key: 'new', label: 'New enquiry', dot: 'bg-info' }, { key: 'attempted', label: 'Contact attempted', dot: 'bg-muted' }, { key: 'contacted', label: 'Contacted', dot: 'bg-accent' },
  { key: 'visit', label: 'Visit scheduled', dot: 'bg-accent' }, { key: 'trial_booked', label: 'Trial booked', dot: 'bg-warn' }, { key: 'trial_done', label: 'Trial completed', dot: 'bg-warn' },
  { key: 'proposal', label: 'Proposal', dot: 'bg-ok' }, { key: 'negotiation', label: 'Negotiation', dot: 'bg-ok' }, { key: 'converted', label: 'Converted', dot: 'bg-ok' }, { key: 'lost', label: 'Lost', dot: 'bg-bad' },
];
const SOURCES = ['Walk-in', 'Website', 'Instagram', 'Facebook', 'Referral', 'Corporate', 'Phone call', 'Other'];
const stageLabel = (key: string) => STAGES.find((s) => s.key === key)?.label ?? key;
const blank = { name: '', phone: '', email: '', source: 'Walk-in', interest: '', followUp: '', assignedTo: '', note: '', referredBy: '' };

export default function Leads() {
  const toast = useToast();
  const { can } = useAuth();
  const navigate = useNavigate();
  const { data, error, loading, reload } = useApi<Lead[]>('/leads');
  const staff = useApi<Staff[]>('/staff');
  const [view, setView] = useState<'board' | 'list'>('board');
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState(blank);
  const [openId, setOpenId] = useState<number | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const byStage = useMemo(() => {
    const map = new Map<string, Lead[]>(STAGES.map((s) => [s.key, []]));
    (data ?? []).forEach((l) => map.get(l.stage)?.push(l));
    return map;
  }, [data]);
  const open = (data ?? []).filter((l) => !['converted', 'lost'].includes(l.stage));
  const dueToday = open.filter((l) => l.followUp && l.followUp <= today()).length;
  const decided = (data ?? []).filter((l) => ['converted', 'lost'].includes(l.stage));
  const rate = decided.length ? Math.round((decided.filter((l) => l.stage === 'converted').length / decided.length) * 100) : null;

  const move = async (lead: Lead, stage: string) => {
    if (lead.stage === stage) return;
    if (stage === 'converted') return setOpenId(lead.id);
    let lostReason: string | undefined;
    if (stage === 'lost') { lostReason = window.prompt('Why was this lead lost? (optional)') ?? undefined; }
    try { await api.put(`/leads/${lead.id}`, { stage, lostReason }); reload(); } catch (e) { toast((e as Error).message, 'bad'); }
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await api.post('/leads', f); toast('Lead added'); setAdding(false); setF(blank); reload(); } catch (err) { toast((err as Error).message, 'bad'); }
  };
  const set = (key: keyof typeof blank) => (e: { target: { value: string } }) => setF((prev) => ({ ...prev, [key]: e.target.value }));

  if (error) return <ErrorNote message={error} onRetry={reload} />;

  const card = (lead: Lead) => {
    const late = lead.followUp && lead.followUp <= today() && !['converted', 'lost'].includes(lead.stage);
    return (
      <button
        key={lead.id} draggable onDragStart={() => setDragging(lead.id)} onDragEnd={() => { setDragging(null); setOver(null); }} onClick={() => setOpenId(lead.id)}
        className={cx('w-full rounded-xl border border-line bg-bg p-3 text-left transition-colors hover:border-white/20', dragging === lead.id && 'opacity-40')}
      >
        <p className="truncate text-sm font-semibold">{lead.name}</p>
        {lead.interest && <p className="mt-0.5 line-clamp-2 text-xs text-muted">{lead.interest}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
          {lead.source && <span>{lead.source}</span>}
          {lead.followUp && <span className={cx('flex items-center gap-1', late && 'font-semibold text-warn')}><CalendarClock size={11} />{lead.followUp === today() ? 'Today' : fmtDate(lead.followUp).replace(/ \d{4}$/, '')}</span>}
          {lead.assignedName && <span className="truncate">· {lead.assignedName}</span>}
        </div>
      </button>
    );
  };

  return (
    <>
      <PageHeader title="Leads" subtitle={`${open.length} open${dueToday ? ` · ${dueToday} follow-up${dueToday > 1 ? 's' : ''} due` : ''}${rate != null ? ` · ${rate}% of closed leads converted` : ''}`}
        actions={<>
          <Segmented value={view} onChange={setView} options={[{ value: 'board', label: 'Board' }, { value: 'list', label: 'List' }]} />
          <Button onClick={() => setAdding(true)}><Plus size={16} /> Add lead</Button>
        </>} />

      {loading ? <Loading /> : !data?.length ? (
        <div className="card"><Empty icon={Filter} title="No leads yet" text="Add walk-ins and phone enquiries here. Enquiries from your gym's public page arrive automatically." action={<Button onClick={() => setAdding(true)}>Add your first lead</Button>} /></div>
      ) : view === 'board' ? (
        <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
          {STAGES.map((stage) => {
            const list = byStage.get(stage.key) ?? [];
            return (
              <section
                key={stage.key} onDragOver={(e) => { e.preventDefault(); setOver(stage.key); }} onDragLeave={() => setOver((o) => (o === stage.key ? null : o))}
                onDrop={() => { const lead = data.find((l) => l.id === dragging); if (lead) move(lead, stage.key); setOver(null); }}
                className={cx('flex w-64 shrink-0 flex-col rounded-2xl border bg-surface p-2.5 transition-colors', over === stage.key && dragging ? 'border-accent/60' : 'border-line')}
              >
                <h2 className="flex items-center gap-2 px-1.5 pb-2.5 pt-1 text-sm font-semibold"><span className={cx('h-2 w-2 rounded-full', stage.dot)} />{stage.label}<span className="ml-auto text-xs font-normal tabular-nums text-muted">{list.length}</span></h2>
                <div className="flex min-h-16 flex-col gap-2">
                  {list.map(card)}
                  {!list.length && <p className="rounded-xl border border-dashed border-line px-3 py-4 text-center text-xs text-muted/70">Drop a lead here</p>}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <ul className="card divide-y divide-line">
          {data.map((lead) => (
            <li key={lead.id}>
              <button onClick={() => setOpenId(lead.id)} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 p-4 text-left hover:bg-white/[0.03]">
                <span className="min-w-0 flex-1 basis-40"><span className="block truncate font-semibold">{lead.name}</span><span className="block truncate text-xs text-muted">{[lead.phone, lead.source, lead.interest].filter(Boolean).join(' · ')}</span></span>
                {lead.followUp && <span className="text-xs text-muted">Follow up {fmtDate(lead.followUp)}</span>}
                <Badge tone={lead.stage === 'converted' ? 'ok' : lead.stage === 'lost' ? 'bad' : 'accent'}>{stageLabel(lead.stage)}</Badge>
              </button>
            </li>
          ))}
        </ul>
      )}
      {view === 'board' && Boolean(data?.length) && <p className="mt-1 flex items-center gap-2 text-xs text-muted"><LayoutGrid size={13} /> Drag a card to another column to move it, or open it to change the stage. <List size={13} className="ml-2" /> List view works better on a phone.</p>}

      <Modal open={adding} onClose={() => setAdding(false)} title="Add lead" footer={<><Button variant="outline" onClick={() => setAdding(false)}>Cancel</Button><Button type="submit" form="lead-form">Add lead</Button></>}>
        <form id="lead-form" onSubmit={add} className="grid grid-cols-2 gap-4">
          <Field label="Name" className="col-span-2 sm:col-span-1"><input className="input" required value={f.name} onChange={set('name')} autoFocus /></Field>
          <Field label="Phone" className="col-span-2 sm:col-span-1"><input className="input" type="tel" value={f.phone} onChange={set('phone')} /></Field>
          <Field label="Email" className="col-span-2"><input className="input" type="email" value={f.email} onChange={set('email')} /></Field>
          <Field label="Source"><select className="input" value={f.source} onChange={set('source')}>{SOURCES.map((s) => <option key={s}>{s}</option>)}</select></Field>
          <Field label="Follow up on"><input className="input" type="date" value={f.followUp} onChange={set('followUp')} /></Field>
          <Field label="Interested in" className="col-span-2"><input className="input" value={f.interest} onChange={set('interest')} placeholder="e.g. Annual plan, personal training" /></Field>
          <Field label="Referred by (member ID, optional)" className="col-span-2" hint="The member earns loyalty points when this lead joins"><input className="input uppercase" value={f.referredBy} onChange={set('referredBy')} placeholder="e.g. IF-0001" /></Field>
          <Field label="Assign to" className="col-span-2"><select className="input" value={f.assignedTo} onChange={set('assignedTo')}><option value="">Nobody yet</option>{(staff.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        </form>
      </Modal>

      {openId != null && <LeadPanel id={openId} staff={staff.data ?? []} onClose={() => setOpenId(null)} onChanged={reload} canConvert={can('members.write')} onConverted={(memberId) => { setOpenId(null); reload(); navigate(`/members?open=${memberId}`); }} />}
    </>
  );
}

function LeadPanel({ id, staff, onClose, onChanged, canConvert, onConverted }: { id: number; staff: Staff[]; onClose: () => void; onChanged: () => void; canConvert: boolean; onConverted: (memberId: number) => void }) {
  const toast = useToast();
  const { data: lead, reload } = useApi<Lead>(`/leads/${id}`);
  const [note, setNote] = useState('');
  const [kind, setKind] = useState<'note' | 'call'>('call');
  const closed = lead?.stage === 'converted';

  const update = async (body: Record<string, unknown>) => { try { await api.put(`/leads/${id}`, body); reload(); onChanged(); } catch (e) { toast((e as Error).message, 'bad'); } };
  const addNote = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await api.post(`/leads/${id}/activities`, { kind, note }); setNote(''); reload(); onChanged(); } catch (err) { toast((err as Error).message, 'bad'); }
  };
  const convert = async () => {
    try { const r = await api.post<{ memberId: number }>(`/leads/${id}/convert`); toast(`${lead!.name} is now a member — choose their plan`); onConverted(r.memberId); } catch (e) { toast((e as Error).message, 'bad'); }
  };
  const remove = async () => {
    if (!window.confirm('Delete this lead and its history?')) return;
    try { await api.del(`/leads/${id}`); onChanged(); onClose(); } catch (e) { toast((e as Error).message, 'bad'); }
  };

  return (
    <Modal open onClose={onClose} wide title={lead?.name ?? 'Lead'}
      footer={<>
        {!closed && <Button variant="ghost" className="mr-auto" onClick={remove}>Delete</Button>}
        <Button variant="outline" onClick={onClose}>Close</Button>
        {!closed && canConvert && <Button onClick={convert}><UserCheck size={16} /> Convert to member</Button>}
      </>}
    >
      {!lead ? <Loading /> : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            {lead.phone && <a href={`tel:${lead.phone.replace(/\s/g, '')}`} className="flex items-center gap-2 hover:text-accent"><Phone size={14} className="text-muted" />{lead.phone}</a>}
            {lead.email && <span className="text-muted">{lead.email}</span>}
            {lead.source && <Badge>{lead.source}</Badge>}
            {closed && <Badge tone="ok">Member</Badge>}
          </div>
          {lead.interest && <p className="rounded-xl border border-line bg-bg p-3 text-sm">{lead.interest}</p>}

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <Field label="Stage">
              <select className="input" disabled={closed} value={lead.stage} onChange={(e) => (e.target.value === 'converted' ? convert() : update({ stage: e.target.value }))}>
                {STAGES.filter((s) => s.key !== 'converted' || closed || canConvert).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </Field>
            <Field label="Follow up on"><input className="input" type="date" disabled={closed} value={lead.followUp ?? ''} onChange={(e) => update({ followUp: e.target.value })} /></Field>
            <Field label="Assigned to" className="col-span-2 sm:col-span-1">
              <select className="input" disabled={closed} value={lead.assignedTo ?? ''} onChange={(e) => update({ assignedTo: e.target.value })}><option value="">Nobody</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            </Field>
            {lead.stage === 'lost' && <Field label="Reason lost" className="col-span-2 sm:col-span-3"><input className="input" defaultValue={lead.lostReason ?? ''} onBlur={(e) => e.target.value !== (lead.lostReason ?? '') && update({ lostReason: e.target.value })} /></Field>}
          </div>

          <form onSubmit={addNote} className="flex flex-wrap gap-2">
            <select className="input w-28" value={kind} onChange={(e) => setKind(e.target.value as 'note' | 'call')}><option value="call">Call</option><option value="note">Note</option></select>
            <input className="input min-w-0 flex-1" required value={note} onChange={(e) => setNote(e.target.value)} placeholder="What happened? e.g. Called, will visit Saturday" />
            <Button type="submit" variant="outline">Log</Button>
          </form>

          <div>
            <h3 className="eyebrow mb-3">History</h3>
            <ol className="space-y-3 border-l border-line pl-4">
              {(lead.activities ?? []).map((a) => (
                <li key={a.id} className="relative text-sm">
                  <span className="absolute -left-[1.3rem] top-1.5 h-2 w-2 rounded-full bg-accent" />
                  <p>{a.kind === 'stage' ? `Moved: ${a.note?.split(' → ').map((s) => stageLabel(s.replace(/ \(.*$/, ''))).join(' → ')}${a.note?.match(/\(.*\)$/)?.[0] ? ` ${a.note.match(/\(.*\)$/)![0]}` : ''}` : a.note}</p>
                  <p className="text-xs text-muted">{a.kind === 'call' ? 'Call · ' : ''}{a.byName} · {fmtDateTime(a.at)}</p>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </Modal>
  );
}
