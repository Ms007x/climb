# Health coach: plan, photo meals, app lock, smart goals

## Why

The owner (single user, India, ₹, iPhone Home Screen PWA) is trying to lose weight and admits he is not following his plan. Climb already records food, weight and watch data; this turns it into a coach that holds him to the plan: he commits to the day's food in the morning, proves each meal with a photo, and his phone stays locked (except Phone and Contacts) until he does. Goals come from his own body and activity, and the app keeps telling him what to do next.

Success: every meal of the day is planned in the morning and logged with a photo inside its slot, and the evening nudge tells him exactly what to eat or how far to walk to land on his calorie goal.

## Goals

1. **Profile details** in Settings: add **sex** (male/female). Existing: name, DOB, height, goal weight, photo.
2. **Food list** ("My foods"): foods he eats, each with kcal, protein, **carbs and fat per 100 g**, and optionally **grams per piece** (so "3 roti" works). Add by typing numbers, or by name with AI filling the numbers once (he can edit them).
3. **Fixed daily schedule** (16:8 fasting), editable in Settings, defaults:
   - Meal 1 slot **1:00–2:00 PM**, Meal 2 slot **8:30–9:00 PM**.
   - Eating window = start of Meal 1 slot to end of Meal 2 slot (**1 PM–9 PM**). Anything logged outside is marked **outside window**.
4. **Morning plan**: before 1 PM he writes today's plan: Meal 1 and Meal 2 as items from his food list with grams or pieces. Climb shows the totals against his calorie, protein, carbs and fat goals (over/under), so he can adjust before eating.
   - **Plan editing (decided):** each meal's plan can be edited until its slot opens (Meal 1 until 1:00 PM, Meal 2 until 8:30 PM); after that it is fixed, enforced by the API, not just the screen.
5. **Photo meals**: **only inside a meal slot** can he log that meal with a photo (decided: a planned meal must be eaten in its slot). AI (vision) compares it with that meal's plan and says what it sees.
   - **Matches** → logged as **on plan** with the planned items.
   - **Differs** → shows the differences ("plan said 3 roti, photo shows 5"); he confirms what he actually ate (items + grams, prefilled from what the AI saw); logged as **off plan**.
   - Calories and protein always come from **his food list × confirmed grams**, never from the AI's guess.
   - The photo is kept, resized small (like the profile photo), as proof.
   - **The AI's verdict is final (decided):** a "differs" result is always off plan; he can only correct the items/grams, not flip it to on plan.
   - Calories, protein, carbs and fat always come from his food list.
   - He can also mark a meal **skipped**.
   - **Extra (decided):** anything eaten that isn't in the morning plan counts as **extra**: food outside a slot, a second photo in a slot, or items beyond the plan in a photo. Extras are logged with items + grams (photo optional) and always count toward the day.
   - A meal not logged by the end of its slot is **missed**; food eaten for it afterwards can only be logged as extra.
6. **App lock** (iPhone Shortcuts automation, see How):
   - From 1 PM, if today's plan isn't written → locked: "Write today's plan first".
   - From the start of each meal slot until that meal is resolved → locked: "Log Meal 1 photo". Resolved = photo logged in the slot, marked skipped, or (after the slot) he answers "what did you eat instead?" with extras or "nothing". (Builder's call, so the lock can't be waited out but never traps him.)
   - Otherwise unlocked. Phone and Contacts are never in the automation. If Climb can't be reached, apps open (fail open).
