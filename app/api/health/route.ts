import { admin } from '@/lib/push';
import { hashKey, keyFrom, limited, userForKey } from '@/lib/syncKey';

// Watch data in: the iPhone Shortcut reads Apple Health (filled by the Fastrack app) and posts here.
// Auth is the sync key from Settings (Bearer header, or "key" in the body); only its SHA-256 is stored. Body (all optional except date):
//   { "date": "2026-12-17", "steps": 8234, "sleep_hours": 7.2, "resting_hr": 62, "active_kcal": 410, "workout_min": 35, "distance_km": 5.2 (or distance_m), "weight_kg": 80.4 }
// Sending the same day again updates it, so the Shortcut can run as often as it likes.

/** A number from JSON or from Shortcuts text ("8,234", "7.2 hr"), inside sane limits; otherwise undefined. */
function num(v: unknown, min: number, max: number) {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v.replace(/,/g, '')) : NaN;
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
}

export async function POST(req: Request) {
  let b: Record<string, unknown>;
  try { b = JSON.parse((await req.text()).slice(0, 2000)) ?? {}; } catch { return new Response('Body must be JSON', { status: 400 }); }
  const key = keyFrom(req, b);
  if (key.length < 32) return new Response('Missing sync key', { status: 401 });
  if (limited('health:' + hashKey(key), 10)) return new Response('Too many syncs, wait a minute', { status: 429 });

  const db = admin();
  const who = await userForKey(db, key);
  if (!who) return new Response('Unknown sync key. Make a new one in Climb → Settings.', { status: 401 });

  const day = typeof b.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.date.trim()) ? b.date.trim() : null;
  if (!day) return new Response('Send "date" as YYYY-MM-DD', { status: 400 });

  const sleepH = num(b.sleep_hours, 0, 24), sleepM = num(b.sleep_min, 0, 1440);
  const row = Object.fromEntries(Object.entries({
    steps: num(b.steps, 0, 200000), workout_min: num(b.workout_min, 0, 1440), distance_m: num(b.distance_m, 0, 200000) ?? (num(b.distance_km, 0, 200) != null ? num(b.distance_km, 0, 200)! * 1000 : undefined), resting_hr: num(b.resting_hr, 20, 250), active_kcal: num(b.active_kcal, 0, 20000),
    sleep_min: sleepM ?? (sleepH != null ? sleepH * 60 : undefined),
  }).filter(([, v]) => v !== undefined).map(([k, v]) => [k, Math.round(v as number)]));
  const saved = Object.keys(row);

  if (saved.length) {
    const { error } = await db.from('health_days').upsert({ user_id: who.id, day, ...row, updated_at: new Date().toISOString() });
    if (error) { console.error('health save failed', error.message); return new Response('Couldn’t save. Check the date and numbers, then try again.', { status: 500 }); }
  }

  // A weight from Health becomes a weigh-in, unless the latest weigh-in already says the same.
  const kg = num(b.weight_kg, 20, 400);
  if (kg != null) {
    const { data: lastW } = await db.from('weights').select('kg').eq('user_id', who.id).order('at', { ascending: false }).limit(1).maybeSingle();
    if (!lastW || Math.abs(+lastW.kg - kg) >= 0.05) {
      const { error } = await db.from('weights').insert({ user_id: who.id, kg: Math.round(kg * 10) / 10 });
      if (error) { console.error('weight save failed', error.message); return new Response('Couldn’t save weight. Try again.', { status: 500 }); }
      saved.push('weight');
    }
  }
  return Response.json({ ok: true, day, saved });
}
