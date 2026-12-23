'use client';
import Link from 'next/link';
import { useState } from 'react';
import { act, supabase, toast, type DayPlan as Plan, type Food, type PlanItem, type Profile } from '@/lib/db';
import { gramsFor, macrosOf, type Macros } from '@/lib/foods';
import { planEditable, type Slots } from '@/lib/schedule';
import { Card, btnGhost, inputCls } from './ui';

const hm = (t: string) => t.slice(0, 5);
export const macroLine = (m: Macros) => `${m.kcal} kcal · P ${m.protein} · C ${m.carbs} · F ${m.fat}`;

/** A list of foods with grams, and a row to add one from his food list. Used by the plan, photo meals and extras. */
export function ItemsEditor({ items, foods, onChange, disabled }: { items: PlanItem[]; foods: Food[]; onChange: (v: PlanItem[]) => void; disabled?: boolean }) {
  const [foodId, setFoodId] = useState(''), [amount, setAmount] = useState(''), [unit, setUnit] = useState<'g' | 'pc'>('g');
  const food = foods.find((f) => f.id === foodId);
  function add(e: React.FormEvent) {
    e.preventDefault();
    if (!food || !(+amount > 0)) return;
    const grams = gramsFor(food, +amount, food.piece_g ? unit : 'g');
    if (!(grams >= 1 && grams <= 5000)) return toast('One food can be 1 to 5,000 g.');
    onChange([...items, { food_id: food.id, name: food.name, grams }]); setAmount('');
  }
  return (
    <div>
      <ul>
        {items.map((it, i) => (
          <li key={items.length + '-' + i} className="flex min-h-11 items-center justify-between gap-2 border-b border-sky text-[15px] last:border-0">
            <span className="min-w-0 [overflow-wrap:anywhere]">{it.name}, {it.grams} g</span>
            {!disabled && <button type="button" onClick={() => onChange(items.filter((_, j) => j !== i))} aria-label={`Remove ${it.name}`} className="min-h-11 px-2 text-sm text-ink3 underline">Remove</button>}
          </li>
        ))}
      </ul>
      {!disabled && (foods.length === 0
        ? <p className="mt-2 text-sm text-ink2">Add your foods in <Link href="/settings" className="underline">Settings</Link> first.</p>
        : <form onSubmit={add} className="mt-2 flex flex-wrap gap-2">
            <select value={foodId} onChange={(e) => { setFoodId(e.target.value); setUnit(foods.find((f) => f.id === e.target.value)?.piece_g ? 'pc' : 'g'); }} aria-label="Food" className={inputCls + ' basis-full'}>
              <option value="">Pick a food</option>
              {foods.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
            <input type="number" min={0.1} max={5000} step="any" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={unit === 'pc' ? 'Pieces' : 'Grams'} aria-label="Amount" className={inputCls + ' !w-auto min-w-0 flex-1'} />
            {food?.piece_g && <select value={unit} onChange={(e) => setUnit(e.target.value as 'g' | 'pc')} aria-label="Unit" className={inputCls + ' !w-20'}><option value="pc">pc</option><option value="g">g</option></select>}
            <button className={btnGhost + ' !min-h-12'} disabled={!food || !(+amount > 0)}>Add</button>
          </form>)}
    </div>
  );
}

/** The morning plan: what Meal 1 and Meal 2 will be. Each meal locks when its slot opens (the database enforces it). */
export function DayPlan({ profile, plans, foods, date, min, goal }: { profile: Profile; plans: Plan[]; foods: Food[]; date: string; min: number; goal: Macros }) {
  const items = (n: 1 | 2) => plans.find((p) => p.meal === n)?.items ?? [];
  const save = (n: 1 | 2, next: PlanItem[]) => act(supabase.from('day_plans').upsert({ day: date, meal: n, items: next, updated_at: new Date().toISOString() }));
  const total = macrosOf([...items(1), ...items(2)], foods);
  const over = total.kcal > goal.kcal || total.carbs > goal.carbs || total.fat > goal.fat;
  const written = plans.some((p) => p.items.length);
  const late = !planEditable(profile as Slots, 2, min); // both meals fixed: nothing left to write today
  return (
    <Card className="mt-4" label="Today's plan" lamp={!written && !late} say={written ? 'Plan’s set. Eat what you wrote.' : late ? 'Today’s plan is closed. Write tomorrow’s in the morning.' : planEditable(profile as Slots, 1, min) ? 'Write today’s plan before Meal 1. It locks when the meal starts.' : 'Meal 1 is fixed now. You can still plan Meal 2 before it opens.'}>
      <b>Today’s plan</b>
      {([1, 2] as const).map((n) => {
        const open = planEditable(profile as Slots, n, min);
        return (
          <div key={n} className="mt-3">
            <div className="flex items-baseline justify-between text-sm"><b>Meal {n}</b><span className="text-ink2">{hm(n === 1 ? profile.meal1_from : profile.meal2_from)}–{hm(n === 1 ? profile.meal1_to : profile.meal2_to)}{open ? '' : ' · fixed'}</span></div>
            {!open && !items(n).length ? <p className="text-sm text-ink2">No plan was written.</p> : <ItemsEditor items={items(n)} foods={foods} disabled={!open} onChange={(v) => save(n, v)} />}
            {items(n).length > 0 && <p className="mt-1 text-sm text-ink2">{macroLine(macrosOf(items(n), foods))}</p>}
          </div>
        );
      })}
      {written && <p className={`mt-3 text-sm ${over ? 'font-bold text-summit' : 'text-ink2'}`}>Plan total {macroLine(total)}. Goal {goal.kcal} kcal · C {goal.carbs} · F {goal.fat}{over ? '. This plan is over your goal.' : '.'}</p>}
    </Card>
  );
}
