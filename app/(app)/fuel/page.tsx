'use client';
import { openEdit } from '@/components/Edit';
import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import { act, supabase, toast, useProfile, useRows, type Meal, type Water, type Weight, useToday, type Profile, type HealthDay } from '@/lib/db';
import { addDays, dayIndex, hhmm, startOfDay } from '@/lib/time';
import { Bar, Card, Loading, PageHead, btnGhost } from '@/components/ui';
import { openQuickAdd } from '@/components/QuickAdd';
import { askAi } from '@/lib/askAi';
import { outlook, trend } from '@/lib/weight';

const MAIN = ['Breakfast', 'Lunch', 'Dinner'] as const;
const kgs = (n: number) => `${Math.round(n * 10) / 10} kg`;

// "2 roti, dal, rice": AI fills calories, protein and healthy, then it's logged as the meal for this time of day.
// The same description again is answered from the saved guess, so it costs nothing.
function DescribeMeal({ today }: { today: Meal[] }) {
  const [text, setText] = useState(''), [busy, setBusy] = useState(false);
  async function go(e: React.FormEvent) {
    e.preventDefault();
    const note = text.trim();
    if (note.length < 2 || busy) return;
    setBusy(true);
    try {
      const g = await askAi<{ kcal: number; protein: number; healthy: boolean }>('meal', note);
      const h = new Date().getHours();
      const slot = h < 11 ? 'Breakfast' : h < 16 ? 'Lunch' : h >= 18 ? 'Dinner' : 'Snack';
      const kind = slot !== 'Snack' && today.some((m) => m.kind === slot) ? 'Snack' : slot; // that meal's already in: call it a snack
      const id = crypto.randomUUID();
      if (await act(supabase.from('meals').insert({ id, kind, healthy: g.healthy, kcal: g.kcal, protein: g.protein, note }),
        `${kind}: about ${g.kcal} kcal, ${g.protein} g protein`, () => supabase.from('meals').delete().eq('id', id))) setText('');
    } catch (err) { toast((err as Error).message); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={go} className="mt-3 flex gap-2">
      <input value={text} maxLength={200} onChange={(e) => setText(e.target.value)} placeholder="Describe it: 2 roti, dal, rice" aria-label="Describe what you ate" className="h-12 min-w-0 flex-1 rounded-2xl border-[1.5px] border-line bg-card px-4 text-granite placeholder:text-ink3" />
      <button disabled={busy || text.trim().length < 2} className={btnGhost + ' disabled:opacity-50'}>{busy ? 'Guessing…' : 'Log'}</button>
    </form>
  );
}

// Watch data (Apple Health via the Shortcut): the latest day, plus a 7-day step average. Hidden until the first sync.
function ActivityCard() {
  const days = useRows<HealthDay>('health_days', { order: 'day' });
  if (!days?.length) return null;
  const last = days.at(-1)!, week = days.slice(-7).filter((d) => d.steps != null);
  const avg = week.length ? Math.round(week.reduce((a, d) => a + d.steps!, 0) / week.length) : null;
  const today = new Date().toLocaleDateString('en-CA');
  const when = last.day === today ? 'Today' : new Date(last.day + 'T12:00').toLocaleDateString(undefined, { weekday: 'long' });
  const sleep = last.sleep_min != null ? `${Math.floor(last.sleep_min / 60)} h ${last.sleep_min % 60} min` : null;
  const say = last.steps != null && last.steps < 4000 ? 'Low steps so far. A 15-minute walk adds about 2,000.' : sleep && last.sleep_min! < 360 ? 'Short sleep. Go easy and get to bed earlier tonight.' : 'Moving well. Keep it up.';
  return (
    <Card className="mt-3" label="Activity" say={say}>
      <div className="flex items-baseline justify-between"><b>Activity</b><span className="text-sm text-ink2">{when}, from your watch</span></div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-center">
        {[[last.steps?.toLocaleString('en-IN') ?? '–', 'steps'], [sleep ?? '–', 'sleep'], [last.resting_hr ? `${last.resting_hr}` : '–', 'resting bpm']].map(([v, k]) => (
          <div key={k} className="rounded-2xl bg-sky px-2 py-3"><div className="sign text-[22px]">{v}</div><div className="text-[13px] text-ink2">{k}</div></div>
        ))}
      </div>
      {(week.length > 1 || last.active_kcal) && <p className="mt-2 text-sm text-ink2">{[week.length > 1 && avg != null && `${avg.toLocaleString('en-IN')} steps a day over the last ${week.length} days`, last.active_kcal && `${last.active_kcal} active kcal`].filter(Boolean).join(' · ')}</p>}
    </Card>
  );
}

// Weigh-ins drawn as dots, the smoothed trend as a line, the goal as a dashed line. Last 90 days.
function WeightChart({ rows, goal }: { rows: { at: string; kg: number; trend: number }[]; goal: number | null }) {
  const W = 320, H = 120, P = 6;
  const shown = rows.filter((r) => Date.now() - new Date(r.at).getTime() < 90 * 864e5);
  if (shown.length < 2) return null;
  const t0 = new Date(shown[0].at).getTime(), t1 = new Date(shown.at(-1)!.at).getTime();
  const ys = [...shown.flatMap((r) => [r.kg, r.trend]), ...(goal != null ? [goal] : [])];
  const lo = Math.min(...ys) - 0.5, hi = Math.max(...ys) + 0.5;
  const x = (at: string) => P + ((new Date(at).getTime() - t0) / Math.max(t1 - t0, 1)) * (W - 2 * P);
  const y = (kg: number) => P + ((hi - kg) / (hi - lo)) * (H - 2 * P);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 w-full" role="img" aria-label={`Weight over ${shown.length} weigh-ins, trend ${shown.at(-1)!.trend} kg`}>
      {goal != null && <line x1={P} x2={W - P} y1={y(goal)} y2={y(goal)} stroke="var(--color-summit)" strokeWidth="1.5" strokeDasharray="5 4" />}
      {shown.map((r) => <circle key={r.at} cx={x(r.at)} cy={y(r.kg)} r="2.5" fill="var(--color-ink3)" />)}
      <polyline points={shown.map((r) => `${x(r.at)},${y(r.trend)}`).join(' ')} fill="none" stroke="var(--color-lamp)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

// Smart tracking: decisions use the trend, not one morning's number (water swings it by a kilo).
function WeightCard({ profile }: { profile: Profile }) {
  const all = useRows<Weight>('weights', { order: 'at' });
  const [kg, setKg] = useState('');
  if (!all) return null;
  const goal = profile.goal_weight_kg, last = all.at(-1);
  const rows = trend(all), o = outlook(all, goal);
  const bmi = o && profile.height_cm ? o.trend / (profile.height_cm / 100) ** 2 : null;
  const date = (d: Date) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
  const pace = !o || o.rate == null ? null : o.rate < -0.05 ? `Losing ${kgs(-o.rate)} a week` : o.rate > 0.05 ? `Gaining ${kgs(o.rate)} a week` : 'Holding steady';
  const say = !o ? 'Step on the scale and log it. That’s your base camp.'
    : o.reached ? 'Goal weight reached. Hold the line.'
    : o.tooFast ? 'You’re dropping faster than 1% a week. Eat a bit more protein and don’t crash it.'
    : o.eta ? `${kgs(o.toGo!)} to go. At this pace you’re there around ${date(o.eta)}.`
    : o.toGo != null ? `${kgs(o.toGo)} to go. Weigh in a few times a week and I’ll work out your pace.`
    : 'Set a goal weight in Settings and I’ll track the way down.';

  async function log(e: React.FormEvent) {
    e.preventDefault();
    const v = Math.round(+kg * 10) / 10;
    if (!(v >= 20 && v <= 400)) return;
    const id = crypto.randomUUID();
    if (await act(supabase.from('weights').insert({ id, kg: v }), 'Weight logged', () => supabase.from('weights').delete().eq('id', id))) setKg('');
  }

  return (
    <Card className="mt-3" label="Weight" say={say}>
      <div className="flex items-baseline justify-between gap-2"><b>Weight</b><span className="sign text-[26px]">{last ? kgs(last.kg) : 'Not logged'}</span></div>
      {o && <p className="text-right text-sm text-ink2">trend {kgs(o.trend)}</p>}
      <WeightChart rows={rows} goal={goal} />
      {o && (
        <p className={`mt-2 text-sm ${o.tooFast ? 'font-bold text-summit' : 'text-ink2'}`}>
          {[o.reached ? 'Goal reached' : o.toGo != null ? `${kgs(o.toGo)} to go` : null,
            pace, o.tooFast ? 'faster than 1% a week' : o.eta ? `goal around ${date(o.eta)}` : null,
            bmi != null ? `BMI ${bmi.toFixed(1)}` : null].filter(Boolean).join(' · ')}
          {goal == null && <> · <Link href="/settings" className="underline">Set a goal weight</Link></>}
        </p>
      )}
      <form onSubmit={log} className="mt-3 flex gap-2">
        <input type="number" required min={20} max={400} step="any" inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value)} placeholder="Today’s weight (kg)" aria-label="Today’s weight in kg" className="h-12 min-w-0 flex-1 rounded-2xl border-[1.5px] border-line bg-card px-4 text-granite placeholder:text-ink3" />
        <button className={btnGhost}>Log</button>
      </form>
    </Card>
  );
}

