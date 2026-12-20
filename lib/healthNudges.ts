import 'server-only';
import type { admin, Push } from './push';
import { dueNudges } from './nudges';
import { dayGoal, stepGoal, sumMacros } from './goals';
import { localClock, workPhase, type Slots } from './schedule';
import type { PlanItem } from './foods';
import { studyFromMin, studyToday } from './studyToday';

/** Today's health nudges for everyone with notifications on. Each kind is claimed in nudges_sent first, so it goes once a day. */
export async function healthNudges(db: ReturnType<typeof admin>, now: number) {
  const { data: subs } = await db.from('push_subscriptions').select('user_id');
  const out: { userId: string; msg: Push }[] = [];
  for (const userId of [...new Set((subs ?? []).map((s) => s.user_id as string))]) {
    const { data: p } = await db.from('profiles').select('time_zone, meal1_from, meal1_to, meal2_from, meal2_to, kcal_goal, protein_goal, carbs_goal, fat_goal, goal_weight_kg, step_goal, study_from, work_from, work_to').eq('id', userId).single();
    if (!p) continue;
    const clock = localClock(p.time_zone, now), midnight = new Date(now - (now % 6e4) - clock.min * 6e4).toISOString();
    const [{ data: plans }, { data: meals }, { data: w }, { data: day }, { data: sent }, study] = await Promise.all([
      db.from('day_plans').select('meal, items').eq('user_id', userId).eq('day', clock.date),
      db.from('meals').select('slot, kcal, protein, carbs, fat').eq('user_id', userId).gte('eaten_at', midnight),
      db.from('weights').select('kg, at').eq('user_id', userId).order('at', { ascending: false }).limit(1).maybeSingle(),
      db.from('health_days').select('steps').eq('user_id', userId).eq('day', clock.date).maybeSingle(),
      db.from('nudges_sent').select('kind').eq('user_id', userId).eq('day', clock.date),
      studyToday(db, userId, clock.date),
    ]);
    const planText = (m: 1 | 2) => ((plans ?? []).find((r) => r.meal === m)?.items as PlanItem[] | undefined ?? []).map((i) => `${i.name} ${i.grams} g`).join(', ');
    const kg = w?.kg == null ? null : +w.kg;
    const due = dueNudges({
      min: clock.min, weekday: clock.weekday, slots: p as Slots,
      planWritten: (plans ?? []).some((r) => Array.isArray(r.items) && r.items.length > 0), plan: { 1: planText(1), 2: planText(2) },
      logged: (meals ?? []).map((m) => m.slot).filter((s): s is 1 | 2 => s === 1 || s === 2),
      steps: day?.steps ?? null, stepGoal: p.step_goal ?? stepGoal(null), eaten: sumMacros(meals ?? []), goal: dayGoal(p, kg), kg,
      daysSinceWeighIn: w ? Math.floor((now - new Date(w.at).getTime()) / 864e5) : null, sent: (sent ?? []).map((s) => s.kind),
      studyFrom: studyFromMin(p.study_from), studyDue: (study ?? []).filter((c) => !c.passed).map((c) => c.title),
      atWork: workPhase(p.work_from, p.work_to, clock.weekday, clock.min) === 'at',
    });
    if (!due.length) continue;
    // Claim first: only kinds this tick actually inserted get sent, so overlapping ticks never double up.
    const { data: claimed } = await db.from('nudges_sent').upsert(due.map((d) => ({ user_id: userId, day: clock.date, kind: d.kind })), { onConflict: 'user_id,day,kind', ignoreDuplicates: true }).select('kind');
    for (const d of due) if ((claimed ?? []).some((c) => c.kind === d.kind)) out.push({ userId, msg: { title: d.title, body: d.body, url: d.url, tag: 'health-' + d.kind } });
  }
  return out;
}
