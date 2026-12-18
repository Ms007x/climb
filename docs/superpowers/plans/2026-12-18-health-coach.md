# Health Coach Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Morning meal plan from a personal food list, photo-checked meals inside fixed slots, an iPhone app lock until each meal is logged, macro goals, over-budget step advice, nudges, and richer watch data.

**Architecture:** Pure, unit-tested logic in `lib/` (goals, foods, schedule/lock, nudges). Supabase tables + triggers enforce the rules the client must not bend (plan freezes at slot start; only the server writes slot meals). Server routes (`/api/meal`, `/api/lock`, `/api/ai` kinds, tick) call that logic; client screens use the existing `useRows` / `act()` pattern.

**Tech Stack:** Next.js 16 (route files export only HTTP handlers; read `node_modules/next/dist/docs/` before Next code), Supabase (Postgres, RLS, pg_cron tick), `node --test` for `lib/*.test.ts`, Playwright (Brave) e2e against `next build && next start -p 3100`, Gemini vision via the OpenAI-compatible endpoint.

**Spec:** `docs/superpowers/specs/2026-12-18-health-coach-design.md`

## Global Constraints

- Defaults: Meal 1 slot 13:00–14:00, Meal 2 slot 20:30–21:00; eating window = Meal 1 start → Meal 2 end.
- All "today"/clock logic uses `profiles.time_zone` (IANA string), never server UTC.
- Calories/protein/carbs/fat always = food list values × confirmed grams; the AI never supplies the numbers that are saved.
- AI verdict on a photo is final: `differs` ⇒ `off_plan`; the client cannot write `on_plan`.
- Plan for a meal is editable only before that meal's slot starts.
- Lock fails open (any error, unknown key, rate limit ⇒ `locked: false`). Phone and Contacts are never part of the automation.
- Nudges: each kind at most once per user per local day.
- Photos: JPEG data URL ≤ 200 000 chars (reuse `shrink()` from Settings).
- Copy: plain, short, sentence case, ₹ / kcal / g; no emoji.
- Commits: one-line message, no tagline; push as Ms007x (see `climb-deploy` memory). Migrations: local `npx supabase migration up`, cloud `npx supabase db push --remote --yes < /dev/null`.

## Review Focus

1. Late night / just after midnight local time: the day, slot and lock must use the profile time zone (01:00 IST is still "yesterday" in UTC). Test in Task 2.
2. Profile missing DOB, sex, height or weight: suggestions return `null` with what's missing; nothing else breaks. Test in Task 1.
3. Gemini down or slow when a photo is checked: he must still be able to resolve the meal (logged `off_plan`, items typed), so the lock clears. Test in Task 4.
4. A slot with no plan written: photo logs as `off_plan`; nothing crashes. Test in Task 4.
5. A slot meal already logged, then he tries a second photo in the same slot: it becomes `extra`, never a second Meal 1. Test in Task 4.

---

### Task 1: Food maths and goal formulas (pure lib)

**Files:**
- Create: `lib/goals.ts`, `lib/goals.test.ts`, `lib/foods.ts`, `lib/foods.test.ts`

**Interfaces:**
- Produces:
  - `type Food = { id: string; name: string; kcal_100: number; protein_100: number; carbs_100: number; fat_100: number; piece_g: number | null }`
  - `type PlanItem = { food_id: string; name: string; grams: number }`
  - `type Macros = { kcal: number; protein: number; carbs: number; fat: number }`
  - `macrosOf(items: PlanItem[], foods: Food[]): Macros` (rounded whole numbers; unknown food_id contributes 0)
  - `gramsFor(food: Food, amount: number, unit: 'g' | 'pc'): number`
  - `suggestCalories(p: { kg: number | null; heightCm: number | null; age: number | null; sex: 'male' | 'female' | null; goalKg: number | null; avgSteps: number | null }): { kcal: number; why: string } | { missing: string[] }`
  - `macroGoals(kcal: number, goalKg: number | null, kg: number | null): { protein: number; carbs: number; fat: number }` (carbs from the unrounded protein and fat, then each rounded)
  - `stepGoal(avgSteps: number | null): number`
  - `overBy(eaten: Macros, goal: Macros): number` (kcal-equivalent: max(kcal over, fat over × 9, carbs over × 4, 0))
  - `walkFor(kcal: number, kg: number): { steps: number; minutes: number }`

