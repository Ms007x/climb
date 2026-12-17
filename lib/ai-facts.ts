// Compact plain-text facts for the daily brief and weekly review. Short on purpose: every line costs tokens.
import type { userDb } from './coach';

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

const sum = <T>(rows: T[], f: (r: T) => number) => rows.reduce((a, r) => a + f(r), 0);

/** Facts for today's brief, or null when there is nothing to brief on (saves a request). */
export async function dayFacts(db: Db, tz: number) {
  const { midnight, today } = localDays(tz);
  const iso = (t: number) => new Date(t).toISOString();
  const hm = (s: string) => new Date(new Date(s).getTime() - tz * 6e4).toISOString().slice(11, 16);
  const monthStart = (() => { const d = new Date(midnight - tz * 6e4); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) + tz * 6e4; })();
  const [p, t, b, s, e, bu, m, w, kg, hd] = await Promise.all([
    db.from('profiles').select('full_name,currency,daily_goal_min,kcal_goal,water_goal,goal_weight_kg').single(),
    db.from('tasks').select('title,due_at').is('done_at', null).lt('due_at', iso(midnight + DAY)).order('due_at').limit(8),
    db.from('blocks').select('title,starts_at').gte('starts_at', iso(midnight)).lt('starts_at', iso(midnight + DAY)).order('starts_at').limit(6),
    db.from('study_sessions').select('minutes,started_at').gte('started_at', iso(midnight - DAY)),
    db.from('expenses').select('amount').gte('spent_at', iso(monthStart)),
    db.from('budgets').select('monthly'),
    db.from('meals').select('healthy,kcal').gte('eaten_at', iso(midnight - DAY)).lt('eaten_at', iso(midnight)),
    db.from('water').select('glasses').gte('logged_at', iso(midnight - DAY)).lt('logged_at', iso(midnight)),
    db.from('weights').select('kg').order('at', { ascending: false }).limit(1),
    db.from('health_days').select('steps,sleep_min').order('day', { ascending: false }).limit(1),
  ]);
  if ([p, t, b, s, e, bu, m, w, kg, hd].some((r) => r.error)) return null;
  const pr = p.data!;
  const overdue = t.data!.filter((x) => new Date(x.due_at).getTime() < midnight), dueToday = t.data!.filter((x) => new Date(x.due_at).getTime() >= midnight);
  const yesterdayMin = sum(s.data!.filter((x) => new Date(x.started_at).getTime() < midnight), (x) => x.minutes);
  const spent = sum(e.data!, (x) => +x.amount), budget = sum(bu.data!, (x) => +x.monthly);
  if (!t.data!.length && !b.data!.length && !s.data!.length && !e.data!.length && !m.data!.length && !kg.data!.length) return null;
  const cur = pr.currency;
  return [
    `Today ${today}${pr.full_name ? `, for ${pr.full_name.split(' ')[0]}` : ''}.`,
    overdue.length ? `Overdue tasks: ${overdue.map((x) => x.title).join('; ')}.` : 'No overdue tasks.',
    dueToday.length ? `Due today: ${dueToday.map((x) => x.title).join('; ')}.` : 'Nothing due today.',
    b.data!.length ? `Schedule: ${b.data!.map((x) => `${hm(x.starts_at)} ${x.title}`).join('; ')}.` : 'No blocks scheduled.',
    `Study yesterday: ${yesterdayMin} of ${pr.daily_goal_min} min goal (${yesterdayMin >= pr.daily_goal_min ? 'goal met' : `${pr.daily_goal_min - yesterdayMin} min short`}).`,
    `Spent this month so far: ${cur}${Math.round(spent)} in total${budget ? ` of ${cur}${Math.round(budget)} budgeted (${spent > budget ? 'over budget' : 'within budget'})` : ''}.`,
    m.data!.length ? `Yesterday's food: ${m.data!.length} meals, ${m.data!.filter((x) => x.healthy).length} healthy, ${sum(m.data!, (x) => x.kcal ?? 0)} of ${pr.kcal_goal} kcal; water ${sum(w.data!, (x) => x.glasses)} of ${pr.water_goal}.` : '',
    hd.data!.length ? `Watch, latest day: ${hd.data![0].steps ?? '?'} steps, ${hd.data![0].sleep_min != null ? (hd.data![0].sleep_min / 60).toFixed(1) + ' h sleep' : 'sleep not recorded'}.` : '',
    kg.data!.length ? `Weight ${+kg.data![0].kg} kg${pr.goal_weight_kg != null ? `, goal ${+pr.goal_weight_kg} kg` : ''}.` : '',
  ].filter(Boolean).join('\n');
}

