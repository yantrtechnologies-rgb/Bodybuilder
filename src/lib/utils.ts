import type { StatusKey } from './types';

// Dates are local calendar days as YYYY-MM-DD strings, matching the server.
const pad = (n: number) => String(n).padStart(2, '0');

export const toISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => toISO(new Date());
export const parseISO = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s: string, n: number) => { const d = parseISO(s); d.setDate(d.getDate() + n); return toISO(d); };
export const diffDays = (a: string, b: string) => Math.round((parseISO(a).getTime() - parseISO(b).getTime()) / 864e5);

export function addMonths(s: string, n: number) {
  const d = parseISO(s);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return toISO(d);
}
export function periodEnd(start: string, value: number, unit: string) {
  if (unit === 'day') return addDays(start, value - 1);
  if (unit === 'week') return addDays(start, value * 7 - 1);
  return addDays(addMonths(start, unit === 'year' ? value * 12 : value), -1);
}
export const durationText = (value: number, unit: string) => `${value} ${unit}${value > 1 ? 's' : ''}`;
export const monthStart = (s: string) => `${s.slice(0, 7)}-01`;

export const fmtDate = (s?: string | null) => (s ? parseISO(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const fmtDay = (s: string) => parseISO(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
export const fmtWeekday = (s: string) => parseISO(s).toLocaleDateString('en-GB', { weekday: 'short' });
export const fmtMonth = (s: string) => parseISO(`${s.slice(0, 7)}-01`).toLocaleDateString('en-GB', { month: 'short' });

export function fmtTime(t?: string | null) {
  if (!t) return '—';
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'am' : 'pm'}`;
}

export function relativeDay(s?: string | null) {
  if (!s) return 'Never';
  const d = diffDays(today(), s);
  if (d === 0) return 'Today';
  if (d === 1) return 'Yesterday';
  if (d < 30) return `${d} days ago`;
  return fmtDate(s);
}

export type Tone = 'ok' | 'warn' | 'bad' | 'muted' | 'info' | 'accent';

const STATUS: Record<StatusKey, [string, Tone]> = {
  prospect: ['No plan', 'muted'], trial: ['Trial', 'info'], active: ['Active', 'ok'], expiring: ['Expiring', 'warn'], overdue: ['Payment overdue', 'bad'],
  expired: ['Expired', 'bad'], frozen: ['Frozen', 'info'], suspended: ['Suspended', 'bad'], cancelled: ['Cancelled', 'muted'],
};
export const STATUS_OPTIONS = (Object.keys(STATUS) as StatusKey[]).map((key) => ({ key, label: STATUS[key][0] }));

/** Presentation of the status the server computed (one definition of "active", "overdue" … for the whole app). */
export function memberStatus(m: { status: StatusKey; daysLeft: number | null }) {
  const [label, tone] = STATUS[m.status] ?? STATUS.prospect;
  const d = m.daysLeft;
  const detail = d == null ? 'No membership yet' : d < 0 ? `Expired ${-d} day${d === -1 ? '' : 's'} ago` : d === 0 ? 'Expires today' : `${d} day${d === 1 ? '' : 's'} left`;
  return { key: m.status, label, tone, daysLeft: d, detail, current: ['trial', 'active', 'expiring', 'overdue'].includes(m.status) };
}

/** Consecutive days attended, counting back from today (or yesterday if today has no visit yet). */
export function streak(dates: Iterable<string>) {
  const set = new Set(dates);
  let day = today();
  if (!set.has(day)) day = addDays(day, -1);
  let n = 0;
  while (set.has(day)) { n++; day = addDays(day, -1); }
  return n;
}

export function bmi(weightKg?: number | null, heightCm?: number | null) {
  if (!weightKg || !heightCm) return null;
  const value = weightKg / (heightCm / 100) ** 2;
  const label = value < 18.5 ? 'Underweight' : value < 25 ? 'Healthy range' : value < 30 ? 'Overweight' : 'Obese range';
  return { value: Math.round(value * 10) / 10, label };
}

export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('');
export function colorFor(name: string) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360;
  return `hsl(${h} 45% 32%)`;
}

export function downloadCsv(filename: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  const cell = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Shrinks a chosen photo to a small square JPEG so it can be stored with the profile. */
export function fileToAvatar(file: File, size = 192): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
      const side = Math.min(img.width, img.height);
      canvas.getContext('2d')!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not an image we can read.')); };
    img.src = url;
  });
}

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

/** Black or white, whichever reads better on the given brand colour. */
export function readableOn(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? '#14110a' : '#ffffff';
}

export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = []; let cell = ''; let quoted = false;
  const endRow = () => { row.push(cell); cell = ''; if (row.some((x) => x.trim())) rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') endRow();
    else if (c === '\r') { if (text[i + 1] === '\n') i++; endRow(); }
    else cell += c;
  }
  endRow();
  const head = (rows.shift() ?? []).map((h) => h.replace(/^\uFEFF/, '').trim().toLowerCase());
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

export const fmtDateTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const ROLE_LABEL: Record<string, string> = { super_admin: 'Platform admin', owner: 'Owner', manager: 'Manager', receptionist: 'Receptionist', trainer: 'Trainer', member: 'Member' };
