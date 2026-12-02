import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api';
import { useAuth, useMeta, useToast } from '../lib/ctx';
import type { Invoice, Member } from '../lib/types';
import { addDays, durationText, fmtDate, periodEnd, today } from '../lib/utils';
import { Button, Field, Modal } from './ui';

export const PAYMENT_METHODS = ['Cash', 'UPI', 'Card', 'Bank transfer'];

/** Assigns or renews a plan: creates the membership and its invoice, and can take a full or part payment now. */
export default function RenewModal({ member, onClose, onDone }: { member: Member | null; onClose: () => void; onDone: () => void }) {
  const { plans, currency, money } = useMeta();
  const { user, has } = useAuth();
  const toast = useToast();
  const [code, setCode] = useState('');
  const [coupon, setCoupon] = useState<{ code: string; kind: string; value: number } | null>(null);
  const active = useMemo(() => plans.filter((p) => p.active), [plans]);
  const [planId, setPlanId] = useState<number | ''>('');
  const [startDate, setStartDate] = useState(today());
  const [admission, setAdmission] = useState(false);
  const [discount, setDiscount] = useState('');
  const [paid, setPaid] = useState('');
  const [method, setMethod] = useState('Cash');
  const [reference, setReference] = useState('');
  const [parts, setParts] = useState(1);
  const [busy, setBusy] = useState(false);

  const continuing = Boolean(member?.endDate && member.endDate >= today());
  const plan = active.find((p) => p.id === planId);

  useEffect(() => {
    if (!member) return;
    const first = active.find((p) => p.id === member.planId && p.price > 0) ?? active.find((p) => p.price > 0) ?? active[0];
    setPlanId(first?.id ?? '');
    setStartDate(member.endDate && member.endDate >= today() ? addDays(member.endDate, 1) : today());
    setAdmission(!member.planId && (first?.admissionFee ?? 0) > 0);
    setDiscount(''); setReference(''); setMethod('Cash'); setParts(1); setCode(''); setCoupon(null);
  }, [member, active]);

  const subtotal = plan ? plan.price + (admission ? plan.admissionFee : 0) : 0;
  const disc = coupon ? Math.round((coupon.kind === 'percent' ? (subtotal * Math.min(coupon.value, 100)) / 100 : Math.min(coupon.value, subtotal)) * 100) / 100 : Math.min(Math.max(Number(discount) || 0, 0), subtotal);
  const applyCoupon = async () => {
    try { setCoupon(await api.get(`/coupons/check?code=${encodeURIComponent(code.trim())}`)); } catch (e) { setCoupon(null); toast((e as Error).message, 'bad'); }
  };
  const tax = plan ? Math.round((subtotal - disc) * plan.taxPercent) / 100 : 0;
  const total = Math.round((subtotal - disc + tax) * 100) / 100;
  const end = plan && startDate ? periodEnd(startDate, plan.durationValue, plan.durationUnit) : null;
  const firstPart = parts > 1 ? Math.round((total / parts) * 100) / 100 : total;
  useEffect(() => { setPaid(total ? String(firstPart) : ''); }, [total, firstPart]);

  const submit = async () => {
    if (!member || !plan) return;
    setBusy(true);
    try {
      await api.post(`/members/${member.id}/memberships`, { planId: plan.id, startDate, includeAdmission: admission, discount: disc, amountPaid: Number(paid) || 0, method, reference, instalments: parts, coupon: coupon?.code });
      const due = total - (Number(paid) || 0);
      toast(`${member.name} is on ${plan.name} until ${fmtDate(end)}${due > 0.005 ? ` · ${money(due)} still due` : ''}`);
      onDone();
      onClose();
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={Boolean(member)} onClose={onClose}
      title={member?.planId ? `Renew — ${member.name}` : `Start membership — ${member?.name ?? ''}`}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button onClick={submit} disabled={busy || !plan || (Number(paid) || 0) > total + 0.005}>{busy ? 'Saving…' : parts > 1 ? `Create ${parts} invoices` : 'Create invoice'}</Button></>}
    >
      {active.length === 0 ? (
        <p className="text-sm text-muted">There are no active plans yet. The gym owner can add them in Settings.</p>
      ) : (
        <div className="grid grid-cols-2 gap-4">
          <Field label="Plan" className="col-span-2">
            <select className="input" value={planId} onChange={(e) => setPlanId(Number(e.target.value) || '')}>
              {active.map((p) => <option key={p.id} value={p.id}>{p.name} · {durationText(p.durationValue, p.durationUnit)} · {currency}{p.price.toLocaleString('en-IN')}</option>)}
            </select>
          </Field>
          <Field label="Starts on" hint={continuing ? 'Continues from the current expiry' : undefined}>
            <input type="date" className="input" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </Field>
          <Field label="Valid until"><div className="input flex items-center font-medium text-ok">{fmtDate(end)}</div></Field>

          {plan && plan.admissionFee > 0 && (
            <label className="col-span-2 flex items-center gap-3 rounded-xl border border-line px-3.5 py-3 text-sm">
              <input type="checkbox" className="h-4 w-4 accent-[var(--color-accent)]" checked={admission} onChange={(e) => setAdmission(e.target.checked)} />
              Add admission fee <span className="ml-auto tabular-nums text-muted">{money(plan.admissionFee)}</span>
            </label>
          )}
          {has('marketing') && (
            <Field label="Coupon code" className="col-span-2" hint={coupon ? `${coupon.code} applied — ${coupon.kind === 'percent' ? `${coupon.value}% off` : `${money(coupon.value)} off`}` : undefined}>
              <div className="flex gap-2"><input className="input uppercase" value={code} onChange={(e) => { setCode(e.target.value); setCoupon(null); }} placeholder="Optional" /><Button variant="outline" disabled={!code.trim()} onClick={applyCoupon}>Apply</Button></div>
            </Field>
          )}
          {user!.role !== 'receptionist' && !coupon && (
            <Field label={`Discount (${currency})`} className="col-span-2" hint={user!.role === 'manager' ? 'Managers can discount up to the limit the owner has set' : undefined}>
              <input type="number" min="0" inputMode="decimal" className="input" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder="0" />
            </Field>
          )}

          <dl className="col-span-2 space-y-1.5 rounded-xl border border-line bg-bg p-4 text-sm">
            <div className="flex justify-between text-muted"><dt>Subtotal</dt><dd className="tabular-nums">{money(subtotal)}</dd></div>
            {disc > 0 && <div className="flex justify-between text-muted"><dt>Discount</dt><dd className="tabular-nums">−{money(disc)}</dd></div>}
            {tax > 0 && <div className="flex justify-between text-muted"><dt>Tax ({plan?.taxPercent}%)</dt><dd className="tabular-nums">{money(tax)}</dd></div>}
            <div className="flex justify-between border-t border-line pt-2 font-semibold"><dt>Invoice total</dt><dd className="tabular-nums">{money(total)}</dd></div>
          </dl>

          {total > 0 && (
            <>
              <Field label="Payment schedule" className="col-span-2" hint={parts > 1 ? `${parts} invoices of about ${money(firstPart)}, due one month apart starting on the start date. Each gets its own reminders.` : undefined}>
                <select className="input" value={parts} onChange={(e) => setParts(Number(e.target.value))}>
                  <option value={1}>Single payment</option>
                  {[2, 3, 4, 6, 12].map((n) => <option key={n} value={n}>{n} monthly instalments</option>)}
                </select>
              </Field>
              <Field label={`Received now (${currency})`} hint={parts > 1 ? 'Applied to the instalments in order' : '0 = pay later · less than the total = part payment'}>
                <input type="number" min="0" max={total} inputMode="decimal" className="input" value={paid} onChange={(e) => setPaid(e.target.value)} />
              </Field>
              <Field label="Paid by">
                <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select>
              </Field>
              {method !== 'Cash' && <Field label="Reference (optional)" className="col-span-2"><input className="input" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="UPI / transaction reference" /></Field>}
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

/** Records a payment against one invoice (full or part). */
export function PaymentModal({ invoice, onClose, onDone }: { invoice: Invoice | null; onClose: () => void; onDone: () => void }) {
  const { currency, money } = useMeta();
  const toast = useToast();
  const balance = invoice ? Math.round((invoice.total - invoice.amountPaid) * 100) / 100 : 0;
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('Cash');
  const [date, setDate] = useState(today());
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (invoice) { setAmount(String(balance)); setMethod('Cash'); setDate(today()); setReference(''); } }, [invoice, balance]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoice) return;
    setBusy(true);
    try {
      const p = await api.post<{ receiptNo: string }>(`/invoices/${invoice.id}/payments`, { amount: Number(amount), method, date, reference });
      toast(`Payment recorded · receipt ${p.receiptNo}`);
      onDone();
      onClose();
    } catch (err) {
      toast((err as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={Boolean(invoice)} onClose={onClose} title={`Record payment — ${invoice?.number ?? ''}`}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" form="pay-form" disabled={busy}>{busy ? 'Saving…' : 'Record payment'}</Button></>}
    >
      <form id="pay-form" onSubmit={submit} className="grid grid-cols-2 gap-4">
        <p className="col-span-2 text-sm text-muted">{invoice?.memberName} owes <span className="font-semibold text-ink">{money(balance)}</span> on this invoice.</p>
        <Field label={`Amount (${currency})`}><input className="input" type="number" min="0.01" step="0.01" max={balance} required inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Paid by"><select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select></Field>
        <Field label="Date"><input className="input" type="date" max={today()} required value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Reference"><input className="input" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Optional" /></Field>
      </form>
    </Modal>
  );
}
