'use client';
import { useEffect, useState } from 'react';
import { act, supabase, toast, useRows, type HealthDay, type Profile, type Weight } from '@/lib/db';
import { macroGoals, stepGoal, suggestCalories } from '@/lib/goals';
import { ageFrom } from '@/lib/time';
import { Card, Field, btnCls, btnGhost, inputCls } from './ui';

const hm = (t: string) => t.slice(0, 5);

/** Average of the last 7 synced days with steps, or null before the watch has sent any. */
export function avgSteps(days: HealthDay[] | null) {
  const s = (days ?? []).filter((d) => d.steps != null).slice(-7);
  return s.length ? Math.round(s.reduce((a, d) => a + d.steps!, 0) / s.length) : null;
}

/** Calorie goal (his number; Climb suggests one), macros that follow from it, and the two meal slots. */
export function FoodGoals({ profile }: { profile: Profile }) {
  const weights = useRows<Weight>('weights', { order: 'at' });
  const days = useRows<HealthDay>('health_days', { order: 'day' });
  const kg = weights?.at(-1)?.kg ?? null, avg = avgSteps(days);
  const [f, setF] = useState({ kcal: '', protein: '', carbs: '', fat: '', manual: false, m1f: '', m1t: '', m2f: '', m2t: '' });
  useEffect(() => setF({
    kcal: String(profile.kcal_goal), protein: String(profile.protein_goal), carbs: String(profile.carbs_goal ?? ''), fat: String(profile.fat_goal ?? ''), manual: profile.manual_goals,
    m1f: hm(profile.meal1_from), m1t: hm(profile.meal1_to), m2f: hm(profile.meal2_from), m2t: hm(profile.meal2_to),
  }), [profile.id]); // eslint-disable-line react-hooks/exhaustive-deps -- fill once: a background sync must not wipe typing

  const s = suggestCalories({ kg, heightCm: profile.height_cm, age: profile.dob ? ageFrom(profile.dob) : null, sex: profile.sex, goalKg: profile.goal_weight_kg, avgSteps: avg });
  const kcal = Math.max(800, Math.min(20000, Math.round(+f.kcal || 0)));
  const auto = macroGoals(kcal, profile.goal_weight_kg, kg, profile.protein_goal);
  const macros = f.manual ? { protein: Math.round(+f.protein || 0), carbs: Math.round(+f.carbs || 0), fat: Math.round(+f.fat || 0) } : auto;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!(f.m1f < f.m1t && f.m1t <= f.m2f && f.m2f < f.m2t)) return toast('Meal times must run in order: Meal 1, then Meal 2, each ending after it starts.');
    await act(supabase.from('profiles').update({
      kcal_goal: kcal, protein_goal: Math.max(1, macros.protein), carbs_goal: macros.carbs, fat_goal: macros.fat, manual_goals: f.manual, step_goal: stepGoal(avg),
      meal1_from: f.m1f, meal1_to: f.m1t, meal2_from: f.m2f, meal2_to: f.m2t,
    }).eq('id', profile.id), 'Food goals saved');
  }

  const time = (k: 'm1f' | 'm1t' | 'm2f' | 'm2t', label: string) => <Field label={label}><input type="time" required value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className={inputCls} /></Field>;

  return (
    <form onSubmit={save}>
      <Card className="mt-3" label="Food goals">
        <b className="text-[17px]">Food goals</b>
        {'kcal' in s
          ? <div className="mt-2 rounded-2xl bg-sky p-3 text-[15px]">
              <div><b>Suggested: {s.kcal.toLocaleString('en-IN')} kcal a day.</b> {s.why}</div>
              <button type="button" onClick={() => setF({ ...f, kcal: String(s.kcal) })} className={btnGhost + ' mt-2'}>Use this</button>
            </div>
          : weights && <p className="mt-1 text-[15px] text-ink2">Add your {s.missing.map((m) => m === 'weight' ? 'weight (on Fuel)' : m).join(', ')} to get a suggested calorie goal.</p>}
        <div className="mt-3 grid grid-cols-2 gap-3">
          <div className="col-span-2"><Field label="Calories a day"><input type="number" required min={800} max={20000} inputMode="numeric" value={f.kcal} onChange={(e) => setF({ ...f, kcal: e.target.value })} className={inputCls} /></Field></div>
          {f.manual
            ? (['protein', 'carbs', 'fat'] as const).map((k) => <Field key={k} label={`${k[0].toUpperCase() + k.slice(1)} a day (g)`}><input type="number" required min={0} max={2000} inputMode="numeric" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} className={inputCls} /></Field>)
            : <p className="col-span-2 text-[15px] text-ink2">Protein {auto.protein} g · Carbs {auto.carbs} g · Fat {auto.fat} g a day, worked out from your calories{profile.goal_weight_kg ?? kg ? ' and weight' : '. Log a weight and protein follows it too'}.</p>}
          <label className="col-span-2 flex min-h-11 items-center gap-3 text-[15px]">
            <input type="checkbox" checked={f.manual} onChange={(e) => setF({ ...f, manual: e.target.checked, ...(e.target.checked && { protein: String(auto.protein), carbs: String(auto.carbs), fat: String(auto.fat) }) })} className="size-5" />
            Set protein, carbs and fat myself
          </label>
          <p className="col-span-2 text-[15px] text-ink2">Steps goal: {stepGoal(avg).toLocaleString('en-IN')} a day{avg != null ? ` (your average is ${avg.toLocaleString('en-IN')})` : ''}.</p>
        </div>
        <b className="mt-4 block">Meal times</b>
        <div className="mt-2 grid grid-cols-2 gap-3">
          {time('m1f', 'Meal 1 from')}{time('m1t', 'Meal 1 until')}{time('m2f', 'Meal 2 from')}{time('m2t', 'Meal 2 until')}
        </div>
        <button className={btnCls + ' mt-4 w-full'}>Save food goals</button>
      </Card>
    </form>
  );
}
