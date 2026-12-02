import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Check, Clock, MapPin, Phone } from 'lucide-react';
import { api } from '../lib/api';
import { applyBrand, useApi, useMeta, useToast } from '../lib/ctx';
import type { GymBrand, Plan } from '../lib/types';
import { durationText } from '../lib/utils';
import { Button, Empty, Field, Loading } from '../components/ui';
import { Logo } from '../components/Layout';

interface PublicGym extends GymBrand { about: string | null; hours: string | null; address: string | null; city: string | null; phone: string | null; plans: Plan[] }

/** A gym's own public page — its branding, plans and an enquiry form. No other gym is shown here. */
export default function GymPublic() {
  const { slug } = useParams();
  const referredBy = useSearchParams()[0].get('ref')?.toUpperCase() ?? '';
  const { platformName } = useMeta();
  const toast = useToast();
  const { data: g, error, loading } = useApi<PublicGym>(`/public/gyms/${slug}`);
  const [f, setF] = useState({ name: '', phone: '', email: '', interest: '' });
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (g) { applyBrand(g.primaryColor); document.title = g.name; } return () => { applyBrand(); document.title = 'Bodybuilder — Gym CRM'; }; }, [g]);

  if (loading) return <div className="min-h-dvh"><Loading /></div>;
  if (error || !g) return <div className="flex min-h-dvh items-center justify-center"><Empty title="This gym page isn't available" text="Check the link, or ask the gym for their current page." action={<Link to="/" className="btn btn-outline">Go to {platformName}</Link>} /></div>;

  const money = (n: number) => `${g.currency}${n.toLocaleString('en-IN')}`;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try { await api.post(`/public/gyms/${slug}/enquiry`, { ...f, referredBy }); setSent(true); } catch (err) { toast((err as Error).message, 'bad'); } finally { setBusy(false); }
  };

  return (
    <div className="min-h-dvh overflow-x-clip">
      <header className="safe-top border-b border-line">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-5">
          <Logo name={g.name} logo={g.logo} />
          <Link to="/login" className="btn btn-outline btn-sm shrink-0">Member sign in</Link>
        </div>
      </header>

      <section className="relative mx-auto max-w-5xl px-5 py-14 sm:py-20">
        <div className="pointer-events-none absolute -top-32 left-1/3 h-96 w-96 rounded-full bg-accent/15 blur-[120px]" />
        <h1 className="display relative max-w-2xl text-4xl uppercase leading-[0.95] sm:text-6xl">{g.tagline || `Welcome to ${g.name}`}</h1>
        {g.about && <p className="relative mt-5 max-w-xl text-base leading-relaxed text-muted">{g.about}</p>}
        <div className="relative mt-6 flex flex-col gap-2 text-sm text-muted sm:flex-row sm:flex-wrap sm:gap-x-6">
          {(g.address || g.city) && <span className="flex items-center gap-2"><MapPin size={15} className="text-accent" />{[g.address, g.city].filter(Boolean).join(', ')}</span>}
          {g.hours && <span className="flex items-center gap-2"><Clock size={15} className="text-accent" />{g.hours}</span>}
          {g.phone && <a href={`tel:${g.phone.replace(/\s/g, '')}`} className="flex items-center gap-2 hover:text-ink"><Phone size={15} className="text-accent" />{g.phone}</a>}
        </div>
        <a href="#enquire" className="btn btn-primary relative mt-8">Book a visit</a>
      </section>

      {g.plans.length > 0 && (
        <section className="border-t border-line bg-surface/50">
          <div className="mx-auto max-w-5xl px-5 py-14">
            <h2 className="display text-2xl uppercase sm:text-3xl">Membership plans</h2>
            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {g.plans.map((p) => (
                <div key={p.id} className="card p-6">
                  <p className="text-sm font-medium text-muted">{p.name}</p>
                  <p className="display mt-2 text-3xl">{p.price ? money(p.price) : 'Free'}</p>
                  <p className="mt-1 text-xs text-muted">{durationText(p.durationValue, p.durationUnit)}{p.admissionFee ? ` · one-time admission ${money(p.admissionFee)}` : ''}</p>
                  {p.description && <p className="mt-4 flex gap-2 text-sm text-muted"><Check size={15} className="mt-0.5 shrink-0 text-ok" />{p.description}</p>}
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      <section id="enquire" className="mx-auto max-w-xl px-5 py-14">
        <h2 className="display text-2xl uppercase sm:text-3xl">Enquire</h2>
        {sent ? (
          <div className="card mt-6 p-6 text-center"><span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-ok/15 text-ok"><Check size={22} /></span><p className="font-semibold">Thanks, {f.name.split(' ')[0]}!</p><p className="mt-1 text-sm text-muted">{g.name} will call you back shortly.</p></div>
        ) : (
          <form onSubmit={submit} className="mt-6 grid gap-4">
            <Field label="Your name"><input className="input" required maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="Phone"><input className="input" type="tel" required value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
            <Field label="Email (optional)"><input className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
            <Field label="What are you looking for?"><textarea className="input" rows={3} maxLength={200} value={f.interest} onChange={(e) => setF({ ...f, interest: e.target.value })} placeholder="e.g. Weight loss, evening batch, personal training" /></Field>
            <Button type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send enquiry'}</Button>
            <p className="text-xs text-muted">Your details go only to {g.name}, so they can contact you about membership.{referredBy ? ` Referred by member ${referredBy}.` : ''}</p>
          </form>
        )}
      </section>

      <footer className="safe-bottom border-t border-line px-5 py-6 text-center text-xs text-muted">© {new Date().getFullYear()} {g.name} · Powered by <Link to="/" className="hover:text-ink">{platformName}</Link></footer>
    </div>
  );
}
