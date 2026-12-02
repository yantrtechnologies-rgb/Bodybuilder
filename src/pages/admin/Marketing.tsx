import { useState } from 'react';
import { Gift, Megaphone, TicketPercent } from 'lucide-react';
import { api } from '../../lib/api';
import { useApi, useMeta, useToast } from '../../lib/ctx';
import type { GymSettings, Member } from '../../lib/types';
import { fmtDate } from '../../lib/utils';
import { Badge, Button, Empty, Field, Loading, Modal, PageHeader, Segmented } from '../../components/ui';
import Resource from '../../components/Resource';

interface Coupon { id: number; code: string; kind: string; value: number; validTo: string | null; maxUses: number | null; used: number; active: boolean }
interface Balance { memberId: number; name: string; code: string; balance: number }
export const AUDIENCES = [['all', 'All members'], ['current', 'Members with a running membership'], ['expiring', 'Expiring in the next 7 days'], ['expired', 'Expired members'], ['overdue', 'Payment overdue'], ['inactive', 'No visit for 14+ days'], ['birthday', 'Birthday this month'], ['prospects', 'Joined but no plan yet']];
type Tab = 'campaign' | 'coupons' | 'points';

export default function Marketing() {
  const { money } = useMeta();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('campaign');
  const gym = useApi<GymSettings>('/gym');
  const points = useApi<Balance[]>(tab === 'points' ? '/points' : null);
  const members = useApi<Member[]>(tab === 'points' ? '/members' : null);
  const [c, setC] = useState({ segment: 'expired', title: '', body: '' });
  const [adj, setAdj] = useState<{ memberId: string; points: string; reason: string } | null>(null);
  const publicUrl = gym.data ? `${location.origin}/g/${gym.data.slug}` : '';

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    try { const r = await api.post<{ sent: number }>('/announcements', c); toast(r.sent ? `Sent to ${r.sent} member${r.sent === 1 ? '' : 's'}` : 'Nobody matches that audience right now'); if (r.sent) setC({ ...c, title: '', body: '' }); } catch (err) { toast((err as Error).message, 'bad'); }
  };

  return (
    <>
      <PageHeader title="Marketing" subtitle="Campaigns, coupon codes and loyalty points" />
      <div className="mb-4"><Segmented<Tab> value={tab} onChange={setTab} options={[{ value: 'campaign', label: 'Campaigns' }, { value: 'coupons', label: 'Coupons' }, { value: 'points', label: 'Loyalty points' }]} /></div>

      {tab === 'campaign' && (
        <form onSubmit={send} className="card max-w-2xl space-y-4 p-5">
          <h2 className="flex items-center gap-2 font-semibold"><Megaphone size={18} className="text-accent" /> Message a group of members</h2>
          <Field label="Audience"><select className="input" value={c.segment} onChange={(e) => setC({ ...c, segment: e.target.value })}>{AUDIENCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
          <Field label="Title"><input className="input" required maxLength={80} value={c.title} onChange={(e) => setC({ ...c, title: e.target.value })} placeholder="e.g. Come back — 20% off this week" /></Field>
          <Field label="Message" hint="Mention a coupon code from the Coupons tab to track the offer"><textarea className="input" rows={4} required maxLength={600} value={c.body} onChange={(e) => setC({ ...c, body: e.target.value })} /></Field>
          <Button type="submit">Send</Button>
          <p className="text-xs text-muted">Delivered in the member app{gym.data?.emailConfigured ? ' and by email' : ''}. Announcements are not sent on WhatsApp — promotional messages there need separately approved templates. Members without an app login only see it once they activate their account.</p>
        </form>
      )}

      {tab === 'coupons' && (
        <Resource<Coupon> path="/coupons" noun="Coupon" icon={TicketPercent} emptyText="Create a code, share it in a campaign, and staff enter it when starting or renewing a membership."
          columns={[
            { label: 'Code', render: (x) => <span className="font-mono font-semibold tracking-wider">{x.code}</span> },
            { label: 'Discount', render: (x) => (x.kind === 'percent' ? `${x.value}% off` : `${money(x.value)} off`) },
            { label: 'Used', render: (x) => <span className="text-muted">{x.used}{x.maxUses != null ? ` of ${x.maxUses}` : ''}</span> },
            { label: 'Valid until', render: (x) => <span className="text-muted">{x.validTo ? fmtDate(x.validTo) : 'No end date'}</span> },
            { label: '', render: (x) => (!x.active ? <Badge>Off</Badge> : x.validTo && x.validTo < new Date().toISOString().slice(0, 10) ? <Badge tone="bad">Expired</Badge> : x.maxUses != null && x.used >= x.maxUses ? <Badge tone="warn">Used up</Badge> : <Badge tone="ok">Live</Badge>) },
          ]}
          fields={[
            { key: 'code', label: 'Code', required: true, hint: 'Letters and numbers, e.g. NEWYEAR20' },
            { key: 'kind', label: 'Type', type: 'select', required: true, initial: 'percent', options: [{ value: 'percent', label: 'Percentage off' }, { value: 'flat', label: 'Fixed amount off' }] },
            { key: 'value', label: 'Value', type: 'number', required: true, hint: '20 = 20% or 20 in currency' }, { key: 'maxUses', label: 'Limit of uses (optional)', type: 'number', step: '1' },
            { key: 'validTo', label: 'Valid until (optional)', type: 'date' }, { key: 'active', label: 'Active', type: 'checkbox' },
          ]} />
      )}

      {tab === 'points' && (
        <div className="space-y-4">
          <section className="card p-5">
            <h2 className="flex items-center gap-2 font-semibold"><Gift size={18} className="text-accent" /> Member referrals</h2>
            <p className="mt-1 text-sm text-muted">Members share your public page with their member ID; when the friend joins, the member earns <span className="text-ink">{gym.data?.referralPoints ?? 100} points</span> (change this in Settings → Rules). Staff can also enter the member ID in “Referred by” on a new lead. You decide what points are worth and redeem them here.</p>
            {publicUrl && <p className="mt-2 break-all font-mono text-xs text-muted">{publicUrl}?ref=MEMBER-ID</p>}
          </section>
          <div className="flex justify-end"><Button onClick={() => setAdj({ memberId: '', points: '', reason: '' })}>Add or redeem points</Button></div>
          {points.loading ? <Loading /> : !points.data?.length ? <div className="card"><Empty icon={Gift} title="No points yet" text="Points appear when a referred friend becomes a member, or when you add them." /></div> : (
            <ul className="card divide-y divide-line">{points.data.map((p) => <li key={p.memberId} className="flex items-center justify-between gap-3 px-5 py-3"><span className="font-medium">{p.name} <span className="text-xs font-normal text-muted">{p.code}</span></span><span className="display text-lg tabular-nums">{p.balance}</span></li>)}</ul>
          )}
        </div>
      )}

      <Modal open={Boolean(adj)} onClose={() => setAdj(null)} title="Add or redeem points" footer={<><Button variant="outline" onClick={() => setAdj(null)}>Cancel</Button><Button type="submit" form="points-form">Save</Button></>}>
        {adj && (
          <form id="points-form" className="grid grid-cols-2 gap-4" onSubmit={async (e) => { e.preventDefault(); try { await api.post('/points', { ...adj, points: Number(adj.points) }); toast('Points updated'); setAdj(null); points.reload(); } catch (err) { toast((err as Error).message, 'bad'); } }}>
            <Field label="Member" className="col-span-2"><select className="input" required value={adj.memberId} onChange={(e) => setAdj({ ...adj, memberId: e.target.value })}><option value="">Choose…</option>{(members.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name} · {m.code}</option>)}</select></Field>
            <Field label="Points" hint="Use a minus sign to redeem, e.g. -50"><input className="input" type="number" step="1" required value={adj.points} onChange={(e) => setAdj({ ...adj, points: e.target.value })} /></Field>
            <Field label="Reason"><input className="input" value={adj.reason} onChange={(e) => setAdj({ ...adj, reason: e.target.value })} placeholder="e.g. Free protein bar" /></Field>
          </form>
        )}
      </Modal>
    </>
  );
}
