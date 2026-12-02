import { Dumbbell, Salad, Star } from 'lucide-react';
import { api } from '../../lib/api';
import { useApi, useAuth, useToast } from '../../lib/ctx';
import { fmtDate, fmtTime, today } from '../../lib/utils';
import { Badge, Empty, Loading, PageHeader } from '../../components/ui';
import type { NutritionPlan, PtPackage, PtSession } from '../admin/Training';

/** A member's personal training packages and sessions, and the nutrition plans their trainer shared. */
export default function MemberTraining() {
  const { has } = useAuth();
  const toast = useToast();
  const packages = useApi<PtPackage[]>(has('pt') ? '/pt/packages' : null);
  const sessions = useApi<PtSession[]>(has('pt') ? '/pt/sessions' : null);
  const plans = useApi<NutritionPlan[]>(has('coaching') ? '/nutrition' : null);
  if (packages.loading || sessions.loading || plans.loading) return <Loading />;

  const upcoming = (sessions.data ?? []).filter((s) => s.status === 'scheduled' && s.date >= today()).reverse();
  const past = (sessions.data ?? []).filter((s) => s.status === 'completed').slice(0, 8);
  const rate = async (s: PtSession, rating: number) => { try { await api.put(`/pt/sessions/${s.id}`, { rating }); toast('Thanks for the rating'); sessions.reload(); } catch (e) { toast((e as Error).message, 'bad'); } };
  const nothing = !packages.data?.length && !plans.data?.length;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <PageHeader title="Training" subtitle="Personal training and nutrition" />
      {nothing && <div className="card"><Empty icon={Dumbbell} title="Nothing here yet" text="Personal training packages and nutrition plans from your trainer will appear here. Ask at the front desk to get started." /></div>}

      {(packages.data ?? []).map((p) => {
        const left = p.sessionsTotal - p.used;
        return (
          <section key={p.id} className="card p-5">
            <div className="flex items-start justify-between gap-3"><div><p className="eyebrow">Personal training</p><p className="display mt-1 text-xl">{p.name}</p><p className="text-sm text-muted">{p.trainerName ? `With ${p.trainerName}` : 'Trainer to be assigned'}{p.expires ? ` · valid to ${fmtDate(p.expires)}` : ''}</p></div><p className="text-right"><span className="display text-3xl tabular-nums">{left}</span><span className="block text-xs text-muted">of {p.sessionsTotal} left</span></p></div>
            <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/8"><div className="h-full rounded-full bg-accent" style={{ width: `${(p.used / p.sessionsTotal) * 100}%` }} /></div>
          </section>
        );
      })}

      {upcoming.length > 0 && (
        <section><h2 className="mb-2 font-semibold">Upcoming sessions</h2>
          <ul className="card divide-y divide-line">{upcoming.map((s) => <li key={s.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm"><span><span className="font-medium">{fmtDate(s.date)}{s.time ? ` · ${fmtTime(s.time)}` : ''}</span><span className="block text-xs text-muted">{s.trainerName ?? 'Trainer'}</span></span><Badge tone="accent">Booked</Badge></li>)}</ul>
        </section>
      )}

      {past.length > 0 && (
        <section><h2 className="mb-2 font-semibold">Completed sessions</h2>
          <ul className="card divide-y divide-line">
            {past.map((s) => (
              <li key={s.id} className="px-5 py-3 text-sm">
                <div className="flex items-center justify-between gap-3"><span className="font-medium">{fmtDate(s.date)} <span className="font-normal text-muted">· {s.trainerName ?? 'Trainer'}</span></span>
                  <span className="flex" aria-label={s.rating ? `Rated ${s.rating} of 5` : 'Rate this session'}>{[1, 2, 3, 4, 5].map((n) => <button key={n} onClick={() => rate(s, n)} className={`p-0.5 ${n <= (s.rating ?? 0) ? 'text-warn' : 'text-muted/40 hover:text-warn'}`} aria-label={`${n} star${n > 1 ? 's' : ''}`}><Star size={16} fill={n <= (s.rating ?? 0) ? 'currentColor' : 'none'} /></button>)}</span>
                </div>
                {s.notes && <p className="mt-1 text-muted">{s.notes}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(plans.data ?? []).map((n) => (
        <section key={n.id} className="card p-5">
          <p className="eyebrow flex items-center gap-1.5"><Salad size={13} /> Nutrition plan{n.createdBy ? ` · from ${n.createdBy}` : ''}</p>
          <p className="display mt-1 text-xl">{n.title}</p>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center sm:grid-cols-5">
            {[[n.calories, 'kcal'], [n.protein, 'g protein'], [n.carbs, 'g carbs'], [n.fat, 'g fat'], [n.water, 'L water']].filter(([v]) => v != null).map(([v, label]) => <div key={label as string} className="rounded-xl border border-line py-2.5"><p className="display text-lg tabular-nums">{v}</p><p className="text-[11px] text-muted">{label}</p></div>)}
          </div>
          {n.meals && <ul className="mt-4 space-y-1.5 border-t border-line pt-3 text-sm">{n.meals.split('\n').filter((l) => l.trim()).map((l, i) => <li key={i}>{l}</li>)}</ul>}
          {n.notes && <p className="mt-3 text-sm text-muted">{n.notes}</p>}
          <p className="mt-4 text-xs text-muted">General fitness guidance from your gym, not medical advice. If you have a health condition, follow your doctor.</p>
        </section>
      ))}
    </div>
  );
}