export default function Fuel() {
  const today0 = useToday(); // re-read "today" when the date changes
  // One save at a time: a double tap must not log a meal twice or take the glass count below zero.
  const busy = useRef(false);
  const once = async (...a: Parameters<typeof act>) => { if (busy.current) return; busy.current = true; try { await act(...a); } finally { busy.current = false; } };
  const profile = useProfile();
  const since = useMemo(() => addDays(startOfDay(), -29).toISOString(), [today0]);
  const meals = useRows<Meal>('meals', { since, sinceCol: 'eaten_at', order: 'eaten_at' });
  const water = useRows<Water>('water', { since: useMemo(() => startOfDay().toISOString(), [today0]), sinceCol: 'logged_at' });
  if (!profile || !meals || !water) return <Loading />;

  const from = addDays(startOfDay(), -29);
  const today = meals.filter((m) => dayIndex(m.eaten_at, from) === 29);
  const glasses = Math.max(water.reduce((a, w) => a + w.glasses, 0), 0);
  const kcal = today.reduce((a, m) => a + (m.kcal ?? 0), 0);
  const protein = today.reduce((a, m) => a + (m.protein ?? 0), 0);
  const mainsEaten = MAIN.filter((k) => today.some((m) => m.kind === k)).length;

  // Healthy streak: consecutive days with at least one meal and no junk, ending today (or yesterday).
  const day = Array.from({ length: 30 }, (_, i) => meals.filter((m) => dayIndex(m.eaten_at, from) === i));
  const clean = (i: number) => day[i].length > 0 && day[i].every((m) => m.healthy);
  let streak = 0;
  for (let i = day[29].length ? 29 : 28; i >= 0 && clean(i); i--) streak++;

  const h = new Date().getHours();
  const expected = h < 10 ? 0 : h < 15 ? 1 : h < 20 ? 2 : 3;
  // Lamp: the first main meal that should have happened by now, else water if it's behind, else the meals card.
  const missed = MAIN.slice(0, expected).find((k) => !today.some((m) => m.kind === k));
  const thirsty = h > 15 && glasses < profile.water_goal / 2;
  const line = glasses >= profile.water_goal && mainsEaten === 3 ? 'Fully fuelled. Strong day.' : 'Fuel’s holding. Keep it steady.';

  const log = (kind: string, healthy: boolean) => {
    const id = crypto.randomUUID();
    return once(supabase.from('meals').insert({ id, kind, healthy }), `${kind} logged`, () => supabase.from('meals').delete().eq('id', id));
  };

  return (
    <div className="mx-auto max-w-2xl">
      <PageHead title="Fuel" sub={streak ? `${streak} healthy ${streak === 1 ? 'day' : 'days'} in a row.` : 'Log what you eat. Healthy days build a streak.'} />

      <Card className="mt-4" label="Meals today" lamp={!missed && !thirsty} say={line}>
        <b>Meals today</b>
        <ul className="mt-1">
          {MAIN.map((k) => {
            const m = today.find((x) => x.kind === k);
            return (
              <li key={k} data-lamp={k === missed ? '' : undefined}
                data-say={m ? `${k} is logged${m.kcal ? ', ' + m.kcal + ' kcal' : ''}. ${m.healthy ? 'Good fuel.' : 'Junk happens. Make the next one real.'}` : k === missed ? `No ${k.toLowerCase()} yet. Running on empty, eat something real.` : `${k} comes later. Tap when you've eaten.`}
                className="flex min-h-16 flex-wrap items-center gap-2 border-b border-sky py-2 last:border-0">
                <button disabled={!m} onClick={() => m && openEdit({ meal: m })} aria-label={m ? `Edit ${k}` : undefined} className="min-w-0 flex-1 text-left">
                  <b className="block">{k}</b>
                  <span className="text-sm text-ink2">{m ? `${hhmm(m.eaten_at)}${m.note ? ', ' + m.note : ''}${m.kcal ? ', ' + m.kcal + ' kcal' : ''}${m.protein ? ', ' + m.protein + ' g protein' : ''}` : 'Not yet'}</span>
                </button>
                {m ? (
                  <>
                    <div role="group" aria-label={`${k}: healthy or junk`} className="flex rounded-full bg-sky p-1">
                      {[true, false].map((v) => (
                        <button key={String(v)} aria-pressed={m.healthy === v} onClick={() => act(supabase.from('meals').update({ healthy: v }).eq('id', m.id))}
                          className={`min-h-9 rounded-full px-3 text-sm font-bold ${m.healthy === v ? (v ? 'bg-granite text-snow' : 'bg-summit text-snow') : 'text-ink2'}`}>{v ? 'Healthy' : 'Junk'}</button>
                      ))}
                    </div>
                    <button onClick={() => act(supabase.from('meals').delete().eq('id', m.id), `${k} removed`, () => supabase.from('meals').insert(m))} aria-label={`Undo ${k}`} className="min-h-11 px-1 text-sm text-ink3 underline">Undo</button>
                  </>
                ) : (
                  <div className="flex gap-1.5">
                    <button onClick={() => log(k, true)} className={btnGhost}>Ate healthy</button>
                    <button onClick={() => log(k, false)} className={btnGhost + ' !border-line'}>Junk</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {today.filter((m) => m.kind === 'Snack').length > 0 && (
          <p className="mt-2 flex flex-wrap items-center gap-x-1 text-sm text-ink2">Snacks:{today.filter((m) => m.kind === 'Snack').map((m) => (
            <button key={m.id} onClick={() => openEdit({ meal: m })} aria-label={`Edit snack ${m.note ?? ''}`} className="min-h-9 underline">{m.note || (m.healthy ? 'healthy' : 'junk')}</button>))}</p>
        )}
        <DescribeMeal today={today} />
        <button onClick={() => openQuickAdd('Meal')} className="mt-1 min-h-11 text-sm font-bold underline underline-offset-4">Or type the numbers yourself</button>
      </Card>

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <Card label="Water" lamp={!missed && thirsty} say={glasses >= profile.water_goal ? 'Water done for today.' : `${glasses} of ${profile.water_goal} glasses. ${profile.water_goal - glasses} more before bed.`}>
          <div className="flex items-baseline justify-between"><b>Water</b><span className="sign text-[26px]">{glasses} of {profile.water_goal}</span></div>
          <div className="mt-3 flex items-end gap-4">
            <svg width="56" height="110" viewBox="0 0 56 110" role="img" aria-label={`${glasses} of ${profile.water_goal} glasses`}>
              <defs><clipPath id="bottle"><path d="M18 4h20v12l8 10v78a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V26l8-10z" /></clipPath></defs>
              <path d="M18 4h20v12l8 10v78a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V26l8-10z" fill="var(--color-sky)" />
              <rect clipPath="url(#bottle)" x="0" width="56" height="110" y={108 - Math.min(glasses / profile.water_goal, 1) * 84} fill="var(--color-water)" className="transition-[y] duration-700" />
              <path d="M18 4h20v12l8 10v78a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V26l8-10z" fill="none" stroke="var(--color-granite)" strokeWidth="2" strokeLinejoin="round" />
            </svg>
            <div className="flex flex-1 flex-col gap-2">
              <button onClick={() => once(supabase.from('water').insert({ glasses: 1 }))} className="press min-h-12 rounded-full bg-water font-bold text-[#141B2D]">Add a glass</button>
              {glasses > 0 && <button onClick={() => once(supabase.from('water').insert({ glasses: -1 }))} className="min-h-11 text-sm text-ink2 underline">Remove one</button>}
            </div>
          </div>
        </Card>
        <Card label="Calories and protein">
          <b>Calories and protein</b>
          <div className="mt-3 flex justify-between text-sm"><span>Calories</span><b>{kcal.toLocaleString('en-US')} / {profile.kcal_goal.toLocaleString('en-US')}</b></div>
          <div className="mt-1.5"><Bar value={kcal} max={profile.kcal_goal} color={kcal > profile.kcal_goal ? 'var(--color-summit)' : 'var(--color-granite)'} label={`${kcal} of ${profile.kcal_goal} kcal`} /></div>
          <div className="mt-4 flex justify-between text-sm"><span>Protein</span><b>{protein} / {profile.protein_goal} g</b></div>
          <div className="mt-1.5"><Bar value={protein} max={profile.protein_goal} label={`${protein} of ${profile.protein_goal} grams of protein`} /></div>
          <p className="mt-3 text-[13px] text-ink2">Counts meals logged with numbers, like “lunch 600 kcal 30g protein”.</p>
        </Card>
      </div>
      <WeightCard profile={profile} />
      <ActivityCard />
    </div>
  );
}