7. **Smart goals** computed by code (not AI), shown with a one-line "why", recalculated after every weigh-in and on demand:
   - Calories = Mifflin-St Jeor BMR (weight, height, age, sex) × activity factor from 7-day average steps (<5k 1.2, 5–7.5k 1.375, 7.5–10k 1.55, >10k 1.725) − 500 kcal (≈0.5 kg/week). Floor 1500 (male) / 1200 (female). If already at goal weight, no deficit.
   - Protein = 1.6 g × goal weight.
   - Fat = 25% of calories ÷ 9. Carbs = the remaining calories ÷ 4.
   - Steps = 7-day average + 1,000, between 6,000 and 10,000.
   - Sleep = 7.5 h.
   - **Calories are his to set (decided at approval):** Settings shows the computed number as a suggestion ("Suggested: 1,850 kcal, because…") with a "Use this" button; his own `kcal_goal` is what counts. Protein, carbs and fat follow automatically from his calorie goal and goal weight (new `carbs_goal` / `fat_goal` columns), unless "Set goals myself" is on, which lets him type those too.
8. **"Next up" coaching on Today**: the AI brief uses last night's sleep, steps vs goal, workouts, today's plan, meals on/off plan, calories left, weight trend, and where he is in the day (fasting / slot open / window left) and gives 1–2 concrete next actions. Refreshes when that state changes (new meal, plan written, new watch sync), not on every visit.
9. **Nudges** (push notifications, existing system), at most once each per day, in his time zone:
   - **10:00 AM** plan not written → "Write today's plan".
   - **Meal 1 slot start** → "Meal 1 time: rice 150 g + dal 200 g…" (his plan).
   - **6:30 PM** steps (from the 6 PM sync) under 60% of goal → "N steps to go: a 25-min walk now".
   - **Over-budget alert, any time a meal or extra is logged** → if the day's total passes the calorie, carbs or fat goal: "You're over by X kcal (or Y g fat / Z g carbs): walk N steps (~M min) to burn it". Steps come from the larger of kcal over, fat over × 9, carbs over × 4 (builder's call: steps burn calories, so carbs/fat overage is converted to calories). Shown in the app immediately and as a push.
   - **Meal 2 slot start** → based on calories so far vs goal:
     - under → "X kcal left: (his Meal 2 plan, or 1–2 foods from his list that fill it)";
     - over → "Y kcal over: a Z-min brisk walk (~N steps)" (walk burn ≈ 0.5 kcal per kg per km, ~1,300 steps per km).
   - **Sunday 9:00 AM** no weigh-in in 7 days → "Weekly weigh-in". Fuel's Weight card also shows the prompt.
   - Slot-start nudges are skipped if that meal is already logged.
10. **Watch shortcut v2**: also sends **sleep** (last night, minutes asleep), **active energy** (today), **workout minutes** (today) and **distance** (today). Runs at **1 PM, 6 PM and 10 PM**. Fields with no data are just empty. Delivered as a signed file built on the Mac (as before), key built in.
11. **Weekly review** additionally reports: meals on plan / off plan / skipped, days inside the window, average sleep and steps vs goals.

## Non-goals

- A hard OS-level block (Screen Time / Family Controls): needs a paid Apple developer account and a weekly-reinstalled native app; ruled out.
- Exact gram measurement from photos; barcode scanning; nutrition beyond kcal, protein, carbs and fat.
- Plans for more than today, or more than two meals. Anything else is "extra".

## Anti-goals (would make this a failure even if it works)

- A lock he can't get out of honestly: there must always be a path (log off-plan, or skip). A wrong AI judgement must never keep him locked.
- Notification spam: no more than the five nudges above, each once a day.
- Inventing numbers: calories, goals and walk distances come from code; the AI only describes and suggests.
- Big AI bills: vision only on meal photos (≤ 2–3 a day), brief only on state change.

## Constraints

- Next.js 16 + Supabase Cloud (Mumbai) + Vercel (bom1), auto-deploy on push to `Ms007x/climb`. Route files export only HTTP handlers. Read `node_modules/next/dist/docs/` before Next code.
- The owner uses the Home Screen web app (the native build expires 2026-12-21 and is not maintained); push and lock target the web app.
- AI chain in `lib/ai.ts` (NVIDIA first). Vision goes to **Gemini** (already configured, free tier, OpenAI-compatible endpoint accepts `image_url` data URLs); fall back to "describe it yourself" if it fails.
- Pushes go through the existing every-minute tick (`/api/push/tick`, pg_cron + vault secrets).
- The PWA can't be opened from a Shortcut by URL; the lock sends him to the Home Screen with an alert and he opens Climb himself.
- Times are in the profile's time zone (`profiles.time_zone`).
- Photos stored as small JPEG data URLs (like `profiles.avatar`), not Storage buckets.

