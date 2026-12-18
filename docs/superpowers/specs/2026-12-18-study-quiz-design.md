# Study quiz and study lock — design

Approved 2026-12-18 ("do it in your way" on option C: lock the phone AND the next lessons).

## Why
Nothing checks that studying happened: a lesson is "done" with one tap. Same problem the health coach solved for food.
Success: each study day he works through a small portion of a course, proves it to an AI quiz, and his phone
stays locked in the evening until he does.

## What he sees
1. **Course from a syllabus.** On a course, "Paste syllabus" takes a topic list or contents page (up to ~8,000 chars).
   The AI splits it into lessons (title + a one-line note of what it covers), grouped into camps. He can edit them after.
2. **Daily plan per course.** "Topics a day" (0 = no daily plan, 1–5). Climb shows the finish date
   (today + remaining ÷ topics a day). A course with topics a day > 0 is a *daily course*.
3. **Today's syllabus.** Each daily course's portion = its next N not-done lessons (camp order, then created order).
   Missed days need no catch-up logic: the portion simply stays the next undone lessons, the finish date moves.
   Shown on the Course page and as a "Today's syllabus" card on Learn.
4. **Test me.** 5 questions on today's portion: 4 multiple choice + 1 short answer. Pass = 4/5.
   Multiple choice is graded by the server; the short answer by the AI. After the result he sees every question,
   his answer, the right answer and a one-line why.
5. **Pass** marks the portion's lessons done (server-side) and counts the course as studied today.
   One pass per course per day: tomorrow's lessons unlock tomorrow.
6. **Fail**: a new quiz (fresh questions) is allowed 10 minutes after the last one was made. Max 6 quizzes per course per day.
7. **Study lock.** Settings → "Study lock from" (a time, empty = off). From that time until midnight, Climb Lock locks apps
   while any daily course with lessons left has no pass today: "Pass today's <course> quiz". Meal rules come first.
   Same shortcut, same fail-open rule.
8. **Nudge** at the study lock time if not passed. Brief facts mention today's study portion and whether it's passed.

## Rules
- Lessons of a daily course can't be ticked done from the app (database trigger, like slot meals). Un-ticking is allowed.
  Courses with no daily plan keep the one-tap tick.
- Quiz questions and answers live server-side only (table without client policies); the app never sees answers before submitting.
- Questions come from the lesson titles + notes. If notes are empty the AI uses the title and the course title.

## Approaches considered
- **Stored day-by-day schedule** (a row per day): exact dates, but missed days need re-planning logic. Rejected.
- **Portion computed from "next N undone lessons"** (chosen): no schedule state, missed days roll forward for free.
- **Quiz in the existing /api/ai route**: its 2,000-char body cap and cache-by-key model don't fit. New /api/study route instead.

## Left to the builder
Prompt wording, quiz UI layout, AI output validation limits.
