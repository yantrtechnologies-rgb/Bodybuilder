import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, ExternalLink, FileText, Link2, Receipt, Undo2, Wallet } from 'lucide-react';
import { api } from '../../lib/api';
import { useApi, useAuth, useMeta, useToast } from '../../lib/ctx';
import type { GymSettings, Invoice, Member, Payment } from '../../lib/types';
import { addDays, downloadCsv, fmtDate, memberStatus, today } from '../../lib/utils';
import { Avatar, Badge, Button, Confirm, Empty, ErrorNote, Field, Loading, Modal, PageHeader, Segmented } from '../../components/ui';
import RenewModal, { PaymentModal } from '../../components/RenewModal';

type Tab = 'renewals' | 'invoices' | 'payments';
type Phase = 'expiring' | 'overdue' | 'expired' | 'prospect' | 'current';
const PHASES: Record<Phase, (m: Member) => boolean> = {
  expiring: (m) => m.status === 'expiring', overdue: (m) => m.status === 'overdue', expired: (m) => m.status === 'expired', prospect: (m) => m.status === 'prospect',
  current: (m) => m.status === 'active' || m.status === 'trial',
};
const INVOICE_TONE = { paid: 'ok', partial: 'warn', unpaid: 'bad', void: 'muted' } as const;

export default function Billing() {
  const { money } = useMeta();
  const { can } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'renewals';
  const [phase, setPhase] = useState<Phase>('expiring');
  const [openOnly, setOpenOnly] = useState(true);
  const gym = useApi<GymSettings>('/gym');
  const members = useApi<Member[]>('/members');
  const invoices = useApi<Invoice[]>(`/invoices${openOnly ? '?open=1' : `?from=${addDays(today(), -180)}`}`);
  const payments = useApi<Payment[]>(`/payments?from=${addDays(today(), -90)}`);
  const [renewing, setRenewing] = useState<Member | null>(null);
  const [paying, setPaying] = useState<Invoice | null>(null);
  const [voiding, setVoiding] = useState<Invoice | null>(null);
  const [refunding, setRefunding] = useState<Payment | null>(null);
  const [refund, setRefund] = useState({ amount: '', reason: '' });
  const [link, setLink] = useState<{ invoice: Invoice; url: string } | null>(null);
  const write = can('billing.write');

  const reloadAll = () => { members.reload(); invoices.reload(); payments.reload(); };
  const run = async (fn: () => Promise<unknown>, message: string) => { try { await fn(); toast(message); reloadAll(); } catch (e) { toast((e as Error).message, 'bad'); } };

  const counts = useMemo(() => Object.fromEntries((Object.keys(PHASES) as Phase[]).map((p) => [p, (members.data ?? []).filter(PHASES[p]).length])) as Record<Phase, number>, [members.data]);
  const rows = useMemo(() => (members.data ?? []).filter(PHASES[phase]).sort((a, b) => (a.endDate ?? '9999').localeCompare(b.endDate ?? '9999')), [members.data, phase]);
  const refunded = useMemo(() => {
    const map = new Map<number, number>();
    (payments.data ?? []).forEach((p) => { if (p.refundOf) map.set(p.refundOf, (map.get(p.refundOf) ?? 0) + p.amount); });
    return map;
  }, [payments.data]);
  const outstanding = (invoices.data ?? []).filter((i) => i.status === 'unpaid' || i.status === 'partial').reduce((s, i) => s + i.total - i.amountPaid, 0);

  const makeLink = async (invoice: Invoice) => {
    try { setLink({ invoice, url: (await api.post<{ url: string }>(`/invoices/${invoice.id}/pay-link`)).url }); invoices.reload(); } catch (e) { toast((e as Error).message, 'bad'); }
  };

  if (members.error) return <ErrorNote message={members.error} onRetry={members.reload} />;

  return (
    <>
      <PageHeader title="Billing" subtitle="Renewals, invoices and payments"
        actions={can('reports') && tab === 'payments' && <Button variant="outline" disabled={!payments.data?.length} onClick={() => downloadCsv(`payments-${today()}.csv`, (payments.data ?? []).map((p) => ({ Date: p.date, Receipt: p.receiptNo, Type: p.kind, Member: p.memberName, Invoice: p.invoiceNumber, Method: p.method, Amount: p.kind === 'refund' ? -p.amount : p.amount, Reference: p.reference })))}><Download size={16} /> CSV</Button>} />

      <div className="mb-4"><Segmented<Tab> value={tab} onChange={(v) => setParams({ tab: v }, { replace: true })} options={[{ value: 'renewals', label: 'Renewals' }, { value: 'invoices', label: 'Invoices' }, { value: 'payments', label: 'Payments' }]} /></div>

      {tab === 'renewals' && (
        <>
          <div className="mb-4"><Segmented<Phase> value={phase} onChange={setPhase} options={[
            { value: 'expiring', label: 'Expiring', count: counts.expiring }, { value: 'overdue', label: 'Payment overdue', count: counts.overdue }, { value: 'expired', label: 'Expired', count: counts.expired },
            { value: 'prospect', label: 'No plan', count: counts.prospect }, { value: 'current', label: 'Active', count: counts.current },
          ]} /></div>
          {members.loading ? <Loading /> : rows.length === 0 ? <div className="card"><Empty icon={Wallet} title="Nobody in this group" text={phase === 'expiring' ? 'No memberships expire in the next 7 days.' : undefined} /></div> : (
            <ul className="card divide-y divide-line">
              {rows.map((m) => {
                const s = memberStatus(m);
                return (
                  <li key={m.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
                    <Avatar name={m.name} src={m.avatar} size={40} />
                    <div className="min-w-0 flex-1 basis-40">
                      <p className="truncate font-semibold">{m.name} <span className="text-xs font-normal text-muted">{m.code}</span></p>
                      <p className="truncate text-xs text-muted">{m.planName ?? 'No plan'}{m.endDate ? ` · until ${fmtDate(m.endDate)} · ${s.detail.toLowerCase()}` : ''}</p>
                      {m.balance > 0 && <p className="text-xs text-bad">{money(m.balance)} outstanding{m.nextDue ? ` · due ${fmtDate(m.nextDue)}` : ''}</p>}
                    </div>
                    <span className="hidden sm:block"><Badge tone={s.tone}>{s.label}</Badge></span>
                    {write && <Button size="sm" variant={s.key === 'active' ? 'outline' : 'primary'} onClick={() => setRenewing(m)}>{m.planId ? 'Renew' : 'Start plan'}</Button>}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {tab === 'invoices' && (
        <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <Segmented value={openOnly ? 'open' : 'all'} onChange={(v) => setOpenOnly(v === 'open')} options={[{ value: 'open', label: 'Unpaid' }, { value: 'all', label: 'All (6 months)' }]} />
            <p className="text-sm text-muted">Outstanding on this list: <span className="font-semibold text-ink">{money(outstanding)}</span></p>
          </div>
          {invoices.loading ? <Loading /> : !invoices.data?.length ? <div className="card"><Empty icon={FileText} title={openOnly ? 'Nothing is outstanding' : 'No invoices yet'} text="Invoices are created when you start or renew a membership." /></div> : (
            <ul className="card divide-y divide-line">
              {invoices.data.map((i) => {
                const due = i.total - i.amountPaid;
                const open = i.status === 'unpaid' || i.status === 'partial';
                return (
                  <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
                    <div className="min-w-0 flex-1 basis-48">
                      <p className="truncate font-semibold">{i.memberName} <span className="text-xs font-normal text-muted">{i.number}</span></p>
                      <p className={`text-xs ${open && i.dueDate < today() ? 'text-bad' : 'text-muted'}`}>{open ? `Due ${fmtDate(i.dueDate)}` : `Issued ${fmtDate(i.issueDate)}`}{i.status === 'partial' ? ` · ${money(i.amountPaid)} paid` : ''}</p>
                    </div>
                    <div className="text-right"><p className="font-semibold tabular-nums">{money(open ? due : i.total)}</p><p className="text-[11px] text-muted">{open ? `of ${money(i.total)}` : 'total'}</p></div>
                    <Badge tone={INVOICE_TONE[i.status]}>{i.status}</Badge>
                    <div className="flex w-full justify-end gap-1.5 sm:w-auto">
                      {open && write && <Button size="sm" onClick={() => setPaying(i)}>Record payment</Button>}
                      {open && gym.data?.onlinePayments && <Button size="sm" variant="outline" onClick={() => makeLink(i)} title="Create an online payment link"><Link2 size={14} /> Pay link</Button>}
                      <Link to={`/invoice/${i.id}`} className="btn btn-outline btn-sm"><ExternalLink size={14} /> View</Link>
                      {open && i.amountPaid === 0 && can('billing.refund') && <Button size="sm" variant="ghost" onClick={() => setVoiding(i)}>Cancel</Button>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {tab === 'payments' && (payments.loading ? <Loading /> : !payments.data?.length ? <div className="card"><Empty icon={Receipt} title="No payments in the last 90 days" /></div> : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[40rem]">
            <thead><tr><th className="th">Date</th><th className="th">Receipt</th><th className="th">Member</th><th className="th">Method</th><th className="th text-right">Amount</th><th className="th" /></tr></thead>
            <tbody>
              {payments.data.map((p) => {
                const left = p.amount - (refunded.get(p.id) ?? 0);
                return (
                  <tr key={p.id}>
                    <td className="td whitespace-nowrap tabular-nums text-muted">{fmtDate(p.date)}</td>
                    <td className="td whitespace-nowrap"><Link to={`/invoice/${p.invoiceId}`} className="hover:text-accent">{p.receiptNo}</Link><span className="block text-xs text-muted">{p.invoiceNumber}</span></td>
                    <td className="td font-medium">{p.memberName}{p.kind === 'refund' && p.note ? <span className="block text-xs font-normal text-muted">{p.note}</span> : null}</td>
                    <td className="td text-muted">{p.method ?? '—'}</td>
                    <td className={`td text-right font-semibold tabular-nums ${p.kind === 'refund' ? 'text-bad' : ''}`}>{money(p.kind === 'refund' ? -p.amount : p.amount)}</td>
                    <td className="td w-24 text-right">{p.kind === 'payment' && left > 0.005 && can('billing.refund') && <Button size="sm" variant="ghost" onClick={() => { setRefunding(p); setRefund({ amount: String(left), reason: '' }); }}><Undo2 size={14} /> Refund</Button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}

      <RenewModal member={renewing} onClose={() => setRenewing(null)} onDone={reloadAll} />
      <PaymentModal invoice={paying} onClose={() => setPaying(null)} onDone={reloadAll} />
      <Confirm open={Boolean(voiding)} onClose={() => setVoiding(null)} title={`Cancel invoice ${voiding?.number ?? ''}?`} confirmLabel="Cancel invoice"
        message="The invoice is kept for your records but nothing will be owed on it. The member's membership dates are not changed — edit the member if those need correcting."
        onConfirm={async () => { await run(() => api.post(`/invoices/${voiding!.id}/void`), 'Invoice cancelled'); setVoiding(null); }} />

      <Modal open={Boolean(refunding)} onClose={() => setRefunding(null)} title={`Refund — ${refunding?.receiptNo ?? ''}`}
        footer={<><Button variant="outline" onClick={() => setRefunding(null)}>Cancel</Button><Button variant="danger" type="submit" form="refund-form">Record refund</Button></>}
      >
        <form id="refund-form" className="space-y-4" onSubmit={async (e) => { e.preventDefault(); await run(() => api.post(`/payments/${refunding!.id}/refund`, { amount: Number(refund.amount), reason: refund.reason }), 'Refund recorded'); setRefunding(null); }}>
          <p className="text-sm text-muted">This records that money was returned to {refunding?.memberName}. It does not move money by itself — return the amount by the original method, or from your payment gateway dashboard.</p>
          <Field label="Amount"><input className="input" type="number" min="0.01" step="0.01" required value={refund.amount} onChange={(e) => setRefund({ ...refund, amount: e.target.value })} /></Field>
          <Field label="Reason"><input className="input" required value={refund.reason} onChange={(e) => setRefund({ ...refund, reason: e.target.value })} /></Field>
        </form>
      </Modal>

      <Modal open={Boolean(link)} onClose={() => setLink(null)} title="Payment link ready" footer={<Button onClick={() => setLink(null)}>Done</Button>}>
        <p className="text-sm text-muted">Share this link with {link?.invoice.memberName}. The invoice is marked paid automatically once the gateway confirms the payment.</p>
        <div className="mt-4 flex gap-2">
          <input className="input" readOnly value={link?.url ?? ''} onFocus={(e) => e.target.select()} />
          <Button variant="outline" onClick={() => { navigator.clipboard?.writeText(link!.url); toast('Link copied'); }}>Copy</Button>
        </div>
      </Modal>
    </>
  );
}
