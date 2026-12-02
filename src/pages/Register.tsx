import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, Upload } from 'lucide-react';
import { api } from '../lib/api';
import { applyBrand, useAuth, useMeta, useToast } from '../lib/ctx';
import type { Session } from '../lib/types';
import { fileToAvatar } from '../lib/utils';
import { Button, Field } from '../components/ui';
import { Logo } from '../components/Layout';
import { homeFor } from '../App';

const COLORS = ['#e9b949', '#ff6a2b', '#f25c5c', '#ec4899', '#a78bfa', '#5aa9ff', '#22d3ee', '#3ecf8e', '#a3e635'];
const STEPS = ['Your gym', 'Branding', 'Your login'];

/** Self-service onboarding: three short steps create an isolated gym workspace and its owner login. */
export default function Register() {
  const { user, adopt } = useAuth();
  const { platformName, trialDays } = useMeta();
  const toast = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const file = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [f, setF] = useState({
    gymName: '', businessName: '', phone: '', city: '', address: '', gstin: '', tagline: '', logo: '' as string | null, primaryColor: COLORS[0],
    ownerName: '', email: '', password: '', referralCode: params.get('ref')?.toUpperCase() ?? '', agree: false,
  });
  const set = (key: keyof typeof f) => (e: { target: { value: string } }) => setF((prev) => ({ ...prev, [key]: e.target.value }));

  useEffect(() => { applyBrand(f.primaryColor); return () => applyBrand(); }, [f.primaryColor]);
  if (user && !done) return <Navigate to={homeFor(user.role)} replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step < 2) return setStep(step + 1);
    setBusy(true);
    try {
      const session = await api.post<Session & { token: string }>('/public/register', f);
      setDone(true);
      adopt(session);
      toast(`${f.gymName} is ready. Your ${trialDays}-day free trial has started.`);
      navigate('/settings', { replace: true });
    } catch (err) {
      toast((err as Error).message, 'bad');
      setBusy(false);
    }
  };

  return (
    <div className="safe-top mx-auto flex min-h-dvh w-full max-w-xl flex-col px-5 py-8">
      <Link to="/"><Logo name={platformName} /></Link>
      <h1 className="display mt-8 text-3xl">Set up your gym</h1>
      <p className="mt-2 text-sm text-muted">{trialDays}-day free trial. No card needed. Your data is kept separate from every other gym.</p>

      <ol className="mt-6 flex gap-2">
        {STEPS.map((label, i) => (
          <li key={label} className="flex-1">
            <div className={`h-1 rounded-full ${i <= step ? 'bg-accent' : 'bg-white/10'}`} />
            <p className={`mt-2 text-xs font-medium ${i === step ? 'text-ink' : 'text-muted'}`}>{i + 1}. {label}</p>
          </li>
        ))}
      </ol>

      <form onSubmit={submit} className="mt-6 flex-1">
        {step === 0 && (
          <div className="grid grid-cols-2 gap-4">
            <Field label="Gym name" hint="What members will see" className="col-span-2"><input className="input" required maxLength={60} value={f.gymName} onChange={set('gymName')} autoFocus /></Field>
            <Field label="Phone" className="col-span-2 sm:col-span-1"><input className="input" type="tel" required value={f.phone} onChange={set('phone')} /></Field>
            <Field label="City" className="col-span-2 sm:col-span-1"><input className="input" required value={f.city} onChange={set('city')} /></Field>
            <Field label="Address" className="col-span-2"><input className="input" value={f.address} onChange={set('address')} /></Field>
            <Field label="Registered business name (optional)" className="col-span-2 sm:col-span-1"><input className="input" value={f.businessName} onChange={set('businessName')} /></Field>
            <Field label="GSTIN (optional)" className="col-span-2 sm:col-span-1"><input className="input" maxLength={15} value={f.gstin} onChange={set('gstin')} /></Field>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-5">
            <div>
              <span className="mb-2 block text-xs font-medium text-muted">Brand colour</span>
              <div className="flex flex-wrap items-center gap-2.5">
                {COLORS.map((c) => <button type="button" key={c} onClick={() => setF({ ...f, primaryColor: c })} aria-label={c} className={`h-10 w-10 rounded-full border-2 ${f.primaryColor === c ? 'border-white' : 'border-transparent'}`} style={{ background: c }} />)}
                <input type="color" value={f.primaryColor} onChange={set('primaryColor')} className="h-10 w-12 cursor-pointer rounded-lg border border-line bg-transparent" aria-label="Custom colour" />
              </div>
            </div>
            <div>
              <span className="mb-2 block text-xs font-medium text-muted">Logo (optional)</span>
              <div className="flex items-center gap-3">
                <Button variant="outline" onClick={() => file.current?.click()}><Upload size={15} /> {f.logo ? 'Change logo' : 'Upload logo'}</Button>
                {f.logo && <Button variant="ghost" onClick={() => setF({ ...f, logo: null })}>Remove</Button>}
                <input ref={file} type="file" accept="image/*" hidden onChange={async (e) => { const c = e.target.files?.[0]; e.target.value = ''; if (c) try { const logo = await fileToAvatar(c, 256); setF((p) => ({ ...p, logo })); } catch (err) { toast((err as Error).message, 'bad'); } }} />
              </div>
            </div>
            <Field label="Tagline (optional)"><input className="input" maxLength={120} value={f.tagline} onChange={set('tagline')} placeholder="e.g. Stronger every day" /></Field>
            <div className="card p-5">
              <p className="eyebrow mb-3">Preview — what your members see</p>
              <Logo name={f.gymName || 'Your gym'} logo={f.logo} />
              {f.tagline && <p className="mt-2 text-sm text-muted">{f.tagline}</p>}
              <div className="mt-4 flex gap-2"><span className="btn btn-primary btn-sm">Check in</span><span className="rounded-full bg-accent/15 px-3 py-1.5 text-xs font-semibold text-accent">Active</span></div>
            </div>
            <p className="text-xs text-muted">You can change all of this later in Settings.</p>
          </div>
        )}

        {step === 2 && (
          <div className="grid gap-4">
            <Field label="Your name"><input className="input" required value={f.ownerName} onChange={set('ownerName')} autoFocus /></Field>
            <Field label="Email" hint="You'll sign in with this"><input className="input" type="email" required autoComplete="email" value={f.email} onChange={set('email')} /></Field>
            <Field label="Password" hint="At least 8 characters"><input className="input" type="password" required minLength={8} autoComplete="new-password" value={f.password} onChange={set('password')} /></Field>
            <Field label="Referral code (optional)" hint="From another gym owner who uses this platform"><input className="input uppercase" maxLength={20} value={f.referralCode} onChange={(e) => setF({ ...f, referralCode: e.target.value.toUpperCase() })} /></Field>
            <label className="flex items-start gap-3 text-sm text-muted"><input type="checkbox" required className="mt-0.5 h-4 w-4 accent-[var(--color-accent)]" checked={f.agree} onChange={(e) => setF({ ...f, agree: e.target.checked })} /> I confirm I'm authorised to register this gym, and I'm responsible for getting my members' consent for the data I store about them.</label>
          </div>
        )}

        <div className="mt-8 flex justify-between gap-3">
          {step > 0 ? <Button variant="outline" onClick={() => setStep(step - 1)}><ArrowLeft size={16} /> Back</Button> : <Link to="/login" className="btn btn-ghost">I already have an account</Link>}
          <Button type="submit" disabled={busy}>{step < 2 ? <>Next <ArrowRight size={16} /></> : busy ? 'Creating your gym…' : <><Check size={16} /> Create my gym</>}</Button>
        </div>
      </form>
    </div>
  );
}
