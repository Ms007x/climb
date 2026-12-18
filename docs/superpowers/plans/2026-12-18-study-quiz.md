# Study Quiz Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Daily course portions that are only marked done by passing an AI quiz, plus an evening study lock on the phone.

**Architecture:** Pure rules in `lib/study.ts` (portion, finish date, quiz parsing and grading, study lock). A new `/api/study` route does split / quiz / answer with the service role, storing quizzes in a table the app can't read. `/api/lock` adds the study rule after the meal rules. UI on Course, Learn and Settings.

**Tech Stack:** Next.js 16, Supabase (RLS, triggers), node:test, the existing `ask()` AI chain.

**Spec:** `docs/superpowers/specs/2026-12-18-study-quiz-design.md`

## Global Constraints
- Pass = 4 of 5 (4 multiple choice + 1 short answer). One pass per course per day.
- New quiz only 10 minutes after the last one for that course; max 6 quizzes per course per day.
- Topics a day: 0–5 (0 = no daily plan). Syllabus paste: up to 8,000 characters.
- Study lock: from `profiles.study_from` until midnight (profile time zone); empty = off. Meal lock rules come first.
- Lock always fails open. Answers are never sent to the app before it submits.
- Route files export only HTTP handlers. Commits: one line, no tagline.

## Review Focus
1. A daily course with no lessons left: no portion, no lock, the quiz route says the course is finished.
2. AI returns malformed quiz JSON (wrong option count, answer index out of range): refuse, don't store, 502.
3. Answers submitted twice for one quiz: second submit refused, lessons not marked twice.
4. The app ticks a daily-course lesson done directly: refused by the trigger; un-ticking still works.
5. The study lock at 23:59 with a course whose lessons all got done today by a pass: open.

---

### Task 1: Study rules

**Files:** Create `lib/study.ts`, `lib/study.test.ts`

**Interfaces — Produces:**
- `type Q = { q: string; options?: string[]; answer?: number; ideal?: string }` (MCQ has options[4] + answer 0–3; short has ideal)
- `portion<L extends {done: boolean; camp: number; created_at: string}>(lessons: L[], perDay: number): L[]` — next `perDay` undone, ordered camp then created_at
- `finishDate(remaining: number, perDay: number, today: string): string | null` — YYYY-MM-DD, `today` + ceil(remaining/perDay) − 1 days; null if perDay 0 or remaining 0
- `parseQuiz(text: string): Q[] | null` — finds the JSON array; exactly 4 valid MCQ + 1 short, strings trimmed and ≤ 300 chars
- `gradeMcq(qs: Q[], answers: (number | string)[]): boolean[]` — one entry per MCQ
- `studyLock(a: { min: number; from: number | null; due: { title: string }[] }): { locked: boolean; message: string }` — `due` = daily courses with lessons left and no pass today; locked when `from != null && min >= from && due.length`, message `Pass today's ${due[0].title} quiz`
- `quizWait(lastAt: number | null, countToday: number, now: number): number | null` — minutes to wait (0 = allowed), null when 6 used

- [ ] Step 1: tests — portion order and size, empty when all done; finishDate 7 remaining / 2 a day from 2026-12-18 → 2026-12-21, null for 0; parseQuiz accepts a valid 5-item array inside prose, rejects 3 options, answer 4, two shorts; gradeMcq; studyLock before/after from, from null, nothing due; quizWait none → 0, 4 min ago → 6, 6 used → null
- [ ] Step 2: `npm test` → fails (module missing)
- [ ] Step 3: implement
- [ ] Step 4: `npm test` → all pass
- [ ] Step 5: commit "Study rules"

### Task 2: Database

**Files:** Create `supabase/migrations/20261224000000_study_quiz.sql`; modify `lib/db.ts` (Course gets `per_day: number`, Lesson gets `notes: string | null`, Profile gets `study_from: string | null`)

