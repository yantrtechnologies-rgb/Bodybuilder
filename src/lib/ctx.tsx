import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type DependencyList, type ReactNode } from 'react';
import { api, hasToken, setToken } from './api';
import type { GymBrand, Meta, Plan, Session, User } from './types';
import { readableOn } from './utils';

const PLATFORM_COLOR = '#e9b949';

// ---------- session ----------
interface AuthValue {
  user: User | null;
  gym: GymBrand | null;
  ready: boolean;
  /** Permission check that mirrors the server's role table (the server is still the one that enforces it). */
  can: (perm: string) => boolean;
  has: (feature: string) => boolean;
  login: (email: string, password: string, code?: string) => Promise<User>;
  activate: (email: string, password: string) => Promise<User>;
  adopt: (session: Session & { token: string }) => User;
  refresh: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  logout: () => void;
}
const AuthContext = createContext<AuthValue>(null!);
export const useAuth = () => useContext(AuthContext);

// ---------- names, currency and plans for whoever is looking ----------
interface MetaValue {
  platformName: string;
  trialDays: number;
  saasPlans: Meta['saasPlans'];
  /** The gym's name inside a gym, the platform's name elsewhere. */
  gymName: string;
  currency: string;
  plans: Plan[];
  money: (n: number) => string;
  reloadMeta: () => Promise<void>;
}
const MetaContext = createContext<MetaValue>(null!);
export const useMeta = () => useContext(MetaContext);

// ---------- toasts ----------
type ToastFn = (message: string, tone?: 'ok' | 'bad') => void;
const ToastContext = createContext<ToastFn>(() => {});
export const useToast = () => useContext(ToastContext);

// The colour on screen is: a page's own brand (a public gym page, a live preview) if it set one,
// otherwise the signed-in gym's brand, otherwise the platform colour.
const valid = (c?: string | null) => (c && /^#[0-9a-f]{6}$/i.test(c) ? c : null);
let sessionBrand: string | null = null;
let pageBrand: string | null = null;
function paint() {
  const c = pageBrand ?? sessionBrand ?? PLATFORM_COLOR;
  const root = document.documentElement.style;
  root.setProperty('--color-accent', c);
  root.setProperty('--color-on-accent', readableOn(c));
}
/** Lets one page show a specific brand colour. Call with no argument to hand control back. */
export function applyBrand(color?: string | null) {
  pageBrand = valid(color);
  paint();
}

export function Providers({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(!hasToken());
  const [meta, setMeta] = useState<Meta>({ platformName: 'Bodybuilder', trialDays: 14, saasPlans: [] });
  const [plans, setPlans] = useState<Plan[]>([]);
  const [toasts, setToasts] = useState<{ id: number; message: string; tone: 'ok' | 'bad' }[]>([]);
  const nextId = useRef(1);

  const refresh = useCallback(async () => { setSession(await api.get<Session>('/auth/me')); }, []);
  const loadPlans = useCallback(async () => { setPlans(await api.get<Plan[]>('/plans')); }, []);

  useEffect(() => {
    api.get<Meta>('/meta').then(setMeta).catch(() => {});
    if (hasToken()) refresh().catch(() => {}).finally(() => setReady(true));
    const signedOut = () => setSession(null);
    window.addEventListener('bodybuilder:signed-out', signedOut);
    return () => window.removeEventListener('bodybuilder:signed-out', signedOut);
  }, [refresh]);

  const gymId = session?.gym?.id;
  useEffect(() => {
    sessionBrand = valid(session?.gym?.primaryColor);
    paint();
    if (gymId) loadPlans().catch(() => {});
    else setPlans([]);
  }, [gymId, session?.gym?.primaryColor, loadPlans]);

  const auth = useMemo<AuthValue>(() => {
    const adopt = (s: Session & { token: string }) => {
      setToken(s.token);
      setSession({ user: s.user, gym: s.gym, perms: s.perms, features: s.features });
      return s.user;
    };
    const start = async (path: string, email: string, password: string, code?: string) => adopt(await api.post<Session & { token: string }>(path, { email, password, code }));
    const perms = session?.perms ?? [];
    return {
      user: session?.user ?? null,
      gym: session?.gym ?? null,
      ready,
      can: (perm) => perms.includes('*') || perms.includes(perm),
      has: (feature) => (session?.features ?? []).includes(feature),
      login: (email, password, code) => start('/auth/login', email, password, code),
      activate: (email, password) => start('/auth/activate', email, password),
      adopt,
      refresh,
      changePassword: async (currentPassword, newPassword) => {
        const r = await api.put<{ token: string }>('/auth/password', { currentPassword, newPassword });
        setToken(r.token);
      },
      logout: () => { setToken(null); setSession(null); },
    };
  }, [session, ready, refresh]);

  const metaValue = useMemo<MetaValue>(() => {
    const currency = session?.gym?.currency ?? '₹';
    return {
      ...meta,
      gymName: session?.gym?.name ?? meta.platformName,
      currency,
      plans,
      money: (n: number) => `${n < 0 ? '−' : ''}${currency}${Math.abs(Math.round(n * 100) / 100).toLocaleString('en-IN')}`,
      reloadMeta: async () => { await Promise.all([refresh(), loadPlans()]); },
    };
  }, [meta, session, plans, refresh, loadPlans]);

  const toast = useCallback<ToastFn>((message, tone = 'ok') => {
    const id = nextId.current++;
    setToasts((t) => [...t, { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);

  return (
    <AuthContext.Provider value={auth}>
      <MetaContext.Provider value={metaValue}>
        <ToastContext.Provider value={toast}>
          {children}
          <div className="no-print pointer-events-none fixed inset-x-0 top-0 z-[70] flex flex-col items-center gap-2 p-4 safe-top" aria-live="polite">
            {toasts.map((t) => (
              <div key={t.id} className={`animate-rise pointer-events-auto max-w-sm rounded-xl border px-4 py-3 text-sm font-medium shadow-2xl ${t.tone === 'bad' ? 'border-bad/40 bg-[#2a1416] text-[#ffb4b4]' : 'border-ok/30 bg-[#11231c] text-[#b8f3da]'}`}>
                {t.message}
              </div>
            ))}
          </div>
        </ToastContext.Provider>
      </MetaContext.Provider>
    </AuthContext.Provider>
  );
}

// ---------- data fetching ----------
export function useApi<T>(path: string | null, deps: DependencyList = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(path));

  const reload = useCallback(async () => {
    if (!path) { setData(null); setLoading(false); return; }
    try {
      setData(await api.get<T>(path));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);

  useEffect(() => { setLoading(Boolean(path)); reload(); }, [reload, path]);
  return { data, error, loading, reload };
}
