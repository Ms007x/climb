# Climb: where we are (handoff, 2026-12-14)

Climb is the personal tracker app in this folder: tasks, plan, study, money, food, savings, focus and an AI money coach.
Built with Next.js 16 and Supabase (runs locally in Docker). Read AGENTS.md first.

## How to run it
- Start Docker Desktop (`open -a Docker`), then `npx supabase start`
- `npm run build && npm start`, then open http://localhost:3000
- Tests: `npm test` (unit), `npm run e2e` (full browser + backend checks)

## Done so far
1. All features, PWA, offline queue, push reminders, free AI coach (Groq first, OpenRouter as backup).
2. Deploy scripts for an Oracle free server are in `deploy/` (not deployed yet).
3. Fixed the "+" button covering things at the bottom of pages (extra bottom padding).
4. New look, "Headlamp":
   - At night the screen goes dark, and a small climber with a headlamp shines a beam on the one thing to do next and says a short line about it.
   - Lit things are marked with `data-lamp` / `data-say` on each page.
   - Main code: `components/Headlamp.tsx`, `lib/say.ts`, `app/globals.css`.
5. Auto day/night switch: day is 06:30 to 18:30, light look by day, Headlamp look at night.
   - Code: `lib/daylight.ts`, plus an inline script in `app/layout.tsx` so the page never flashes the wrong theme.
6. Full test suite passed after the redesign. Screenshots of all screens were checked in both day and night.

## Break-test fixes (done 2026-12-14, all tests pass)
- Security: coach checks sign-in before reading the body, 150 KB cap, 10 questions/min per user. Reminder route uses a timing-safe secret check, 401 if unset. Caddy has security headers and a 1 MB body cap. server.sh closes sign-up once an account exists.
- Database (migrations 20261215 and 20261216): finite dates, text/number limits, no NaN, push endpoint allow-list, same-user repeat parent, goal caps, profile time_zone. Repeats are instant, "weekdays" uses your time zone, monthly stays on the 31st.
- Quick-add: "1,200", "1,00,000", "1.2k", "₹1,200 rent", "at 5" (= 5pm), "12-1", "2pm-4", "next monday", "tonight", "2h 30m", "800 calories", water vs water bill/plants, study vs plans, bad times rejected. Tests in lib/parse.test.ts.
- Offline queue sent by one tab only; offline changes show on screen at once.
- Focus can't be logged twice (double tap or two tabs).
- Today, Money, Fuel, Learn and Insights roll over at midnight.
- Fuel double taps guarded; Savings "due this week" message; Settings caps; friendly error messages; quick-add keeps your picked type; the climber no longer blocks taps.

- Layout: no sideways scroll at any size (grids no longer stretch to long text), speech bubble capped at 3 lines, lamp only aims at what's on screen. UI sweep scripts: scratchpad/qa-ui/sweep.mjs.

- Button-by-button functional test (about 300 checks, 3 areas): fixed double-tap duplicates (one guard in act()), tick toast with Undo, delete-course Undo, Library delete Undo, meal Undo, Focus with a deleted course, repeat copies kept if edited, budget Escape/clear, future expenses, "show all" expenses, money shows cents, settings validation.

- Coach AI fallback chain (2026-12-14): Groq (AI_API_KEY) -> Gemini (GEMINI_API_KEY) -> Mistral (MISTRAL_API_KEY) -> OpenRouter (AI_FALLBACK_API_KEY); only providers with a key in .env.local are used. A provider that hits its limit rests (Retry-After, else 60 s; 1 h for a bad key). If one stops mid-answer, the next is handed the partial reply and continues it. Every question is logged in the coach_runs table (kept 90 days); the app shows "Answered by X" under each reply. Tested with fake providers: drop mid-answer -> handoff, 429 -> rest -> skip.

## Coach harness (2026-12-23)
- The coach calls tools in a loop: history, tasks, expenses, foods, meal totals, courses; add or move a task (with repeats), take back a task added in the last 2 hours, add an expense or a saving; remember and forget. It can't tick tasks, move a failed task, log meals or study, edit expenses, or change goals and locks, on purpose.
- Replies are checked before they show (`lib/coachCheck.ts`): anything asked for must really have happened, past days and the task list must be looked up, meal figures must come from the tools, and a model's own notes never show. One correction, then the next provider; if none pass, a plain "couldn't do that" shows instead. So replies arrive whole, not word by word.
- Memory keeps one fact per note. An allergy or injury is only forgotten when the user names it.
- Reminders the coach adds ring at the time asked for (Quick add still rings an hour before).
- "✓" lines under a reply come from the server, not the AI: they list what was really saved.
- Order: Gemini, Groq, OpenRouter, Mistral, NVIDIA (weakest with tools). This replaces the mid-answer handoff described above.
- Memory is one ai_notes row (key `memory`), so no migration was needed.

## Fix round and Undo for the coach (2026-12-23, not committed)
- Coach Undo: each "✓" line for an added expense, task or saving has an Undo that removes that row. Replies carry `did: [{ text, table, id }]`; older chats with plain strings still open.
- **Migration waiting for the owner's yes: `20261229000000_repeat_dates.sql`.** Monthly tasks keep the 31st and follow your time zone, and un-ticking keeps a copy whose date you changed. Functions only, no rows change. It is applied to the local database only. No app code needs it, so the app works before it is applied; only those repeat bugs stay. (Migration files are numbered ahead of the calendar; a new one must sort after the last.)
- Offline changes (`lib/offline.ts`, `lib/db.ts`): sent one at a time, in order. New rows get their id and time on the phone, so a sync cut short can't save twice. Each waiting change carries its owner: signing out keeps it, and only that person sends it. A server that is down or a request that hangs (15 s) counts as offline.
- The app opens with saved data when the hour-long sign-in token ran out offline (`climb:user` remembers who is using it).
- `components/Shell.tsx`: a second quick tap can't hit a different button because a list moved, and taps during the page slide are passed on.
- The iPhone app needs `NATIVE_API_URL` in `.env.local` for the coach, AI, meal photos and quizzes (see README). Only those four routes accept calls from it (`next.config.ts`).
- Quick add reads more dates, day parts, "in 30 min", ranges and odd amounts (`lib/parse.test.ts` lists them).
- The brief and the coach get due times, and whether each budget is over, instead of guessing.

## Still open
- Course rename, lesson edit (title, camp, done) and a Links card on the course page are done (2026-12-14).
- Edit sheets for resources, study sessions, meals and deposits; any-amount deposits; Coach chat kept + Clear chat; camps saved on the course (courses.camps); Undo on every save; Show all on Recent lists (2026-12-14).
- "every 2 days" style repeats aren't supported (only daily, weekdays, weekly, monthly).
- The new deploy changes (Caddyfile, server.sh) are only syntax-checked; they get tested on the first real deploy.
- Deploying needs: your server IP, SSH key path, DuckDNS name and email.

## Rules to keep
- Never commit `.env.local` or print secret values.
- Use only the personal Apple team for the iOS app.
- The coach's free AI quota is small, so don't spam real coach calls in tests.
- Trading is paused and paper-only: no real orders.
