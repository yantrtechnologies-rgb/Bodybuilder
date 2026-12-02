import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import { useApi } from '../lib/ctx';
import type { InvoiceDetail } from '../lib/types';
import { fmtDate } from '../lib/utils';
import { Button, ErrorNote, Loading } from '../components/ui';

/** Printable invoice with its receipts. "Print" → "Save as PDF" gives the member a PDF copy. */
export default function InvoiceView() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: inv, error } = useApi<InvoiceDetail>(`/invoices/${id}`);

  if (error) return <div className="mx-auto max-w-2xl p-6"><ErrorNote message={error} /><Button variant="outline" className="mt-4" onClick={() => navigate(-1)}>Back</Button></div>;
  if (!inv) return <div className="min-h-dvh"><Loading /></div>;

  const g = inv.gym;
  const money = (n: number) => `${g.currency}${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const balance = Math.round((inv.total - inv.amountPaid) * 100) / 100;
  const label = { paid: 'PAID', partial: 'PART PAID', unpaid: 'UNPAID', void: 'CANCELLED' }[inv.status];

  return (
    <div className="min-h-dvh px-4 py-6 print:p-0">
      <div className="no-print mx-auto mb-4 flex max-w-2xl justify-between">
        <Button variant="outline" onClick={() => navigate(-1)}><ArrowLeft size={16} /> Back</Button>
        <Button onClick={() => window.print()}><Printer size={16} /> Print / save PDF</Button>
      </div>

      <article className="mx-auto max-w-2xl rounded-2xl bg-white p-6 text-[13px] leading-relaxed text-neutral-800 shadow-2xl sm:p-10 print:rounded-none print:shadow-none">
        <header className="flex items-start justify-between gap-6 border-b border-neutral-200 pb-6">
          <div className="flex items-center gap-3">
            {g.logo && <img src={g.logo} alt="" className="h-14 w-14 rounded-xl object-cover" />}
            <div>
              <p className="text-xl font-bold text-neutral-900">{g.name}</p>
              {g.businessName && g.businessName !== g.name && <p>{g.businessName}</p>}
              <p className="text-neutral-500">{[g.address, g.city].filter(Boolean).join(', ')}</p>
              <p className="text-neutral-500">{[g.phone, g.email].filter(Boolean).join(' · ')}</p>
              {g.gstin && <p className="text-neutral-500">GSTIN: {g.gstin}</p>}
            </div>
          </div>
          <div className="text-right">
            <p className="text-lg font-bold tracking-wide text-neutral-900">{g.gstin ? 'TAX INVOICE' : 'INVOICE'}</p>
            <p className="font-semibold">{inv.number}</p>
            <p className={`mt-2 inline-block rounded px-2 py-0.5 text-[11px] font-bold ${inv.status === 'paid' ? 'bg-emerald-100 text-emerald-700' : inv.status === 'void' ? 'bg-neutral-200 text-neutral-600' : 'bg-amber-100 text-amber-700'}`}>{label}</p>
          </div>
        </header>

        <section className="grid grid-cols-2 gap-6 py-6">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">Billed to</p>
            <p className="mt-1 font-semibold text-neutral-900">{inv.member?.name ?? inv.memberName}</p>
            {inv.member && <><p>Member ID: {inv.member.code}</p><p className="text-neutral-500">{[inv.member.phone, inv.member.email].filter(Boolean).join(' · ')}</p>{inv.member.address && <p className="text-neutral-500">{inv.member.address}</p>}</>}
          </div>
          <dl className="justify-self-end text-right">
            <div><dt className="inline text-neutral-500">Invoice date: </dt><dd className="inline font-medium">{fmtDate(inv.issueDate)}</dd></div>
            <div><dt className="inline text-neutral-500">Due date: </dt><dd className="inline font-medium">{fmtDate(inv.dueDate)}</dd></div>
          </dl>
        </section>

        <table className="w-full">
          <thead><tr className="border-y border-neutral-200 text-left text-[11px] uppercase tracking-wider text-neutral-400"><th className="py-2 font-semibold">Description</th><th className="py-2 text-right font-semibold">Amount</th></tr></thead>
          <tbody>{inv.items.map((it, i) => <tr key={i} className="border-b border-neutral-100"><td className="py-2.5">{it.description.replace(/\((\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})\)/, (_, a, b) => `(${fmtDate(a)} – ${fmtDate(b)})`)}</td><td className="py-2.5 text-right tabular-nums">{money(it.amount)}</td></tr>)}</tbody>
        </table>

        <dl className="ml-auto mt-4 w-full max-w-64 space-y-1.5">
          <div className="flex justify-between"><dt className="text-neutral-500">Subtotal</dt><dd className="tabular-nums">{money(inv.subtotal)}</dd></div>
          {inv.discount > 0 && <div className="flex justify-between"><dt className="text-neutral-500">Discount</dt><dd className="tabular-nums">−{money(inv.discount)}</dd></div>}
          {inv.tax > 0 && <div className="flex justify-between"><dt className="text-neutral-500">Tax{g.gstin ? ' (GST)' : ''}</dt><dd className="tabular-nums">{money(inv.tax)}</dd></div>}
          <div className="flex justify-between border-t border-neutral-300 pt-2 text-base font-bold text-neutral-900"><dt>Total</dt><dd className="tabular-nums">{money(inv.total)}</dd></div>
          <div className="flex justify-between"><dt className="text-neutral-500">Paid</dt><dd className="tabular-nums">{money(inv.amountPaid)}</dd></div>
          {inv.status !== 'void' && <div className="flex justify-between font-semibold"><dt>Balance due</dt><dd className="tabular-nums">{money(balance)}</dd></div>}
        </dl>

        {inv.payments.length > 0 && (
          <section className="mt-8">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">Receipts</p>
            <table className="mt-2 w-full">
              <tbody>{inv.payments.map((p) => (
                <tr key={p.id} className="border-b border-neutral-100">
                  <td className="py-2 font-medium">{p.receiptNo}</td><td className="py-2 text-neutral-500">{fmtDate(p.date)}</td>
                  <td className="py-2 text-neutral-500">{p.kind === 'refund' ? `Refund${p.note ? ` — ${p.note}` : ''}` : [p.method, p.reference].filter(Boolean).join(' · ')}</td>
                  <td className={`py-2 text-right tabular-nums ${p.kind === 'refund' ? 'text-red-600' : ''}`}>{p.kind === 'refund' ? '−' : ''}{money(p.amount)}</td>
                </tr>
              ))}</tbody>
            </table>
          </section>
        )}

        {g.terms && <p className="mt-8 border-t border-neutral-200 pt-4 text-[11px] text-neutral-500"><span className="font-semibold">Terms: </span>{g.terms}</p>}
        <p className="mt-4 text-center text-[11px] text-neutral-400">This is a computer-generated document.</p>
      </article>
    </div>
  );
}
