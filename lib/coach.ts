// Builds the money coach's view of one user: their own numbers, read with their own token.
import { createClient } from '@supabase/supabase-js';

/** A database client acting as the signed-in user, so row-level security applies. */
export const userDb = (token: string) => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
  auth: { persistSession: false }, global: { headers: { Authorization: 'Bearer ' + token } },
});

/** The user's money picture as plain text for the model. tz is the browser's getTimezoneOffset(), so months match theirs. */
export async function summary(db: ReturnType<typeof userDb>, tz: number) {
  const local = (d: Date | string) => new Date(new Date(d).getTime() - tz * 6e4); // shift so getUTC* reads local time
  const now = local(new Date());
  const monthStart = (back: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1) + tz * 6e4);
  const since = monthStart(3).toISOString();

  const [p, e, b, g, d] = await Promise.all([
    db.from('profiles').select('currency,monthly_income,saving_target').single(),
    db.from('expenses').select('what,amount,category,spent_at').gte('spent_at', since),
    db.from('budgets').select('category,monthly'),
    db.from('savings_goals').select('id,name,target,due_date'),
    db.from('savings_deposits').select('goal_id,amount,created_at'),
  ]);
  if (p.error || e.error || b.error || g.error || d.error) return null;

  const cur = p.data.currency as string;
  const m = (n: number) => cur + (Math.round(n * 100) / 100).toLocaleString('en-US');
  const key = (iso: string) => { const x = local(iso); return `${x.getUTCFullYear()}-${x.getUTCMonth()}`; };
  const thisKey = key(new Date().toISOString());
  const exp = e.data.map((x) => ({ ...x, amount: +x.amount }));
  const thisMonth = exp.filter((x) => key(x.spent_at) === thisKey);
  const byCat = (rows: typeof exp) => rows.reduce<Record<string, number>>((a, x) => ((a[x.category] = (a[x.category] ?? 0) + x.amount), a), {});
  const budgets: Record<string, number> = Object.fromEntries(b.data.map((x) => [x.category, +x.monthly]));

  const days = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  const lines = [
    `Today: ${now.toISOString().slice(0, 10)} (day ${now.getUTCDate()} of ${days} this month). Currency: ${cur}.`,
    `Monthly income after tax: ${p.data.monthly_income == null ? 'not set' : m(+p.data.monthly_income)}.`,
    `Monthly savings target: ${m(+p.data.saving_target)}.`,
    ...(p.data.monthly_income == null ? [] : [((left: number) => (left >= 0 ? `Can still spend this month and hit the savings target: ${m(left)}` : `Already ${m(-left)} past what they can spend and still hit the savings target`) + ' (income minus target minus spending so far; use this figure, don’t work it out again).')(+p.data.monthly_income - +p.data.saving_target - thisMonth.reduce((a, x) => a + x.amount, 0))]),
    '',
    `Spending this month so far: ${m(thisMonth.reduce((a, x) => a + x.amount, 0))}.`,
    ...Object.entries(byCat(thisMonth)).sort((a, z) => z[1] - a[1]).map(([c, v]) => `- ${c}: ${m(v)}${budgets[c] ? ` (budget ${m(budgets[c])}, ${v > budgets[c] ? `OVER budget by ${m(v - budgets[c])}` : `${m(budgets[c] - v)} left, not over`})` : ''}`),
    ...Object.entries(budgets).filter(([c]) => !thisMonth.some((x) => x.category === c)).map(([c, v]) => `- ${c}: ${m(0)} (budget ${m(v)}, nothing spent yet)`),
    `Biggest expenses this month: ${[...thisMonth].sort((a, z) => z.amount - a.amount).slice(0, 5).map((x) => `${x.what} ${m(x.amount)}`).join(', ') || 'none'}.`,
    '',
    'Previous months, total spending and top categories:',
    ...[1, 2, 3].map((back) => {
      const start = local(monthStart(back)), k = `${start.getUTCFullYear()}-${start.getUTCMonth()}`;
      const rows = exp.filter((x) => key(x.spent_at) === k);
      const top = Object.entries(byCat(rows)).sort((a, z) => z[1] - a[1]).slice(0, 3).map(([c, v]) => `${c} ${m(v)}`).join(', ');
      return `- ${start.toLocaleString('en-US', { month: 'long', timeZone: 'UTC' })}: ${rows.length ? m(rows.reduce((a, x) => a + x.amount, 0)) + (top ? ` (${top})` : '') : 'nothing logged'}`;
    }),
    '',
    `Savings: ${m(d.data.reduce((a, x) => a + +x.amount, 0))} put away in total, ${m(d.data.filter((x) => key(x.created_at) === thisKey).reduce((a, x) => a + +x.amount, 0))} this month.`,
    ...(g.data.length ? g.data.map((x) => {
      const saved = d.data.filter((y) => y.goal_id === x.id).reduce((a, y) => a + +y.amount, 0);
      return `- Goal "${x.name}": ${m(saved)} of ${m(+x.target)}${x.due_date ? `, by ${x.due_date}` : ''}`;
    }) : ['- No savings goals yet.']),
  ];
  return '<numbers>\n' + lines.join('\n') + '\n</numbers>';
}
