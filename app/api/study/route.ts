import { userDb } from '@/lib/coach';
import { ask } from '@/lib/ai';
import { admin } from '@/lib/push';
import { limited } from '@/lib/syncKey';
import { localClock } from '@/lib/schedule';
import { PASS, gradeMcq, parseGrade, parseQuiz, portion, quizWait, type Q } from '@/lib/study';

// Study quizzes. Quizzes hold their answers, so they live in a table only the server can read.
//   split  - a pasted syllabus -> lessons (title + a one-line note), grouped into camps
//   quiz   - today's portion of a daily course -> 5 questions (answers stay here)
//   answer - his answers -> score; a pass (4 of 5) marks the portion's lessons done
//   status - per course today: passed?, minutes until the next quiz (null = none left today)
const bad = (msg: string, status = 400) => new Response(msg, { status });

const SPLIT = `You split a course syllabus into study lessons. Reply with only a JSON array and nothing else:
[{"camp": section number starting at 1, "title": short lesson title (max 80 characters), "notes": one line on what it covers (max 200 characters)}]
Keep the syllabus's order. Each lesson is about 30 to 60 minutes of study. Group lessons into camps by the syllabus's own sections or units, at most 12 camps. At most 60 lessons.`;

const QUIZ = `You write a short quiz that checks someone really studied today's topics. Reply with only a JSON array of exactly 5 items and nothing else.
Items 1-4 are multiple choice: {"q": question, "options": [4 short options], "answer": index 0-3 of the right option, "why": one sentence on why it's right}
Item 5 is a short answer: {"q": question answered in 1-2 sentences, "ideal": the model answer, "why": one sentence on what a good answer must say}
Test understanding, not trivia or wording. Spread the right option's position. Questions under 200 characters, options under 100.`;

const GRADE = `You grade one short answer to a study question. Reply with only this JSON and nothing else:
{"correct": true or false, "why": one sentence}
Correct means it gets the key idea of the model answer; wording, spelling and length don't matter. Empty, vague or off-topic answers are wrong.`;

const json = <T,>(text: string | null, re: RegExp): T | null => { try { return JSON.parse(text?.match(re)?.[0] ?? ''); } catch { return null; } };
const clip = (v: unknown, n: number) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

