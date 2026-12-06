import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Receipt, Wallet } from 'lucide-react';
import { api } from '../../lib/api';
import { openPaymentPage } from '../../lib/native';
import { useApi, useMeta, useToast } from '../../lib/ctx';
import type { GymSettings, Invoice, Payment } from '../../lib/types';
import { fmtDate, today } from '../../lib/utils';
import { Badge, Button, Empty, ErrorNote, Loading, PageHeader } from '../../components/ui';

const TONE = { paid: 'ok', partial: 'warn', unpaid: 'bad', void: 'muted' } as const;

export default function MemberPayments() {
  const { money, gymName } = useMeta();
  const toast = useToast();
  const gym = useApi<GymSettings>('/gym');
  const invoices = useApi<Invoice[]>('/invoices');
  const payments = useApi<Payment[]>('/payments');
  const [busy, setBusy] = useState<number | null>(null);

  // Opens the gym's payment page. The invoice turns "paid" here only after the gateway confirms it to the server.
  const payOnline = async (inv: Invoice) => {
    setBusy(inv.id);
    try {
      await openPaymentPage((await api.post<{ url: string }>(`/invoices/${inv.id}/pay-link`)).url);
      // Only the Android / iOS app gets here (the payment page closed); a browser has left the site.
      const refresh = () => { invoices.reload(); payments.reload(); };
      refresh(); window.setTimeout(refresh, 5000); window.setTimeout(refresh, 15000);
    } catch (e) { toast((e as Error).message, 'bad'); }
    setBusy(null);
  };

  if (invoices.error) return <ErrorNote message={invoices.error} onRetry={invoices.reload} />;
  if (invoices.loading) return <Loading />;
  const open = (invoices.data ?? []).filter((i) => i.status === 'unpaid' || i.status === 'partial');
  const due = open.reduce((s, i) => s + i.total - i.amountPaid, 0);

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Payments" subtitle="Your invoices and receipts" />

      <section className={`card p-5 ${due > 0 ? 'border-bad/30' : 'border-ok/25'}`}>
        <p className="text-xs font-medium text-muted">Amount due</p>
        <p className="display mt-1 text-4xl tabular-nums">{money(due)}</p>
        <p className="mt-1 text-sm text-muted">{due > 0 ? (gym.data?.onlinePayments ? 'Pay online below, or at the front desk.' : `Please pay at the ${gymName} front desk — cash, UPI or card. Online payment isn't set up for this gym yet.`) : "You're all paid up."}</p>
      </section>

      <h2 className="mb-3 mt-6 font-semibold">Invoices</h2>
      {!invoices.data?.length ? <div className="card"><Empty icon={Wallet} title="No invoices yet" text="Your invoice appears here when your membership starts." /></div> : (
        <ul className="card divide-y divide-line">
          {invoices.data.map((i) => {
            const balance = i.total - i.amountPaid;
            const isOpen = i.status === 'unpaid' || i.status === 'partial';
            return (
              <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
                <div className="min-w-0 flex-1 basis-40">
                  <p className="font-semibold">{i.number}</p>
                  <p className={`text-xs ${isOpen && i.dueDate < today() ? 'text-bad' : 'text-muted'}`}>{isOpen ? `Due ${fmtDate(i.dueDate)}` : fmtDate(i.issueDate)}{i.status === 'partial' ? ` · ${money(i.amountPaid)} paid` : ''}</p>
                </div>
                <p className="font-semibold tabular-nums">{money(isOpen ? balance : i.total)}</p>
                <Badge tone={TONE[i.status]}>{i.status === 'void' ? 'cancelled' : i.status}</Badge>
                <div className="flex w-full justify-end gap-2 sm:w-auto">
                  {isOpen && gym.data?.onlinePayments && <Button size="sm" disabled={busy === i.id} onClick={() => payOnline(i)}>{busy === i.id ? 'Opening…' : 'Pay now'}</Button>}
                  <Link to={`/invoice/${i.id}`} className="btn btn-outline btn-sm"><ExternalLink size={14} /> View</Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <h2 className="mb-3 mt-6 font-semibold">Receipts</h2>
      {!payments.data?.length ? <div className="card"><Empty icon={Receipt} title="No payments yet" /></div> : (
        <ul className="card divide-y divide-line">
          {payments.data.map((p) => (
            <li key={p.id}><Link to={`/invoice/${p.invoiceId}`} className="flex items-center justify-between gap-3 p-4 text-sm hover:bg-white/[0.03]">
              <span><span className="block font-medium">{p.receiptNo}{p.kind === 'refund' ? ' · Refund' : ''}</span><span className="block text-xs text-muted">{fmtDate(p.date)} · {p.method ?? '—'}</span></span>
              <span className={`font-semibold tabular-nums ${p.kind === 'refund' ? 'text-bad' : ''}`}>{money(p.kind === 'refund' ? -p.amount : p.amount)}</span>
            </Link></li>
          ))}
        </ul>
      )}
    </div>
  );
}
