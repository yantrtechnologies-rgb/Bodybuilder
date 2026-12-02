import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ReceiptText } from 'lucide-react';
import { useApi, useMeta } from '../../lib/ctx';
import { fmtDate, fmtMonth, today } from '../../lib/utils';
import { ErrorNote, Loading, PageHeader, Stat, chart } from '../../components/ui';
import Resource, { opts } from '../../components/Resource';

interface Expense { id: number; date: string; category: string; amount: number; vendor: string | null; method: string | null; note: string | null }
interface Pnl { months: { month: string; collections: number; shop: number; costOfGoods: number; expenses: number; salaries: number; profit: number }[]; byCategory: { category: string; total: number }[] }
const CATEGORIES = ['Rent', 'Electricity', 'Water', 'Salaries (extra)', 'Equipment maintenance', 'Repairs', 'Cleaning', 'Marketing', 'Supplies', 'Internet & software', 'Taxes & fees', 'Other'];

export default function Finance() {
  const { money, currency } = useMeta();
  const pnl = useApi<Pnl>('/finance/pnl');
  if (pnl.error) return <ErrorNote message={pnl.error} onRetry={pnl.reload} />;
  const now = pnl.data?.months.at(-1);
  const series = (pnl.data?.months ?? []).map((m) => ({ label: fmtMonth(`${m.month}-01`), Income: m.collections + m.shop, Costs: m.costOfGoods + m.expenses + m.salaries, Profit: m.profit }));

  return (
    <>
      <PageHeader title="Finance" subtitle="Income, expenses and estimated profit" />
      {!pnl.data || !now ? <Loading /> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Income this month" tone="ok" value={money(now.collections + now.shop)} hint={`${money(now.collections)} members · ${money(now.shop)} shop`} />
            <Stat label="Expenses this month" tone="warn" value={money(now.expenses)} hint="Recorded below" />
            <Stat label="Salaries (monthly)" tone="info" value={money(now.salaries)} hint="Set per staff member in Settings → Team" />
            <Stat label="Estimated profit" tone={now.profit >= 0 ? 'ok' : 'bad'} value={money(now.profit)} hint="Income − cost of goods − expenses − salaries" />
          </div>
          <section className="card my-4 p-4 sm:p-5">
            <h2 className="font-semibold">Last 6 months</h2>
            <p className="mb-4 text-xs text-muted">Income is money actually received (payments minus refunds, plus shop sales) — not invoices raised. Profit is an estimate for running the gym, not a tax computation.</p>
            <div className="h-64">
              <ResponsiveContainer>
                <BarChart data={series} margin={{ top: 8, right: 4, left: -8, bottom: 0 }}>
                  <CartesianGrid stroke={chart.grid} vertical={false} />
                  <XAxis dataKey="label" tick={chart.axis} tickLine={false} axisLine={false} />
                  <YAxis tick={chart.axis} tickLine={false} axisLine={false} tickFormatter={(v: number) => (Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
                  <Tooltip {...chart.tooltip} formatter={(v, name) => [money(Number(v)), name]} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="Income" fill={chart.ok} radius={[4, 4, 0, 0]} maxBarSize={22} />
                  <Bar dataKey="Costs" fill={chart.warn} radius={[4, 4, 0, 0]} maxBarSize={22} />
                  <Bar dataKey="Profit" fill={chart.info} radius={[4, 4, 0, 0]} maxBarSize={22} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            {pnl.data.byCategory.length > 0 && <p className="mt-4 text-xs text-muted">Expenses, last 90 days: {pnl.data.byCategory.map((c) => `${c.category} ${money(c.total)}`).join(' · ')}</p>}
          </section>
        </>
      )}

      <h2 className="mb-3 font-semibold">Expenses</h2>
      <Resource<Expense> path="/expenses" noun="Expense" icon={ReceiptText} onChanged={pnl.reload} emptyText="Record rent, electricity, repairs and other running costs here."
        columns={[
          { label: 'Date', render: (e) => <span className="whitespace-nowrap text-muted">{fmtDate(e.date)}</span> },
          { label: 'Category', render: (e) => <><span className="font-medium">{e.category}</span>{(e.vendor || e.note) && <span className="block max-w-72 truncate text-xs text-muted">{[e.vendor, e.note].filter(Boolean).join(' · ')}</span>}</> },
          { label: 'Paid by', render: (e) => <span className="text-muted">{e.method ?? '—'}</span> },
          { label: 'Amount', right: true, render: (e) => <span className="font-semibold">{money(e.amount)}</span> },
        ]}
        fields={[
          { key: 'date', label: 'Date', type: 'date', required: true, initial: today() },
          { key: 'category', label: 'Category', type: 'select', options: opts(CATEGORIES), required: true, initial: 'Rent' },
          { key: 'amount', label: `Amount (${currency})`, type: 'number', required: true },
          { key: 'method', label: 'Paid by', type: 'select', options: opts(['Cash', 'UPI', 'Card', 'Bank transfer']) },
          { key: 'vendor', label: 'Paid to', wide: true }, { key: 'note', label: 'Note', type: 'textarea' },
        ]} />
    </>
  );
}
