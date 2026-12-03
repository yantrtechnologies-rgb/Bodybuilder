import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import ClockButton from './ClockButton';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity, BellRing, Building2, CalendarCheck, CalendarDays, ChartColumn, ChartPie, CircleHelp, Dumbbell, Ellipsis, Filter, HeartPulse, House, LayoutDashboard, LogOut,
  Megaphone, NotebookPen, ReceiptText, Scale, Search, Settings, ShoppingBag, User, Users, Wallet, Wrench,
} from 'lucide-react';
import { useApi, useAuth, useMeta } from '../lib/ctx';
import type { Member } from '../lib/types';
import { ROLE_LABEL, cx, memberStatus } from '../lib/utils';
import { Avatar, Badge, Modal } from './ui';

interface NavItem { to: string; label: string; icon: typeof House; perm?: string; feature?: string; notRole?: string; group?: string }
const STAFF_NAV: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, notRole: 'trainer', group: 'Front desk' },
  { to: '/members', label: 'Members', icon: Users, perm: 'members.read', group: 'Front desk' },
  { to: '/attendance', label: 'Attendance', icon: CalendarCheck, perm: 'attendance', group: 'Front desk' },
  { to: '/billing', label: 'Billing', icon: Wallet, perm: 'billing.read', group: 'Front desk' },
  { to: '/leads', label: 'Leads', icon: Filter, perm: 'leads', feature: 'leads', group: 'Front desk' },
  { to: '/classes', label: 'Classes', icon: CalendarDays, perm: 'classes', feature: 'classes', group: 'Front desk' },
  { to: '/shop', label: 'Shop', icon: ShoppingBag, perm: 'shop', feature: 'shop', group: 'Front desk' },
  { to: '/training', label: 'Training', icon: HeartPulse, perm: 'coaching', feature: 'coaching', group: 'Coaching' },
  { to: '/workouts', label: 'Workouts', icon: Dumbbell, perm: 'coaching', feature: 'coaching', group: 'Coaching' },
  { to: '/logs', label: 'Daily logs', icon: NotebookPen, perm: 'coaching', feature: 'coaching', group: 'Coaching' },
  { to: '/weight', label: 'Weight', icon: Scale, perm: 'coaching', feature: 'coaching', group: 'Coaching' },
  { to: '/analytics', label: 'Analytics', icon: ChartPie, perm: 'analytics', feature: 'reports', group: 'Business' },
  { to: '/finance', label: 'Finance', icon: ReceiptText, perm: 'finance', feature: 'finance', group: 'Business' },
  { to: '/marketing', label: 'Marketing', icon: Megaphone, perm: 'marketing', feature: 'marketing', group: 'Business' },
  { to: '/equipment', label: 'Equipment', icon: Wrench, perm: 'equipment', feature: 'equipment', group: 'Business' },
  { to: '/reports', label: 'Reports', icon: ChartColumn, perm: 'reports', feature: 'reports', group: 'Business' },
  { to: '/reminders', label: 'Reminders', icon: BellRing, perm: 'notifications', group: 'Business' },
  { to: '/settings', label: 'Settings', icon: Settings, group: 'Account' },
];
const MEMBER_NAV: NavItem[] = [
  { to: '/me', label: 'Home', icon: House },
  { to: '/me/classes', label: 'Classes', icon: CalendarDays, feature: 'classes' },
  { to: '/me/payments', label: 'Payments', icon: Wallet },
  { to: '/me/activity', label: 'Activity', icon: Activity },
  { to: '/me/training', label: 'Training', icon: HeartPulse, feature: 'coaching' },
  { to: '/me/workouts', label: 'Workouts', icon: Dumbbell, feature: 'coaching' },
  { to: '/me/weight', label: 'Weight', icon: Scale, feature: 'coaching' },
  { to: '/me/profile', label: 'Profile', icon: User },
];
const PLATFORM_NAV: NavItem[] = [{ to: '/platform', label: 'Platform', icon: Building2 }];
/** The user guide opens at the chapter written for the person's role. */
const GUIDE_CHAPTER: Record<string, string> = { owner: 'owner', manager: 'owner', receptionist: 'receptionist', trainer: 'trainer', member: 'member' };
export const guideUrl = (role?: string) => `/guide/${role && GUIDE_CHAPTER[role] ? `#${GUIDE_CHAPTER[role]}` : ''}`;

