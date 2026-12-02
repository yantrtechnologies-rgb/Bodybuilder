import { useEffect, useState, type ButtonHTMLAttributes, type ComponentType, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { colorFor, cx, initials, type Tone } from '../lib/utils';

type IconType = ComponentType<{ size?: number | string; className?: string; strokeWidth?: number | string }>;

// ---------- buttons ----------
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'outline' | 'ghost' | 'danger'; size?: 'sm' | 'md' };
export function Button({ variant = 'primary', size = 'md', className, type = 'button', ...props }: ButtonProps) {
  return <button type={type} {...props} className={cx('btn', `btn-${variant}`, size === 'sm' && 'btn-sm', className)} />;
}

// ---------- badges ----------
const TONES: Record<Tone, string> = {
  ok: 'bg-ok/12 text-ok',
  warn: 'bg-warn/12 text-warn',
  bad: 'bg-bad/12 text-bad',
  info: 'bg-info/12 text-info',
  accent: 'bg-accent/15 text-accent',
  muted: 'bg-white/8 text-muted',
};
export function Badge({ tone = 'muted', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold', TONES[tone])}>{children}</span>;
}

// ---------- avatar ----------
export function Avatar({ name, src, size = 40 }: { name: string; src?: string | null; size?: number }) {
  const style = { width: size, height: size, fontSize: size * 0.36 };
  if (src) return <img src={src} alt="" style={style} className="shrink-0 rounded-full object-cover" />;
  return (
    <span style={{ ...style, background: colorFor(name) }} className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white/90" aria-hidden>
      {initials(name)}
    </span>
  );
}

// ---------- form field ----------
export function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="mb-1.5 block text-xs font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted/80">{hint}</span>}
    </label>
  );
}

// ---------- modal: bottom sheet on phones, centred dialog on larger screens ----------
export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={title}>
      <div className="animate-fade absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className={cx('animate-sheet relative flex max-h-[92dvh] w-full flex-col rounded-t-3xl border border-line bg-surface shadow-2xl sm:rounded-2xl', wide ? 'sm:max-w-2xl' : 'sm:max-w-lg')}>
        <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-4">
          <h2 className="text-base font-semibold">{title}</h2>
          <button onClick={onClose} className="-mr-2 rounded-lg p-2 text-muted hover:bg-white/5 hover:text-ink" aria-label="Close"><X size={18} /></button>
        </div>
        <div className="overflow-y-auto px-5 py-5">{children}</div>
        {footer && <div className="safe-bottom flex flex-wrap justify-end gap-2 border-t border-line px-5 py-4">{footer}</div>}
      </div>
    </div>
  );
}

export function Confirm({ open, onClose, onConfirm, title, message, confirmLabel = 'Delete' }: { open: boolean; onClose: () => void; onConfirm: () => Promise<void> | void; title: string; message: ReactNode; confirmLabel?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title={title} footer={
      <>
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button variant="danger" disabled={busy} onClick={async () => { setBusy(true); try { await onConfirm(); } finally { setBusy(false); } }}>{confirmLabel}</Button>
      </>
    }>
      <p className="text-sm leading-relaxed text-muted">{message}</p>
    </Modal>
  );
}

// ---------- layout pieces ----------
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="display text-2xl sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, icon: Icon, tone = 'accent' }: { label: string; value: ReactNode; hint?: ReactNode; icon?: IconType; tone?: Tone }) {
  return (
    <div className="card p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium text-muted">{label}</p>
        {Icon && <span className={cx('rounded-lg p-1.5', TONES[tone])}><Icon size={16} /></span>}
      </div>
      <p className="display mt-2 whitespace-nowrap text-2xl tabular-nums sm:text-3xl">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

export function Empty({ icon: Icon, title, text, action }: { icon?: IconType; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      {Icon && <span className="mb-3 rounded-2xl bg-white/5 p-3 text-muted"><Icon size={22} /></span>}
      <p className="font-semibold">{title}</p>
      {text && <p className="mt-1 max-w-xs text-sm text-muted">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-16 text-sm text-muted">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/15 border-t-accent" />
      {label}
    </div>
  );
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="card flex flex-wrap items-center justify-between gap-3 border-bad/30 p-4 text-sm text-bad">
      {message}
      {onRetry && <Button size="sm" variant="outline" onClick={onRetry}>Try again</Button>}
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number }[] }) {
  return (
    <div className="flex max-w-full gap-1 overflow-x-auto rounded-xl border border-line bg-surface p-1">
      {options.map((o) => (
        <button key={o.value} onClick={() => onChange(o.value)} className={cx('flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors', value === o.value ? 'bg-white/10 text-ink' : 'text-muted hover:text-ink')}>
          {o.label}
          {o.count != null && <span className={cx('rounded-full px-1.5 text-xs tabular-nums', value === o.value ? 'bg-accent/20 text-accent' : 'bg-white/5')}>{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

// ---------- shared chart styling ----------
export const chart = {
  accent: 'var(--color-accent)',
  info: '#5aa9ff',
  ok: '#3ed598',
  warn: '#f6b93b',
  violet: '#a78bfa',
  grid: 'rgba(255,255,255,0.06)',
  axis: { fontSize: 11, fill: '#9a9ea6' },
  tooltip: {
    contentStyle: { background: '#1a1d22', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 10, fontSize: 12, color: '#f3f3f1' },
    itemStyle: { color: '#f3f3f1' },
    labelStyle: { color: '#9a9ea6', marginBottom: 2 },
    cursor: { fill: 'rgba(255,255,255,0.04)' },
  },
};
export const SERIES = [chart.accent, chart.info, chart.ok, chart.warn, chart.violet, '#f472b6'];