- [ ] **Step 1: Write failing tests**

```ts
// foods.test.ts
const rice = { id: 'r', name: 'Rice', kcal_100: 130, protein_100: 2.7, carbs_100: 28, fat_100: 0.3, piece_g: null };
const roti = { id: 't', name: 'Roti', kcal_100: 297, protein_100: 9.6, carbs_100: 55, fat_100: 3.7, piece_g: 40 };
test('macros scale by grams', () => assert.deepEqual(macrosOf([{ food_id: 'r', name: 'Rice', grams: 150 }], [rice]), { kcal: 195, protein: 4, carbs: 42, fat: 0 }));
test('pieces convert with piece_g', () => assert.equal(gramsFor(roti, 3, 'pc'), 120));
test('unknown food counts as zero', () => assert.equal(macrosOf([{ food_id: 'x', name: '?', grams: 100 }], [rice]).kcal, 0));
// goals.test.ts
test('Mifflin male, 7k steps, 500 deficit', () => {
  const r = suggestCalories({ kg: 80, heightCm: 175, age: 30, sex: 'male', goalKg: 72, avgSteps: 7000 });
  assert.equal('kcal' in r && r.kcal, Math.round((10*80 + 6.25*175 - 5*30 + 5) * 1.375 - 500)); // 1905
});
test('floor 1500 male / 1200 female', () => { /* tiny person ⇒ floor */ });
test('no deficit at or below goal weight', () => { /* kg 70, goalKg 72 ⇒ no −500 */ });
test('missing inputs are named', () => assert.deepEqual(suggestCalories({ kg: 80, heightCm: null, age: null, sex: null, goalKg: 72, avgSteps: null }), { missing: ['height', 'date of birth', 'sex'] }));
test('macros: protein 1.6×goal, fat 25%, carbs rest', () => assert.deepEqual(macroGoals(2000, 72, 80), { protein: 115, fat: 56, carbs: 260 }));
test('step goal avg+1000 within 6000..10000', () => { assert.equal(stepGoal(null), 6000); assert.equal(stepGoal(4000), 6000); assert.equal(stepGoal(7200), 8200); assert.equal(stepGoal(12000), 10000); });
test('overBy picks the worst overage in kcal', () => assert.equal(overBy({ kcal: 1900, protein: 0, carbs: 200, fat: 80 }, { kcal: 2000, protein: 0, carbs: 260, fat: 56 }), 216));
test('walkFor: 0.5 kcal/kg/km, 1300 steps/km, 100 steps/min', () => assert.deepEqual(walkFor(200, 80), { steps: 6500, minutes: 65 }));
```

- [ ] **Step 2: Run** `npm test` — Expected: FAIL (modules not found).
- [ ] **Step 3: Implement both files.** Activity factor from avgSteps: null or <5000 → 1.2, <7500 → 1.375, <10000 → 1.55, else 1.725. Deficit 500 only if kg > goalKg. Floors 1500 male / 1200 female. Protein uses goalKg ?? kg. `why` reads like "Your body uses about 2,559 kcal a day; 500 less loses about 0.5 kg a week."
- [ ] **Step 4: Run** `npm test` — Expected: all pass.
- [ ] **Step 5: Commit** `git commit -m "Food maths and goal formulas"`

### Task 2: Day clock, slots and lock rule (pure lib)

**Files:**
- Create: `lib/schedule.ts`, `lib/schedule.test.ts`