export async function POST(req: Request) {
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '');
  if (!token) return bad('Sign in again', 401);
  const db = userDb(token);
  const { data: user } = await db.auth.getUser(token);
  if (!user?.user) return bad('Sign in again', 401);
  const uid = user.user.id;
  if (limited('study:' + uid, 20)) return bad('Too many requests, give it a minute.', 429);

  let b: { action?: string; course_id?: string; text?: string; quiz_id?: string; answers?: unknown };
  // 8,000 syllabus characters can double when JSON-escaped
  try { b = JSON.parse((await req.text()).slice(0, 20_000)); } catch { return bad('Bad request'); }
  const server = admin();
  const log = (attempts: unknown, by: string | null) =>
    db.from('coach_runs').insert({ attempts, answered_by: by }).then(({ error }) => { if (error) console.error('ai log failed', error.message); });

  if (b.action === 'split') {
    const text = clip(b.text, 8000);
    if (text.length < 20) return bad('Paste the syllabus: at least a few topics.');
    const { data: course } = await db.from('courses').select('id, camps').eq('id', b.course_id ?? '').maybeSingle();
    if (!course) return bad('That course is gone.', 404);
    const r = await ask(SPLIT, text, 4000, 'syllabus');
    log(r.attempts, r.by);
    const raw = json<{ camp?: unknown; title?: unknown; notes?: unknown }[]>(r.text, /\[[\s\S]*\]/);
    if (!Array.isArray(raw) || !raw.length) return bad('Couldn’t read that syllabus. Try a cleaner topic list.', 502);
    // New lessons go after any the course already has.
    const { data: had } = await db.from('lessons').select('camp').eq('course_id', course.id);
    const base = (had ?? []).length ? Math.max(...had!.map((l) => l.camp)) : 0;
    // One insert gives every row the same now(): stamp each a millisecond apart so the syllabus order holds.
    const t0 = Date.now();
    const rows = raw.slice(0, 60).flatMap((x, i) => {
      const title = clip(x?.title, 80), camp = Math.round(Number(x?.camp));
      return title ? [{ course_id: course.id, title, notes: clip(x?.notes, 200) || null, camp: Math.min(50, base + (camp >= 1 && camp <= 12 ? camp : 1)),
        created_at: new Date(t0 + i).toISOString() }] : [];
    });
    if (!rows.length) return bad('Couldn’t read that syllabus. Try a cleaner topic list.', 502);
    const { error } = await db.from('lessons').insert(rows);
    if (error) return bad('Couldn’t save the lessons. Try again.', 500);
    const { error: ce } = await db.from('courses').update({ camps: Math.max(course.camps ?? 1, ...rows.map((x) => x.camp)) }).eq('id', course.id);
    if (ce) console.error('camps update failed', ce.message); // lessons are saved; the course page still shows camps that hold lessons
    return Response.json({ added: rows.length });
  }

  const { data: p } = await db.from('profiles').select('time_zone').single();
  if (!p) return bad('Profile not found', 404);
  const now = Date.now(), day = localClock(p.time_zone, now).date;

  if (b.action === 'status') {
    const { data: rows, error } = await server.from('study_quizzes').select('course_id, created_at, passed').eq('user_id', uid).eq('day', day).order('created_at');
    if (error) return bad('Couldn’t load your quizzes. Try again.', 500);
    const out: Record<string, { passed: boolean; wait: number | null }> = {};
    for (const id of new Set((rows ?? []).map((r) => r.course_id as string))) {
      const mine = rows!.filter((r) => r.course_id === id);
      out[id] = { passed: mine.some((r) => r.passed), wait: quizWait(Date.parse(mine.at(-1)!.created_at), mine.length, now) };
    }
    return Response.json({ day, courses: out });
  }

  if (b.action === 'quiz') {
    const { data: course } = await db.from('courses').select('id, title, per_day').eq('id', b.course_id ?? '').maybeSingle();
    if (!course) return bad('That course is gone.', 404);
    if (!(course.per_day > 0)) return bad('Set topics a day first.');
    const [{ data: lessons }, { data: today, error }] = await Promise.all([
      db.from('lessons').select('id, title, notes, camp, done, created_at').eq('course_id', course.id),
      server.from('study_quizzes').select('created_at, passed, questions').eq('user_id', uid).eq('course_id', course.id).eq('day', day).order('created_at'),
    ]);
    if (error) return bad('Couldn’t load your quizzes. Try again.', 500);
    if ((today ?? []).some((q) => q.passed)) return bad('Done for today. The next topics unlock tomorrow.');
    const part = portion(lessons ?? [], course.per_day);
    if (!part.length) return bad('Course finished. Every lesson is done.');
    const last = today?.at(-1);
    const wait = quizWait(last ? Date.parse(last.created_at) : null, today?.length ?? 0, now);
    if (wait == null) return bad('That’s all the quizzes for today. Study it again and try tomorrow.');
    if (wait > 0) return bad(`Study a bit more first. Next quiz in ${wait} min.`);

    // Earlier questions today go along so a retry asks new ones.
    const asked = (today ?? []).flatMap((q) => (q.questions as Q[]).map((x) => '- ' + x.q));
    const facts = `Course: ${course.title}\nToday's topics:\n${part.map((l) => `- ${l.title}${l.notes ? ': ' + l.notes : ''}`).join('\n')}` +
      (asked.length ? `\nDon't repeat these earlier questions:\n${asked.join('\n')}` : '');
    // The AI sometimes writes broken JSON; one more ask fixes most of those.
    let qs: Q[] | null = null;
    for (let i = 0; i < 2 && !qs; i++) {
      const r = await ask(QUIZ, facts, 1500, 'quiz');
      log(r.attempts, r.by);
      if (!r.text) break; // every provider is down: a second round won't help
      qs = parseQuiz(r.text);
      if (!qs) console.error('quiz parse failed', r.by, r.text.slice(0, 1500));
    }
    if (!qs) return bad('The AI couldn’t make a quiz right now. Try again in a minute.', 502);
    const { data: row, error: e2 } = await server.from('study_quizzes')
      .insert({ user_id: uid, course_id: course.id, day, lesson_ids: part.map((l) => l.id), questions: qs }).select('id').single();
    if (e2 || !row) return bad('Couldn’t save the quiz. Try again.', 500);
    return Response.json({ id: row.id, topics: part.map((l) => l.title), questions: qs.map((q) => ({ q: q.q, options: q.options })) });
  }

  if (b.action === 'answer') {
    const { data: quiz } = await server.from('study_quizzes').select('id, day, questions, answers, lesson_ids, course_id')
      .eq('id', b.quiz_id ?? '').eq('user_id', uid).maybeSingle();
    if (!quiz) return bad('That quiz is gone.', 404);
    if (quiz.answers) return bad('Already answered. Take a new quiz.');
    if (quiz.day !== day) return bad('That quiz was for another day. Take a new one.');
    const qs = quiz.questions as Q[];
    const answers = Array.isArray(b.answers) ? b.answers.slice(0, qs.length) : [];
    const mcq = gradeMcq(qs, answers);
    const short = qs.find((q) => !q.options)!, said = clip(answers[qs.indexOf(short)], 500);
    let shortOk = false, shortWhy = short.why ?? '';
    if (said) {
      const r = await ask(GRADE, `Question: ${short.q}\nModel answer: ${short.ideal}\nTheir answer: ${said}`, 150, 'grade');
      log(r.attempts, r.by);
      const g = parseGrade(r.text);
      if (g) { shortOk = g.correct; shortWhy = g.why || shortWhy; }
      else { console.error('grade parse failed', r.by, (r.text ?? '').slice(0, 500)); shortWhy = 'Couldn’t check this one, so it counts as wrong.'; }
    }
    const score = mcq.filter(Boolean).length + (shortOk ? 1 : 0), passed = score >= PASS;
    // Only the first submit wins: the update matches only while answers is still empty.
    const { data: saved } = await server.from('study_quizzes').update({ answers, score, passed })
      .eq('id', quiz.id).is('answers', null).select('id');
    if (!saved?.length) return bad('Already answered. Take a new quiz.');
    if (passed) {
      const mark = () => server.from('lessons').update({ done: true }).in('id', quiz.lesson_ids).eq('user_id', uid);
      const { error: me } = await mark();
      if (me && (await mark()).error) console.error('marking passed lessons failed', quiz.id, me.message);
    }

    let m = 0;
    const review = qs.map((q, i) => q.options
      ? { q: q.q, yours: typeof answers[i] === 'number' ? q.options[answers[i] as number] ?? '' : '', right: q.options[q.answer!], ok: mcq[m++], why: q.why ?? '' }
      : { q: q.q, yours: said, right: q.ideal!, ok: shortOk, why: shortWhy });
    return Response.json({ score, passed, review });
  }

  return bad('Bad request');
}
