// Health nudges for the minute tick. Pure: the tick gathers the day and sends whatever this returns;
// nudges_sent makes each kind go once a day.
import type { Macros } from './foods.ts';
import { overBy, walkFor } from './goals.ts';
import type { Slots } from './schedule.ts';

export type Nudge = { kind: string; title: string; body: string; url: string };
type Day = {
  min: number; weekday: number; slots: Slots; planWritten: boolean; plan: Record<1 | 2, string>; logged: (1 | 2)[];
  steps: number | null; stepGoal: number; eaten: Macros; goal: Macros; kg: number | null; daysSinceWeighIn: number | null; sent: string[];
  studyFrom: number | null; studyDue: string[]; // daily courses with no pass today
  atWork: boolean;
};

const toMin = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const n = (x: number) => x.toLocaleString('en-IN');

export function dueNudges(d: Day): Nudge[] {
  const out: Nudge[] = [];
  const over = overBy(d.eaten, d.goal), walk = over > 0 && d.kg ? walkFor(over, d.kg) : null;
  if (d.min >= 600 && !d.planWritten) out.push({ kind: 'plan', title: 'Write today’s plan', body: 'Plan Meal 1 and Meal 2 before 1 PM. Your apps lock until it’s written.', url: '/fuel' });
  for (const m of [1, 2] as const) {
    const from = toMin(m === 1 ? d.slots.meal1_from : d.slots.meal2_from), to = toMin(m === 1 ? d.slots.meal1_to : d.slots.meal2_to);
    if (d.min < from || d.min >= to || d.logged.includes(m)) continue;
    const plan = d.plan[m] || 'no plan written';
    const lead = m === 2 ? (over > 0 ? `${n(over)} kcal over. ${walk ? `Walk ${n(walk.steps)} steps first. ` : ''}` : `${n(d.goal.kcal - d.eaten.kcal)} kcal left. `) : '';
    out.push({ kind: 'meal' + m, title: `Meal ${m} time`, body: `${lead}${plan}. Log it with a photo.`, url: '/fuel' });
  }
  if (d.min >= 1110 && d.steps != null && d.steps < 0.6 * d.stepGoal) {
    const left = d.stepGoal - d.steps;
    out.push({ kind: 'steps', title: 'Time to move', body: `${n(left)} steps to go: a ${Math.round(left / 100)}-min walk now.`, url: '/fuel' });
  }
  if (over > 0) out.push({ kind: 'over', title: 'Over today’s goal', body: `Over by ${n(over)} kcal.${walk ? ` Walk ${n(walk.steps)} steps (about ${walk.minutes} min).` : ''}`, url: '/fuel' });
  if (d.studyFrom != null && d.min >= d.studyFrom && d.studyDue.length && !d.atWork) {
    const more = d.studyDue.slice(1);
    out.push({ kind: 'study', title: 'Study lock is on', body: `Pass today’s ${d.studyDue[0]} quiz to unlock your apps${more.length ? ` (${more.join(', ')} too)` : ''}.`, url: '/learn' });
  }
  if (d.weekday === 0 && d.min >= 540 && (d.daysSinceWeighIn == null || d.daysSinceWeighIn >= 7)) out.push({ kind: 'weigh', title: 'Weekly weigh-in', body: 'Step on the scale and log it in Fuel.', url: '/fuel' });
  return out.filter((x) => !d.sent.includes(x.kind));
}
