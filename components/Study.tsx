'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { act, supabase, toast, type Course, type Lesson } from '@/lib/db';
import { studyApi } from '@/lib/askAi';
import { finishDate, portion } from '@/lib/study';
import { Card, btnCls, btnGhost, inputCls } from './ui';

type Status = { day: string; courses: Record<string, { passed: boolean; wait: number | null }> };
type Question = { q: string; options?: string[] };
type Review = { q: string; yours: string; right: string; ok: boolean; why: string };

const nice = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/** Today's quiz state from the server (quizzes are server-only). Re-reads when told to, when the app comes back
 *  to the front (a new day), and the moment a retry wait runs out. Null until it loads, or if it can't. */
export function useStudyStatus() {
  const [s, setS] = useState<Status | null>(null);
  const load = useCallback(() => { studyApi<Status>({ action: 'status' }).then(setS).catch(() => {}); }, []);
  useEffect(() => {
    load();
    const wake = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', wake);
    return () => document.removeEventListener('visibilitychange', wake);
  }, [load]);
  const wait = Math.min(...Object.values(s?.courses ?? {}).map((c) => (c.wait && !c.passed ? c.wait : Infinity)));
  useEffect(() => {
    if (!Number.isFinite(wait)) return;
    const t = setTimeout(load, wait * 6e4 + 2000);
    return () => clearTimeout(t);
  }, [s, wait, load]);
  return [s, load] as const;
}

/** One quiz: get questions, answer them, see what was right. */
function Quiz({ courseId, onDone }: { courseId: string; onDone: () => void }) {
  const [quiz, setQuiz] = useState<{ id: string; topics: string[]; questions: Question[] } | null>(null);
  const [answers, setAnswers] = useState<(number | string | null)[]>([]);
  const [result, setResult] = useState<{ score: number; passed: boolean; review: Review[] } | null>(null);
  const [busy, setBusy] = useState(true);
  const [err, setErr] = useState('');
  useEffect(() => {
    studyApi<{ id: string; topics: string[]; questions: Question[] }>({ action: 'quiz', course_id: courseId })
      .then((q) => { setQuiz(q); setAnswers(q.questions.map(() => null)); })
      .catch((e: Error) => setErr(e.message)).finally(() => setBusy(false));
  }, [courseId]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try { setResult(await studyApi({ action: 'answer', quiz_id: quiz!.id, answers })); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }

  if (err) return <div className="mt-3"><p className="text-[15px] font-bold text-summit">{err}</p><button onClick={onDone} className={btnGhost + ' mt-2'}>Close</button></div>;
  if (!quiz) return <p className="mt-3 text-[15px] text-ink2" aria-live="polite">Writing your quiz…</p>;
  if (result) return (
    <div className="mt-3" aria-live="polite">
      <p className={`text-[17px] font-bold ${result.passed ? '' : 'text-summit'}`}>{result.score} of 5. {result.passed ? 'Passed. Today’s topics are done.' : 'Not yet: you need 4. Study the misses, then try again in 10 minutes.'}</p>
      <ol className="mt-2 grid gap-3">
        {result.review.map((r, i) => (
          <li key={i} className="rounded-2xl bg-sky p-3 text-[15px]">
            <p className="font-bold">{r.ok ? '✓' : '✗'} {r.q}</p>
            {!r.ok && <p className="mt-1 text-ink2">You: {r.yours || 'no answer'}</p>}
            <p className="mt-1">Answer: {r.right}</p>
            {r.why && <p className="mt-1 text-ink2">{r.why}</p>}
          </li>
        ))}
      </ol>
      <button onClick={onDone} className={btnCls + ' mt-3 w-full'}>Done</button>
    </div>
  );
  return (
    <form onSubmit={submit} className="mt-3 grid gap-4" data-pose="pencil">
      <p className="text-sm text-ink2">On: {quiz.topics.join(', ')}</p>
      {quiz.questions.map((q, i) => (
        <fieldset key={i} className="grid gap-2">
          <legend className="mb-1 text-[15px] font-bold">{i + 1}. {q.q}</legend>
          {q.options ? q.options.map((o, j) => (
            <label key={j} className={`press flex min-h-11 cursor-pointer items-center gap-3 rounded-2xl border-[1.5px] px-3 text-[15px] ${answers[i] === j ? 'border-granite bg-sky' : 'border-line'}`}>
              <input type="radio" name={'q' + i} checked={answers[i] === j} onChange={() => setAnswers(answers.map((a, k) => (k === i ? j : a)))} className="size-4 flex-none" />{o}
            </label>
          )) : (
            <textarea value={(answers[i] as string) ?? ''} maxLength={500} rows={3} placeholder="Answer in a sentence or two"
              onChange={(e) => setAnswers(answers.map((a, k) => (k === i ? e.target.value : a)))} className={inputCls + ' !h-auto py-3'} aria-label={`Answer to question ${i + 1}`} />
          )}
        </fieldset>
      ))}
      <button disabled={busy || answers.some((a) => a == null || a === '')} className={btnCls}>{busy ? 'Checking…' : 'Submit answers'}</button>
    </form>
  );
}

/** The course's daily plan: topics a day, finish date, today's portion and its quiz, and the syllabus import. */
export function StudyCard({ course, lessons, status, reload }: { course: Course; lessons: Lesson[]; status: Status | null; reload: () => void }) {
  const [quizzing, setQuizzing] = useState(false);
  const [paste, setPaste] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const left = lessons.filter((l) => !l.done), part = portion(lessons, course.per_day);
  const st = status?.courses[course.id], day = status?.day;
  const end = day ? finishDate(left.length, course.per_day, st?.passed ? nextDay(day) : day) : null;

  async function split(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try { const r = await studyApi<{ added: number }>({ action: 'split', course_id: course.id, text: paste }); toast(`${r.added} lessons added`); setPaste(null); }
    catch (x) { toast((x as Error).message); } finally { setBusy(false); }
  }

  return (
    <Card label="Daily plan" lamp={!!status && course.per_day > 0 && !!part.length && !st?.passed}
      say={!status && course.per_day > 0 ? undefined : course.per_day === 0 ? 'Set topics a day and I’ll quiz you on each day’s portion.' : st?.passed ? 'Passed today. The next topics unlock tomorrow.' : part.length ? `Today: ${part.map((l) => l.title).join(', ')}. Study it, then take the quiz.` : 'Every lesson is done. Summit.'}>
      <div className="flex items-center justify-between gap-3">
        <b className="text-[17px]">Daily plan</b>
        <label className="flex items-center gap-2 text-sm text-ink2">Topics a day
          <select value={course.per_day} onChange={(e) => act(supabase.from('courses').update({ per_day: +e.target.value }).eq('id', course.id), 'Daily plan saved')} className={inputCls + ' !h-11 !w-auto'}>
            {[0, 1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n === 0 ? 'Off' : n}</option>)}
          </select>
        </label>
      </div>
      {course.per_day > 0 && (
        <>
          <p className="mt-1 text-sm text-ink2">{left.length ? `${left.length} ${left.length === 1 ? 'lesson' : 'lessons'} left${end ? `, done by ${nice(end)} at this pace` : ''}. Lessons finish only by passing the quiz.` : 'Every lesson is done.'}</p>
          {part.length > 0 && (
            <div className="mt-3 rounded-2xl bg-sky p-3">
              <p className="text-sm font-bold">{st?.passed ? 'Passed today. Tomorrow:' : 'Today’s syllabus'}</p>
              <ul className="mt-1 list-disc pl-5 text-[15px]">{part.map((l) => <li key={l.id}>{l.title}{l.notes ? <span className="text-ink2">: {l.notes}</span> : null}</li>)}</ul>
            </div>
          )}
          {!st?.passed && part.length > 0 && (quizzing
            ? <Quiz courseId={course.id} onDone={() => { setQuizzing(false); reload(); }} />
            : <button onClick={() => setQuizzing(true)} disabled={st?.wait === null || (st?.wait ?? 0) > 0} className={btnCls + ' mt-3 w-full'}>
                {st?.wait === null ? 'No quizzes left today' : (st?.wait ?? 0) > 0 ? `Next quiz in ${st!.wait} min` : 'Test me'}
              </button>)}
        </>
      )}
      {paste == null
        ? <button onClick={() => setPaste('')} className={btnGhost + ' mt-3'}>Paste syllabus</button>
        : (
          <form onSubmit={split} className="mt-3 grid gap-2">
            <label htmlFor="syllabus" className="text-sm font-bold">Syllabus (a topic list or contents page)</label>
            <textarea id="syllabus" value={paste} onChange={(e) => setPaste(e.target.value)} maxLength={8000} rows={6} placeholder={'Unit 1: Processes, threads, scheduling\nUnit 2: Deadlocks…'} className={inputCls + ' !h-auto py-3'} />
            <div className="flex gap-2">
              <button disabled={busy || paste.trim().length < 20} className={btnCls}>{busy ? 'Splitting…' : 'Make lessons'}</button>
              <button type="button" onClick={() => setPaste(null)} className={btnGhost + ' !min-h-12'}>Cancel</button>
            </div>
          </form>
        )}
    </Card>
  );
}

