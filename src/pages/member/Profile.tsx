import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Camera, LogOut } from 'lucide-react';
import { api } from '../../lib/api';
import { useApi, useAuth, useToast } from '../../lib/ctx';
import type { Member } from '../../lib/types';
import { fileToAvatar, fmtDate } from '../../lib/utils';
import { Avatar, Button, ErrorNote, Field, Loading, PageHeader } from '../../components/ui';
import { GOALS } from '../../components/MemberForm';
import PasswordForm from '../../components/PasswordForm';

export default function MemberProfile() {
  const { user, logout, has } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const { data: m, error, reload } = useApi<Member>(`/members/${user!.memberId}`);
  const file = useRef<HTMLInputElement>(null);
  const [f, setF] = useState({ phone: '', address: '', emergencyContact: '', goal: '', height: '', goalWeight: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (m) setF({ phone: m.phone ?? '', address: m.address ?? '', emergencyContact: m.emergencyContact ?? '', goal: m.goal ?? '', height: m.height?.toString() ?? '', goalWeight: m.goalWeight?.toString() ?? '' });
  }, [m]);

  const save = async (body: Record<string, unknown>, message: string) => {
    setBusy(true);
    try { await api.put(`/members/${user!.memberId}`, body); toast(message); reload(); } catch (e) { toast((e as Error).message, 'bad'); } finally { setBusy(false); }
  };
  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0];
    e.target.value = '';
    if (!chosen) return;
    try { await save({ avatar: await fileToAvatar(chosen) }, 'Photo updated'); } catch (err) { toast((err as Error).message, 'bad'); }
  };
  const set = (key: keyof typeof f) => (e: { target: { value: string } }) => setF((prev) => ({ ...prev, [key]: e.target.value }));

  if (error) return <ErrorNote message={error} onRetry={reload} />;
  if (!m) return <Loading />;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader title="Profile" />

      <section className="card flex items-center gap-4 p-5">
        <button onClick={() => file.current?.click()} className="relative shrink-0" aria-label="Change profile photo">
          <Avatar name={m.name} src={m.avatar} size={76} />
          <span className="absolute -bottom-1 -right-1 rounded-full border-2 border-surface bg-accent p-1.5 text-[var(--color-on-accent)]"><Camera size={13} /></span>
        </button>
        <input ref={file} type="file" accept="image/*" hidden onChange={pick} />
        <div className="min-w-0">
          <h2 className="display truncate text-xl">{m.name}</h2>
          <p className="truncate text-sm text-muted">{m.email}</p>
          <p className="mt-1 text-xs text-muted">{m.code} · member since {fmtDate(m.joinedAt)}</p>
          {m.avatar && <button onClick={() => save({ avatar: null }, 'Photo removed')} className="mt-1 text-xs font-medium text-muted underline underline-offset-2 hover:text-ink">Remove photo</button>}
        </div>
      </section>

      <section className="card p-5">
        <h2 className="mb-4 font-semibold">Your details</h2>
        <form className="grid grid-cols-2 gap-4" onSubmit={(e) => { e.preventDefault(); save(f, 'Profile saved'); }}>
          <Field label="Phone" className="col-span-2 sm:col-span-1"><input className="input" type="tel" value={f.phone} onChange={set('phone')} /></Field>
          <Field label="Goal" className="col-span-2 sm:col-span-1">
            <select className="input" value={f.goal} onChange={set('goal')}><option value="">—</option>{GOALS.map((g) => <option key={g}>{g}</option>)}</select>
          </Field>
          <Field label="Height (cm)"><input className="input" type="number" min="50" max="260" inputMode="decimal" value={f.height} onChange={set('height')} /></Field>
          <Field label="Goal weight (kg)"><input className="input" type="number" min="20" max="400" step="0.1" inputMode="decimal" value={f.goalWeight} onChange={set('goalWeight')} /></Field>
          <Field label="Address" className="col-span-2"><input className="input" value={f.address} onChange={set('address')} /></Field>
          <Field label="Emergency contact" className="col-span-2"><input className="input" value={f.emergencyContact} onChange={set('emergencyContact')} placeholder="Name and phone" /></Field>
          <div className="col-span-2"><Button type="submit" disabled={busy}>Save details</Button></div>
        </form>
        <p className="mt-4 text-xs text-muted">To change your name, email or membership, speak to the front desk.</p>
      </section>

      <section className="card p-5">
        <h2 className="font-semibold">WhatsApp messages</h2>
        <label className="mt-3 flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--color-accent)]" checked={m.whatsappOptIn} disabled={busy} onChange={(e) => save({ whatsappOptIn: e.target.checked }, e.target.checked ? 'WhatsApp messages on' : 'WhatsApp messages off')} />
          <span>Send my payment reminders, receipts and membership notices on WhatsApp{m.phone ? <> to <span className="text-ink">{m.phone}</span></> : null}.<span className="block text-xs text-muted">{m.phone ? 'Everything also stays here in the app. You can also reply STOP to any message.' : 'Add your phone number above first.'}</span></span>
        </label>
      </section>

      <section className="card p-5">
        <h2 className="font-semibold">SMS messages</h2>
        <label className="mt-3 flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--color-accent)]" checked={m.smsOptIn} disabled={busy} onChange={(e) => save({ smsOptIn: e.target.checked }, e.target.checked ? 'SMS messages on' : 'SMS messages off')} />
          <span>Send my payment reminders, receipts and membership notices by SMS{m.phone ? <> to <span className="text-ink">{m.phone}</span></> : null}.<span className="block text-xs text-muted">{m.phone ? 'Everything also stays here in the app. Untick this any time to stop them.' : 'Add your phone number above first.'}</span></span>
        </label>
      </section>

      <section className="card p-5">
        <h2 className="mb-4 font-semibold">Password</h2>
        <PasswordForm />
      </section>

      {has('equipment') && <FaultReport />}

      <Button variant="danger" className="w-full" onClick={() => { logout(); navigate('/login'); }}><LogOut size={16} /> Sign out</Button>
    </div>
  );
}

function FaultReport() {
  const toast = useToast();
  const { data } = useApi<{ id: number; name: string }[]>('/equipment');
  const [id, setId] = useState('');
  const [note, setNote] = useState('');
  if (!data?.length) return null;
  return (
    <section className="card p-5">
      <h2 className="font-semibold">Something broken?</h2>
      <p className="mb-4 text-xs text-muted">Tell the gym about faulty equipment so it gets fixed.</p>
      <form className="grid gap-3 sm:grid-cols-[12rem_1fr_auto]" onSubmit={async (e) => { e.preventDefault(); try { await api.post(`/equipment/${id}/logs`, { note }); toast('Thanks — the gym has been told'); setId(''); setNote(''); } catch (err) { toast((err as Error).message, 'bad'); } }}>
        <select className="input" required value={id} onChange={(e) => setId(e.target.value)} aria-label="Equipment"><option value="">Which one?</option>{data.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <input className="input" required maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What's wrong with it?" aria-label="Problem" />
        <Button type="submit" variant="outline">Report</Button>
      </form>
    </section>
  );
}
