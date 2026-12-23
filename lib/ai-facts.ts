// Compact plain-text facts for the daily brief and weekly review. Short on purpose: every line costs tokens.
import type { userDb } from './coach';
import { macrosOf, type Food, type PlanItem } from './foods.ts';
import { dayGoal, overBy, stepGoal, sumMacros, walkFor } from './goals.ts';
import { foodStatus, localClock, mealFailed, nightPhase, phase, SLEEP_MIN, taskFailed, workPhase, type Slots } from './schedule.ts';

type Db = ReturnType<typeof userDb>;
const DAY = 864e5;

/** Local calendar helpers for a browser time zone offset (getTimezoneOffset minutes). */
export function localDays(tz: number, now = Date.now()) {
  const local = now - tz * 6e4;
  const midnight = local - (local % DAY) + tz * 6e4; // today's local midnight, as a real instant
  const dow = new Date(local).getUTCDay(); // 0 = Sunday
  const monday = midnight - ((dow + 6) % 7) * DAY;
  const date = (t: number) => new Date(t - tz * 6e4).toISOString().slice(0, 10);
  return { midnight, monday, today: date(midnight), lastMonday: date(monday - 7 * DAY), date };
}

/** The first few names, and how many more there are: a cut list must never read as the whole list. */
const some = (names: string[], n = 8) => names.slice(0, n).join('; ') + (names.length > n ? `; and ${names.length - n} more` : '');
/** Skipped and missed meals are rows too, but nothing was eaten. */
const ate = (x: { status: string | null }) => x.status !== 'skipped' && x.status !== 'missed';

const sum = <T>(rows: T[], f: (r: T) => number) => rows.reduce((a, r) => a + f(r), 0);

const HEALTH_PROFILE = 'time_zone,meal1_from,meal1_to,meal2_from,meal2_to,kcal_goal,protein_goal,carbs_goal,fat_goal,goal_weight_kg,step_goal,sleep_goal_min,bedtime,work_from,work_to';
const LABEL: Record<string, string> = { on_plan: 'on plan', off_plan: 'off plan', skipped: 'skipped', missed: 'missed', extra: 'extra' };

/** What changes the brief: today's meals, the plan, the latest watch sync. Part of the brief's cache key, so it refreshes then. */
export async function briefStamp(db: Db) {
  const { data: p } = await db.from('profiles').select('time_zone,bedtime,meal1_from,meal1_to,meal2_from,meal2_to,work_from,work_to').single();
  const now = Date.now(), c = localClock(p?.time_zone ?? 'UTC', now), midnight = new Date(now - (now % 6e4) - c.min * 6e4).toISOString();
  const [m, pl, hd, ld, tk] = await Promise.all([
    db.from('meals').select('id', { count: 'exact', head: true }).gte('eaten_at', midnight),
    db.from('day_plans').select('meal', { count: 'exact', head: true }).eq('day', c.date),
    db.from('health_days').select('updated_at').order('updated_at', { ascending: false }).limit(1).maybeSingle(),
    db.from('lessons').select('id', { count: 'exact', head: true }).eq('done', true),
    db.from('tasks').select('id', { count: 'exact', head: true }).is('done_at', null), // finishing a task refreshes the brief
  ]);
  return `${c.date}:${nightPhase(p?.bedtime ?? null, c.min)}:${workPhase(p?.work_from ?? null, p?.work_to ?? null, c.weekday, c.min)}:${p ? phase(p as Slots, c.min).now : '-'}:${m.count ?? 0}:${pl.count ?? 0}:${hd.data?.updated_at?.slice(11, 16) ?? '-'}:${ld.count ?? 0}:${tk.count ?? 0}`;
}

/** Where the work day is, so the trainer only asks for what fits: no study or reading at the office. */
function workLine(from: string | null, to: string | null, w: 'off' | 'before' | 'at' | 'after', bedtime: string | null) {
  if (!from || !to) return '';
  const f = from.slice(0, 5), t = to.slice(0, 5), study = `Study and reading happen after office, from ${t}${bedtime ? ` until bedtime ${bedtime.slice(0, 5)}` : ''}.`;
  return {
    off: 'No office today (weekend): a free day for study, steps and rest.',
    before: `Office today ${f}-${t}; they get ready and leave before ${f}. Don't order study or reading now. ${study}`,
    at: `AT THE OFFICE until ${t}: they cannot study or read now. Only what fits at work: water, short walks on breaks, meals on time.`,
    after: `Office done for today (${f}-${t}). ${study}`,
  }[w];
}

