'use client';
import { useState } from 'react';
import { act, supabase, toast, type DayPlan, type Food, type Meal, type PlanItem, type Profile } from '@/lib/db';
import { macrosOf } from '@/lib/foods';
import { mealApi } from '@/lib/askAi';
import { shrinkPhoto } from '@/lib/photo';
import { hhmm } from '@/lib/time';
import { ItemsEditor, macroLine } from './DayPlan';
import { openEdit } from './Edit';
import { Card, btnCls, btnGhost } from './ui';
import { foodStatus, type Slots } from '@/lib/schedule';

type Check = { verdict: 'match' | 'differs' | 'unknown'; seen: { name: string; grams: number }[]; differences: string[]; extra: boolean; plan: PlanItem[] };
type Saved = { status: string; macros: { kcal: number }; over: number; walk: { steps: number; minutes: number } | null };
const LABEL: Record<string, string> = { on_plan: 'On plan', off_plan: 'Off plan', skipped: 'Skipped', missed: 'Failed · not had', extra: 'Extra' };
const hm = (t: string) => t.slice(0, 5);
const toMin = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const overMsg = (r: Saved) => r.over > 0 && r.walk ? ` You're over by ${r.over} kcal. Walk ${r.walk.steps.toLocaleString('en-IN')} steps (about ${r.walk.minutes} min) to burn it.` : '';

/** Map what the AI saw onto his food list, so he only fixes grams. Names it couldn't match are listed for him. */
function fromSeen(seen: Check['seen'], foods: Food[]) {
  const items: PlanItem[] = [], unknown: string[] = [];
  for (const s of seen) {
    const n = s.name.toLowerCase(), f = foods.find((x) => x.name.toLowerCase() === n) ?? foods.find((x) => n.includes(x.name.toLowerCase()) || x.name.toLowerCase().includes(n));
    if (f && s.grams > 0) items.push({ food_id: f.id, name: f.name, grams: s.grams }); else unknown.push(s.name);
  }
  return { items, unknown };
}

function Slot({ n, profile, meals, plan, foods, min }: { n: 1 | 2; profile: Profile; meals: Meal[]; plan: PlanItem[]; foods: Food[]; min: number }) {
  const from = n === 1 ? profile.meal1_from : profile.meal2_from, to = n === 1 ? profile.meal1_to : profile.meal2_to;
  const logged = meals.find((m) => m.slot === n);
  const [busy, setBusy] = useState(false), [late, setLate] = useState(false), [check, setCheck] = useState<(Check & { unknown: string[] }) | null>(null), [items, setItems] = useState<PlanItem[]>([]);

  async function photo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const c = await mealApi<Check>({ action: 'check', slot: n, photo: await shrinkPhoto(file) });
      const seen = fromSeen(c.seen, foods);
      setCheck({ ...c, unknown: seen.unknown });
      setItems(c.verdict === 'match' ? c.plan : seen.items.length ? seen.items : c.plan);
    } catch (err) { toast((err as Error).message); } finally { setBusy(false); }
  }
  async function run(body: Record<string, unknown>, done: (r: Saved) => string) {
    setBusy(true);
    try { const r = await mealApi<Saved>({ slot: n, ...body }); toast(done(r)); setCheck(null); window.dispatchEvent(new Event('climb:changed')); }
    catch (err) { toast((err as Error).message); } finally { setBusy(false); }
  }

  const head = <div className="flex items-baseline justify-between"><b>Meal {n}</b><span className="text-sm text-ink2">{hm(from)}–{hm(to)}</span></div>;
  if (logged) return (
    <li className="border-b border-sky py-3 last:border-0">
      {head}
      <div className="mt-1 flex items-center gap-3">
        {logged.photo && <img src={logged.photo} alt={`Meal ${n} photo`} className="size-14 rounded-xl object-cover" />}
        <p className="text-[15px]"><b className={logged.status === 'on_plan' ? '' : 'text-summit'}>{LABEL[logged.status ?? ''] ?? 'Logged'}</b>{logged.kcal ? ` · ${macroLine({ kcal: logged.kcal, protein: logged.protein ?? 0, carbs: logged.carbs ?? 0, fat: logged.fat ?? 0 })}` : ''}</p>
      </div>
    </li>
  );
  if (min < toMin(from)) return <li className="border-b border-sky py-3 last:border-0">{head}<p className="text-sm text-ink2">Opens at {hm(from)}. Take the photo then.</p></li>;
  if (min >= toMin(to)) return (
    <li className="border-b border-sky py-3 last:border-0" data-say={`Meal ${n} failed: the window closed with nothing logged.`}>
      {head}
      <p className="mt-1 text-[15px] font-bold text-summit">Failed · not had. The window closed with nothing logged.</p>
      {late ? <>
        <ItemsEditor items={items} foods={foods} onChange={setItems} />
        <div className="mt-2 flex gap-2">
          <button disabled={busy || !items.length} onClick={() => run({ action: 'instead', items }, () => `Logged as extra: ${macrosOf(items, foods).kcal} kcal. Meal ${n} stays failed.`)} className={btnCls}>Save what I ate</button>
          <button onClick={() => setLate(false)} className={btnGhost + ' !min-h-12'}>Cancel</button>
        </div>
      </> : <button onClick={() => setLate(true)} className={btnGhost + ' mt-2'}>Ate something else? Log it</button>}
    </li>
  );
  return (
    <li className="border-b border-sky py-3 last:border-0" data-lamp="" data-say={`Meal ${n} is open. Photo what you planned before ${hm(to)}.`}>
      {head}
      {!check ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <label className={btnCls + ' cursor-pointer' + (busy ? ' opacity-50' : '')}>{busy ? 'Checking…' : `Take Meal ${n} photo`}
            <input type="file" accept="image/*" capture="environment" disabled={busy} onChange={photo} className="sr-only" />
          </label>
          <button disabled={busy} onClick={() => run({ action: 'skip' }, () => `Meal ${n} skipped`)} className={btnGhost + ' !min-h-12'}>Skip this meal</button>
        </div>
      ) : (
        <div className="mt-2">
          <p className={`text-[15px] font-bold ${check.verdict === 'match' ? '' : 'text-summit'}`}>
            {check.extra ? `Meal ${n} is already logged, so this counts as extra.` : check.verdict === 'match' ? 'Matches your plan.' : check.verdict === 'unknown' ? 'Couldn’t check the photo. Add what you ate; it counts as off plan.' : 'This differs from your plan, so it counts as off plan.'}
          </p>
          {check.differences.length > 0 && <ul className="mt-1 list-disc pl-5 text-sm text-ink2">{check.differences.map((d, i) => <li key={i}>{d}</li>)}</ul>}
          {check.unknown.length > 0 && <p className="mt-1 text-sm text-ink2">Not in your foods: {check.unknown.join(', ')}. Add them in Settings, or pick the closest food.</p>}
          <p className="mt-2 text-sm text-ink2">What you ate (fix the grams if needed):</p>
          <ItemsEditor items={items} foods={foods} onChange={setItems} />
          {items.length > 0 && <p className="mt-1 text-sm text-ink2">{macroLine(macrosOf(items, foods))}</p>}
          <div className="mt-2 flex gap-2">
            <button disabled={busy || !items.length} onClick={() => run({ action: 'confirm', items }, (r) => `Meal ${n}: ${LABEL[r.status]}, ${r.macros.kcal} kcal.${overMsg(r)}`)} className={btnCls}>Save meal</button>
            <button disabled={busy} onClick={() => setCheck(null)} className={btnGhost + ' !min-h-12'}>Retake</button>
          </div>
        </div>
      )}
      {!check && plan.length > 0 && <p className="mt-2 text-sm text-ink2">Plan: {plan.map((i) => `${i.name} ${i.grams} g`).join(', ')}</p>}
    </li>
  );
}

