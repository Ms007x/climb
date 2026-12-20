// The day's clock in his own time zone: fasting, meal slots, and when the phone locks.
export type Slots = { meal1_from: string; meal1_to: string; meal2_from: string; meal2_to: string };
export type MealState = { slot: 1 | 2; status: 'on_plan' | 'off_plan' | 'skipped' | 'missed' };

const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const range = (s: Slots, n: 1 | 2) => n === 1 ? [toMin(s.meal1_from), toMin(s.meal1_to)] : [toMin(s.meal2_from), toMin(s.meal2_to)];

export function localClock(tz: string, now = Date.now()) {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' }).formatToParts(now);
  } catch { return localClock('UTC', now); }
  const g = (t: string) => parts.find((p) => p.type === t)!.value;
  return { date: `${g('year')}-${g('month')}-${g('day')}`, min: +g('hour') * 60 + +g('minute'), weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(g('weekday')) };
}

export function slotAt(s: Slots, min: number): 1 | 2 | null {
  for (const n of [1, 2] as const) { const [a, b] = range(s, n); if (min >= a && min < b) return n; }
  return null;
}

export function phase(s: Slots, min: number) {
  const [a1, b1] = range(s, 1), [a2, b2] = range(s, 2);
  if (min < a1) return { now: 'fasting' as const, next: 1 as const, minsToNext: a1 - min };
  if (min < b1) return { now: 'meal1' as const, next: 2 as const, minsToNext: a2 - min };
  if (min < a2) return { now: 'between' as const, next: 2 as const, minsToNext: a2 - min };
  if (min < b2) return { now: 'meal2' as const, next: null, minsToNext: null };
  return { now: 'closed' as const, next: null, minsToNext: null };
}

export const planEditable = (s: Slots, meal: 1 | 2, min: number) => min < range(s, meal)[0];

export function lockState(a: { slots: Slots; min: number; planWritten: boolean; resolved: MealState[] }) {
  // Only while Meal 2's plan can still be written: after that the database refuses plan edits, so asking would trap him.
  if (a.min >= range(a.slots, 1)[0] && a.min < range(a.slots, 2)[0] && !a.planWritten) return { locked: true, message: "Write today's plan first" };
  for (const n of [1, 2] as const) {
    const [from, to] = range(a.slots, n);
    if (a.min < from || a.resolved.some((r) => r.slot === n)) continue;
    if (a.min >= to) continue; // closed with no log: it's failed (mealFailed), nothing left to ask
    return { locked: true, message: `Log Meal ${n} photo` };
  }
  return { locked: false, message: '' };
}

export const SLEEP_MIN = 7 * 60;

/** Apps lock for 7 hours from bedtime ('HH:MM', local), which may run past midnight. null bedtime = off. */
export function sleepLock(bedtime: string | null, min: number) {
  if (!bedtime) return { locked: false, message: '' };
  const bed = +bedtime.slice(0, 2) * 60 + +bedtime.slice(3, 5), end = (bed + SLEEP_MIN) % 1440;
  if ((min - bed + 1440) % 1440 >= SLEEP_MIN) return { locked: false, message: '' };
  const hhmm = `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
  return { locked: true, message: `Bedtime ra. Phone down, padukko: 7 hours sleep. Apps open at ${hhmm}.` };
}

/** Where the night is: 'sleep' inside the bedtime lock (or 10 pm to 5 am with no bedtime), 'wind-down' the hour before bedtime. */
export function nightPhase(bedtime: string | null, min: number): 'day' | 'wind-down' | 'sleep' {
  if (!bedtime) return min >= 22 * 60 || min < 5 * 60 ? 'sleep' : 'day';
  if (sleepLock(bedtime, min).locked) return 'sleep';
  const toBed = (+bedtime.slice(0, 2) * 60 + +bedtime.slice(3, 5) - min + 1440) % 1440;
  return toBed <= 60 ? 'wind-down' : 'day';
}

/** Office hours ('HH:MM', Mon-Fri, weekday 0 = Sun). shortcut: Mon-Fri is fixed; add a days column if the office days ever change. */
export function workPhase(from: string | null, to: string | null, weekday: number, min: number): 'off' | 'before' | 'at' | 'after' {
  if (!from || !to || weekday === 0 || weekday === 6) return 'off';
  const f = +from.slice(0, 2) * 60 + +from.slice(3, 5), t = +to.slice(0, 2) * 60 + +to.slice(3, 5);
  return min < f ? 'before' : min < t ? 'at' : 'after';
}

/** A meal fails when its window closes with no log (or he logged it missed). Skipped is his own call, not a fail. */
export const mealFailed = (s: Slots, n: 1 | 2, min: number, status?: string | null) =>
  status === 'missed' || (status == null && min >= range(s, n)[1]);

/** The day's food: 'not completed' once the eating window has closed with a failed meal. */
export function foodStatus(s: Slots, min: number, rows: { slot: number | null; status: string | null }[]) {
  if (min < range(s, 2)[1]) return 'open' as const;
  const failed = ([1, 2] as const).some((n) => mealFailed(s, n, min, rows.find((r) => r.slot === n)?.status));
  return failed ? 'not completed' as const : 'completed' as const;
}

/** An open task with a due time fails once its day is over: an earlier day, or today after the sleep window starts. */
export function taskFailed(due: number | null, now: number, midnight: number, min: number, bedtime: string | null) {
  if (due == null) return false;
  if (due < midnight) return true;
  return due < midnight + 864e5 && min >= 12 * 60 && nightPhase(bedtime, min) === 'sleep';
}

/** taskFailed on the phone's own clock, for the task lists. */
export function taskFailedNow(dueAt: string | null, bedtime: string | null, now = new Date()) {
  const mid = new Date(now); mid.setHours(0, 0, 0, 0);
  return taskFailed(dueAt ? +new Date(dueAt) : null, +now, +mid, now.getHours() * 60 + now.getMinutes(), bedtime);
}
