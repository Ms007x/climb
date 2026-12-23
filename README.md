# Climb

A personal tracker that turns your day into a climb. One minute of study = one metre up.

- **Today and Plan:** tasks with reminders and repeats, time blocks, and Quick add that understands plain text ("gym tomorrow 6pm", "lunch 450 rs").
- **Learn:** courses split into camps and lessons, a focus timer, a library of links and notes, and study insights.
- **Money and Savings:** expenses, monthly budget, savings goals and deposits.
- **Fuel:** meals, protein and water.
- **Coach:** an AI trainer that looks up any day you ask about, adds tasks and expenses when you tell it to, and remembers lasting facts about you. It uses free AI providers in turn (Gemini, Groq, OpenRouter, Mistral, NVIDIA). If one fails, the next takes over without saving anything twice. Every question is logged.
- **Headlamp look:** light by day, dark by night. Every change can be undone, and edits made offline sync later.

Runs as a web app (PWA) and as native iPhone and Mac apps. Hosting is free: Supabase free tier for data and sign-in, Vercel Hobby or an Oracle free server for the app.

## Run it on this Mac

Needs Docker running.

```sh
npm install
npx supabase start      # local database, sign-in and realtime (first run downloads images)
npm run dev             # http://localhost:3000
npm test                # Quick add parser tests
npm run e2e             # clicks through every screen in a browser, then checks the database rules
```

`.env.local` holds the local keys. Local sign-up needs no email confirmation.

## iPhone and Mac apps

The same screens run in a native shell (Capacitor). Reminders are scheduled on the device, so they work offline and need no server push. The apps are signed with your free Personal Team in Xcode.

```sh
npm run iphone   # build + install on the connected iPhone (cable, or same Wi-Fi once paired)
npm run mac      # build + install ~/Applications/Climb.app (Apple Silicon)
```

- **First iPhone launch:** go to Settings → General → VPN & Device Management, trust your Apple ID, then open Climb.
- **Free Apple ID:** the iPhone install stops opening after 7 days. Run `npm run iphone` again. Your data stays in the database, so nothing is lost.
- **Database address:** set by `NATIVE_SUPABASE_URL` in `.env.local`. Right now it's this Mac's network name, so the phone only syncs on the same Wi-Fi while the Mac is awake and `npx supabase start` is running. To use it anywhere, create the free Supabase cloud project (below). Then set `NATIVE_SUPABASE_URL` to its URL, set `NEXT_PUBLIC_SUPABASE_ANON_KEY` to its anon key, and run both commands again.
- **Server address:** the coach, the AI brief, meal photos and quizzes run on the server, not in the app. Set `NATIVE_API_URL` in `.env.local` to where it runs (`http://your-mac.local:3000`, or your public address), then run the command again. Without it those features say they need the server.
- **Xcode:** `npm run ios` opens the project.

## Put it online on your own server (Oracle Cloud free tier)

Everything runs on one server: the app, the database and sign-in (self-hosted Supabase), HTTPS, the reminder cron, and a nightly backup.

1. **Server:** an Ubuntu Ampere A1 instance with at least 4 GB of memory. If Oracle says "Out of capacity", `bash deploy/oracle-retry.sh` keeps asking until a server is free (needs the `oci` CLI set up with an API key). In its VCN security list, add ingress rules for TCP 80 and TCP 443 from `0.0.0.0/0`.
2. **Domain:** at duckdns.org, create a free subdomain and point it at the server's public IP.
3. **Upload from this Mac** (again after every change): `sh deploy/upload.sh ubuntu@SERVER_IP ~/.ssh/your-oracle-key`
4. **On the server:** `bash climb/deploy/server.sh your-name.duckdns.org you@example.com`. Run the same command again to apply updates.
5. Sign up at `https://your-name.duckdns.org`. Then close sign-ups so no one else uses your AI keys: `CLOSE_SIGNUP=1 bash climb/deploy/server.sh ...`

Database shell: `cd ~/supabase && docker compose exec db psql -U postgres`. Backups go to `~/backups` on the server, and every `upload.sh` run copies them to `~/climb-backups` on this Mac.

## Put it online with Vercel + Supabase cloud (one time, about 15 minutes)

1. **Supabase**: create a free project at supabase.com. Then link it and push the schema:
   ```sh
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   npx supabase db push
   ```
2. **Push keys**: run `npx web-push generate-vapid-keys` once and keep both keys.
3. **Vercel**: import this folder (push it to a GitHub repo first), then set these environment variables:
   | Name | Value |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API → URL |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the anon / publishable key |
   | `SUPABASE_SERVICE_ROLE_KEY` | the service_role / secret key (server only) |
   | `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | from step 2 |
   | `VAPID_SUBJECT` | `mailto:` plus your email |
   | `CRON_SECRET` | any long random string |
   | `AI_API_KEY` | Groq key for the coach (console.groq.com) |
   | `GEMINI_API_KEY`, `AI_FALLBACK_API_KEY`, `MISTRAL_API_KEY` | optional fallbacks: Google AI Studio, OpenRouter, Mistral |
4. **Auth URL**: in Supabase → Authentication → URL Configuration, set Site URL to your Vercel URL.
5. **Reminders every minute**: `db push` already set up the job inside the database. Tell it where to call by running this once in the SQL editor, using your own URL and secret:
   ```sql
   select vault.create_secret('https://YOUR-APP.vercel.app/api/push/tick', 'climb_tick_url');
   select vault.create_secret('YOUR_CRON_SECRET', 'climb_cron_secret');
   ```
   Both values are kept encrypted in Supabase Vault. Until both exist, the job does nothing. Vercel's free cron only runs once a day, so the database makes the every-minute call. It also keeps the free project from pausing.

   On this Mac the same two secrets point at `http://host.docker.internal:3000/api/push/tick`, so reminders fire while `npm run dev` or `npm start` is running.

## Install

- **iPhone** (iOS 16.4 or later): open the URL in Safari, tap Share, then Add to Home Screen. Open Climb from the Home Screen, go to Settings, and turn on notifications. Push only works from the installed app.
- **Mac**: Safari, then File, then Add to Dock. In Chrome, use the install icon in the address bar. Turn on notifications in Settings on each device.

## What sends notifications

- A task's reminder (Quick add sets one 1 hour before the due time).
- A schedule block starting (when "notify" is on, the default).

Anything more than 6 hours late is skipped rather than sent.

## Layout

- `app/(app)/*`: screens. Today, Plan, Tasks, Learn, course path, Focus, Library, Money, Savings, Fuel, Trail log, Settings.
- `components/`: the climber, charts and shared UI.
- `lib/parse.ts`: the Quick add parser, with tests.
- `lib/db.ts`: Supabase client, plus `useRows`, which keeps lists live across devices.
- `app/api/coach`: the AI coach's prompt and route. `lib/harness.ts` runs the loop (tools, fallback, reply check); `lib/coachTools.ts` holds the tools and what they may do.
- `app/api/push/*`: push test and the every-minute tick.
- `public/sw.js`: service worker.
- `supabase/migrations`: schema. Every table is private to its owner (row-level security).
