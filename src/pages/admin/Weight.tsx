import { useState } from 'react';
import { Scale } from 'lucide-react';
import { useApi } from '../../lib/ctx';
import type { Member } from '../../lib/types';
import { Empty, ErrorNote, Loading, PageHeader } from '../../components/ui';
import WeightPanel from '../../components/WeightPanel';

export default function WeightManagement() {
  const { data, error, loading, reload } = useApi<Member[]>('/members');
  const [id, setId] = useState('');
  const member = data?.find((m) => String(m.id) === id);

  return (
    <>
      <PageHeader title="Weight management" subtitle="Track weigh-ins, BMI and progress towards each member's goal" />
      {error ? <ErrorNote message={error} onRetry={reload} /> : loading || !data ? <Loading /> : (
        <>
          <select className="input mb-4 max-w-sm" value={id} onChange={(e) => setId(e.target.value)} aria-label="Member">
            <option value="">Choose a member…</option>
            {data.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
          {member ? <WeightPanel key={member.id} member={member} /> : <div className="card"><Empty icon={Scale} title="Pick a member" text="Choose a member above to see their weight history and record a weigh-in." /></div>}
        </>
      )}
    </>
  );
}