/** Meal 1, Meal 2 and anything extra, for today. */
export function MealSlots({ profile, meals, plans, foods, min }: { profile: Profile; meals: Meal[]; plans: DayPlan[]; foods: Food[]; min: number }) {
  const [adding, setAdding] = useState(false), [extra, setExtra] = useState<PlanItem[]>([]);
  const extras = meals.filter((m) => m.slot == null);
  async function addExtra() {
    const m = macrosOf(extra, foods), id = crypto.randomUUID();
    if (await act(supabase.from('meals').insert({ id, kind: 'Snack', healthy: true, status: 'extra', items: extra, ...m }), `Extra logged: ${m.kcal} kcal`, () => supabase.from('meals').delete().eq('id', id))) { setExtra([]); setAdding(false); }
  }
  return (
    <Card className="mt-3" label="Meals today">
      {(() => { const f = foodStatus(profile as Slots, min, meals);
        return <div className="flex items-baseline justify-between"><b>Meals today</b>{f !== 'open' && <span className={`text-sm font-bold ${f === 'completed' ? '' : 'text-summit'}`}>{f === 'completed' ? 'Completed' : 'Not completed'}</span>}</div>; })()}
      <ul className="mt-1">{([1, 2] as const).map((n) => <Slot key={n} n={n} profile={profile} meals={meals} plan={plans.find((p) => p.meal === n)?.items ?? []} foods={foods} min={min} />)}</ul>
      {extras.length > 0 && (
        <div className="mt-2">
          <b className="text-sm">Extra</b>
          <ul>{extras.map((m) => (
            <li key={m.id} className="flex min-h-11 items-center justify-between gap-2 text-sm">
              <button onClick={() => openEdit({ meal: m })} aria-label={`Edit extra ${m.note ?? m.items?.[0]?.name ?? ''}`.trim()} className="min-h-11 min-w-0 flex-1 text-left [overflow-wrap:anywhere]">{hhmm(m.eaten_at)} · {m.items?.map((i) => i.name).join(', ') || m.note || m.kind}{m.kcal ? ` · ${m.kcal} kcal` : ''}</button>
              <button onClick={() => act(supabase.from('meals').delete().eq('id', m.id), 'Removed', () => supabase.from('meals').insert(m))} className="min-h-11 px-1 text-ink3 underline">Undo</button>
            </li>))}
          </ul>
        </div>
      )}
      {adding ? (
        <div className="mt-3">
          <p className="text-sm text-ink2">Anything not in your plan counts as extra.</p>
          <ItemsEditor items={extra} foods={foods} onChange={setExtra} />
          <div className="mt-2 flex gap-2">
            <button disabled={!extra.length} onClick={addExtra} className={btnCls}>Save extra</button>
            <button onClick={() => { setAdding(false); setExtra([]); }} className={btnGhost + ' !min-h-12'}>Cancel</button>
          </div>
        </div>
      ) : <button onClick={() => setAdding(true)} className={btnGhost + ' mt-3'}>Add extra food</button>}
    </Card>
  );
}
