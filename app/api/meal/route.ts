import { userDb } from '@/lib/coach';
import { askVision } from '@/lib/ai';
import { admin } from '@/lib/push';
import { localClock, slotAt, type Slots } from '@/lib/schedule';
import { macrosOf, samePlan, type Food, type PlanItem } from '@/lib/foods';
import { dayGoal, overBy, sumMacros, walkFor } from '@/lib/goals';

// Slot meals, checked against the morning plan. The app can't write these itself (a database trigger stops it),
// so the verdict comes from here:
//   check    - photo in the slot -> what the AI sees vs the plan (saved until confirm)
//   confirm  - the items he actually ate -> on plan only if the AI said match AND the items are the plan
//   skip     - he didn't eat this meal
//   instead  - after a slot passed unlogged: mark it missed, and log what he ate instead as extra
// Calories always come from his food list x grams, never from the AI.

const hits = new Map<string, number[]>();
function limited(id: string) { // shortcut: in memory per server instance; enough to stop a runaway loop
  const now = Date.now(), recent = (hits.get(id) ?? []).filter((t) => now - t < 6e4);
  recent.push(now); hits.set(id, recent);
  return recent.length > 20;
}
const bad = (msg: string, status = 400) => new Response(msg, { status });

const CHECK = `You check a photo of a meal against what was planned for it. Reply with only this JSON and nothing else:
{"verdict": "match" or "differs", "seen": [{"name": food name, "grams": whole number}], "differences": [short strings]}
"match" means the same foods in roughly the planned amounts (within about 10%). Use the planned food names when the same food is visible.
Each difference is short and concrete, like "plan said 3 roti (120 g), photo shows about 5". If the photo shows no food, verdict is "differs".`;

const hm = (t: string) => t.slice(0, 5);
const slotText = (s: Slots, n: 1 | 2) => n === 1 ? `${hm(s.meal1_from)}–${hm(s.meal1_to)}` : `${hm(s.meal2_from)}–${hm(s.meal2_to)}`;
const toMin = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);

function cleanItems(v: unknown, foods: Food[]): PlanItem[] | null {
  if (!Array.isArray(v) || v.length > 30) return null;
  const out: PlanItem[] = [];
  for (const it of v) {
    const f = foods.find((x) => x.id === (it as PlanItem)?.food_id), g = Math.round(Number((it as PlanItem)?.grams));
    if (!f || !(g >= 1 && g <= 5000)) return null;
    out.push({ food_id: f.id, name: f.name, grams: g });
  }
  return out;
}

