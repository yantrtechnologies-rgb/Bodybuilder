import { useState } from 'react';
import { Dumbbell, Pencil, Plus, Trash2, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useApi, useToast } from '../../lib/ctx';
import type { Exercise, Member, Workout } from '../../lib/types';
import { cx } from '../../lib/utils';
import { Button, Confirm, Empty, ErrorNote, Field, Loading, Modal, PageHeader } from '../../components/ui';
import WorkoutCard, { WEEKDAYS } from '../../components/WorkoutCard';

interface Draft { id?: number; title: string; level: string; focus: string; days: string[]; notes: string; memberId: string; exercises: { name: string; sets: string; reps: string }[] }
const blank: Draft = { title: '', level: 'Beginner', focus: '', days: [], notes: '', memberId: '', exercises: [{ name: '', sets: '3', reps: '10' }] };

export default function Workouts() {
  const toast = useToast();
  const { data, error, loading, reload } = useApi<Workout[]>('/workouts');
  const members = useApi<Member[]>('/members');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [removing, setRemoving] = useState<Workout | null>(null);
  const [busy, setBusy] = useState(false);

  const edit = (w: Workout) => setDraft({
    id: w.id, title: w.title, level: w.level ?? '', focus: w.focus ?? '', notes: w.notes ?? '', memberId: w.memberId ? String(w.memberId) : '',
    days: (w.days ?? '').split(',').filter(Boolean),
    exercises: w.exercises.length ? w.exercises.map((e: Exercise) => ({ name: e.name, sets: e.sets?.toString() ?? '', reps: e.reps ?? '' })) : blank.exercises,
  });
  const patch = (p: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...p } : d));
  const patchExercise = (i: number, p: Partial<Draft['exercises'][number]>) => setDraft((d) => (d ? { ...d, exercises: d.exercises.map((e, n) => (n === i ? { ...e, ...p } : e)) } : d));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setBusy(true);
    try {
      const body = { ...draft, days: WEEKDAYS.filter((d) => draft.days.includes(d)).join(',') };
      if (draft.id) await api.put(`/workouts/${draft.id}`, body); else await api.post('/workouts', body);
      toast('Workout saved');
      setDraft(null);
      reload();
    } catch (err) {
      toast((err as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!removing) return;
    try { await api.del(`/workouts/${removing.id}`); toast('Workout deleted'); setRemoving(null); reload(); } catch (e) { toast((e as Error).message, 'bad'); }
  };

  if (error) return <ErrorNote message={error} onRetry={reload} />;

  return (
    <>
      <PageHeader title="Workout schedules" subtitle="Programmes for everyone, or assigned to one member"
        actions={<Button onClick={() => setDraft(blank)}><Plus size={16} /> New workout</Button>} />

      {loading ? <Loading /> : !data?.length ? (
        <div className="card"><Empty icon={Dumbbell} title="No workouts yet" text="Create a programme and members will see it in their portal." action={<Button onClick={() => setDraft(blank)}>Create workout</Button>} /></div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.map((w) => (
            <WorkoutCard key={w.id} workout={w} actions={<>
              <button onClick={() => edit(w)} className="rounded-lg p-2 text-muted hover:bg-white/5 hover:text-ink" aria-label="Edit"><Pencil size={15} /></button>
              <button onClick={() => setRemoving(w)} className="rounded-lg p-2 text-muted hover:bg-white/5 hover:text-bad" aria-label="Delete"><Trash2 size={15} /></button>
            </>} />
          ))}
        </div>
      )}

      <Modal open={Boolean(draft)} onClose={() => setDraft(null)} wide title={draft?.id ? 'Edit workout' : 'New workout'}
        footer={<><Button variant="outline" onClick={() => setDraft(null)}>Cancel</Button><Button type="submit" form="workout-form" disabled={busy}>{busy ? 'Saving…' : 'Save workout'}</Button></>}
      >
        {draft && (
          <form id="workout-form" onSubmit={submit} className="grid grid-cols-2 gap-4">
            <Field label="Title" className="col-span-2 sm:col-span-1"><input className="input" required value={draft.title} onChange={(e) => patch({ title: e.target.value })} placeholder="e.g. Push day" /></Field>
            <Field label="Level" className="col-span-2 sm:col-span-1">
              <select className="input" value={draft.level} onChange={(e) => patch({ level: e.target.value })}><option>Beginner</option><option>Intermediate</option><option>Advanced</option></select>
            </Field>
            <Field label="Focus" className="col-span-2"><input className="input" value={draft.focus} onChange={(e) => patch({ focus: e.target.value })} placeholder="e.g. Chest, shoulders, triceps" /></Field>
            <Field label="Assigned to" className="col-span-2">
              <select className="input" value={draft.memberId} onChange={(e) => patch({ memberId: e.target.value })}>
                <option value="">Everyone</option>
                {(members.data ?? []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </Field>
            <div className="col-span-2">
              <span className="mb-1.5 block text-xs font-medium text-muted">Days</span>
              <div className="flex gap-1.5">
                {WEEKDAYS.map((d) => (
                  <button type="button" key={d} onClick={() => patch({ days: draft.days.includes(d) ? draft.days.filter((x) => x !== d) : [...draft.days, d] })}
                    className={cx('h-10 flex-1 rounded-lg border text-xs font-semibold', draft.days.includes(d) ? 'border-accent bg-accent/15 text-accent' : 'border-line text-muted')}>{d}</button>
                ))}
              </div>
            </div>
            <div className="col-span-2">
              <span className="mb-1.5 block text-xs font-medium text-muted">Exercises</span>
              <div className="space-y-2">
                {draft.exercises.map((ex, i) => (
                  <div key={i} className="flex gap-2">
                    <input className="input min-w-0 flex-1" placeholder="Exercise" value={ex.name} onChange={(e) => patchExercise(i, { name: e.target.value })} />
                    <input className="input w-16 px-2 text-center" placeholder="Sets" inputMode="numeric" value={ex.sets} onChange={(e) => patchExercise(i, { sets: e.target.value })} aria-label="Sets" />
                    <input className="input w-20 px-2 text-center" placeholder="Reps" value={ex.reps} onChange={(e) => patchExercise(i, { reps: e.target.value })} aria-label="Reps" />
                    <button type="button" onClick={() => patch({ exercises: draft.exercises.filter((_, n) => n !== i) })} className="rounded-lg px-2 text-muted hover:text-bad" aria-label="Remove exercise"><X size={16} /></button>
                  </div>
                ))}
              </div>
              <Button size="sm" variant="ghost" className="mt-2" onClick={() => patch({ exercises: [...draft.exercises, { name: '', sets: '3', reps: '10' }] })}><Plus size={14} /> Add exercise</Button>
            </div>
            <Field label="Notes" className="col-span-2"><textarea className="input" rows={2} value={draft.notes} onChange={(e) => patch({ notes: e.target.value })} placeholder="Warm-up, rest times, form cues…" /></Field>
          </form>
        )}
      </Modal>

      <Confirm open={Boolean(removing)} onClose={() => setRemoving(null)} onConfirm={remove} title={`Delete “${removing?.title ?? ''}”?`} message="Members will no longer see this workout in their portal." />
    </>
  );
}
