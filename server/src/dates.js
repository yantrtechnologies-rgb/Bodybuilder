// Calendar dates are stored as local YYYY-MM-DD strings, so they sort and compare as text.
const pad = (n) => String(n).padStart(2, '0');

export const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => fmt(new Date());
export const now = () => new Date().toISOString();
export const nowTime = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parse(s).getTime());

export function parse(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(s, n) {
  const d = parse(s);
  d.setDate(d.getDate() + n);
  return fmt(d);
}

export function addMonths(s, n) {
  const d = parse(s);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, lastDay));
  return fmt(d);
}

export const diffDays = (a, b) => Math.round((parse(a) - parse(b)) / 864e5);

// Last day covered by a plan: a 1-month plan starting 1 Jan runs through 31 Jan.
export function periodEnd(start, value, unit) {
  if (unit === 'day') return addDays(start, value - 1);
  if (unit === 'week') return addDays(start, value * 7 - 1);
  return addDays(addMonths(start, unit === 'year' ? value * 12 : value), -1);
}
