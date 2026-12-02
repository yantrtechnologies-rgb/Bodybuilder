import { Dumbbell } from 'lucide-react';
import { useApi } from '../../lib/ctx';
import type { Workout } from '../../lib/types';
import { Empty, ErrorNote, Loading, PageHeader } from '../../components/ui';
import WorkoutCard from '../../components/WorkoutCard';

export default function MemberWorkouts() {
  const { data, error, loading, reload } = useApi<Workout[]>('/workouts');
  const weekday = new Date().toLocaleDateString('en-GB', { weekday: 'short' });
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Workouts" subtitle="Programmes from your trainers" />
      {error ? <ErrorNote message={error} onRetry={reload} /> : loading ? <Loading /> : !data?.length ? (
        <div className="card"><Empty icon={Dumbbell} title="No workouts yet" text="Your trainer hasn't published a programme yet." /></div>
      ) : (
        <div className="space-y-3">{data.map((w) => <WorkoutCard key={w.id} workout={w} highlight={(w.days ?? '').split(',').includes(weekday)} />)}</div>
      )}
    </div>
  );
}
