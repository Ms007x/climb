import { createHash } from 'node:crypto';
import { admin } from '@/lib/push';

// Watch data in: the iPhone Shortcut reads Apple Health (filled by the Fastrack app) and posts here.
// Auth is the sync key from Settings (Bearer header, or "key" in the body); only its SHA-256 is stored. Body (all optional except date):
//   { "date": "2026-12-17", "steps": 8234, "sleep_hours": 7.2, "resting_hr": 62, "active_kcal": 410, "weight_kg": 80.4 }
// Sending the same day again updates it, so the Shortcut can run as often as it likes.

const hits = new Map<string, number[]>();
function limited(key: string) { // shortcut: in memory per server instance; stops a looping automation
  const now = Date.now(), recent = (hits.get(key) ?? []).filter((t) => now - t < 6e4);
  recent.push(now); hits.set(key, recent);
  return recent.length > 10;
}

/** A number from JSON or from Shortcuts text ("8,234", "7.2 hr"), inside sane limits; otherwise undefined. */
function num(v: unknown, min: number, max: number) {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v.replace(/,/g, '')) : NaN;
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
}

export async function POST(req: Request) {
  let b: Record<string, unknown>;
  try { b = JSON.parse((await req.text()).slice(0, 2000)) ?? {}; } catch { return new Response('Body must be JSON', { status: 400 }); }
  // Header is the normal way; a "key" field in the body is the fallback, since iPhone Shortcuts headers are easy to get wrong.
  const key = (req.headers.get('authorization')?.replace(/^Bearer /, '') || (typeof b.key === 'string' ? b.key : '')).trim();
  if (key.length < 32) return new Response('Missing sync key', { status: 401 });
  const hash = createHash('sha256').update(key).digest('hex');
  if (limited(hash)) return new Response('Too many syncs, wait a minute', { status: 429 });

  const db = admin();
  const { data: who } = await db.from('profiles').select('id').eq('health_key_hash', hash).maybeSingle();
  if (!who) return new Response('Unknown sync key. Make a new one in Climb → Settings.', { status: 401 });

  const day = typeof b.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.date.trim()) ? b.date.trim() : null;
  if (!day) return new Response('Send "date" as YYYY-MM-DD', { status: 400 });

  const sleepH = num(b.sleep_hours, 0, 24), sleepM = num(b.sleep_min, 0, 1440);
  const row = Object.fromEntries(Object.entries({
    steps: num(b.steps, 0, 200000), resting_hr: num(b.resting_hr, 20, 250), active_kcal: num(b.active_kcal, 0, 20000),
    sleep_min: sleepM ?? (sleepH != null ? sleepH * 60 : undefined),
  }).filter(([, v]) => v !== undefined).map(([k, v]) => [k, Math.round(v as number)]));
  const saved = Object.keys(row);

  if (saved.length) {
    const { error } = await db.from('health_days').upsert({ user_id: who.id, day, ...row, updated_at: new Date().toISOString() });
    if (error) return new Response('Couldn’t save: ' + error.message, { status: 500 });
  }

  // A weight from Health becomes a weigh-in, unless the latest weigh-in already says the same.
  const kg = num(b.weight_kg, 20, 400);
  if (kg != null) {
    const { data: lastW } = await db.from('weights').select('kg').eq('user_id', who.id).order('at', { ascending: false }).limit(1).maybeSingle();
    if (!lastW || Math.abs(+lastW.kg - kg) >= 0.05) {
      const { error } = await db.from('weights').insert({ user_id: who.id, kg: Math.round(kg * 10) / 10 });
      if (error) return new Response('Couldn’t save weight: ' + error.message, { status: 500 });
      saved.push('weight');
    }
  }
  return Response.json({ ok: true, day, saved });
}
