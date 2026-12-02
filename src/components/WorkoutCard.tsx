import type { ReactNode } from 'react';
import type { Workout } from '../lib/types';
import { Badge } from './ui';

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function WorkoutCard({ workout, actions, highlight }: { workout: Workout; actions?: ReactNode; highlight?: boolean }) {
  const days = (workout.days ?? '').split(',').filter(Boolean);
  return (
    <article className={`card flex flex-col p-5 ${highlight ? 'border-accent/40' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="display truncate text-lg">{workout.title}</h3>
          {workout.focus && <p className="mt-0.5 text-sm text-muted">{workout.focus}</p>}
        </div>
        {actions && <div className="-mr-2 -mt-1 flex shrink-0">{actions}</div>}
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {workout.level && <Badge tone="accent">{workout.level}</Badge>}
        {workout.memberName && <Badge tone="info">For {workout.memberName}</Badge>}
        {highlight && <Badge tone="ok">Today</Badge>}
      </div>
      <div className="mt-3 flex gap-1">
        {WEEKDAYS.map((d) => (
          <span key={d} className={`flex h-7 flex-1 items-center justify-center rounded-md text-[10px] font-semibold ${days.includes(d) ? 'bg-accent/15 text-accent' : 'bg-white/5 text-muted/60'}`}>{d[0]}</span>
        ))}
      </div>
      {workout.exercises.length > 0 && (
        <ol className="mt-4 space-y-2 border-t border-line pt-4 text-sm">
          {workout.exercises.map((e, i) => (
            <li key={i} className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate"><span className="mr-2 text-xs tabular-nums text-muted">{i + 1}</span>{e.name}</span>
              <span className="shrink-0 text-xs tabular-nums text-muted">{[e.sets && `${e.sets} sets`, e.reps].filter(Boolean).join(' × ')}</span>
            </li>
          ))}
        </ol>
      )}
      {workout.notes && <p className="mt-4 border-t border-line pt-3 text-sm text-muted">{workout.notes}</p>}
    </article>
  );
}
