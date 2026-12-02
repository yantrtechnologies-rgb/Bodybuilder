import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth, useToast } from '../lib/ctx';
import { Badge, Button, Field } from './ui';
import QR from './QR';

export default function PasswordForm() {
  const { changePassword } = useAuth();
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await changePassword(current, next);
      setCurrent('');
      setNext('');
      toast('Password changed');
    } catch (err) {
      toast((err as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <Field label="Current password"><input className="input" type="password" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>
      <Field label="New password" hint="At least 8 characters"><input className="input" type="password" required minLength={8} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
      <div className="sm:col-span-2"><Button type="submit" variant="outline" disabled={busy}>Change password</Button></div>
    </form>
  );
}

/** Turn two-step login (authenticator app codes) on or off for the signed-in account. */
export function TwoStepCard() {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const [setup, setSetup] = useState<{ secret: string; url: string } | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [turningOff, setTurningOff] = useState(false);
  const run = async (fn: () => Promise<unknown>, message: string) => {
    try { await fn(); await refresh(); toast(message); setSetup(null); setCode(''); setPassword(''); setTurningOff(false); } catch (e) { toast((e as Error).message, 'bad'); }
  };

  return (
    <section className="card p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold"><ShieldCheck size={18} className="text-accent" /> Two-step login</h2>
        <Badge tone={user!.mfa ? 'ok' : 'muted'}>{user!.mfa ? 'On' : 'Off'}</Badge>
      </div>
      <p className="mt-1 text-sm text-muted">After your password, sign-in also asks for a 6-digit code from an authenticator app (Google Authenticator, Microsoft Authenticator, Authy). Recommended for owners and managers.</p>

      {user!.mfa ? (
        turningOff ? (
          <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); run(() => api.post('/auth/mfa/disable', { password }), 'Two-step login turned off'); }}>
            <Field label="Confirm with your password" className="min-w-52 flex-1"><input className="input" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
            <Button type="submit" variant="danger">Turn off</Button><Button variant="ghost" onClick={() => setTurningOff(false)}>Cancel</Button>
          </form>
        ) : <Button variant="outline" className="mt-4" onClick={() => setTurningOff(true)}>Turn off…</Button>
      ) : !setup ? (
        <Button className="mt-4" onClick={async () => { try { setSetup(await api.post('/auth/mfa/setup')); } catch (e) { toast((e as Error).message, 'bad'); } }}>Set up</Button>
      ) : (
        <form className="mt-4 flex flex-wrap items-start gap-5" onSubmit={(e) => { e.preventDefault(); run(() => api.post('/auth/mfa/enable', { code }), 'Two-step login is on'); }}>
          <QR value={setup.url} size={150} />
          <div className="min-w-56 flex-1 space-y-3">
            <p className="text-sm">1. Scan this with your authenticator app, or type the key: <span className="break-all font-mono text-xs text-muted">{setup.secret}</span></p>
            <Field label="2. Enter the 6-digit code it shows"><input className="input max-w-44 text-center font-mono text-lg tracking-[0.3em]" inputMode="numeric" maxLength={7} required value={code} onChange={(e) => setCode(e.target.value)} /></Field>
            <div className="flex gap-2"><Button type="submit">Turn on</Button><Button variant="ghost" onClick={() => setSetup(null)}>Cancel</Button></div>
            <p className="text-xs text-muted">If you lose your phone, {user!.role === 'owner' ? 'platform support can issue you a reset link' : user!.role === 'super_admin' ? 'access must be restored directly in the database — keep the key above somewhere safe' : 'your gym owner can reset this for you'}.</p>
          </div>
        </form>
      )}
    </section>
  );
}