## Approaches considered

- **App lock**: (a) Shortcuts "App is opened" automation calling Climb — chosen: free, works with the PWA, same as popular blocker shortcuts; bypassable from Settings, which is acceptable. (b) Native Screen Time API — real block, but paid account + weekly reinstall; rejected. (c) Notifications only — no lock; rejected, the owner explicitly wants the lock.
- **Photo check**: (a) Gemini vision — chosen, free and already keyed. (b) Groq/NVIDIA vision models — less reliable/cost more.
- **Goal numbers**: (a) code formulas — chosen, exact and free. (b) AI-set goals — inconsistent day to day, can invent numbers; rejected. AI writes only the advice text.

## How (decided)

- **Data**
  - `profiles`: `sex text check in ('male','female')`, `meal1_from time default '13:00'`, `meal1_to time default '14:00'`, `meal2_from time default '20:30'`, `meal2_to time default '21:00'`, `manual_goals boolean default false`, `carbs_goal int`, `fat_goal int`, `step_goal int`, `sleep_goal_min int default 450`.
  - `foods(id, user_id, name, kcal_100, protein_100, carbs_100, fat_100, piece_g null, created_at)`, RLS owner.
  - `day_plans(user_id, day date, meal smallint 1|2, items jsonb [{food_id, name, grams}], primary key (user_id, day, meal))`, RLS owner.
  - `meals` gains `slot smallint null` (1|2), `photo text null` (data URL ≤ 200k), `status text null` ('on_plan'|'off_plan'|'skipped'|'missed'|'extra'), `items jsonb null`, `carbs int`, `fat int`. Meal 1 = kind Lunch, Meal 2 = kind Dinner.
  - `health_days` gains `workout_min int`, `distance_m int`.
  - `nudges_sent(user_id, day, kind, primary key …)` so each nudge goes once a day.
- **APIs**
  - `POST /api/lock` (sync key in body, like `/api/health`) → `{ locked: bool, message }`. Rate-limited.
  - `POST /api/ai` gains kind `photo` (image + slot) → `{ matches, seen: [{name, grams}], differences: [..] }`, and kind `food` (name → per-100 g kcal/protein), both cached and logged like today.
  - `/api/health` accepts the new fields.
  - `/api/push/tick` adds the nudge checks.
- **Screens**
  - Settings: sex, meal slot times, "Set goals myself" switch, goals with their one-line why, "My foods" list (add/edit/delete).
  - Fuel: "Today's plan" card (morning: build it; later: shows it with on/off plan per meal), photo button per meal slot, window status, weigh-in prompt on Weight card.
  - Today: window status line ("Fasting · Meal 1 in 2 h"), the brief becomes "Next up".
- **Shortcuts** (signed files built on the Mac, key built in): "Climb Watch Sync" v2, and "Climb Lock" (checks `/api/lock`; if locked → Show Alert with the message → Go to Home Screen). He creates one "App is opened" automation per the apps he wants locked (all except Phone/Contacts), Run Immediately, running Climb Lock.

## Left to the builder

- Exact copy of nudges and screens (plain, short, in the app's existing voice).
- Order of work, as long as each stage ships working: (1) profile + foods + smart goals, (2) schedule + day plan, (3) photo meals, (4) lock API + shortcut, (5) nudges, (6) watch shortcut v2 + brief/review updates.
- Tests: unit tests for goal formulas, window/slot/lock logic and walk-burn maths; browser test for plan → photo → lock flow.