/** Plan, meals, macros, steps and sleep for today, from the profile's own time zone. */
async function healthLines(db: Db) {
  const { data: p } = await db.from('profiles').select(HEALTH_PROFILE).single();
  if (!p) return [];
  const now = Date.now(), c = localClock(p.time_zone, now), midnight = new Date(now - (now % 6e4) - c.min * 6e4).toISOString();
  const [pl, m, f, w, hd] = await Promise.all([
    db.from('day_plans').select('meal,items').eq('day', c.date),
    db.from('meals').select('slot,status,kcal,protein,carbs,fat').gte('eaten_at', midnight),
    db.from('foods').select('id,name,kcal_100,protein_100,carbs_100,fat_100,piece_g'),
    db.from('weights').select('kg').order('at', { ascending: false }).limit(1).maybeSingle(),
    db.from('health_days').select('day,steps,sleep_min,workout_min').order('day', { ascending: false }).limit(1).maybeSingle(),
  ]);
  const foods = (f.data ?? []).map((x) => ({ ...x, kcal_100: +x.kcal_100, protein_100: +x.protein_100, carbs_100: +x.carbs_100, fat_100: +x.fat_100 })) as Food[];
  const plan = (n: 1 | 2) => (pl.data ?? []).find((r) => r.meal === n)?.items as PlanItem[] | undefined ?? [];
  const kg = w.data?.kg == null ? null : +w.data.kg, goal = dayGoal(p, kg), eaten = sumMacros(m.data ?? []), over = overBy(eaten, goal);
  const ph = phase(p as Slots, c.min), meals = m.data ?? [];
  const span = (x: number) => (x >= 60 ? `${Math.floor(x / 60)} h ${x % 60} min` : `${x} min`);
  const stepsGoal = p.step_goal ?? stepGoal(null), today = hd.data?.day === c.date ? hd.data : null;
  const hhmm = `${String(Math.floor(c.min / 60)).padStart(2, '0')}:${String(c.min % 60).padStart(2, '0')}`;
  return [
    `Local time now: ${hhmm}. ${{ day: 'Daytime.', 'wind-down': 'WIND-DOWN: bedtime within the hour.', sleep: 'SLEEP TIME: they should be asleep, not on the phone.' }[nightPhase(p.bedtime, c.min)]}`,
    workLine(p.work_from, p.work_to, workPhase(p.work_from, p.work_to, c.weekday, c.min), p.bedtime),
    `Now: ${{ fasting: `fasting, Meal 1 opens in ${span(ph.minsToNext ?? 0)}`, meal1: 'Meal 1 window is open', between: `between meals, Meal 2 opens in ${span(ph.minsToNext ?? 0)}`, meal2: 'Meal 2 window is open', closed: 'eating window closed for today' }[ph.now]}.`,
    plan(1).length || plan(2).length
      ? `Plan: ${([1, 2] as const).map((n) => `Meal ${n} = ${plan(n).map((i) => `${i.name} ${i.grams} g`).join(', ') || 'nothing planned'}`).join('; ')}.`
      : 'Plan: not written yet today.',
    `Meals today: ${([1, 2] as const).map((n) => { const x = meals.find((r) => r.slot === n); return `Meal ${n} ${mealFailed(p as Slots, n, c.min, x?.status) ? 'FAILED (not had)' : x ? LABEL[x.status ?? ''] ?? 'logged' : 'not logged yet'}`; }).join(', ')}${meals.some((r) => r.slot == null) ? `, extra food ${sumMacros(meals.filter((r) => r.slot == null)).kcal} kcal` : ''}.`,
    (() => { const left = ([1, 2] as const).filter((n) => !meals.some((r) => r.slot === n)).flatMap((n) => plan(n)), k = macrosOf(left, foods).kcal;
      return left.length ? `Planned food still to eat today: ${k} kcal; eating it would end the day at ${eaten.kcal + k} of ${goal.kcal} kcal.` : ''; })(),
    foodStatus(p as Slots, c.min, meals) === 'not completed' ? 'Food today: NOT COMPLETED (eating window closed with a failed meal).' : '',
    `Eaten today: ${eaten.kcal} of ${goal.kcal} kcal, protein ${eaten.protein} of ${goal.protein} g, carbs ${eaten.carbs} of ${goal.carbs} g, fat ${eaten.fat} of ${goal.fat} g. ${over > 0 ? `Over by ${over} kcal${kg ? `: burning it takes ${walkFor(over, kg).steps} steps (about ${walkFor(over, kg).minutes} min of brisk walking)` : ''}.` : `${goal.kcal - eaten.kcal} kcal left.`}`,
    hd.data?.sleep_min != null ? `Last recorded sleep: ${(hd.data.sleep_min / 60).toFixed(1)} h (strict minimum 7 h${hd.data.sleep_min < SLEEP_MIN ? ', BROKEN' : ', met'}; goal ${(p.sleep_goal_min / 60).toFixed(1)} h).` : '',
    p.bedtime ? `Bedtime: ${p.bedtime.slice(0, 5)}; apps lock for 7 hours from then.` : 'Bedtime: not set (Settings).',
    today?.steps != null ? `Steps today so far (last watch sync): ${today.steps} of ${stepsGoal} goal (${today.steps >= stepsGoal ? 'goal met' : `${stepsGoal - today.steps} short`}).` : `Steps goal: ${stepsGoal}; no watch sync yet today.`,
    today?.workout_min ? `Workout today: ${today.workout_min} min.` : '',
  ].filter(Boolean);
}

