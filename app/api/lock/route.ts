import { admin } from '@/lib/push';
import { hashKey, keyFrom, limited, userForKey } from '@/lib/syncKey';
import { localClock, lockState, sleepLock, workPhase, type MealState, type Slots } from '@/lib/schedule';
import { studyLock } from '@/lib/study';
import { studyFromMin, studyToday } from '@/lib/studyToday';

// The iPhone "Climb Lock" shortcut asks this whenever a locked app opens. Locked means: write today's plan,
// or log the open (or missed) meal first, or (for 7 hours from bedtime) go to sleep, or (from the study lock time) pass today's study quiz. It always answers 200 and fails open: any problem means unlocked,
// so a bug here can never trap him out of his phone.
const OPEN = { locked: false, message: '', state: 'open' };

export async function POST(req: Request) {
  try {
    let b: Record<string, unknown> = {};
    try { b = JSON.parse((await req.text()).slice(0, 2000)) ?? {}; } catch {}
    const key = keyFrom(req, b);
    if (key.length < 32 || limited('lock:' + hashKey(key), 30)) return Response.json(OPEN);
    const db = admin();
    const who = await userForKey(db, key);
    if (!who) return Response.json(OPEN);

    const { data: p, error: pe } = await db.from('profiles').select('time_zone, meal1_from, meal1_to, meal2_from, meal2_to, study_from, bedtime, work_from, work_to').eq('id', who.id).single();
    if (pe || !p) return Response.json(OPEN);
    const now = Date.now(), clock = localClock(p.time_zone, now);
    const sleep = sleepLock(p.bedtime, clock.min);
    if (sleep.locked) return Response.json({ ...sleep, state: 'locked' });
    const midnight = new Date(now - (now % 6e4) - clock.min * 6e4).toISOString();
    const [{ data: plans, error: e1 }, { data: meals, error: e2 }] = await Promise.all([
      db.from('day_plans').select('items').eq('user_id', who.id).eq('day', clock.date),
      db.from('meals').select('slot, status').eq('user_id', who.id).not('slot', 'is', null).gte('eaten_at', midnight),
    ]);
    if (e1 || e2) return Response.json(OPEN); // Supabase reports errors instead of throwing: a failed read must not lock
    const planWritten = (plans ?? []).some((r) => Array.isArray(r.items) && r.items.length > 0);
    const l = lockState({ slots: p as Slots, min: clock.min, planWritten, resolved: (meals ?? []) as MealState[] });
    if (l.locked) return Response.json({ ...l, state: 'locked' }); // state: plain text the Shortcut's If can compare
    const from = studyFromMin(p.study_from);
    if (from == null || clock.min < from || workPhase(p.work_from, p.work_to, clock.weekday, clock.min) === 'at') return Response.json(OPEN); // never lock study at the office
    const study = await studyToday(db, who.id, clock.date);
    if (!study) return Response.json(OPEN);
    const s = studyLock({ min: clock.min, from, due: study.filter((c) => !c.passed) });
    return Response.json({ ...s, state: s.locked ? 'locked' : 'open' });
  } catch {
    return Response.json(OPEN);
  }
}
