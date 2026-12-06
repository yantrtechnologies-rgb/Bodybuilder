import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CircleCheck, CircleX } from 'lucide-react';
import { api } from '../lib/api';
import { buzz } from '../lib/native';
import { useAuth } from '../lib/ctx';
import type { Attendance } from '../lib/types';
import { fmtTime } from '../lib/utils';
import { Loading } from '../components/ui';
import { homeFor } from '../App';

/** Where the gym's entrance QR code leads: a signed-in member is checked in straight away. */
export default function Checkin() {
  const { token } = useParams();
  const { user, gym } = useAuth();
  const [state, setState] = useState<{ ok: true; row: Attendance } | { ok: false; message: string } | null>(null);

  useEffect(() => {
    if (user!.role !== 'member') return setState({ ok: false, message: 'This QR code is for members. Staff check members in from the Attendance page.' });
    let live = true;
    api.post<Attendance>('/attendance/self', { token })
      .then((row) => { if (live) { setState({ ok: true, row }); buzz('SUCCESS'); } })
      .catch((e: Error) => { if (live) { setState({ ok: false, message: e.message }); buzz('ERROR'); } });
    return () => { live = false; };
  }, [token, user]);

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-6 text-center">
      {!state ? <Loading label="Checking you in…" /> : state.ok ? (
        <>
          <span className="animate-rise flex h-24 w-24 items-center justify-center rounded-full bg-ok/15 text-ok"><CircleCheck size={52} /></span>
          <h1 className="display mt-6 text-3xl">You're checked in</h1>
          <p className="mt-2 text-muted">{gym?.name} · {fmtTime(state.row.checkIn)}. Have a great session.</p>
        </>
      ) : (
        <>
          <span className="flex h-24 w-24 items-center justify-center rounded-full bg-bad/15 text-bad"><CircleX size={52} /></span>
          <h1 className="display mt-6 text-3xl">Not checked in</h1>
          <p className="mt-2 max-w-xs text-muted">{state.message}</p>
        </>
      )}
      <Link to={homeFor(user!.role)} className="btn btn-outline mt-8">Go to home</Link>
    </div>
  );
}