export async function POST(req: Request) {
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '');
  if (!token) return bad('Sign in again', 401);
  const db = userDb(token);
  const { data: user } = await db.auth.getUser(token);
  if (!user?.user) return bad('Sign in again', 401);
  if (limited(user.user.id)) return bad('Too many requests, give it a minute.', 429);

  let b: { action?: string; slot?: number; photo?: string; items?: unknown };
  try { b = JSON.parse((await req.text()).slice(0, 260_000)); } catch { return bad('Bad request'); }
  const slot = b.slot === 1 || b.slot === 2 ? b.slot : null;
  if (!slot) return bad('Which meal?');

  const [{ data: p }, { data: foodRows }, { data: w }] = await Promise.all([
    db.from('profiles').select('time_zone, meal1_from, meal1_to, meal2_from, meal2_to, kcal_goal, protein_goal, carbs_goal, fat_goal, goal_weight_kg').single(),
    db.from('foods').select('id, name, kcal_100, protein_100, carbs_100, fat_100, piece_g'),
    db.from('weights').select('kg').order('at', { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (!p) return bad('Profile not found', 404);
  const foods = (foodRows ?? []).map((f) => ({ ...f, kcal_100: +f.kcal_100, protein_100: +f.protein_100, carbs_100: +f.carbs_100, fat_100: +f.fat_100, piece_g: f.piece_g == null ? null : +f.piece_g })) as Food[];
  const now = Date.now(), clock = localClock(p.time_zone, now);
  const midnight = new Date(now - (now % 6e4) - clock.min * 6e4).toISOString();
  const [{ data: meals }, { data: planRow }] = await Promise.all([
    db.from('meals').select('slot, status, kcal, protein, carbs, fat').gte('eaten_at', midnight),
    db.from('day_plans').select('items').eq('day', clock.date).eq('meal', slot).maybeSingle(),
  ]);
  const plan = (planRow?.items ?? []) as PlanItem[];
  const resolved = (meals ?? []).some((m) => m.slot === slot);
  const inSlot = slotAt(p as Slots, clock.min) === slot;
  const start = toMin(slot === 1 ? p.meal1_from : p.meal2_from), end = toMin(slot === 1 ? p.meal1_to : p.meal2_to);
  const kind = slot === 1 ? 'Lunch' : 'Dinner', noteKey = `photo:${clock.date}:${slot}`;
  const server = admin();
  const insert = (row: Record<string, unknown>) => server.from('meals').insert({ user_id: user.user!.id, healthy: true, eaten_at: new Date(now).toISOString(), ...row });

  if (b.action === 'check') {
    if (!inSlot) return bad(`Meal ${slot} is logged between ${slotText(p as Slots, slot)}. Outside it, add the food as extra.`);
    if (typeof b.photo !== 'string' || !b.photo.startsWith('data:image/') || b.photo.length > 200_000) return bad('That photo didn’t come through. Try again.');
    let verdict: 'match' | 'differs' | 'unknown' = 'unknown', seen: { name: string; grams: number }[] = [], differences: string[] = [];
    if (!plan.length) { verdict = 'differs'; differences = ['No plan was written for this meal']; }
    const r = await askVision(CHECK, 'Planned: ' + (plan.length ? plan.map((i) => `${i.name} ${i.grams} g`).join(', ') : 'nothing'), b.photo, 400, 'photo');
    db.from('coach_runs').insert({ attempts: r.attempts, answered_by: r.text ? 'Gemini' : null }).then(({ error }) => { if (error) console.error('photo log failed', error.message); });
    const j = (() => { try { return JSON.parse(r.text?.match(/\{[\s\S]*\}/)?.[0] ?? ''); } catch { return null; } })();
    if (j) {
      seen = (Array.isArray(j.seen) ? j.seen : []).slice(0, 15).map((s: { name?: unknown; grams?: unknown }) => ({ name: String(s?.name ?? '').slice(0, 60), grams: Math.max(0, Math.round(Number(s?.grams) || 0)) })).filter((s: { name: string }) => s.name);
      if (plan.length) { verdict = j.verdict === 'match' ? 'match' : 'differs'; differences = (Array.isArray(j.differences) ? j.differences : []).slice(0, 6).map((d: unknown) => String(d).slice(0, 140)); }
    }
    const note = { verdict, seen, differences };
    await server.from('ai_notes').upsert({ user_id: user.user.id, key: noteKey, body: { ...note, photo: b.photo } }); // server-only key: the app can't plant a verdict
    return Response.json({ ...note, extra: resolved, plan });
  }

  if (b.action === 'confirm') {
    if (!inSlot) return bad(`Meal ${slot} time has passed. Add what you ate as extra.`);
    const items = cleanItems(b.items, foods);
    if (!items?.length) return bad('Add what you ate, from your foods.');
    const { data: saved } = await server.from('ai_notes').select('body').eq('user_id', user.user.id).eq('key', noteKey).maybeSingle();
    const check = (saved?.body ?? { verdict: 'unknown', photo: null }) as { verdict: string; photo: string | null };
    const m = macrosOf(items, foods);
    const status = resolved ? 'extra' : check.verdict === 'match' && samePlan(items, plan) ? 'on_plan' : 'off_plan';
    const { error } = await insert({ kind: resolved ? 'Snack' : kind, slot: resolved ? null : slot, status, items, photo: check.photo, kcal: m.kcal, protein: m.protein, carbs: m.carbs, fat: m.fat });
    if (error) return bad(saveError(error), 500);
    await server.from('ai_notes').delete().eq('user_id', user.user.id).eq('key', noteKey);
    const goal = dayGoal(p, w?.kg == null ? null : +w.kg), over = overBy(sumMacros([...(meals ?? []), m]), goal);
    return Response.json({ status, macros: m, over, walk: over > 0 && w ? walkFor(over, +w.kg) : null });
  }

  if (b.action === 'skip' || b.action === 'instead') {
    if (resolved) return bad(`Meal ${slot} is already logged.`);
    if (clock.min < start) return bad(`Meal ${slot} hasn’t started yet.`);
    if (b.action === 'skip') {
      const { error } = await insert({ kind, slot, status: 'skipped' });
      return error ? bad(saveError(error), 500) : Response.json({ status: 'skipped' });
    }
    if (clock.min < end) return bad(`Meal ${slot} is still open. Take its photo.`);
    const items = b.items == null ? [] : cleanItems(b.items, foods);
    if (!items) return bad('Pick what you ate from your foods.');
    const { error } = await insert({ kind, slot, status: 'missed' });
    if (error) return bad(saveError(error), 500);
    if (items.length) {
      const m = macrosOf(items, foods);
      const { error: e2 } = await insert({ kind: 'Snack', status: 'extra', items, kcal: m.kcal, protein: m.protein, carbs: m.carbs, fat: m.fat });
      if (e2) return bad(saveError(e2), 500);
    }
    return Response.json({ status: 'missed' });
  }
  return bad('Bad request');
}

function saveError(e: { code?: string; message: string }) {
  if (e.code === 'P0001') return e.message; // our own trigger messages are written for him
  console.error('meal save failed', e.message);
  return 'Couldn’t save. Try again.';
}
