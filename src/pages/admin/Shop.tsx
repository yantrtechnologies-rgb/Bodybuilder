import { useMemo, useState } from 'react';
import { Minus, Plus, ShoppingBag, Undo2 } from 'lucide-react';
import { api } from '../../lib/api';
import { useApi, useAuth, useMeta, useToast } from '../../lib/ctx';
import type { Member } from '../../lib/types';
import { fmtDateTime } from '../../lib/utils';
import { Badge, Button, Empty, ErrorNote, Loading, PageHeader, Segmented } from '../../components/ui';
import Resource from '../../components/Resource';
import { PAYMENT_METHODS } from '../../components/RenewModal';

interface Product { id: number; name: string; sku: string | null; category: string | null; cost: number; price: number; stock: number; lowStockAt: number; active: boolean }
interface Sale { id: number; date: string; memberName: string | null; total: number; method: string | null; items: { name: string; qty: number; price: number }[]; createdBy: string | null; createdAt: string }
type Tab = 'sell' | 'products' | 'sales';

export default function Shop() {
  const { can } = useAuth();
  const { money, currency } = useMeta();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('sell');
  const products = useApi<Product[]>('/products');
  const sales = useApi<Sale[]>(tab === 'sales' ? '/sales' : null);
  const members = useApi<Member[]>('/members');
  const [cart, setCart] = useState<Record<number, number>>({});
  const [memberId, setMemberId] = useState('');
  const [method, setMethod] = useState('Cash');
  const [busy, setBusy] = useState(false);

  const available = (products.data ?? []).filter((p) => p.active);
  const lines = useMemo(() => available.filter((p) => cart[p.id] > 0).map((p) => ({ ...p, qty: cart[p.id] })), [available, cart]);
  const total = lines.reduce((s, l) => s + l.price * l.qty, 0);
  const low = (products.data ?? []).filter((p) => p.active && p.stock <= p.lowStockAt).length;
  const add = (p: Product, by: number) => setCart((c) => ({ ...c, [p.id]: Math.max(0, Math.min(p.stock, (c[p.id] ?? 0) + by)) }));

  const checkout = async () => {
    setBusy(true);
    try {
      await api.post('/sales', { items: lines.map((l) => ({ productId: l.id, qty: l.qty })), memberId: memberId || undefined, method });
      toast(`Sale recorded · ${money(total)}`);
      setCart({}); setMemberId('');
      products.reload();
    } catch (e) { toast((e as Error).message, 'bad'); products.reload(); } finally { setBusy(false); }
  };

  if (products.error) return <ErrorNote message={products.error} onRetry={products.reload} />;
  return (
    <>
      <PageHeader title="Shop" subtitle={low ? `${low} product${low > 1 ? 's are' : ' is'} running low` : 'Supplements, merchandise and extras'} />
      <div className="mb-4"><Segmented<Tab> value={tab} onChange={setTab} options={[{ value: 'sell', label: 'Sell' }, { value: 'products', label: 'Products & stock', count: low || undefined }, { value: 'sales', label: 'Sales' }]} /></div>

      {tab === 'sell' && (products.loading ? <Loading /> : !available.length ? <div className="card"><Empty icon={ShoppingBag} title="No products yet" text="Add products under “Products & stock” to start selling." /></div> : (
        <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {available.map((p) => (
              <li key={p.id}>
                <button disabled={p.stock === 0} onClick={() => add(p, 1)} className={`card h-full w-full p-4 text-left disabled:opacity-40 ${cart[p.id] ? 'border-accent/60' : 'hover:border-white/20'}`}>
                  <p className="line-clamp-2 text-sm font-semibold">{p.name}</p>
                  <p className="display mt-2 text-lg">{money(p.price)}</p>
                  <p className={`mt-1 text-xs ${p.stock <= p.lowStockAt ? 'text-warn' : 'text-muted'}`}>{p.stock === 0 ? 'Out of stock' : `${p.stock} in stock`}</p>
                </button>
              </li>
            ))}
          </ul>
          <aside className="card h-fit p-4 lg:sticky lg:top-6">
            <h2 className="font-semibold">Bill</h2>
            {!lines.length ? <p className="py-6 text-center text-sm text-muted">Tap products to add them.</p> : (
              <ul className="mt-3 space-y-2">
                {lines.map((l) => (
                  <li key={l.id} className="flex items-center gap-2 text-sm">
                    <span className="min-w-0 flex-1 truncate">{l.name}</span>
                    <button onClick={() => add(l, -1)} className="rounded-md border border-line p-1" aria-label="Fewer"><Minus size={13} /></button>
                    <span className="w-5 text-center tabular-nums">{l.qty}</span>
                    <button onClick={() => add(l, 1)} disabled={l.qty >= l.stock} className="rounded-md border border-line p-1 disabled:opacity-40" aria-label="More"><Plus size={13} /></button>
                    <span className="w-16 text-right tabular-nums">{money(l.price * l.qty)}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4 flex justify-between border-t border-line pt-3 font-semibold"><span>Total</span><span className="tabular-nums">{money(total)}</span></div>
            <select className="input mt-3" value={memberId} onChange={(e) => setMemberId(e.target.value)} aria-label="Customer"><option value="">Walk-in customer</option>{(members.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name} · {m.code}</option>)}</select>
            <select className="input mt-2" value={method} onChange={(e) => setMethod(e.target.value)} aria-label="Paid by">{PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}</select>
            <Button className="mt-3 w-full" disabled={!lines.length || busy} onClick={checkout}>{busy ? 'Saving…' : `Take ${money(total)}`}</Button>
          </aside>
        </div>
      ))}

      {tab === 'products' && (
        <Resource<Product> path="/products" noun="Product" icon={ShoppingBag} canWrite={can('shop.manage')} onChanged={products.reload}
          columns={[
            { label: 'Product', render: (p) => <><span className="font-medium">{p.name}</span>{!p.active && <> <Badge>Hidden</Badge></>}<span className="block text-xs text-muted">{[p.category, p.sku].filter(Boolean).join(' · ') || '—'}</span></> },
            { label: 'Stock', right: true, render: (p) => <span className={p.stock <= p.lowStockAt ? 'font-semibold text-warn' : ''}>{p.stock}{p.stock <= p.lowStockAt ? ' · low' : ''}</span> },
            { label: 'Cost', right: true, render: (p) => money(p.cost) }, { label: 'Price', right: true, render: (p) => <span className="font-semibold">{money(p.price)}</span> },
          ]}
          fields={[
            { key: 'name', label: 'Name', required: true, wide: true }, { key: 'category', label: 'Category' }, { key: 'sku', label: 'SKU / barcode' },
            { key: 'cost', label: `Cost price (${currency})`, type: 'number' }, { key: 'price', label: `Selling price (${currency})`, type: 'number', required: true },
            { key: 'stock', label: 'In stock', type: 'number', step: '1', hint: 'Edit this to correct a stock count' }, { key: 'lowStockAt', label: 'Warn when at or below', type: 'number', step: '1' },
            { key: 'active', label: 'Available for sale', type: 'checkbox' },
          ]} />
      )}

      {tab === 'sales' && (sales.loading ? <Loading /> : !sales.data?.length ? <div className="card"><Empty icon={ShoppingBag} title="No sales in the last 30 days" /></div> : (
        <ul className="card divide-y divide-line">
          {sales.data.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 p-4">
              <div className="min-w-0 flex-1 basis-56"><p className="text-sm font-medium">{s.items.map((i) => `${i.qty} × ${i.name}`).join(', ')}</p><p className="text-xs text-muted">{fmtDateTime(s.createdAt)} · {s.memberName ?? 'Walk-in'} · {s.method} · by {s.createdBy}</p></div>
              <span className="font-semibold tabular-nums">{money(s.total)}</span>
              {can('shop.manage') && <Button size="sm" variant="ghost" onClick={async () => { if (!window.confirm('Return this sale? The items go back into stock.')) return; try { await api.del(`/sales/${s.id}`); toast('Sale returned'); sales.reload(); products.reload(); } catch (e) { toast((e as Error).message, 'bad'); } }}><Undo2 size={14} /> Return</Button>}
            </li>
          ))}
        </ul>
      ))}
    </>
  );
}