**Interfaces:**
- Produces:
  - `type Slots = { meal1_from: string; meal1_to: string; meal2_from: string; meal2_to: string }` ('HH:MM' or 'HH:MM:SS')
  - `localClock(tz: string, now?: number): { date: string; min: number; weekday: number }` (date 'YYYY-MM-DD' in tz, minutes since local midnight, 0=Sunday) via `Intl.DateTimeFormat`
  - `phase(slots: Slots, min: number): { now: 'fasting' | 'meal1' | 'between' | 'meal2' | 'closed'; next: 1 | 2 | null; minsToNext: number | null }`
  - `slotAt(slots: Slots, min: number): 1 | 2 | null`
  - `planEditable(slots: Slots, meal: 1 | 2, min: number): boolean` (true while min < that meal's start)
  - `type MealState = { slot: 1 | 2; status: 'on_plan' | 'off_plan' | 'skipped' | 'missed' }`
  - `lockState(a: { slots: Slots; min: number; planWritten: boolean; resolved: MealState[] }): { locked: boolean; message: string }`
    - min ≥ meal1 start and no plan ⇒ locked "Write today's plan first".
    - For each meal whose start ≤ min and that isn't in `resolved` ⇒ locked "Log Meal N photo" (inside slot) or "Meal N was missed. Tell Climb what you ate instead" (after slot end).
    - Otherwise `{ locked: false, message: '' }`.

- [ ] **Step 1: Write failing tests** — `localClock('Asia/Kolkata', Date.UTC(2026,11,18,19,45))` ⇒ `{ date: '2026-12-19', min: 75, weekday: 6 }` (01:15 IST is next day); `phase` at 12:00 ⇒ fasting, next 1, minsToNext 60; at 13:30 ⇒ meal1; at 21:30 ⇒ closed; `planEditable(…,1, 779)` true, `(…,1, 780)` false; `lockState` cases: 12:59 no plan ⇒ unlocked; 13:00 no plan ⇒ "Write today's plan first"; 13:05 plan, nothing resolved ⇒ "Log Meal 1 photo"; 14:30 unresolved ⇒ missed message; 14:30 with `{slot:1,status:'missed'}` ⇒ unlocked; 20:31 meal1 resolved, meal2 not ⇒ "Log Meal 2 photo".
- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement** `lib/schedule.ts`.
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Meal slots and lock rule"`

### Task 3: Database, profile settings, food list, goals in Settings

**Files:**
- Create: `supabase/migrations/20261223000000_health_coach.sql`, `components/Foods.tsx`
- Modify: `lib/db.ts` (Profile, Meal, HealthDay types; `numify` for new numeric columns), `app/(app)/settings/page.tsx`, `app/api/ai/route.ts` (kind `food`), `lib/askAi.ts` (Kind adds `'food'`)

**Interfaces:**
- Consumes: Task 1 (`Food`, `suggestCalories`, `macroGoals`, `stepGoal`), Task 2 (`Slots`).
- Produces (SQL):
  - `profiles` + `sex text check (sex in ('male','female'))`, `meal1_from time not null default '13:00'`, `meal1_to … '14:00'`, `meal2_from … '20:30'`, `meal2_to … '21:00'`, `manual_goals boolean not null default false`, `carbs_goal int`, `fat_goal int`, `step_goal int`, `sleep_goal_min int not null default 450`.
  - `foods(id uuid pk default gen_random_uuid(), user_id uuid default auth.uid() fk cascade, name text 1..60, kcal_100 numeric(6,1) 0..900, protein_100/carbs_100/fat_100 numeric(5,1) 0..100, piece_g numeric(6,1) null >0, created_at)`, RLS owner, unique (user_id, lower(name)).
  - `day_plans(user_id default auth.uid(), day date, meal smallint check in (1,2), items jsonb not null default '[]' (array, ≤ 20), updated_at, pk (user_id, day, meal))`, RLS owner, plus trigger `private.plan_frozen()` BEFORE INSERT/UPDATE/DELETE raising `'This meal is fixed now'` when `day = (now() at time zone profile.time_zone)::date` and `(now() at time zone tz)::time >= that meal's _from` (or day is in the past).
  - `meals` + `slot smallint check in (1,2)`, `photo text check length ≤ 200000`, `status text check in ('on_plan','off_plan','skipped','missed','extra')`, `items jsonb`, `carbs int ≥0`, `fat int ≥0`; trigger `private.slot_meals_server_only()` BEFORE INSERT/UPDATE raising when `new.slot is not null` or `new.status in ('on_plan','off_plan','skipped','missed')` and `auth.role() <> 'service_role'`; unique index on `(user_id, slot, ((eaten_at at time zone 'UTC')::date))` is NOT used (day is local) — uniqueness is enforced in `/api/meal` instead.
  - `health_days` + `workout_min int 0..1440`, `distance_m int 0..200000`.
  - `nudges_sent(user_id fk cascade, day date, kind text, pk (user_id, day, kind))`, RLS enabled, no client policy.
  - Realtime publication for `foods`, `day_plans`.
- `/api/ai` kind `food`: text = food name ⇒ cached key `food:<name>`; prompt returns only `{"kcal_100":n,"protein_100":n,"carbs_100":n,"fat_100":n,"piece_g":n|null}` (Indian home-cooked values; piece_g for countable items like roti/egg/idli); sanity: kcal_100 0..900, macros 0..100.

- [ ] **Step 1: Write the migration; apply locally** `npx supabase migration up` — Expected: "Applying migration 20261223000000_health_coach.sql".
- [ ] **Step 2: Verify triggers in SQL** (docker psql as an authenticated user via `set local role authenticated; set local request.jwt.claims = '{"sub":"<uid>","role":"authenticated"}'`): inserting a meal with `slot=1` fails "server"; editing today's meal-1 plan after 13:00 local fails "fixed"; editing meal-2 plan at 13:30 succeeds.
- [ ] **Step 3: Types + Settings.** Profile card gains Sex (Male/Female select). New "Meal times" card: four time inputs. New "Goals" card: shows suggestion from `suggestCalories` (or "Add your height, date of birth and sex to get a suggestion"), "Use this" sets `kcal_goal`; calorie input always editable; protein/carbs/fat shown from `macroGoals` and saved with the calorie goal unless "Set goals myself" is on (then editable inputs). `Foods` component: list with edit/delete, add form (name, kcal/protein/carbs/fat per 100 g, optional grams per piece) with "Fill in with AI" calling `askAi('food', name)`.
- [ ] **Step 4: Browser test** (scratchpad Playwright, prod build on 3100): set sex/height/DOB/weight ⇒ suggestion appears; Use this ⇒ kcal goal saved and macros saved; add food via AI fill ⇒ row with numbers; edit and delete work; no page errors.
- [ ] **Step 5: Commit** `git commit -m "Profile sex, meal times, food list, goal suggestions"`

### Task 4: Morning plan, photo meals, extras (Fuel)

**Files:**
- Create: `app/api/meal/route.ts`, `components/DayPlan.tsx`, `components/MealPhoto.tsx`
- Modify: `lib/ai.ts` (add `askVision`), `app/(app)/fuel/page.tsx`, `e2e/all.mjs` (Fuel step still passes)

**Interfaces:**
- Consumes: Tasks 1–3 (`macrosOf`, `gramsFor`, `overBy`, `walkFor`, `localClock`, `slotAt`, `planEditable`, tables).
- Produces:
  - `askVision(system: string, text: string, image: string, max: number, feature: string): Promise<{ text: string | null; attempts: Attempt[] }>` — Gemini provider only, `messages[1].content = [{type:'text',text},{type:'image_url',image_url:{url:image}}]`, 30 s timeout, same Attempt logging.
  - `POST /api/meal` (signed-in user, rate limit 20/min) body `{ action: 'check' | 'confirm' | 'skip' | 'instead', slot?: 1|2, photo?: string, items?: PlanItem[] }`:
    - `check`: requires current local time inside `slot`, meal for that slot not yet logged today; asks vision with the slot's plan item names+grams ⇒ stores `{ verdict: 'match'|'differs'|'unknown', seen: {name, grams}[], differences: string[], photo }` in `ai_notes` key `photo:<date>:<slot>`; returns it without the photo. No plan ⇒ verdict `differs` with difference "No plan was written for this meal". Vision failure ⇒ verdict `unknown`.
    - `confirm`: inside the slot; reads the stored check; `items` required (≥1); status = `on_plan` only if verdict `match` AND items equal the plan (same food_ids, each within ±10% grams), else `off_plan`; inserts meal (kind Lunch/Dinner, slot, photo, items, macros via `macrosOf`) with service role; if slot already logged today ⇒ inserts as `extra` (slot null). Returns `{ status, macros, over: number, walk: {steps, minutes} | null }` where over = `overBy(today's totals, goals)`.
    - `skip`: inside or after the slot ⇒ meal row status `skipped`, no macros.
    - `instead`: after the slot ends, unresolved ⇒ inserts status `missed` row (slot set, no macros) and, if `items` non-empty, an `extra` row with those items.
- `DayPlan`: per meal, item rows (food picker from `foods`, amount, g/pc) with totals vs goals (kcal, protein, carbs, fat; over shown in red); read-only once `planEditable` is false; saves via `act()` upsert into `day_plans`; shows trigger error text as a toast.
- `MealPhoto`: in a slot ⇒ "Take Meal N photo" (`<input type=file accept=image/* capture=environment>`, `shrink()` to ≤ 200k) ⇒ check ⇒ shows verdict and editable items prefilled (match ⇒ plan items; differs/unknown ⇒ seen items mapped to foods by case-insensitive name, unmatched names flagged "add to your foods") ⇒ Save. Outside slots ⇒ "Add extra food" (food + amount; optional photo) writes `extra` rows via `act()`. After an unresolved slot ⇒ "What did you eat instead?" (items or Nothing) ⇒ `instead`.
- Fuel shows: window status line (from `phase`), over-budget banner "You're over by X kcal. Walk N steps (about M min) to burn it." whenever `overBy > 0`, meals list with status badges (on plan / off plan / extra / skipped / missed) and photo thumbnails, and on the Weight card a "Time for your weekly weigh-in" line when the last weigh-in is 7+ days old.

- [ ] **Step 1: Unit-test the on_plan rule** — export pure `samePlan(items: PlanItem[], plan: PlanItem[]): boolean` from `lib/foods.ts`; tests: identical ⇒ true; +8% grams ⇒ true; +15% ⇒ false; extra item ⇒ false; empty plan ⇒ false. Run `npm test` ⇒ FAIL, implement, ⇒ PASS.
- [ ] **Step 2: Implement `askVision`, `/api/meal`, components, Fuel wiring.**
- [ ] **Step 3: API checks with curl/Playwright** (local, real Gemini key, test user, clock: set the test user's meal1 slot around the current local time): check+confirm with plan items ⇒ `on_plan`; confirm with 5 roti vs planned 3 ⇒ `off_plan`; second confirm same slot ⇒ `extra`; check with `GEMINI_API_KEY` unset ⇒ verdict `unknown` and confirm still works (`off_plan`); slot with no plan ⇒ `off_plan`; client `supabase.from('meals').insert({slot:1,…})` ⇒ rejected; plan edit after slot start ⇒ toast "This meal is fixed now".
- [ ] **Step 4: Run e2e** `BASE=http://localhost:3100 node e2e/all.mjs` — Expected: all browser steps pass (local reminder check may fail as before).
- [ ] **Step 5: Commit** `git commit -m "Morning plan, photo meals, extras"`

### Task 5: Lock API and shortcuts

**Files:**
- Create: `lib/syncKey.ts`, `app/api/lock/route.ts`, `scripts/shortcuts.py`
- Modify: `app/api/health/route.ts` (use `lib/syncKey.ts`; accept `workout_min`, `distance_m`)

**Interfaces:**
- Consumes: Task 2 `lockState`, `localClock`.
- Produces:
  - `lib/syncKey.ts`: `keyFrom(req: Request, body: Record<string, unknown>): string`, `userForKey(db, key): Promise<{ id: string } | null>`, `limited(hash: string, perMin: number): boolean` (moved from health route).
  - `POST /api/lock` body `{ key }` ⇒ always 200 JSON `{ locked: boolean, message: string }`; any failure ⇒ `{ locked: false, message: '' }`.
  - `scripts/shortcuts.py --key-env CLIMB_KEY --out DIR` builds and signs (`shortcuts sign -m anyone`) "Climb Watch Sync" (v2: steps sum today, heart rate latest, weight today latest, sleep asleep minutes last night, active energy sum today, workouts total minutes today, walking+running distance sum today, date) and "Climb Lock" (POST /api/lock ⇒ if `locked` ⇒ Show Alert with `message` ⇒ Go to Home Screen). Health type enums use `{'Value': kind, 'WFSerializationType': 'WFStringSubstitutableState'}`; key goes in header and body as literal text. No key in the repo.

- [ ] **Step 1: Implement; curl live-shape checks locally**: no key ⇒ `{locked:false}`; valid key at 12:00 local ⇒ unlocked; at slot time with no plan ⇒ "Write today's plan first"; after confirm ⇒ unlocked. Health route with `workout_min: 35, distance_m: '2,400'` saves both.
- [ ] **Step 2: Build shortcuts** with a freshly generated key whose hash is written to the owner's profile (as done before); open both on the Mac for iCloud sync.
- [ ] **Step 3: Commit** `git commit -m "App lock endpoint and shortcut builder"`

### Task 6: Nudges in the tick

**Files:**
- Create: `lib/nudges.ts`, `lib/nudges.test.ts`
- Modify: `app/api/push/tick/route.ts`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces: `dueNudges(s: { min: number; weekday: number; slots: Slots; planWritten: boolean; plan: Record<1|2, string>; logged: (1|2)[]; steps: number | null; stepGoal: number; eaten: Macros; goal: Macros; kg: number | null; daysSinceWeighIn: number | null; sent: string[] }): { kind: string; title: string; body: string; url: string }[]`
  - `plan` at min ≥ 600 and !planWritten — "Write today's plan" → /fuel
  - `meal1` / `meal2` at min ≥ slot start, < slot end, slot not logged — body = that meal's plan text; for meal2 prefixed with "X kcal left. " when under, or "X kcal over. Walk N steps first. " when over
  - `steps` at min ≥ 1110 (18:30) when steps != null and steps < 0.6 × stepGoal — "N steps to go: a M-min walk now"
  - `over` whenever `overBy(eaten, goal) > 0` — "Over by X kcal. Walk N steps (about M min)."
  - `weigh` on weekday 0 at min ≥ 540 when daysSinceWeighIn == null or ≥ 7 — "Weekly weigh-in" → /fuel
  - none whose kind is in `sent`
- Tick: for each profile with a push subscription, gather the inputs (local day via `localClock`), send via `sendMany`, insert `nudges_sent` rows first (`on conflict do nothing`, only send those actually inserted).

- [ ] **Step 1: Failing tests** for each rule boundary (09:59 no plan nudge, 10:00 yes; meal1 not sent when logged; meal2 over text contains "Walk"; steps rule needs steps data; weigh only Sunday; `sent` suppresses).
- [ ] **Step 2: Run** `npm test` — FAIL; implement; PASS.
- [ ] **Step 3: Wire tick; verify locally** by calling `/api/push/tick` with the cron secret and a test user whose slots are set to now ⇒ `nudges_sent` gains the row; second call ⇒ no new row.
- [ ] **Step 4: Commit** `git commit -m "Health nudges"`

### Task 7: Coaching brief, weekly review, Today status, ship

**Files:**
- Modify: `lib/ai-facts.ts`, `app/api/ai/route.ts` (brief cache key), `lib/askAi.ts` (`useAiNote` key), `app/(app)/page.tsx`, `README.md`

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `dayFacts` adds: phase line ("Fasting, Meal 1 in 2 h" / "Meal 2 slot open"), today's plan per meal, meals with status, eaten vs goals (kcal/protein/carbs/fat), over-budget walk advice (computed), last night's sleep vs goal, steps vs step goal, workout minutes.
  - Brief cache key `brief:<date>:<stamp>` where stamp = count of today's meals + plan written + latest health_days.updated_at; client `useAiNote('brief')` uses the same stamp from the data it already has (fetch `/api/ai` returns the key it used; client caches by that).
  - Brief prompt: "1–2 concrete next actions" replacing "most important thing today"; still ≤ 40 words, no invented numbers.
  - `weekFacts` adds: meals on plan / off plan / skipped / missed / extras, days with all food inside the window, average sleep vs goal, average steps vs goal.
  - Today header line under the date: window status from `phase`.

- [ ] **Step 1: Implement; browser check** Today shows status line and a brief mentioning the plan; insights review shows the on-plan counts.
- [ ] **Step 2: Full verification**: `npx tsc --noEmit`, `npm test`, prod-build e2e, delete test users.
- [ ] **Step 3: Ship**: cloud `db push`, commit `"Coach brief and weekly review use plan, sleep and steps"`, push as Ms007x, wait for Vercel **Ready** (not Building), live checks: `/api/lock` with no key ⇒ `{"locked":false,...}`, `/api/meal` signed-out ⇒ 401.
- [ ] **Step 4: Hand the owner**: the two shortcut files, the "App is opened" automation steps (choose all apps except Phone and Contacts, Run Immediately, action: Run Shortcut "Climb Lock"), Watch Sync automations at 1 PM, 6 PM, 10 PM, and where to fill sex / meal times / foods.
