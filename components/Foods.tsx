'use client';
import { useState } from 'react';
import { act, supabase, toast, useRows, type Food } from '@/lib/db';
import { askAi } from '@/lib/askAi';
import { Card, Field, btnCls, btnGhost, inputCls } from './ui';

type Draft = { id?: string; name: string; kcal_100: string; protein_100: string; carbs_100: string; fat_100: string; piece_g: string };
const blank: Draft = { name: '', kcal_100: '', protein_100: '', carbs_100: '', fat_100: '', piece_g: '' };
const NUMS: [keyof Draft, string, number][] = [['kcal_100', 'kcal', 900], ['protein_100', 'Protein g', 100], ['carbs_100', 'Carbs g', 100], ['fat_100', 'Fat g', 100]];

/** The foods he eats, per 100 g. Meal plans, photo checks and extras all count from these numbers. */
export function Foods() {
  const foods = useRows<Food>('foods', { order: 'name' });
  const [d, setD] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);

  async function fill() {
    if (!d || d.name.trim().length < 2) return toast('Type the food’s name first');
    setBusy(true);
    try {
      const f = await askAi<Record<string, number | null>>('food', d.name.trim());
      setD({ ...d, ...Object.fromEntries(NUMS.map(([k]) => [k, String(f[k] ?? '')])), piece_g: f.piece_g == null ? '' : String(f.piece_g) });
    } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!d) return;
    const row = { name: d.name.trim(), ...Object.fromEntries(NUMS.map(([k]) => [k, Math.round(+(d[k] ?? 0) * 10) / 10 || 0])), piece_g: d.piece_g === '' ? null : Math.round(+d.piece_g * 10) / 10 || null };
    const ok = await act(d.id ? supabase.from('foods').update(row).eq('id', d.id) : supabase.from('foods').insert(row), d.id ? 'Food saved' : 'Food added');
    if (ok) setD(null);
  }

  function remove(f: Food) {
    const { id, name, kcal_100, protein_100, carbs_100, fat_100, piece_g } = f;
    act(supabase.from('foods').delete().eq('id', id), 'Food removed', () => supabase.from('foods').insert({ id, name, kcal_100, protein_100, carbs_100, fat_100, piece_g }));
  }

  return (
    <Card className="mt-3" label="My foods">
      <div className="flex items-baseline justify-between"><b className="text-[17px]">My foods</b><span className="text-sm text-ink2">per 100 g</span></div>
      {foods && foods.length === 0 && !d && <p className="mt-1 text-[15px] text-ink2">Add the foods you eat. Your meal plan and photo checks count calories from these.</p>}
      <ul className="mt-2 divide-y divide-line">
        {foods?.map((f) => (
          <li key={f.id} className="flex items-center justify-between gap-2 py-2">
            <div className="min-w-0">
              <div className="truncate font-bold">{f.name}</div>
              <div className="text-sm text-ink2">{Math.round(f.kcal_100)} kcal · P {f.protein_100} · C {f.carbs_100} · F {f.fat_100}{f.piece_g ? ` · 1 pc = ${f.piece_g} g` : ''}</div>
            </div>
            <div className="flex shrink-0 gap-1">
              <button onClick={() => setD({ id: f.id, name: f.name, ...Object.fromEntries(NUMS.map(([k]) => [k, String(f[k as keyof Food])])), piece_g: f.piece_g == null ? '' : String(f.piece_g) } as Draft)} className="min-h-11 px-2 text-sm underline">Edit</button>
              <button onClick={() => remove(f)} className="min-h-11 px-2 text-sm text-ink3 underline" aria-label={`Remove ${f.name}`}>Remove</button>
            </div>
          </li>
        ))}
      </ul>
      {d ? (
        <form onSubmit={save} className="mt-3 grid grid-cols-2 gap-3">
          <div className="col-span-2 flex items-end gap-2">
            <div className="flex-1"><Field label="Food"><input required maxLength={60} value={d.name} placeholder="e.g. Roti" onChange={(e) => setD({ ...d, name: e.target.value })} className={inputCls} /></Field></div>
            <button type="button" onClick={fill} disabled={busy} className={btnGhost + ' !min-h-12'}>{busy ? 'Looking…' : 'Fill in with AI'}</button>
          </div>
          {NUMS.map(([k, label, max]) => (
            <Field key={k} label={label}><input type="number" required={k === 'kcal_100'} min={0} max={max} step="any" inputMode="decimal" value={d[k]} onChange={(e) => setD({ ...d, [k]: e.target.value })} className={inputCls} /></Field>
          ))}
          <div className="col-span-2"><Field label="Grams in one piece (for roti, eggs…)"><input type="number" min={0.1} max={5000} step="any" inputMode="decimal" value={d.piece_g} placeholder="Optional" onChange={(e) => setD({ ...d, piece_g: e.target.value })} className={inputCls} /></Field></div>
          <button className={btnCls}>{d.id ? 'Save food' : 'Add food'}</button>
          <button type="button" onClick={() => setD(null)} className={btnGhost + ' !min-h-12'}>Cancel</button>
        </form>
      ) : <button onClick={() => setD(blank)} className={btnGhost + ' mt-3'}>Add a food</button>}
    </Card>
  );
}
