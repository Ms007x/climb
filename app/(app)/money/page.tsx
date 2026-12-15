'use client';
import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import { act, supabase, toast, useProfile, useRows, type Budget, type Expense, useToday } from '@/lib/db';
import { daysInMonth, money, monthName, perDay, shortDate, startOfMonth } from '@/lib/time';
import { Card, Empty, Loading, PageHead, Switch, inputCls } from '@/components/ui';
import { openEdit } from '@/components/Edit';

const CATS = ['Food', 'Transport', 'Bills', 'Study', 'Fun', 'Other'];

export default function Money() {
  const day = useToday(); // re-read "today" when the date changes
  const profile = useProfile();
  let expenses = useRows<Expense>('expenses', { since: useMemo(() => startOfMonth().toISOString(), [day]), sinceCol: 'spent_at' });
  const budgets = useRows<Budget>('budgets');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [all, setAll] = useState(false);
  const cancelled = useRef(false);
  if (!profile || !expenses || !budgets) return <Loading />;

  const cur = profile.currency, now = new Date(), days = daysInMonth();
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString();
  expenses = expenses.filter((e) => e.spent_at < next); // dated next month: counts then, not now
  const spent = expenses.reduce((a, e) => a + e.amount, 0);
  const budget = budgets.reduce((a, b) => a + b.monthly, 0);
  // Budgets only cover some categories (rent usually has none), so pace and "left" use those categories' spending.
  const inBudget = budget ? expenses.filter((e) => budgets.some((b) => b.monthly > 0 && b.category === e.category)) : expenses;
  const used = inBudget.reduce((a, e) => a + e.amount, 0);
  const daily = perDay(inBudget, (e) => e.spent_at, (e) => e.amount, startOfMonth(), now.getDate());
  const cats = [...new Set([...CATS, ...expenses.map((e) => e.category)])].map((c) => ({
    c, spent: expenses.filter((e) => e.category === c).reduce((a, e) => a + e.amount, 0), budget: budgets.find((b) => b.category === c)?.monthly ?? 0,
  })).filter((x) => x.spent > 0 || x.budget > 0 || CATS.includes(x.c));
  const over = cats.filter((x) => x.budget > 0 && x.spent > x.budget);
  const pace = budget ? (budget / days) * now.getDate() : 0;

  // Pace chart: cumulative spending vs an even path to the budget.
  // Without a budget, scale to where this month is heading so early days don't look like a cliff.
  const W = 340, H = 150, max = Math.max(budget, (used / now.getDate()) * days, used, 1) * 1.08;
  const X = (i: number) => 4 + (i / (days - 1)) * (W - 8), Y = (v: number) => H - 4 - (v / max) * (H - 12);
  let c = 0; const line = daily.map((v, i) => `${X(i).toFixed(1)} ${Y((c += v)).toFixed(1)}`).join(' L');

  async function saveBudget(cat: string) {
    if (cancelled.current) { cancelled.current = false; return; } // Escape: keep the old budget
    setEditing(null);
    const v = parseFloat(draft), old = budgets!.find((b) => b.category === cat);
    if (draft.trim() === '') { if (old) await act(supabase.from('budgets').delete().eq('category', cat), `${cat} budget removed`, () => supabase.from('budgets').insert(old)); }
    else if (isNaN(v) || v < 0) toast('A budget can’t be negative.');
    else if (v !== old?.monthly) await act(supabase.from('budgets').upsert({ category: cat, monthly: v }), 'Budget updated');
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHead title={money(spent, cur)} right={<Link href="/coach" className="press flex min-h-11 flex-none items-center rounded-full bg-lamp px-4 text-sm font-bold text-snow">Ask the coach</Link>} sub={budget ? `spent in ${monthName()}. ${money(used, cur)} of your ${money(budget, cur)} budgets used, ${money(Math.max(budget - used, 0), cur)} left for ${days - now.getDate() + 1} days.` : `spent in ${monthName()}. Set budgets below to see your pace.`} />
      <Switch items={[['Spending', '/money'], ['Savings', '/savings']]} current="Spending" />

      <Card className="mt-4" label="Pace" lamp={!over.length} say={!budget ? 'No budgets yet. Set one per category below and I’ll watch your pace.' : used > pace ? `${money(used - pace, cur)} over pace. Slow down for a few days.` : `On pace. ${money(Math.max(budget - used, 0), cur)} left for ${days - now.getDate() + 1} days.`}>
        <div className="flex items-baseline justify-between"><b>Pace</b>
          {budget > 0 && <span className={`text-sm font-bold ${used > pace ? 'text-summit' : 'text-ink2'}`}>{used > pace ? `${money(used - pace, cur)} over pace` : 'On pace'}</span>}</div>
        <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 block w-full" role="img" aria-label={`Spent ${used.toFixed(0)} of budgeted categories so far against a budget of ${budget}`}>
          {budget > 0 && <path d={`M${X(0)} ${Y(0)} L${X(days - 1)} ${Y(budget)}`} stroke="var(--color-ridge)" strokeWidth="1.5" strokeDasharray="5 5" />}
          {budget > 0 && <path d={`M0 ${Y(budget)} H${W}`} stroke="var(--color-summit)" strokeWidth="1.2" strokeDasharray="2 4" />}
          {line && <path d={'M' + line} pathLength={1} fill="none" stroke="var(--color-granite)" strokeWidth="2.5" strokeLinejoin="round" className="draw" />}
        </svg>
      </Card>

      <Card className="mt-3" label="By category">
        <b>By category</b><span className="ml-2 text-sm text-ink2">Tap a budget to change it</span>
        <ul className="mt-2 grid gap-3">
          {cats.map((x) => {
            const ref = Math.max(x.budget, x.spent, 1);
            return (
              <li key={x.c} data-lamp={over[0] === x ? '' : undefined}
                data-say={!x.budget ? `${x.c} has no budget. Tap the amount to set one.` : x.spent > x.budget ? `${x.c} is ${money(x.spent - x.budget, cur)} over. Ease off it for the rest of ${monthName()}.` : `${x.c}: ${money(x.budget - x.spent, cur)} left of ${money(x.budget, cur)}.`}
                className="grid grid-cols-[84px_minmax(0,1fr)_auto] items-center gap-3 text-[15px]">
                <span>{x.c}</span>
                <span className="flex h-2.5 overflow-hidden rounded-full bg-sky" role="img" aria-label={`${x.c}: ${x.spent.toFixed(2)} of ${x.budget}`}>
                  <span className="growx h-full bg-granite" style={{ width: (Math.min(x.spent, x.budget || x.spent) / ref) * 100 + '%' }} />
                  {x.budget > 0 && x.spent > x.budget && <span className="growx h-full bg-summit" style={{ width: ((x.spent - x.budget) / ref) * 100 + '%' }} />}
                </span>
                {editing === x.c ? (
                  <form onSubmit={(e) => { e.preventDefault(); saveBudget(x.c); }} className="flex">
                    <input autoFocus type="number" min={0} step="any" inputMode="decimal" value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => saveBudget(x.c)} onKeyDown={(e) => { if (e.key === 'Escape') { cancelled.current = true; setEditing(null); } }} aria-label={`Monthly budget for ${x.c}`} className={inputCls + ' !h-11 w-24 !px-2'} />
                  </form>
                ) : (
                  <button onClick={() => { cancelled.current = false; setEditing(x.c); setDraft(String(x.budget || '')); }} className="min-h-11 text-right text-sm">
                    <b>{money(x.spent, cur)}</b><span className="text-ink2"> / {x.budget ? money(x.budget, cur) : 'set'}</span>{x.budget > 0 && x.spent > x.budget && <b className="block text-[13px] text-summit">{money(x.spent - x.budget, cur)} over</b>}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </Card>


      <h2 className="sign mt-7 text-3xl">Recent</h2>
      {expenses.length === 0 ? <Empty>No spending logged this month. Try “coffee 3.50” in Add.</Empty> : (
        <ul className="mt-2 rounded-3xl bg-card px-4">
          {[...expenses].sort((a, b) => b.spent_at.localeCompare(a.spent_at)).slice(0, all ? undefined : 12).map((e) => (
            <li key={e.id} className="flex min-h-14 items-center gap-3 border-b border-sky last:border-0">
              <button onClick={() => openEdit({ expense: e })} aria-label={`Edit ${e.what}`} className="min-w-0 flex-1 text-left"><b className="block truncate">{e.what}</b><span className="text-sm text-ink2">{e.category}, {shortDate(e.spent_at)}</span></button>
              <b>{money(e.amount, cur)}</b>
              <button onClick={() => act(supabase.from('expenses').delete().eq('id', e.id), 'Expense deleted', () => supabase.from('expenses').insert(e))} aria-label={`Delete ${e.what}`} className="min-h-11 px-1 text-sm text-ink3 underline">Delete</button>
            </li>
          ))}
        </ul>
      )}
      {expenses.length > 12 && (
        <button onClick={() => setAll(!all)} className="mt-2 min-h-11 w-full text-sm font-bold text-ink2 underline">{all ? 'Show fewer' : `Show all ${expenses.length}`}</button>
      )}
    </div>
  );
}
