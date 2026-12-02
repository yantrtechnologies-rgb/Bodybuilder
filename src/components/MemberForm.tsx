import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useApi, useToast } from '../lib/ctx';
import type { Branch, Member, Staff } from '../lib/types';
import { Button, Field, Modal } from './ui';

export const GOALS = ['General fitness', 'Fat loss', 'Muscle gain', 'Strength', 'Endurance', 'Toning', 'Flexibility', 'Powerlifting'];

const blank = {
  name: '', email: '', phone: '', gender: '', dob: '', address: '', emergencyContact: '', goal: '', notes: '', healthNotes: '',
  height: '', goalWeight: '', trainerId: '', branchId: '', startDate: '', endDate: '',
};

/** Add or edit a member. A new member gets their membership ID automatically; the plan is chosen in the next step. */
export default function MemberForm({ target, onClose, onSaved }: { target: Member | 'new' | null; onClose: () => void; onSaved: (m: Member, created: boolean) => void }) {
  const toast = useToast();
  const staff = useApi<Staff[]>(target ? '/staff' : null);
  const branches = useApi<Branch[]>(target ? '/branches' : null);
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [wa, setWa] = useState(false);
  const [sms, setSms] = useState(false);
  const editing = target && target !== 'new' ? target : null;

  useEffect(() => {
    if (!target) return;
    setWa(target !== 'new' && target.whatsappOptIn);
    setSms(target !== 'new' && target.smsOptIn);
    if (target === 'new') return setF(blank);
    const src = target as unknown as Record<string, unknown>;
    setF(Object.fromEntries(Object.keys(blank).map((k) => [k, src[k] == null ? '' : String(src[k])])) as typeof blank);
  }, [target]);

  const set = (key: keyof typeof blank) => (e: { target: { value: string } }) => setF((prev) => ({ ...prev, [key]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { startDate, endDate, ...profile } = f;
      const saved = editing ? await api.put<Member>(`/members/${editing.id}`, { ...profile, startDate, endDate, whatsappOptIn: wa, smsOptIn: sms }) : await api.post<Member>('/members', { ...profile, whatsappOptIn: wa, smsOptIn: sms });
      toast(editing ? 'Member updated' : `${saved.name} added · ID ${saved.code}`);
      onSaved(saved, !editing);
      onClose();
    } catch (err) {
      toast((err as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };

  const trainers = (staff.data ?? []).filter((s) => s.role === 'trainer');
  return (
    <Modal open={Boolean(target)} onClose={onClose} wide title={editing ? `Edit ${editing.name}` : 'Add member'}
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" form="member-form" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Add member'}</Button></>}
    >
      <form id="member-form" onSubmit={submit} className="grid grid-cols-2 gap-4">
        <Field label="Full name" className="col-span-2 sm:col-span-1"><input className="input" required value={f.name} onChange={set('name')} autoFocus={!editing} /></Field>
        <Field label="Phone" className="col-span-2 sm:col-span-1"><input className="input" type="tel" value={f.phone} onChange={set('phone')} /></Field>
        <label className="col-span-2 flex items-start gap-3 rounded-xl border border-line p-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--color-accent)]" checked={wa} onChange={(e) => setWa(e.target.checked)} />
          <span>The member agrees to receive payment reminders, receipts and membership notices on WhatsApp at this number.<span className="block text-xs text-muted">Tick only if they said yes. They can stop any time by replying STOP or from their profile.</span></span>
        </label>
        <label className="col-span-2 flex items-start gap-3 rounded-xl border border-line p-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--color-accent)]" checked={sms} onChange={(e) => setSms(e.target.checked)} />
          <span>The member agrees to receive payment reminders, receipts and membership notices by SMS at this number.<span className="block text-xs text-muted">Tick only if they said yes. They can switch it off from their profile or at the front desk.</span></span>
        </label>
        <Field label="Email" hint="Becomes the member's app login" className="col-span-2 sm:col-span-1"><input className="input" type="email" value={f.email} onChange={set('email')} /></Field>
        <Field label="Date of birth"><input className="input" type="date" value={f.dob} onChange={set('dob')} /></Field>
        <Field label="Gender">
          <select className="input" value={f.gender} onChange={set('gender')}><option value="">—</option><option>Male</option><option>Female</option><option>Other</option></select>
        </Field>
        <Field label="Goal" className="col-span-2 sm:col-span-1">
          <select className="input" value={f.goal} onChange={set('goal')}><option value="">—</option>{[...new Set([...GOALS, f.goal].filter(Boolean))].map((g) => <option key={g}>{g}</option>)}</select>
        </Field>
        <Field label="Trainer" className="col-span-2 sm:col-span-1">
          <select className="input" value={f.trainerId} onChange={set('trainerId')}><option value="">Not assigned</option>{trainers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
        </Field>
        {(branches.data?.length ?? 0) > 1 && (
          <Field label="Branch" className="col-span-2">
            <select className="input" value={f.branchId} onChange={set('branchId')}>{!editing && <option value="">Default</option>}{branches.data!.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
          </Field>
        )}
        <Field label="Height (cm)"><input className="input" type="number" inputMode="decimal" min="50" max="260" value={f.height} onChange={set('height')} /></Field>
        <Field label="Goal weight (kg)"><input className="input" type="number" inputMode="decimal" step="0.1" min="20" max="400" value={f.goalWeight} onChange={set('goalWeight')} /></Field>
        <Field label="Address" className="col-span-2 sm:col-span-1"><input className="input" value={f.address} onChange={set('address')} /></Field>
        <Field label="Emergency contact" className="col-span-2 sm:col-span-1"><input className="input" value={f.emergencyContact} onChange={set('emergencyContact')} placeholder="Name and phone" /></Field>
        <Field label="Health declaration (optional)" hint="Only record what the member has chosen to share" className="col-span-2"><textarea className="input" rows={2} value={f.healthNotes} onChange={set('healthNotes')} /></Field>
        <Field label="Internal notes" hint="Visible to staff only" className="col-span-2"><textarea className="input" rows={2} value={f.notes} onChange={set('notes')} /></Field>
        {editing && (
          <>
            <p className="eyebrow col-span-2 mt-2">Membership dates — manual correction</p>
            <Field label="Start date"><input className="input" type="date" value={f.startDate} onChange={set('startDate')} /></Field>
            <Field label="Expiry date" hint="To bill a renewal, use Renew instead"><input className="input" type="date" value={f.endDate} onChange={set('endDate')} /></Field>
          </>
        )}
      </form>
    </Modal>
  );
}
