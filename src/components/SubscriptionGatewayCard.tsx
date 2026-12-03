import { useApi } from '../lib/ctx';
import { Badge } from './ui';

interface Link { id: number; gymName: string; planName: string; cycle: string; amount: number; status: string; createdAt: string; paidAt: string | null }
interface Mandate { id: number; gymName: string; planName: string; cycle: string; amount: number; status: string; firstCharge: string | null; createdAt: string; lastCharged: string | null }
interface Status { configured: boolean; keysSet: boolean; webhookSecretSet: boolean; testMode: boolean; webhookPath: string; links: Link[]; mandates: Mandate[] }

/** Platform console: whether gyms can pay for their plan online (the platform's own Razorpay account), and the latest payment links. */
export default function SubscriptionGatewayCard() {
  const { data } = useApi<Status>('/platform/subscription-gateway');
  if (!data) return null;
  const webhookUrl = `${window.location.origin}${data.webhookPath}`;
  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">Subscription payments</h2>
        <Badge tone={data.configured ? 'ok' : 'muted'}>{data.configured ? 'Connected' : 'Not connected'}</Badge>
        {data.keysSet && data.testMode && <Badge tone="warn">Test mode</Badge>}
        {data.keysSet && !data.webhookSecretSet && <Badge tone="warn">Webhook secret missing</Badge>}
        {!data.keysSet && data.webhookSecretSet && <Badge tone="warn">API keys missing</Badge>}
      </div>
      <p className="mt-2 text-sm text-muted">
        Gym owners pay for their plan from Settings → Subscription, on your own Razorpay account. A plan is extended only when Razorpay confirms the payment to the address below. In Razorpay, add a webhook pointing at it for the events <span className="text-ink">payment_link.paid</span> (one-off payments) and <span className="text-ink">subscription.authenticated, activated, charged, pending, halted, cancelled, completed</span> (autopay), then set the two API keys and the webhook secret on the server. The steps are in docs/PAYMENTS.md.
      </p>
      <p className="mt-3 select-all break-all rounded-xl border border-line p-3 text-sm">{webhookUrl}</p>
      {data.mandates.length > 0 && (
        <>
          <p className="eyebrow mb-2 mt-4">Autopay</p>
          <ul className="divide-y divide-line rounded-xl border border-line text-sm">
            {data.mandates.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3">
                <div className="min-w-0 flex-1 basis-64">
                  <p className="font-medium">{m.gymName}</p>
                  <p className="mt-0.5 text-muted">{m.planName} · {m.cycle} · ₹{m.amount.toLocaleString('en-IN')} · {m.lastCharged ? `last debit ${m.lastCharged.slice(0, 10)}` : m.firstCharge ? `first debit ${m.firstCharge}` : `asked ${m.createdAt.slice(0, 10)}`}</p>
                </div>
                <Badge tone={m.status === 'active' ? 'ok' : m.status === 'created' || m.status === 'cancelled' || m.status === 'completed' ? 'muted' : 'warn'}>{{ created: 'Not approved yet', active: 'On', pending: 'Debit failed — retrying', halted: 'Stopped — debits failed', paused: 'Paused', cancelled: 'Cancelled', completed: 'Finished' }[m.status] ?? m.status}</Badge>
              </li>
            ))}
          </ul>
          <p className="eyebrow mb-2 mt-4">One-off payments</p>
        </>
      )}
      {data.links.length > 0 && (
        <ul className={`${data.mandates.length ? '' : 'mt-3 '}divide-y divide-line rounded-xl border border-line text-sm`}>
          {data.links.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3">
              <div className="min-w-0 flex-1 basis-64">
                <p className="font-medium">{l.gymName}</p>
                <p className="mt-0.5 text-muted">{l.planName} · {l.cycle} · ₹{l.amount.toLocaleString('en-IN')} · {(l.paidAt ?? l.createdAt).slice(0, 10)}</p>
              </div>
              <Badge tone={l.status === 'paid' ? 'ok' : 'muted'}>{l.status === 'paid' ? 'Paid' : 'Not paid yet'}</Badge>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
