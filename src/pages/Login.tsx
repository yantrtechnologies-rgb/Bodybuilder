import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useAuth, useMeta } from '../lib/ctx';
import { homeFor } from '../App';
import { Button, Field, Loading, Segmented } from '../components/ui';
import { Logo } from '../components/Layout';

// One-tap sample accounts, shown only while developing locally (stripped from production builds).
const DEMO = import.meta.env.DEV
  ? [['Platform admin', 'admin@bodybuilder.app', 'admin1234'], ['Gym owner', 'owner@ironforge.demo'], ['Receptionist', 'desk@ironforge.demo'], ['Trainer', 'trainer@ironforge.demo'], ['Member', 'member@ironforge.demo'], ['Second gym owner', 'owner@zenflow.demo']]
    .map(([label, email, password = 'demo1234']) => ({ label, email, password }))
  : [];

export default function Login() {
  const { user, ready, login, activate } = useAuth();
  const { platformName: gymName } = useMeta();
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!ready) return <div className="min-h-dvh"><Loading /></div>;
  if (user) return <Navigate to={homeFor(user.role)} replace />;

  const go = async (e?: React.FormEvent, creds?: { email: string; password: string }) => {
    e?.preventDefault();
    setBusy(true);
    setError('');
    try {
      const u = await (mode === 'register' && !creds ? activate : login)(creds?.email ?? email, creds?.password ?? password);
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from && (from.startsWith('/checkin/') || from.startsWith('/invoice/')) ? from : homeFor(u.role), { replace: true });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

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
          <h1 className="display text-3xl">{mode === 'login' ? 'Welcome back' : 'Activate your account'}</h1>
          <p className="mt-2 text-sm text-muted">{mode === 'login' ? 'Gym owners, staff and members all sign in here.' : 'For members: use the email your gym has on your membership, then choose a password.'}</p>

          <div className="mt-6"><Segmented value={mode} onChange={(v) => { setMode(v); setError(''); }} options={[{ value: 'login', label: 'Sign in' }, { value: 'register', label: 'Member — first time' }]} /></div>

          <form onSubmit={go} className="mt-6 space-y-4">
            <Field label="Email"><input className="input" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
            <Field label={mode === 'login' ? 'Password' : 'Choose a password'} hint={mode === 'register' ? 'At least 8 characters' : undefined}>
              <input className="input" type="password" required minLength={mode === 'register' ? 8 : undefined} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            {error && <p role="alert" className="rounded-xl border border-bad/30 bg-bad/10 px-3.5 py-2.5 text-sm text-bad">{error}</p>}
            <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Activate account'} {!busy && <ArrowRight size={16} />}</Button>
          </form>

          <p className="mt-6 text-center text-sm text-muted">Own a gym? <Link to="/register" className="font-medium text-accent">Start a free trial</Link></p>

          {DEMO.length > 0 && (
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