/** Facts for today's brief, or null when there is nothing to brief on (saves a request). */
/** study: today's study lines from the server (quizzes are server-only), see lib/studyToday. */
export async function dayFacts(db: Db, tz: number, study: string[] = []) {
  const { midnight, today } = localDays(tz);
  const iso = (t: number) => new Date(t).toISOString();
  const hm = (s: string) => new Date(new Date(s).getTime() - tz * 6e4).toISOString().slice(11, 16);
  const monthStart = (() => { const d = new Date(midnight - tz * 6e4); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) + tz * 6e4; })();
  const [p, t, b, s, e, bu, m, w, kg, hd] = await Promise.all([
    db.from('profiles').select('full_name,currency,daily_goal_min,kcal_goal,water_goal,goal_weight_kg,bedtime').single(),
    db.from('tasks').select('title,due_at').is('done_at', null).lt('due_at', iso(midnight + DAY)).order('due_at').limit(500),
    db.from('blocks').select('title,starts_at').gte('starts_at', iso(midnight)).lt('starts_at', iso(midnight + DAY)).order('starts_at').limit(50),
    db.from('study_sessions').select('minutes,started_at').gte('started_at', iso(midnight - DAY)),
    db.from('expenses').select('amount').gte('spent_at', iso(monthStart)),
    db.from('budgets').select('monthly'),
    db.from('meals').select('healthy,kcal,status').gte('eaten_at', iso(midnight - DAY)).lt('eaten_at', iso(midnight)),
    db.from('water').select('glasses').gte('logged_at', iso(midnight - DAY)).lt('logged_at', iso(midnight)),
    db.from('weights').select('kg').order('at', { ascending: false }).limit(1),
    db.from('health_days').select('steps,sleep_min').order('day', { ascending: false }).limit(1),
  ]);
  if ([p, t, b, s, e, bu, m, w, kg, hd].some((r) => r.error)) return null;
  const health = [...await healthLines(db), ...study];
  const pr = p.data!, food = m.data!.filter(ate);
  const overdue = t.data!.filter((x) => new Date(x.due_at).getTime() < midnight), dueToday = t.data!.filter((x) => new Date(x.due_at).getTime() >= midnight);
  const yesterdayMin = sum(s.data!.filter((x) => new Date(x.started_at).getTime() < midnight), (x) => x.minutes);
  const spent = sum(e.data!, (x) => +x.amount), budget = sum(bu.data!, (x) => +x.monthly);
  if (!t.data!.length && !b.data!.length && !s.data!.length && !e.data!.length && !m.data!.length && !kg.data!.length && !hd.data!.length && !health.some((l) => /^(Plan: Meal|Eaten today: [1-9])/.test(l))) return null;
  const cur = pr.currency;
  // Bedtime closes the day: whatever is still open from today counts as failed.
  const localMin = Math.floor((Date.now() - midnight) / 6e4), bedNow = localMin >= 12 * 60 && nightPhase(pr.bedtime, localMin) === 'sleep';
  const failedToday = dueToday.filter((x) => taskFailed(new Date(x.due_at).getTime(), Date.now(), midnight, localMin, pr.bedtime));
  return [
    `Today ${today}${pr.full_name ? `, for ${pr.full_name.split(' ')[0]}` : ''}.`,
    overdue.length ? `FAILED tasks (their day passed, not done): ${some(overdue.map((x) => `${x.title} (was due ${localDays(tz, new Date(x.due_at).getTime()).today})`))}.` : 'No failed tasks from earlier days.',
    failedToday.length ? `FAILED today (sleep window started, not done): ${some(failedToday.map((x) => x.title))}.` : '',
    dueToday.length > failedToday.length ? `Due today: ${some(dueToday.filter((x) => !failedToday.includes(x)).map((x) => `${x.title} (by ${hm(x.due_at)})`))}.` : failedToday.length ? '' : 'Nothing due today.',
    bedNow && study.some((l) => l.includes('not passed')) ? 'FAILED today: study quiz not passed by bedtime.' : '',
    b.data!.length ? `Schedule: ${some(b.data!.map((x) => `${hm(x.starts_at)} ${x.title}`))}.` : 'No blocks scheduled.',
    `Study today so far: ${sum(s.data!.filter((x) => new Date(x.started_at).getTime() >= midnight), (x) => x.minutes)} of ${pr.daily_goal_min} min goal.`,
    `Study yesterday: ${yesterdayMin} of ${pr.daily_goal_min} min goal (${yesterdayMin >= pr.daily_goal_min ? 'goal met' : `${pr.daily_goal_min - yesterdayMin} min short`}).`,
    `Spent this month so far: ${cur}${Math.round(spent)} in total${budget ? ` of ${cur}${Math.round(budget)} budgeted (${spent > budget ? 'over budget' : 'within budget'})` : ''}.`,
    food.length ? `Yesterday's food: ${food.length} meals, ${food.filter((x) => x.healthy).length} healthy, ${sum(food, (x) => x.kcal ?? 0)} of ${pr.kcal_goal} kcal; water ${sum(w.data!, (x) => x.glasses)} of ${pr.water_goal}.` : '',
    ...health,
    kg.data!.length ? `Weight ${+kg.data![0].kg} kg${pr.goal_weight_kg != null ? `, goal ${+pr.goal_weight_kg} kg` : ''}.` : '',
  ].filter(Boolean).join('\n');
}