const nextDay = (d: string) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); };

/** Learn: every daily course's portion for today and whether its quiz is passed. */
export function TodaySyllabus({ courses, lessons }: { courses: Course[]; lessons: Lesson[] }) {
  const [status] = useStudyStatus();
  const daily = courses.filter((c) => c.per_day > 0).map((c) => ({ c, part: portion(lessons.filter((l) => l.course_id === c.id), c.per_day), passed: !!status?.courses[c.id]?.passed }))
    .filter((x) => x.part.length || x.passed);
  if (!daily.length) return null;
  const todo = daily.filter((x) => !x.passed);
  return (
    <Card className="mt-4" label="Today’s syllabus" lamp={!!status && !!todo.length} say={!status ? undefined : todo.length ? `Today: ${todo[0].part.map((l) => l.title).join(', ')}. Study it, then pass the quiz.` : 'All of today’s quizzes passed. Good climbing.'}>
      <b>Today’s syllabus</b>
      <ul className="mt-1">
        {daily.map(({ c, part, passed }) => (
          <li key={c.id} className="border-b border-sky last:border-0">
            <Link href={`/course?id=${c.id}`} className="flex min-h-12 items-center justify-between gap-3 py-2">
              <span className="min-w-0"><b className="block">{c.title}</b><span className="block text-sm text-ink2">{passed ? 'Quiz passed' : part.map((l) => l.title).join(', ')}</span></span>
              <span className={`flex-none text-sm font-bold ${passed ? 'text-ink2' : 'text-summit'}`}>{passed ? 'Done' : 'Take quiz'}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