/** Facts for the review of the week that started `lastMonday` (Mon to Sun), or null with nothing logged. */
export async function weekFacts(db: Db, tz: number) {
  const { monday } = localDays(tz);
  const from = new Date(monday - 7 * DAY).toISOString(), to = new Date(monday).toISOString(), before = new Date(monday - 14 * DAY).toISOString();
  const [p, s, td, e, m, w, kg] = await Promise.all([
    db.from('profiles').select('currency,daily_goal_min,kcal_goal,water_goal,goal_weight_kg').single(),
    db.from('study_sessions').select('minutes,started_at').gte('started_at', from).lt('started_at', to),
    db.from('tasks').select('id', { count: 'exact', head: true }).gte('done_at', from).lt('done_at', to),
    db.from('expenses').select('amount,category,spent_at').gte('spent_at', before).lt('spent_at', to),
    db.from('meals').select('healthy,kcal,eaten_at').gte('eaten_at', from).lt('eaten_at', to),
    db.from('water').select('glasses').gte('logged_at', from).lt('logged_at', to),
    db.from('weights').select('kg,at').lt('at', to).order('at', { ascending: false }).limit(20),
  ]);
  if ([p, s, td, e, m, w, kg].some((r) => r.error)) return null;
  const pr = p.data!, cur = pr.currency;
  const perDay = s.data!.reduce<Record<string, number>>((a, x) => { const k = localDays(tz, new Date(x.started_at).getTime()).today; a[k] = (a[k] ?? 0) + x.minutes; return a; }, {});
  const days = Object.keys(perDay).length, hit = Object.values(perDay).filter((v) => v >= pr.daily_goal_min).length;
  const studied = sum(s.data!, (x) => x.minutes), weekGoal = pr.daily_goal_min * 7;
  const thisWeek = e.data!.filter((x) => x.spent_at >= from), prevWeek = e.data!.filter((x) => x.spent_at < from);
  const cats = Object.entries(thisWeek.reduce<Record<string, number>>((a, x) => ((a[x.category] = (a[x.category] ?? 0) + +x.amount), a), {})).sort((a, z) => z[1] - a[1]).slice(0, 3);
  const inWeek = kg.data!.filter((x) => x.at >= from), startKg = kg.data!.find((x) => x.at < from) ?? inWeek.at(-1);
  const logged = s.data!.length + thisWeek.length + m.data!.length + inWeek.length + (td.count ?? 0);
  if (!logged) return null;
  return [
    `Week Monday ${new Date(monday - 7 * DAY - tz * 6e4).toISOString().slice(0, 10)} to Sunday.`,
    `Study: ${studied} min on ${days} of 7 days; daily goal of ${pr.daily_goal_min} min met on ${hit} days; ${Math.round((studied / weekGoal) * 100)}% of the week's ${weekGoal} min goal.`,
    `Tasks done: ${td.count ?? 0}.`,
    `Spent: ${cur}${Math.round(sum(thisWeek, (x) => +x.amount))} (week before ${cur}${Math.round(sum(prevWeek, (x) => +x.amount))})${cats.length ? `; biggest first: ${cats.map(([c, v]) => `${c} ${cur}${Math.round(v)}`).join(', ')}` : ''}.`,
    m.data!.length ? `Meals logged: ${m.data!.length}, ${Math.round((m.data!.filter((x) => x.healthy).length / m.data!.length) * 100)}% healthy. Water: ${(sum(w.data!, (x) => x.glasses) / 7).toFixed(1)} glasses a day against a goal of ${pr.water_goal}.` : 'No meals logged.',
    inWeek.length && startKg ? `Weight: ${+startKg.kg} to ${+inWeek[0].kg} kg (${+inWeek[0].kg < +startKg.kg ? 'down' : +inWeek[0].kg > +startKg.kg ? 'up' : 'no change'} ${Math.abs(Math.round((+startKg.kg - +inWeek[0].kg) * 10) / 10)} kg)${pr.goal_weight_kg != null ? `, goal ${+pr.goal_weight_kg} kg` : ''}.` : '',
  ].filter(Boolean).join('\n');
}
