// Local-time helpers. "Today" always means the device's own day.

export const DAY = 864e5;

export function startOfDay(d = new Date()) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
export function startOfMonth(d = new Date()) { return new Date(d.getFullYear(), d.getMonth(), 1); }
export function startOfWeek(d = new Date()) { const x = startOfDay(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
export function addDays(d: Date, n: number) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
export function daysInMonth(d = new Date()) { return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); }
export function sameDay(a: Date | string, b: Date | string) { return startOfDay(new Date(a)).getTime() === startOfDay(new Date(b)).getTime(); }
export function isToday(d: Date | string | null) { return !!d && sameDay(d, new Date()); }

/** Index of the local day d falls on, counting from `from` (0 = same day). */
export function dayIndex(d: Date | string, from: Date) { return Math.round((startOfDay(new Date(d)).getTime() - startOfDay(from).getTime()) / DAY); }

/** Sum values into one bucket per day, from `from` for `n` days. */
export function perDay<T>(rows: T[], at: (r: T) => string, val: (r: T) => number, from: Date, n: number) {
  const out = Array(n).fill(0) as number[];
  for (const r of rows) { const i = dayIndex(at(r), from); if (i >= 0 && i < n) out[i] += val(r); }
  return out;
}

export const hhmm = (d: Date | string) => new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
export const weekday = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'long' });
export const shortDate = (d: Date | string) => new Date(d).toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
export const monthName = (d = new Date()) => d.toLocaleDateString('en-US', { month: 'long' });

export function money(n: number, cur = '₹') {
  // Cents only when there are any, so totals and "to go" always add up on screen.
  const v = Math.abs(n).toLocaleString(cur === '₹' ? 'en-IN' : 'en-US', { minimumFractionDigits: Number.isInteger(Math.round(n * 100) / 100) ? 0 : 2, maximumFractionDigits: 2 });
  return (n < 0 ? '−' : '') + cur + v.replace('-', '');
}

/** When something happened: like dueLabel, but the past isn't late. */
export const doneLabel = (iso: string) => dueLabel(iso).replace(', overdue', '');
export function dueLabel(iso: string | null) {
  if (!iso) return 'No date';
  const d = new Date(iso), i = dayIndex(d, new Date());
  const t = hhmm(d);
  if (i < 0) return i === -1 ? 'Yesterday ' + t : shortDate(d) + ', overdue';
  if (i === 0) return 'Today ' + t;
  if (i === 1) return 'Tomorrow ' + t;
  if (i < 7) return d.toLocaleDateString('en-US', { weekday: 'short' }) + ' ' + t;
  return shortDate(d);
}

/** Whole years from a 'YYYY-MM-DD' birth date to `now`; the birthday counts from its own day. */
export function ageFrom(dob: string, now = new Date()) {
  const [y, m, d] = dob.split('-').map(Number);
  return now.getFullYear() - y - (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d) ? 1 : 0);
}
