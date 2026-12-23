'use client';
import { useState } from 'react';
import { act, supabase, useProfile, useRows, useToday, type Deposit, type Goal } from '@/lib/db';
import { daysInMonth, money, monthName, shortDate, startOfMonth } from '@/lib/time';
import { FillPeak, Steps } from '@/components/charts';
import { Card, Empty, Field, Loading, PageHead, Switch, btnCls, btnGhost, inputCls } from '@/components/ui';
import { openEdit } from '@/components/Edit';

const lastPut = new Map<string, number>(); // per button: a double tap is one deposit

export default function Savings() {
  const [all, setAll] = useState(false); // Recent shows 8 until asked for the rest
  const profile = useProfile();
  useToday(); // the month and its days left roll over at midnight
  const goals = useRows<Goal>('savings_goals', { order: 'created_at' });
  const deposits = useRows<Deposit>('savings_deposits');
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', target: '', due_date: '' });
  if (!profile || !goals || !deposits) return <Loading />;

  const cur = profile.currency, target = profile.saving_target;
  const month = startOfMonth().toISOString();
  const total = deposits.reduce((a, d) => a + d.amount, 0);
  const monthSaved = deposits.filter((d) => d.created_at >= month).reduce((a, d) => a + d.amount, 0);
  const left = Math.max(target - monthSaved, 0), daysLeft = daysInMonth() - new Date().getDate() + 1;
  const step = cur === '₹' ? 500 : cur === '¥' ? 1000 : 20;

  // Our own id lets the toast's Undo take back exactly this deposit.
  function put(goal: Goal | null) {
    const key = goal?.id ?? '';
    if (Date.now() - (lastPut.get(key) ?? 0) < 600) return; // each deposit has its own id, so act can't spot the repeat
    lastPut.set(key, Date.now());
    const id = crypto.randomUUID?.();
    return act(supabase.from('savings_deposits').insert({ amount: step, goal_id: goal?.id ?? null, ...(id && { id }) }),
      goal ? `+${money(step, cur)} to ${goal.name}` : `Put away ${money(step, cur)}`, id ? () => supabase.from('savings_deposits').delete().eq('id', id) : undefined);
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const ok = await act(supabase.from('savings_goals').insert({ name: form.name.trim(), target: +form.target, due_date: form.due_date || null }), 'Goal added');
    if (ok) { setForm({ name: '', target: '', due_date: '' }); setAdding(false); }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHead title={`${money(total, cur)} saved`} sub={`Across ${goals.length} ${goals.length === 1 ? 'goal' : 'goals'}. Every bit you put away counts toward this month too.`} />
      <Switch items={[['Spending', '/money'], ['Savings', '/savings']]} current="Savings" />

      <Card className="mt-4" label="This month" lamp={left > 0 || !goals.length} say={left ? `${money(left, cur)} to go this month. About ${money(Math.ceil(left / Math.max(daysLeft / 7, 1)), cur)} a week does it.` : 'Monthly target reached. Anything more is a bonus.'}>
        <div className="flex items-baseline justify-between"><b>{monthName()} target</b><span className="sign text-[26px]">{money(monthSaved, cur)} of {money(target, cur)}</span></div>
        <div className="mt-3"><Steps value={monthSaved} max={target} n={10} label={`${monthSaved} of ${target} saved this month`} /></div>
        <p className="mt-3 text-sm text-ink2">{left ? `${money(left, cur)} to go, ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left. About ${money(Math.ceil(left / Math.max(daysLeft / 7, 1)), cur)} a week.` : 'Monthly target reached. Anything more is a bonus.'}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button onClick={() => put(null)} className={btnGhost}>+{money(step, cur)} to the month only</button>
          <button onClick={() => openEdit({ deposit: null })} className={btnGhost + ' !border-line'}>Other amount</button>
        </div>
      </Card>

      <div className="mt-6 flex items-center justify-between">
        <h2 className="sign text-3xl">Goals</h2>
        <button onClick={() => setAdding(!adding)} aria-expanded={adding} className={btnGhost}>{adding ? 'Close' : 'New goal'}</button>
      </div>
      {adding && (
        <form onSubmit={add} className="fade mt-3 grid gap-3 rounded-3xl bg-card p-4">
          <Field label="What for"><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="New laptop" className={inputCls} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={`Target (${cur})`}><input required type="number" min={1} step="any" inputMode="decimal" value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })} className={inputCls} /></Field>
            <Field label="By (optional)"><input type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} className={inputCls} /></Field>
          </div>
          <button className={btnCls} disabled={!form.name.trim() || !(+form.target > 0)}>Add goal</button>
        </form>
      )}
      {goals.length === 0 && !adding && <Empty>No goals yet. A laptop, a trip, an emergency buffer?</Empty>}
      <ul className="mt-3 grid gap-3">
        {goals.map((g, i) => {
          const saved = deposits.filter((d) => d.goal_id === g.id).reduce((a, d) => a + d.amount, 0);
          const reached = saved >= g.target;
          const weeks = g.due_date ? Math.max((new Date(g.due_date).getTime() - Date.now()) / 6048e5, 0) : 0;
          const plan = reached ? 'Summit reached. Pick the next one?'
            : g.due_date ? (weeks >= 1 ? `Put away ${money(Math.ceil((g.target - saved) / weeks), cur)} a week to make it.` : weeks > 0 ? `${money(Math.ceil(g.target - saved), cur)} to go before it’s due this week.` : 'Due now. Top it up or move the date.')
            : `${Math.round((saved / g.target) * 100)}% there. Keep topping it up.`;
          return (
            <li key={g.id} data-lamp={!left && goals.length && g === goals.find((x) => deposits.filter((d) => d.goal_id === x.id).reduce((a, d) => a + d.amount, 0) < x.target) ? '' : undefined} data-say={`${g.name}: ${plan}`} className="flex items-center gap-3 rounded-3xl bg-card p-3.5">
              <FillPeak frac={saved / g.target} id={'gp' + i} />
              <button onClick={() => openEdit({ goal: g })} aria-label={`Edit ${g.name}`} className="min-w-0 flex-1 text-left">
                <b className="block truncate">{g.name}</b>
                <div className="text-sm"><b>{money(saved, cur)}</b> of {money(g.target, cur)}{g.due_date ? ', by ' + new Date(g.due_date + 'T12:00').toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : ''}</div>
                <div className="text-[13px] text-ink2">{plan}</div>
              </button>
              <div className="flex flex-col gap-1">
                <button onClick={() => put(g)} aria-label={`Add ${money(step, cur)} to ${g.name}`} className={btnGhost}>+{money(step, cur)}</button>
                <button onClick={() => openEdit({ deposit: null, goalId: g.id })} aria-label={`Add another amount to ${g.name}`} className="min-h-11 px-3 text-sm text-ink2 underline">Other</button>
              </div>
            </li>
          );
        })}
      </ul>

      {deposits.length > 0 && <>
        <h2 className="sign mt-7 text-3xl">Recent</h2>
        <ul className="mt-2 rounded-3xl bg-card px-4">
          {[...deposits].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, all ? undefined : 8).map((d) => (
            <li key={d.id} className="flex min-h-14 items-center gap-3 border-b border-sky last:border-0">
              <button onClick={() => openEdit({ deposit: d })} aria-label={`Edit ${money(d.amount, cur)} deposit`} className="min-w-0 flex-1 py-2 text-left">
                <b className="block truncate">{goals.find((g) => g.id === d.goal_id)?.name ?? 'Monthly target'}</b>
                <span className="text-sm text-ink2">{shortDate(d.created_at)}</span>
              </button>
              <b>{money(d.amount, cur)}</b>
              <button onClick={() => act(supabase.from('savings_deposits').delete().eq('id', d.id), 'Deposit removed', () => supabase.from('savings_deposits').insert(d))}
                aria-label={`Remove ${money(d.amount, cur)} deposit`} className="min-h-11 px-1 text-sm text-ink3 underline">Remove</button>
            </li>
          ))}
        </ul>
        {deposits.length > 8 && <button onClick={() => setAll(!all)} className="mt-2 min-h-11 w-full text-sm font-bold text-ink2 underline">{all ? 'Show fewer' : `Show all ${deposits.length}`}</button>}
      </>}
    </div>
  );
}
