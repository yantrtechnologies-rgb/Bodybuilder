import { useState } from 'react';
import { api } from '../lib/api';
import { useApi, useToast } from '../lib/ctx';
import { Badge, Button, Field } from './ui';

interface Template { name: string; dltText: string; idSet: boolean }
interface Status { configured: boolean; sender: string | null; entityIdSet: boolean; templates: Template[]; counts: Record<string, number> }

/** Platform console: shows whether SMS is connected, the texts to register on the DLT portal, and sends one test message. */
export default function SmsCard() {
  const toast = useToast();
  const { data, reload } = useApi<Status>('/platform/sms');
  const [to, setTo] = useState('');
  const [template, setTemplate] = useState('welcome_member');
  const [busy, setBusy] = useState(false);
  if (!data) return null;

  const test = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post('/platform/sms/test', { to, template });
      toast('AWS accepted the test SMS. Check the phone.');
      reload();
    } catch (err) {
      toast((err as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };
  const total = Object.values(data.counts).reduce((a, b) => a + b, 0);
  const ready = data.templates.filter((t) => t.idSet);

  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">SMS</h2>
        <Badge tone={data.configured ? 'ok' : 'muted'}>{data.configured ? 'Connected' : 'Not connected'}</Badge>
        {data.configured && <Badge tone={data.entityIdSet && ready.length === data.templates.length ? 'ok' : 'warn'}>{data.entityIdSet ? `${ready.length} of ${data.templates.length} templates ready` : 'DLT entity ID missing'}</Badge>}
      </div>
      <p className="mt-2 text-sm text-muted">
        One sender ID{data.sender ? <> (<span className="text-ink">{data.sender}</span>)</> : ''} serves every gym whose plan includes SMS reminders. Messages go only to members who agreed. For Indian numbers each text below must be registered on your DLT portal, word for word, and its template ID set on the server. The steps are in docs/SMS.md.
      </p>
      <ul className="mt-3 divide-y divide-line rounded-xl border border-line text-sm">
        {data.templates.map((t) => (
          <li key={t.name} className="flex flex-wrap items-start gap-x-3 gap-y-1 p-3">
            <div className="min-w-0 flex-1 basis-64">
              <p className="font-medium">{t.name}</p>
              <p className="mt-0.5 select-all break-words text-muted">{t.dltText}</p>
            </div>
            <Badge tone={t.idSet ? 'ok' : 'muted'}>{t.idSet ? 'Template ID set' : 'No template ID'}</Badge>
          </li>
        ))}
      </ul>
      {data.configured && (
        <>
          {total > 0 && <p className="mt-3 text-sm text-muted">So far: {Object.entries(data.counts).map(([k, n]) => `${n} ${k}`).join(' · ')}.</p>}
          <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={test}>
            <Field label="Send a test SMS to"><input className="input" type="tel" required placeholder="98765 43210" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
            <Field label="Template"><select className="input" value={template} onChange={(e) => setTemplate(e.target.value)}>{data.templates.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}</select></Field>
            <Button type="submit" variant="outline" disabled={busy}>{busy ? 'Sending…' : 'Send test'}</Button>
          </form>
        </>
      )}
    </section>
  );
}
