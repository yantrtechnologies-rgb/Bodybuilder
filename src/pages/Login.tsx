import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Check } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth, useMeta } from '../lib/ctx';
import { homeFor } from '../App';
import { Button, Field, Loading, Segmented } from '../components/ui';
import { Logo } from '../components/Layout';

// One-tap sample accounts, shown only while developing locally (stripped from production builds).
const DEMO = import.meta.env.DEV
  ? [['Platform admin', 'admin@bodybuilder.app', 'admin1234'], ['Gym owner', 'owner@ironforge.demo'], ['Receptionist', 'desk@ironforge.demo'], ['Trainer', 'trainer@ironforge.demo'], ['Member', 'member@ironforge.demo'], ['Second gym owner', 'owner@zenflow.demo']]
    .map(([label, email, password = 'demo1234']) => ({ label, email, password }))
  : [];

type Mode = 'login' | 'register' | 'forgot';

export default function Login() {
  const { user, ready, login, activate } = useAuth();
  const { platformName: gymName } = useMeta();
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [needCode, setNeedCode] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState<{ emailConfigured: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  if (!ready) return <div className="min-h-dvh"><Loading /></div>;
  if (user) return <Navigate to={homeFor(user.role)} replace />;

  const go = async (e?: React.FormEvent, creds?: { email: string; password: string }) => {
    e?.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (mode === 'forgot' && !creds) {
        setSent(await api.post<{ emailConfigured: boolean }>('/auth/forgot', { email }));
        setBusy(false);
        return;
      }
      const u = mode === 'register' && !creds ? await activate(email, password) : await login(creds?.email ?? email, creds?.password ?? password, needCode ? code : undefined);
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from && (from.startsWith('/checkin/') || from.startsWith('/invoice/')) ? from : homeFor(u.role), { replace: true });
    } catch (err) {
      if ((err as { mfaRequired?: boolean }).mfaRequired) { if (creds) { setEmail(creds.email); setPassword(creds.password); } setNeedCode(true); if (needCode) setError((err as Error).message); }
      else setError((err as Error).message);
      setBusy(false);
    }
  };
  const switchTo = (m: Mode) => { setMode(m); setError(''); setSent(null); setNeedCode(false); setCode(''); };

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <aside className="relative hidden overflow-hidden border-r border-line bg-surface p-12 lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -left-24 top-1/3 h-96 w-96 rounded-full bg-accent/20 blur-[110px]" />
        <Link to="/" className="relative"><Logo name={gymName} /></Link>
        <div className="relative">
          <p className="display text-5xl uppercase leading-[0.95] xl:text-6xl">Show up.<br />Check in.<br /><span className="text-accent">Get stronger.</span></p>
          <p className="mt-6 max-w-sm text-muted">Memberships, billing, attendance, leads and member progress — one platform for the owner, the front desk, trainers and every member.</p>
        </div>
        <p className="relative text-xs text-muted">© {new Date().getFullYear()} {gymName}</p>
      </aside>

      <main className="safe-top flex flex-col justify-center px-5 py-10 sm:px-12">
        <div className="mx-auto w-full max-w-sm">
          <Link to="/" className="mb-10 inline-block lg:hidden"><Logo name={gymName} /></Link>
          <h1 className="display text-3xl">{mode === 'login' ? (needCode ? 'Two-step login' : 'Welcome back') : mode === 'register' ? 'Activate your account' : 'Reset your password'}</h1>
          <p className="mt-2 text-sm text-muted">
            {mode === 'login' ? (needCode ? 'Open your authenticator app and enter the 6-digit code for this account.' : 'Gym owners, staff and members all sign in here.')
              : mode === 'register' ? 'For members: use the email your gym has on your membership, then choose a password.'
                : "Enter your email and we'll send a link to choose a new password."}
          </p>

          {mode !== 'forgot' && !needCode && <div className="mt-6"><Segmented<Mode> value={mode} onChange={switchTo} options={[{ value: 'login', label: 'Sign in' }, { value: 'register', label: 'Member — first time' }]} /></div>}

          {sent ? (
            <div className="card mt-6 p-5 text-sm">
              <p className="flex items-center gap-2 font-semibold"><Check size={16} className="text-ok" /> Request received</p>
              <p className="mt-2 text-muted">{sent.emailConfigured
                ? 'If that email has an account, a reset link is on its way. It works once and expires in an hour.'
                : 'Email delivery is not set up on this platform yet, so no link could be sent. Ask your gym owner (staff), your front desk (members) or platform support (owners) for a reset link.'}</p>
              <Button variant="outline" className="mt-4" onClick={() => switchTo('login')}>Back to sign in</Button>
            </div>
          ) : (
            <form onSubmit={go} className="mt-6 space-y-4">
              {!needCode && <Field label="Email"><input className="input" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>}
              {mode !== 'forgot' && !needCode && (
                <Field label={mode === 'login' ? 'Password' : 'Choose a password'} hint={mode === 'register' ? 'At least 8 characters' : undefined}>
                  <input className="input" type="password" required minLength={mode === 'register' ? 8 : undefined} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
                </Field>
              )}
              {needCode && <Field label="6-digit code"><input className="input text-center font-mono text-xl tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required autoFocus value={code} onChange={(e) => setCode(e.target.value)} /></Field>}
              {error && <p role="alert" className="rounded-xl border border-bad/30 bg-bad/10 px-3.5 py-2.5 text-sm text-bad">{error}</p>}
              <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? (needCode ? 'Verify' : 'Sign in') : mode === 'register' ? 'Activate account' : 'Send reset link'} {!busy && <ArrowRight size={16} />}</Button>
              <p className="text-center text-sm">
                {mode === 'login' && !needCode && <button type="button" onClick={() => switchTo('forgot')} className="text-muted underline-offset-4 hover:text-ink hover:underline">Forgot password?</button>}
                {(mode === 'forgot' || needCode) && <button type="button" onClick={() => switchTo('login')} className="text-muted underline-offset-4 hover:text-ink hover:underline">Back to sign in</button>}
              </p>
            </form>
          )}

          <p className="mt-6 text-center text-sm text-muted">New here? <a href="/guide/" target="_blank" rel="noopener" className="font-medium text-accent">Read the user guide</a></p>
          {mode === 'login' && !needCode && <p className="mt-2 text-center text-sm text-muted">Own a gym? <Link to="/register" className="font-medium text-accent">Start a free trial</Link></p>}

          {DEMO.length > 0 && mode === 'login' && !needCode && (
            <div className="mt-8 rounded-2xl border border-dashed border-line p-4">
              <p className="eyebrow mb-3">Local development — sample accounts</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {DEMO.map((d) => <Button key={d.label} variant="outline" size="sm" disabled={busy} onClick={() => go(undefined, d)}>{d.label}</Button>)}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

/** Where a reset link lands (from an email, or handed over by an owner or platform support). */
export function ResetPassword() {
  const [params] = useSearchParams();
  const { platformName } = useMeta();
  const [password, setPassword] = useState('');
  const [state, setState] = useState<'form' | 'done'>('form');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try { await api.post('/auth/reset', { token: params.get('token'), password }); setState('done'); } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="safe-top mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center px-5 py-10">
      <Link to="/" className="mb-10"><Logo name={platformName} /></Link>
      {state === 'done' ? (
        <>
          <h1 className="display text-3xl">Password changed</h1>
          <p className="mt-2 text-sm text-muted">You can now sign in with your new password.</p>
          <Link to="/login" className="btn btn-primary mt-6">Go to sign in</Link>
        </>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <h1 className="display text-3xl">Choose a new password</h1>
          <Field label="New password" hint="At least 8 characters"><input className="input" type="password" required minLength={8} autoComplete="new-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          {error && <p role="alert" className="rounded-xl border border-bad/30 bg-bad/10 px-3.5 py-2.5 text-sm text-bad">{error}</p>}
          <Button type="submit" className="w-full" disabled={busy || !params.get('token')}>{busy ? 'Saving…' : 'Save new password'}</Button>
          {!params.get('token') && <p className="text-sm text-bad">This link is incomplete. Open the full link you were sent.</p>}
        </form>
      )}
    </div>
  );
}