/** Facts for the review of the week that started `lastMonday` (Mon to Sun), or null with nothing logged. */
export async function weekFacts(db: Db, tz: number) {
  const { monday, lastMonday, date } = localDays(tz);
  const from = new Date(monday - 7 * DAY).toISOString(), to = new Date(monday).toISOString(), before = new Date(monday - 14 * DAY).toISOString();
  const [p, s, td, e, m, w, kg, hd] = await Promise.all([
    db.from('profiles').select('currency,daily_goal_min,kcal_goal,water_goal,goal_weight_kg,time_zone,meal1_from,meal2_to,step_goal,sleep_goal_min').single(),
    db.from('study_sessions').select('minutes,started_at').gte('started_at', from).lt('started_at', to),
    db.from('tasks').select('id', { count: 'exact', head: true }).gte('done_at', from).lt('done_at', to),
    db.from('expenses').select('amount,category,spent_at').gte('spent_at', before).lt('spent_at', to),
    db.from('meals').select('healthy,kcal,eaten_at,slot,status').gte('eaten_at', from).lt('eaten_at', to),
    db.from('water').select('glasses').gte('logged_at', from).lt('logged_at', to),
    db.from('weights').select('kg,at').lt('at', to).order('at', { ascending: false }).limit(20),
    db.from('health_days').select('steps,sleep_min').gte('day', lastMonday).lt('day', date(monday)),
  ]);
  if ([p, s, td, e, m, w, kg, hd].some((r) => r.error)) return null;
  const pr = p.data!, cur = pr.currency;
  const perDay = s.data!.reduce<Record<string, number>>((a, x) => { const k = localDays(tz, new Date(x.started_at).getTime()).today; a[k] = (a[k] ?? 0) + x.minutes; return a; }, {});
  const days = Object.keys(perDay).length, hit = Object.values(perDay).filter((v) => v >= pr.daily_goal_min).length;
  const studied = sum(s.data!, (x) => x.minutes), weekGoal = pr.daily_goal_min * 7;
  const start = monday - 7 * DAY, at = (iso: string) => new Date(iso).getTime(); // compared as times: the database writes the same instant as different text
  const thisWeek = e.data!.filter((x) => at(x.spent_at) >= start), prevWeek = e.data!.filter((x) => at(x.spent_at) < start);
  const cats = Object.entries(thisWeek.reduce<Record<string, number>>((a, x) => ((a[x.category] = (a[x.category] ?? 0) + +x.amount), a), {})).sort((a, z) => z[1] - a[1]).slice(0, 3);
  const inWeek = kg.data!.filter((x) => at(x.at) >= start), startKg = kg.data!.find((x) => at(x.at) < start) ?? inWeek.at(-1);
  const food = m.data!.filter(ate);
  const logged = s.data!.length + thisWeek.length + m.data!.length + inWeek.length + (td.count ?? 0);
  if (!logged) return null;
  return [
    `Week Monday ${new Date(monday - 7 * DAY - tz * 6e4).toISOString().slice(0, 10)} to Sunday.`,
    `Study: ${studied} min on ${days} of 7 days; daily goal of ${pr.daily_goal_min} min met on ${hit} days; ${Math.round((studied / weekGoal) * 100)}% of the week's ${weekGoal} min goal.`,
    `Tasks done: ${td.count ?? 0}.`,
    `Spent: ${cur}${Math.round(sum(thisWeek, (x) => +x.amount))} (week before ${cur}${Math.round(sum(prevWeek, (x) => +x.amount))})${cats.length ? `; biggest first: ${cats.map(([c, v]) => `${c} ${cur}${Math.round(v)}`).join(', ')}` : ''}.`,
    food.length ? `Meals logged: ${food.length}, ${Math.round((food.filter((x) => x.healthy).length / food.length) * 100)}% healthy. Water: ${(sum(w.data!, (x) => x.glasses) / 7).toFixed(1)} glasses a day against a goal of ${pr.water_goal}.` : 'No meals logged.',
    ...planLines(pr, m.data!, hd.data!),
    inWeek.length && startKg ? `Weight: ${+startKg.kg} to ${+inWeek[0].kg} kg (${+inWeek[0].kg < +startKg.kg ? 'down' : +inWeek[0].kg > +startKg.kg ? 'up' : 'no change'} ${Math.abs(Math.round((+startKg.kg - +inWeek[0].kg) * 10) / 10)} kg)${pr.goal_weight_kg != null ? `, goal ${+pr.goal_weight_kg} kg` : ''}.` : '',
  ].filter(Boolean).join('\n');
}