- `courses.per_day int not null default 0 check (per_day between 0 and 5)`; `lessons.notes text check (length(notes) <= 500)`; `profiles.study_from time`
- `study_quizzes (id uuid pk, user_id, course_id references courses on delete cascade, day date, lesson_ids uuid[], questions jsonb, answers jsonb, score int, passed boolean, created_at timestamptz default now())` — RLS on, no policies; index (user_id, day)
- Trigger `private.daily_lessons_server_only()` BEFORE UPDATE/INSERT on lessons: when not service_role and session_user <> 'postgres', and `new.done` and not `coalesce(old.done,false)`, and the course has per_day > 0 → raise 'Pass the quiz to finish this lesson' (P0001)
- [ ] Step 1: apply locally (`npx supabase migration up`), REST checks as an app user: tick daily-course lesson → P0001; untick → ok; tick lesson of per_day 0 course → ok; select study_quizzes → empty array even after admin insert
- [ ] Step 2: tsc clean; commit "Study tables"

### Task 3: /api/study

**Files:** Create `app/api/study/route.ts`

Actions (all need the session token; per-user limit 20/min):
- `split {course_id, text}` — text 20–8,000 chars; AI → `[{camp, title, notes}]` (≤ 60 lessons, camp 1–12); inserted as the user (lessons are not done) and `courses.camps` set to the max camp. Returns `{added}`.
- `quiz {course_id}` — course must be daily (per_day > 0); portion from `portion()`; refuse if passed today ("Done for today"), no lessons ("Course finished"), or `quizWait` > 0 / null. AI → `parseQuiz`; store via admin; return `{id, questions}` without `answer`/`ideal`.
- `answer {quiz_id, answers}` — quiz must be the user's, today's, unanswered. MCQ via `gradeMcq`; short answer via AI (`{"correct": bool, "why": string}`; AI failure = counted wrong with why "Couldn't check this one"). Save answers/score/passed (conditional update `where answers is null` so a double submit loses). On pass, admin marks the quiz's lessons done. Returns `{score, passed, review: [{q, yours, right, why}]}`.
- [ ] Step 1: scratch test script against a local build: split inserts lessons; quiz before per_day → refused; quiz returns 5 questions without answers; immediate second quiz → wait message; answer all right → passed, lessons done; second answer → refused; quiz after pass → "Done for today"
- [ ] Step 2: commit "Study quiz API"

### Task 4: Lock and nudges

**Files:** Modify `app/api/lock/route.ts`, `lib/nudges.ts`, `lib/healthNudges.ts`, `lib/ai-facts.ts`

- Lock: after meal `lockState` says open, read daily courses, their undone lessons, today's passed quizzes → `studyLock`. Errors → open.
- Nudge kind `study`: at `study_from` if something is due: "Study lock is on. Pass today's <course> quiz to unlock."
- Brief facts: "Study today: <course>: <lesson titles> (passed / not passed yet)".
- [ ] Step 1: nudges test for `study`; `npm test` fails then passes
- [ ] Step 2: curl lock with a key in the study window with and without a pass
- [ ] Step 3: commit "Study lock and nudge"

### Task 5: Screens

**Files:** Modify `app/(app)/course/page.tsx`, `app/(app)/learn/page.tsx`, `app/(app)/settings/page.tsx`; create `components/StudyQuiz.tsx`; add `studyApi` to `lib/askAi.ts`

- Course: "Daily plan" card (topics a day select 0–5, finish date), "Today's portion" with Test me → `StudyQuiz`, "Paste syllabus" form; daily-course lesson ticks show "Pass the quiz" instead of ticking.
- `StudyQuiz`: questions (radio options, a text box for the short one), Submit, then results review; on fail shows when a retry is allowed.
- Learn: "Today's syllabus" card listing each daily course's portion with passed state, lamp target when not passed.
- Settings: "Study lock from" time input in the Goals card (empty = off).
- [ ] Step 1: scratch UI test (Playwright, local build): paste syllabus → lessons appear; set 2 a day; Learn shows portion; take quiz (AI live) → results render; Settings saves study time; no page errors
- [ ] Step 2: full e2e passes; commit "Study screens"
