import { useApi } from '../../lib/ctx';
import type { Member } from '../../lib/types';
import { ErrorNote, Loading, PageHeader } from '../../components/ui';
import LogsPanel from '../../components/LogsPanel';

export default function DailyLogs() {
  const { data, error, loading, reload } = useApi<Member[]>('/members');
  return (
    <>
      <PageHeader title="Daily logs" subtitle="Workout, nutrition, water and sleep entries from members and trainers" />
      {error ? <ErrorNote message={error} onRetry={reload} /> : loading || !data ? <Loading /> : <LogsPanel members={data} />}
    </>
  );
}
