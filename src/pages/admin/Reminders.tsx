import { useState } from 'react';
import { BellRing, Megaphone, RefreshCw } from 'lucide-react';
import { api } from '../../lib/api';
import { useApi, useToast } from '../../lib/ctx';
import type { GymSettings, Notice } from '../../lib/types';
import { fmtDateTime } from '../../lib/utils';
import { AUDIENCES } from './Marketing';
import { Badge, Button, Empty, ErrorNote, Field, Loading, Modal, PageHeader, Segmented } from '../../components/ui';

const KINDS: Record<string, [string, 'warn' | 'bad' | 'ok' | 'info' | 'accent' | 'muted']> = {
  payment_reminder: ['Payment reminder', 'warn'], expiry_reminder: ['Expiry reminder', 'warn'], payment: ['Payment received', 'ok'],
  invoice: ['Invoice', 'info'], welcome: ['Welcome', 'accent'], announcement: ['Announcement', 'accent'],
};

export default function Reminders() {
  const toast = useToast();
  const { data, error, loading, reload } = useApi<Notice[]>('/notifications');
  const gym = useApi<GymSettings>('/gym');
  const [filter, setFilter] = useState('all');
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ title: '', body: '', segment: 'all' });
  const [busy, setBusy] = useState(false);

  const runNow = async () => {
    setBusy(true);
    try { const r = await api.post<{ created: number; renewed: number; email: { sent: number; failed: number } }>('/reminders/run'); toast(r.created || r.renewed || r.email.sent ? `${r.created} new reminder${r.created === 1 ? '' : 's'}${r.renewed ? ` · ${r.renewed} renewal invoice${r.renewed === 1 ? '' : 's'}` : ''}${r.email.sent ? ` · ${r.email.sent} email${r.email.sent === 1 ? '' : 's'} sent` : ''}` : 'Everything is already up to date'); reload(); } catch (e) { toast((e as Error).message, 'bad'); } finally { setBusy(false); }
  };
  const announce = async (e: React.FormEvent) => {
    e.preventDefault();
    try { const r = await api.post<{ sent: number }>('/announcements', f); toast(`Announcement sent to ${r.sent} members`); setOpen(false); setF({ title: '', body: '', segment: 'all' }); reload(); } catch (err) { toast((err as Error).message, 'bad'); }
  };

  const rows = (data ?? []).filter((n) => filter === 'all' || (filter === 'reminders' ? n.kind.endsWith('_reminder') : n.kind === filter));
  if (error) return <ErrorNote message={error} onRetry={reload} />;

  return (
    <>
      <PageHeader title="Reminders" subtitle="Automatic payment and expiry reminders, receipts and announcements"
        actions={<>
          <Button variant="outline" onClick={runNow} disabled={busy}><RefreshCw size={16} /> Check now</Button>
          <Button onClick={() => setOpen(true)}><Megaphone size={16} /> Announcement</Button>
        </>} />

      <div className="card mb-4 border-info/25 p-4 text-sm text-muted">
        Reminders run automatically every hour and each one is sent only once. They are delivered <span className="text-ink">inside the member app</span>{gym.data?.emailConfigured ? <> and <span className="text-ink">by email</span> to members who have an email address</> : null}.
        {gym.data?.whatsappConfigured ? <> Payment, receipt, expiry and welcome messages also go on <span className="text-ink">WhatsApp</span>{gym.data.whatsappSender ? ` from ${gym.data.whatsappSender}` : ''} to members who agreed to it.</> : ' WhatsApp is not connected on this platform yet.'}{gym.data?.emailConfigured ? '' : ' Email is not connected yet.'}{gym.data?.smsConfigured ? <> The same messages go by <span className="text-ink">SMS</span>{gym.data.smsSender ? ` from ${gym.data.smsSender}` : ''} to members who agreed to it.</> : ' SMS is not connected on this platform yet.'} The schedule is set in Settings.
      </div>

      <div className="mb-4"><Segmented value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'reminders', label: 'Reminders' }, { value: 'payment', label: 'Receipts' }, { value: 'announcement', label: 'Announcements' }]} /></div>

      {loading ? <Loading /> : rows.length === 0 ? <div className="card"><Empty icon={BellRing} title="Nothing here yet" text="Reminders appear as invoices fall due and memberships near expiry." /></div> : (
        <ul className="card divide-y divide-line">
          {rows.map((n) => {
            const [label, tone] = KINDS[n.kind] ?? [n.kind, 'muted'];
            return (
              <li key={n.id} className="flex flex-wrap items-start gap-x-4 gap-y-1 p-4">
                <div className="min-w-0 flex-1 basis-56">
                  <p className="text-sm font-medium">{n.memberName ?? 'Member'} <span className="font-normal text-muted">· {n.title}</span></p>
                  <p className="mt-0.5 text-sm text-muted">{n.body}</p>
                </div>
                <div className="flex items-center gap-2"><Badge tone={tone}>{label}</Badge><span className="whitespace-nowrap text-xs text-muted">{fmtDateTime(n.createdAt)}{n.readAt ? ' · read' : ''}</span>{n.emailStatus && <span title={n.emailError ?? undefined}><Badge tone={n.emailStatus === 'sent' ? 'ok' : n.emailStatus === 'failed' ? 'bad' : 'muted'}>Email {n.emailStatus}</Badge></span>}{n.waStatus && <span title={n.waError ?? undefined}><Badge tone={['sent', 'delivered', 'read'].includes(n.waStatus) ? 'ok' : n.waStatus === 'failed' ? 'bad' : 'muted'}>WhatsApp {n.waStatus}</Badge></span>}{n.smsStatus && <span title={n.smsError ?? undefined}><Badge tone={n.smsStatus === 'sent' ? 'ok' : n.smsStatus === 'failed' ? 'bad' : 'muted'}>SMS {n.smsStatus}</Badge></span>}</div>
              </li>
            );
          })}
        </ul>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title="Send an announcement" footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" form="announce-form">Send</Button></>}>
        <form id="announce-form" onSubmit={announce} className="space-y-4">
          <Field label="Send to"><select className="input" value={f.segment} onChange={(e) => setF({ ...f, segment: e.target.value })}>{AUDIENCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
          <Field label="Title"><input className="input" required maxLength={80} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Closed on Sunday for maintenance" /></Field>
          <Field label="Message" hint="Shown on every member's home screen"><textarea className="input" rows={4} required maxLength={600} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
        </form>
      </Modal>
    </>
  );
}