export function Logo({ name, logo, size = 32 }: { name: string; logo?: string | null; size?: number }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      {logo
        ? <img src={logo} alt="" width={size} height={size} className="shrink-0 rounded-lg object-cover" style={{ width: size, height: size }} />
        : <span className="display flex shrink-0 items-center justify-center rounded-lg bg-accent text-[var(--color-on-accent)]" style={{ width: size, height: size, fontSize: size * 0.5 }}>{name[0]?.toUpperCase()}</span>}
      <span className="display truncate text-[1.05rem] uppercase tracking-tight">{name}</span>
    </span>
  );
}

export default function Layout({ children }: { children: ReactNode }) {
  const { user, gym, can, has, logout } = useAuth();
  const { gymName } = useMeta();
  const navigate = useNavigate();
  const location = useLocation();
  const role = user!.role;
  const staff = role !== 'member' && role !== 'super_admin';
  const nav = useMemo(
    () => (role === 'super_admin' ? PLATFORM_NAV : role === 'member' ? MEMBER_NAV : STAFF_NAV).filter((n) => (!n.perm || can(n.perm)) && (!n.feature || has(n.feature)) && n.notRole !== role),
    [role, can, has],
  );
  const [more, setMore] = useState(false);
  const [search, setSearch] = useState(false);

  useEffect(() => { setMore(false); setSearch(false); window.scrollTo(0, 0); }, [location.pathname]);
  useEffect(() => {
    if (!staff) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearch((s) => !s); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [staff]);

  const signOut = () => { logout(); navigate('/login'); };
  const guide = guideUrl(role);
  const tabs = nav.length > 5 ? nav.slice(0, 4) : nav;
  const overflow = nav.length > 5 ? nav.slice(4) : [];

  return (
    <div className="min-h-dvh lg:pl-60">
      {/* Desktop sidebar */}
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-line bg-surface lg:flex">
        <div className="px-5 py-5"><Logo name={gymName} logo={gym?.logo} /></div>
        {staff && (
          <button onClick={() => setSearch(true)} className="mx-3 mb-3 flex items-center gap-2 rounded-xl border border-line bg-bg px-3 py-2.5 text-sm text-muted hover:text-ink">
            <Search size={15} /> Search <kbd className="ml-auto rounded bg-white/8 px-1.5 py-0.5 text-[10px] font-medium">Ctrl K</kbd>
          </button>
        )}
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3">
          {nav.map((item, i) => (
            <Fragment key={item.to}>{item.group && item.group !== nav[i - 1]?.group && <p className="eyebrow px-3 pb-1 pt-3 first:pt-0">{item.group}</p>}
            <NavLink to={item.to} end={item.to === '/me'} className={({ isActive }) => cx('flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors', isActive ? 'bg-accent/12 text-accent' : 'text-muted hover:bg-white/5 hover:text-ink')}>
              <item.icon size={18} /> {item.label}
            </NavLink></Fragment>
          ))}
        </nav>
        <a href={guide} target="_blank" rel="noopener" className="mx-3 my-2 flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium text-muted transition-colors hover:bg-white/5 hover:text-ink"><CircleHelp size={18} /> Help &amp; user guide</a>
        {staff && role !== 'owner' && <ClockButton className="mx-3 mb-3" />}
        <div className="flex items-center gap-3 border-t border-line p-4">
          <Avatar name={user!.name} size={36} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{user!.name}</p>
            <p className="truncate text-xs text-muted">{ROLE_LABEL[role]}</p>
          </div>
          <button onClick={signOut} className="rounded-lg p-2 text-muted hover:bg-white/5 hover:text-ink" aria-label="Sign out" title="Sign out"><LogOut size={17} /></button>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="no-print safe-top sticky top-0 z-30 border-b border-line bg-bg/90 backdrop-blur lg:hidden">
        <div className="flex h-14 items-center justify-between gap-3 px-4">
          <Logo name={gymName} logo={gym?.logo} size={28} />
          <div className="flex shrink-0 items-center gap-1">
            {staff && <button onClick={() => setSearch(true)} className="rounded-lg p-2.5 text-muted" aria-label="Search"><Search size={19} /></button>}
            <a href={guide} target="_blank" rel="noopener" className="rounded-lg p-2.5 text-muted" aria-label="Help and user guide" title="Help"><CircleHelp size={19} /></a>
            {!overflow.length && <button onClick={signOut} className="rounded-lg p-2.5 text-muted" aria-label="Sign out"><LogOut size={19} /></button>}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 pb-28 pt-5 sm:px-6 lg:px-8 lg:pb-12 lg:pt-8">{children}</main>

      {/* Mobile tab bar */}
      {nav.length > 1 && (
        <nav className="no-print safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur lg:hidden">
          <div className="mx-auto flex max-w-lg">
            {tabs.map((item) => (
              <NavLink key={item.to} to={item.to} end={item.to === '/me'} className={({ isActive }) => cx('flex flex-1 flex-col items-center gap-1 py-2.5 text-[10px] font-medium', isActive ? 'text-accent' : 'text-muted')}>
                <item.icon size={21} /> {item.label}
              </NavLink>
            ))}
            {overflow.length > 0 && (
              <button onClick={() => setMore(true)} className={cx('flex flex-1 flex-col items-center gap-1 py-2.5 text-[10px] font-medium', overflow.some((o) => location.pathname.startsWith(o.to)) ? 'text-accent' : 'text-muted')}>
                <Ellipsis size={21} /> More
              </button>
            )}
          </div>
        </nav>
      )}

      <Modal open={more} onClose={() => setMore(false)} title="More">
        <div className="grid grid-cols-3 gap-2">
          {overflow.map((item) => (
            <NavLink key={item.to} to={item.to} className={({ isActive }) => cx('flex flex-col items-center gap-2 rounded-2xl border border-line px-2 py-4 text-xs font-medium', isActive ? 'bg-accent/12 text-accent' : 'text-ink')}>
              <item.icon size={22} /> {item.label}
            </NavLink>
          ))}
          <a href={guide} target="_blank" rel="noopener" className="flex flex-col items-center gap-2 rounded-2xl border border-line px-2 py-4 text-xs font-medium text-ink"><CircleHelp size={22} /> Help</a>
          <button onClick={signOut} className="flex flex-col items-center gap-2 rounded-2xl border border-line px-2 py-4 text-xs font-medium text-bad"><LogOut size={22} /> Sign out</button>
        </div>
        {staff && role !== 'owner' && <ClockButton className="mt-4 w-full justify-center" />}
        <p className="mt-4 text-center text-xs text-muted">{user!.email} · {ROLE_LABEL[role]}</p>
      </Modal>

      {staff && search && <SearchPalette pages={nav} onClose={() => setSearch(false)} />}
    </div>
  );
}

function SearchPalette({ pages: all, onClose }: { pages: NavItem[]; onClose: () => void }) {
  const navigate = useNavigate();
  const { data: members } = useApi<Member[]>('/members');
  const [q, setQ] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const term = q.trim().toLowerCase();
  const pages = useMemo(() => all.filter((p) => !term || p.label.toLowerCase().includes(term)), [all, term]);
  const people = useMemo(
    () => (members ?? []).filter((m) => term && [m.name, m.email, m.phone, m.code].some((v) => v?.toLowerCase().includes(term))).slice(0, 8),
    [members, term],
  );
  const go = (to: string) => { onClose(); navigate(to); };

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center p-4 pt-[10vh]">
      <div className="animate-fade absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="animate-sheet relative w-full max-w-lg overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Search size={17} className="text-muted" />
          <input
            ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search members, IDs or pages…"
            className="w-full bg-transparent py-4 text-base outline-none placeholder:text-muted/70"
            onKeyDown={(e) => { if (e.key === 'Enter') { if (people[0]) go(`/members?open=${people[0].id}`); else if (pages[0]) go(pages[0].to); } }}
          />
        </div>
        <div className="max-h-[55vh] overflow-y-auto p-2">
          {people.length > 0 && <p className="eyebrow px-3 pb-1 pt-2">Members</p>}
          {people.map((m) => {
            const s = memberStatus(m);
            return (
              <button key={m.id} onClick={() => go(`/members?open=${m.id}`)} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-white/5">
                <Avatar name={m.name} src={m.avatar} size={32} />
                <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{m.name}</span><span className="block truncate text-xs text-muted">{m.code} · {m.phone || m.email || '—'}</span></span>
                <Badge tone={s.tone}>{s.label}</Badge>
              </button>
            );
          })}
          {pages.length > 0 && <p className="eyebrow px-3 pb-1 pt-3">Pages</p>}
          {pages.map((p) => (
            <button key={p.to} onClick={() => go(p.to)} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm hover:bg-white/5">
              <p.icon size={16} className="text-muted" /> {p.label}
            </button>
          ))}
          {term && !people.length && !pages.length && <p className="px-3 py-8 text-center text-sm text-muted">Nothing matches “{q}”.</p>}
        </div>
      </div>
    </div>
  );
}
