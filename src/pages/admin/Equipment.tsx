import { useState } from 'react';
import { Wrench } from 'lucide-react';
import { api } from '../../lib/api';
import { useApi, useAuth, useMeta, useToast } from '../../lib/ctx';
import { addDays, fmtDate, today } from '../../lib/utils';
import { Badge, Button, Field, Loading, Modal, PageHeader } from '../../components/ui';
import Resource from '../../components/Resource';

interface Item { id: number; name: string; assetCode: string | null; brand: string | null; model: string | null; purchaseDate: string | null; warrantyUntil: string | null; status: string; serviceEveryDays: number | null; lastService: string | null; notes: string | null }
interface Log { id: number; date: string; kind: string; cost: number; note: string | null; byName: string | null }
const STATUS = { ok: ['Working', 'ok'], needs_service: ['Needs service', 'warn'], out_of_order: ['Out of order', 'bad'] } as const;
const nextService = (e: Item) => (e.serviceEveryDays && e.lastService ? addDays(e.lastService, e.serviceEveryDays) : null);

export default function Equipment() {
  const { can, has } = useAuth();
  const { money, currency } = useMeta();
  const toast = useToast();
  const [open, setOpen] = useState<{ item: Item; reload: () => void } | null>(null);
  const [f, setF] = useState({ kind: 'service', date: today(), cost: '', note: '', status: 'needs_service' });
  const logs = useApi<Log[]>(open ? `/equipment/${open.item.id}/logs` : null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await api.post(`/equipment/${open!.item.id}/logs`, f); toast('Recorded'); open!.reload(); setOpen(null); } catch (err) { toast((err as Error).message, 'bad'); }
  };

  return (
    <>
      <PageHeader title="Equipment" subtitle="Assets, service schedule and breakdowns" />
      <Resource<Item> path="/equipment-items" noun="Equipment" icon={Wrench} canWrite={can('finance')} emptyText="Register your machines to track servicing, warranty and faults. Members can report faults from their app."
        header={(rows) => { const due = rows.filter((e) => e.status !== 'ok' || (nextService(e) ?? '9999') <= today()).length; return <p className="text-sm text-muted">{rows.length} registered{due ? <> · <span className="font-medium text-warn">{due} need attention</span></> : ''}</p>; }}
        columns={[
          { label: 'Equipment', render: (e) => <><span className="font-medium">{e.name}</span><span className="block text-xs text-muted">{[e.assetCode, e.brand, e.model].filter(Boolean).join(' · ') || '—'}</span></> },
          { label: 'Status', render: (e) => { const [label, tone] = STATUS[e.status as keyof typeof STATUS] ?? [e.status, 'muted']; return <Badge tone={tone}>{label}</Badge>; } },
          { label: 'Next service', render: (e) => { const n = nextService(e); return n ? <span className={n <= today() ? 'font-medium text-warn' : 'text-muted'}>{n <= today() ? `Due since ${fmtDate(n)}` : fmtDate(n)}</span> : <span className="text-muted">—</span>; } },
          { label: 'Warranty', render: (e) => <span className={e.warrantyUntil && e.warrantyUntil < today() ? 'text-muted line-through' : 'text-muted'}>{fmtDate(e.warrantyUntil)}</span> },
        ]}
        rowActions={(item, reload) => <Button size="sm" variant="outline" className="mr-1" onClick={() => { setF({ kind: item.status === 'ok' ? 'service' : 'repair', date: today(), cost: '', note: '', status: 'needs_service' }); setOpen({ item, reload }); }}>Log</Button>}
        fields={[
          { key: 'name', label: 'Name', required: true, wide: true }, { key: 'assetCode', label: 'Asset ID' },
          { key: 'status', label: 'Status', type: 'select', required: true, initial: 'ok', options: [{ value: 'ok', label: 'Working' }, { value: 'needs_service', label: 'Needs service' }, { value: 'out_of_order', label: 'Out of order' }] },
          { key: 'brand', label: 'Manufacturer' }, { key: 'model', label: 'Model' },
          { key: 'purchaseDate', label: 'Purchase date', type: 'date' }, { key: 'warrantyUntil', label: 'Warranty until', type: 'date' },
          { key: 'serviceEveryDays', label: 'Service every (days)', type: 'number', step: '1' }, { key: 'lastService', label: 'Last serviced', type: 'date' },
          { key: 'notes', label: 'Notes', type: 'textarea' },
        ]} />

      <Modal open={Boolean(open)} onClose={() => setOpen(null)} wide title={open?.item.name ?? ''} footer={<><Button variant="outline" onClick={() => setOpen(null)}>Close</Button><Button type="submit" form="log-form">Save entry</Button></>}>
        <form id="log-form" onSubmit={save} className="grid grid-cols-2 gap-4">
          <Field label="What happened">
            <select className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="service">Routine service done</option><option value="repair">Repaired</option><option value="fault">Fault reported</option></select>
          </Field>
          <Field label="Date"><input className="input" type="date" max={today()} required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
          {f.kind === 'fault'
            ? <Field label="Can it still be used?" className="col-span-2"><select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="needs_service">Yes, but needs service</option><option value="out_of_order">No — out of order</option></select></Field>
            : <Field label={`Cost (${currency})`} className="col-span-2" hint={has('finance') ? 'A cost is also added to Finance as an expense' : undefined}><input className="input" type="number" min="0" value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} /></Field>}
          <Field label="Details" className="col-span-2"><input className="input" required={f.kind === 'fault'} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        </form>
        <h3 className="eyebrow mb-2 mt-6">History</h3>
        {logs.loading ? <Loading /> : !logs.data?.length ? <p className="text-sm text-muted">No entries yet.</p> : (
          <ul className="divide-y divide-line text-sm">{logs.data.map((l) => <li key={l.id} className="flex flex-wrap items-center justify-between gap-x-4 py-2"><span><span className="font-medium capitalize">{l.kind}</span>{l.note ? ` — ${l.note}` : ''}<span className="block text-xs text-muted">{fmtDate(l.date)} · {l.byName}</span></span>{l.cost > 0 && <span className="tabular-nums">{money(l.cost)}</span>}</li>)}</ul>
        )}
      </Modal>
    </>
  );
}
