import { userDb } from '@/lib/coach';
import { ask, PROVIDERS } from '@/lib/ai';
import { briefStamp, dayFacts, localDays, weekFacts } from '@/lib/ai-facts';
import { admin } from '@/lib/push';
import { studyLines } from '@/lib/studyToday';
import { TRAINER } from '@/lib/trainer';

// Small AI features. Each answer is saved in ai_notes and reused, so a question is paid for once:
//   brief  - two sentences on what to do next; refreshes when meals, the plan or watch data change
//   review - three lines on last week (Mon to Sun), once a week
//   meal   - calories, protein and healthy-or-not for a described meal, once per distinct description
// The token caps leave room for a reasoning model's short thinking; the prompts keep the replies themselves tiny.

const PROMPTS = {
  brief: [TRAINER + `\n\nNow write the coaching brief shown on their Today screen. From the facts, write 2 short sentences, under 40 words in total, in Tinglish. If something slipped, the first sentence roasts that slip. Give the 1 or 2 concrete next actions for right now, judged from where the day is (fasting or meal window, today's plan, meals on or off plan, calories and macros left or over, steps and sleep), then tasks if nothing health-related is pressing. Use the real names and numbers, and only attach a number to what the facts say it measures: never invent a cost, time or amount. Plain text: no greeting, markdown or emoji.`, 450],
  review: [TRAINER + `\n\nNow write their weekly review. From the facts, write exactly 3 lines, each under 18 words, using the real numbers, each starting with its label:
Went well: something that improved or hit its goal
Slipped: something short of its goal
This week: one concrete action
Write the lines in Tinglish; Slipped is a roast. Keep the labels in English. Every claim must be stated in the facts: copy numbers exactly and don't compare two numbers unless the comparison is right. Plain text, those 3 lines only.`, 550],
  food: [`Give typical nutrition per 100 g for the food named, as cooked or eaten in an Indian home unless the name says otherwise. Reply with only this JSON and nothing else: {"kcal_100": number, "protein_100": grams, "carbs_100": grams, "fat_100": grams, "piece_g": grams of one piece for countable foods like roti, egg, idli, banana, otherwise null}`, 200],
  meal: [`Estimate the nutrition of the meal described, assuming typical Indian home portions unless sizes are given. Reply with only this JSON and nothing else: {"kcal": whole number, "protein": whole grams, "healthy": true or false}`, 300],
} as const;

const hits = new Map<string, number[]>();
function limited(id: string) { // shortcut: in memory per server instance; enough to stop a runaway loop
  const now = Date.now(), recent = (hits.get(id) ?? []).filter((t) => now - t < 6e4);
  recent.push(now); hits.set(id, recent);
  return recent.length > 20;
}

const bad = (msg: string, status = 400) => new Response(msg, { status });

// The same question arriving twice at once (two tabs, a page opening twice) shares one AI request.
const pending = new Map<string, Promise<Response>>();

export async function POST(req: Request) {
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '');
  if (!token) return bad('Sign in again', 401);
  const db = userDb(token);
  const { data: user } = await db.auth.getUser(token);
  if (!user?.user) return bad('Sign in again', 401);
  if (limited(user.user.id)) return bad('Too many requests, give it a minute.', 429);

  let body: { kind?: string; text?: string; tzOffset?: number };
  try { body = JSON.parse((await req.text()).slice(0, 2000)); } catch { return bad('Bad request'); }
  const kind = body.kind;
  if (kind !== 'brief' && kind !== 'review' && kind !== 'meal' && kind !== 'food') return bad('Bad request');
  const tz = Number.isFinite(body.tzOffset) && Math.abs(body.tzOffset!) <= 840 ? body.tzOffset! : 0;

  // Normalised so "2 Roti,  Dal" and "2 roti, dal" share one saved answer.
  const meal = kind === 'meal' || kind === 'food' ? String(body.text ?? '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  if (kind === 'meal' && meal.length < 2) return bad('Describe the meal');
  if (kind === 'food' && meal.length < 2) return bad('Name the food');
  const d = localDays(tz);
  const key = kind === 'meal' || kind === 'food' ? kind + ':' + meal : kind === 'brief' ? 'brief2:' + (await briefStamp(db)) : 'review2:' + d.lastMonday;

  const saved = await db.from('ai_notes').select('body').eq('key', key).maybeSingle();
  if (saved.data) return Response.json(saved.data.body);
  if (!PROVIDERS.length) return bad('AI isn’t set up on the server.', 503);

  const id = user.user.id + '|' + key;
  if (!pending.has(id)) pending.set(id, answer(db, kind, key, meal, tz, user.user.id).finally(() => pending.delete(id)));
  return (await pending.get(id)!).clone();
}

async function answer(db: ReturnType<typeof userDb>, kind: 'brief' | 'review' | 'meal' | 'food', key: string, meal: string, tz: number, userId: string) {
  const facts = kind === 'meal' || kind === 'food' ? meal : kind === 'brief' ? await dayFacts(db, tz, await studyLines(admin(), userId)) : await weekFacts(db, tz);
  if (facts === null) return Response.json({ text: null }); // nothing logged yet: no request, nothing to show
  const [system, max] = PROMPTS[kind];
  const r = await ask(system, facts, max, kind);
  db.from('coach_runs').insert({ attempts: r.attempts, answered_by: r.by }).then(({ error }) => { if (error) console.error('ai log failed', error.message); });
  if (!r.text) return bad('The AI is busy right now. Try again in a minute.', 503);

  let out: Record<string, unknown>;
  if (kind === 'meal') {
    const j = (() => { try { return JSON.parse(r.text.match(/\{[^}]*\}/)?.[0] ?? ''); } catch { return null; } })();
    const kcal = Math.round(Number(j?.kcal)), protein = Math.round(Number(j?.protein));
    // Sanity limits: one meal, not a day's food. A guess outside them is dropped rather than saved.
    if (!(kcal > 0 && kcal <= 5000 && protein >= 0 && protein <= 300)) return bad('Couldn’t work that one out. Add the numbers yourself.', 502);
    out = { kcal, protein, healthy: j.healthy !== false };
  } else if (kind === 'food') {
    const j = (() => { try { return JSON.parse(r.text.match(/\{[^}]*\}/)?.[0] ?? ''); } catch { return null; } })();
    const n = (v: unknown, max: number) => { const x = Math.round(Number(v) * 10) / 10; return x >= 0 && x <= max ? x : null; };
    const f = { kcal_100: n(j?.kcal_100, 900), protein_100: n(j?.protein_100, 100), carbs_100: n(j?.carbs_100, 100), fat_100: n(j?.fat_100, 100) };
    if (Object.values(f).some((v) => v == null) || !f.kcal_100) return bad('Couldn’t work that one out. Add the numbers yourself.', 502);
    const piece = n(j?.piece_g, 5000);
    out = { ...f, piece_g: piece && piece > 0 ? piece : null };
  } else out = { text: r.text.replace(/\*\*/g, '').slice(0, 600) };

  await db.from('ai_notes').upsert({ key, body: out });
  return Response.json(out);
}
