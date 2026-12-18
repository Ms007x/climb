// Study rules shared by the study API, the lock and the screens. Pure: no database, no clock of their own.

/** One quiz question. Multiple choice has 4 options and the right index; the short answer has an ideal answer. */
export type Q = { q: string; options?: string[]; answer?: number; ideal?: string; why?: string };

export const PASS = 4, GAP_MIN = 10, PER_DAY_MAX = 6;

/** Today's portion: the next N lessons not done yet. Missed days need no catch-up: the portion just stays put. */
export function portion<L extends { id: string; done: boolean; camp: number; created_at: string }>(lessons: L[], perDay: number): L[] {
  return lessons.filter((l) => !l.done)
    .sort((a, b) => a.camp - b.camp || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
    .slice(0, Math.max(0, perDay));
}

/** Last study day if every day from today takes one portion (today counts as day one). */
export function finishDate(remaining: number, perDay: number, today: string): string | null {
  if (!(remaining > 0 && perDay > 0)) return null;
  const d = new Date(today + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + Math.ceil(remaining / perDay) - 1);
  return d.toISOString().slice(0, 10);
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() && v.length <= 300 ? v.trim() : null);

/** The AI's quiz, or null unless it is exactly 4 multiple choice (4 options, answer 0-3) and 1 short answer. */
export function parseQuiz(text: string): Q[] | null {
  let raw: unknown;
  try { raw = JSON.parse(text.match(/\[[\s\S]*\]/)?.[0] ?? ''); } catch { return null; }
  if (!Array.isArray(raw) || raw.length !== 5) return null;
  const out: Q[] = [];
  for (const x of raw as Record<string, unknown>[]) {
    const q = str(x?.q), why = str(x?.why) ?? undefined;
    if (!q) return null;
    if (Array.isArray(x.options) && x.options.length) { // an empty list is the AI's way of writing a short answer
      const opts = x.options.map(str);
      if (opts.length !== 4 || opts.some((o) => !o) || !Number.isInteger(x.answer) || (x.answer as number) < 0 || (x.answer as number) > 3) return null;
      out.push({ q, options: opts as string[], answer: x.answer as number, ...(why && { why }) });
    } else {
      const ideal = str(x.ideal);
      if (!ideal) return null;
      out.push({ q, ideal, ...(why && { why }) });
    }
  }
  return out.filter((q) => q.options).length === 4 ? out : null;
}

/** Right or wrong for each multiple choice question, in order. Only a number equal to the answer counts. */
export const gradeMcq = (qs: Q[], answers: unknown[]) =>
  qs.flatMap((q, i) => (q.options ? [answers[i] === q.answer] : []));

/** From the study time until midnight, apps stay locked while a daily course has no pass today. */
export function studyLock(a: { min: number; from: number | null; due: { title: string }[] }) {
  return a.from != null && a.min >= a.from && a.due.length
    ? { locked: true, message: `Pass today's ${a.due[0].title} quiz` }
    : { locked: false, message: '' };
}

/** Minutes until another quiz is allowed (0 = now), or null when today's quizzes are used up. */
export function quizWait(lastAt: number | null, countToday: number, now: number): number | null {
  if (countToday >= PER_DAY_MAX) return null;
  if (lastAt == null) return 0;
  return Math.max(0, Math.ceil(GAP_MIN - (now - lastAt) / 6e4));
}

/** The AI's verdict on a short answer. Read loosely: it often drops a quote around "why", but "correct" is plain. */
export function parseGrade(text: string | null): { correct: boolean; why: string } | null {
  const c = text?.match(/"correct"\s*:\s*(true|false)/);
  if (!c) return null;
  const why = text!.match(/"why"\s*:\s*"?([^"}]*)/)?.[1]?.trim().slice(0, 300) ?? '';
  return { correct: c[1] === 'true', why };
}
