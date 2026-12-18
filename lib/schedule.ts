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
    return { locked: true, message: a.min < to ? `Log Meal ${n} photo` : `Meal ${n} was missed. Tell Climb what you ate instead` };
  }
  return { locked: false, message: '' };
}