type WeekProfile = { time_zone: string; meal1_from: string; meal2_to: string; step_goal: number | null; sleep_goal_min: number };
/** Plan adherence, eating-window days, and watch averages for the weekly review. */
function planLines(p: WeekProfile, meals: { eaten_at: string; slot: number | null; status: string | null }[], days: { steps: number | null; sleep_min: number | null }[]) {
  const count = (st: string) => meals.filter((x) => x.status === st).length;
  const toMin = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5), open = toMin(p.meal1_from), close = toMin(p.meal2_to);
  const byDay = meals.filter(ate).reduce<Record<string, number[]>>((a, x) => { const c = localClock(p.time_zone, new Date(x.eaten_at).getTime()); (a[c.date] ??= []).push(c.min); return a; }, {});
  const inside = Object.values(byDay).filter((mins) => mins.every((x) => x >= open && x < close)).length;
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
  const steps = avg(days.map((d) => d.steps).filter((x): x is number => x != null)), sleep = avg(days.map((d) => d.sleep_min).filter((x): x is number => x != null));
  const stepsGoal = p.step_goal ?? stepGoal(null);
  return [
    meals.some((x) => x.status) ? `Planned meals: ${count('on_plan')} on plan, ${count('off_plan')} off plan, ${count('skipped')} skipped, ${count('missed')} missed; ${count('extra')} extra foods.` : '',
    Object.keys(byDay).length ? `Eating window kept (all food between ${p.meal1_from.slice(0, 5)} and ${p.meal2_to.slice(0, 5)}) on ${inside} of ${Object.keys(byDay).length} days with food logged.` : '',
    steps != null ? `Steps: ${steps} a day on average against a goal of ${stepsGoal}.` : '',
    sleep != null ? `Sleep: ${(sleep / 60).toFixed(1)} h a night on average against a goal of ${(p.sleep_goal_min / 60).toFixed(1)} h.` : '',
  ].filter(Boolean);
}
