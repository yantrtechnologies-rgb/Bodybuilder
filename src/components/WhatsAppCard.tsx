import { useState } from 'react';
import { api } from '../lib/api';
import { useApi, useToast } from '../lib/ctx';
import { Badge, Button, Field } from './ui';

interface Status { configured: boolean; sender: string | null; templates: string[]; webhookVerifyTokenSet: boolean; appSecretSet: boolean; counts: Record<string, number> }

/** Platform console: shows whether the WhatsApp sender is connected and sends one test message. */
export default function WhatsAppCard() {
  const toast = useToast();
  const { data, reload } = useApi<Status>('/platform/whatsapp');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  if (!data) return null;

  const test = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post('/platform/whatsapp/test', { to });
      toast('Meta accepted the test message. Check the phone.');
      reload();
    } catch (err) {
      toast((err as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };
  const total = Object.values(data.counts).reduce((a, b) => a + b, 0);

  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">WhatsApp</h2>
        <Badge tone={data.configured ? 'ok' : 'muted'}>{data.configured ? 'Connected' : 'Not connected'}</Badge>
        <Badge tone={data.appSecretSet && data.webhookVerifyTokenSet ? 'ok' : 'muted'}>{data.appSecretSet && data.webhookVerifyTokenSet ? 'Receipts on' : 'Receipts off'}</Badge>
      </div>
      <p className="mt-2 text-sm text-muted">
        One sender number{data.sender ? <> (<span className="text-ink">{data.sender}</span>)</> : ''} serves every gym whose plan includes WhatsApp reminders. Messages go only to members who agreed, using these approved templates: {data.templates.join(', ')}.
      </p>
      {!data.configured ? (
        <p className="mt-2 text-sm text-muted">Set <span className="text-ink">WHATSAPP_TOKEN</span> and <span className="text-ink">WHATSAPP_PHONE_NUMBER_ID</span> on the server, then restart it. The steps are in docs/WHATSAPP.md.</p>
      ) : (
        <>
          {total > 0 && <p className="mt-2 text-sm text-muted">So far: {Object.entries(data.counts).map(([k, n]) => `${n} ${k}`).join(' · ')}.</p>}
          <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={test}>
            <Field label="Send a test message to" hint="Uses Meta's built-in hello_world template"><input className="input" type="tel" required placeholder="+91 98765 43210" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
            <Button type="submit" variant="outline" disabled={busy}>{busy ? 'Sending…' : 'Send test'}</Button>
          </form>
        </>
      )}
    </section>
  );
}
