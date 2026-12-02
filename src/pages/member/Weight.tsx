import { useApi, useAuth } from '../../lib/ctx';
import type { Member } from '../../lib/types';
import { ErrorNote, Loading, PageHeader } from '../../components/ui';
import WeightPanel from '../../components/WeightPanel';

export default function MemberWeight() {
  const { user } = useAuth();
  const { data, error, reload } = useApi<Member>(`/members/${user!.memberId}`);
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Weight" subtitle="Your weigh-ins, BMI and progress to goal" />
      {error ? <ErrorNote message={error} onRetry={reload} /> : !data ? <Loading /> : <WeightPanel member={data} />}
    </div>
  );
}
