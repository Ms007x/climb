import 'server-only';
import type { admin } from './push';
import { portion } from './study';
import { localClock } from './schedule';

export type StudyToday = { title: string; topics: string[]; passed: boolean };

/**
 * Today's study for one person: every daily course with a portion today (or a pass today).
 * Uses the service role because quizzes are server-only. Returns null when a read fails, so callers can fail open.
 */
export async function studyToday(db: ReturnType<typeof admin>, userId: string, day: string): Promise<StudyToday[] | null> {
  const [{ data: courses, error: e1 }, { data: passes, error: e2 }] = await Promise.all([
    db.from('courses').select('id, title, per_day').eq('user_id', userId).gt('per_day', 0).order('created_at'),
    db.from('study_quizzes').select('course_id').eq('user_id', userId).eq('day', day).eq('passed', true),
  ]);
  if (e1 || e2) return null;
  if (!courses?.length) return [];
  const { data: lessons, error: e3 } = await db.from('lessons').select('id, course_id, title, camp, done, created_at').eq('user_id', userId).in('course_id', courses.map((c) => c.id));
  if (e3) return null;
  return courses.flatMap((c) => {
    const passed = (passes ?? []).some((p) => p.course_id === c.id);
    const part = portion((lessons ?? []).filter((l) => l.course_id === c.id), c.per_day);
    return passed || part.length ? [{ title: c.title, topics: part.map((l) => l.title), passed }] : [];
  });
}

/** "19:00:00" -> 1140, or null when the study lock is off. */
export const studyFromMin = (t: string | null) => (t ? +t.slice(0, 2) * 60 + +t.slice(3, 5) : null);

/** Brief lines about today's study: what's due, what's passed, when the lock starts. */
export async function studyLines(db: ReturnType<typeof admin>, userId: string): Promise<string[]> {
  const { data: p } = await db.from('profiles').select('time_zone, study_from').eq('id', userId).single();
  if (!p) return [];
  const study = (await studyToday(db, userId, localClock(p.time_zone).date)) ?? [];
  return study.map((x) => x.passed ? `Study today, ${x.title}: quiz passed.`
    : `Study today, ${x.title}: ${x.topics.join(', ')}; quiz not passed yet${p.study_from ? ` (apps lock from ${p.study_from.slice(0, 5)} until it is)` : ''}.`);
}
