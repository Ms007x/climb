import { timingSafeEqual } from 'node:crypto';
import { admin, sendMany } from '@/lib/push';
import { healthNudges } from '@/lib/healthNudges';

function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false; // never accept "Bearer undefined"
  const got = Buffer.from(req.headers.get('authorization') ?? ''), want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

// Called every minute by the database (pg_cron, see the backend migration). Sends due task reminders, block starts
// and the health nudges (plan, meal times, steps, over budget, weekly weigh-in).
export async function POST(req: Request) {
  if (!authorized(req)) return new Response('Unauthorized', { status: 401 });
  const db = admin();
  const now = Date.now(), nowIso = new Date(now).toISOString();
  const stale = (iso: string) => now - new Date(iso).getTime() > 6 * 36e5; // don't nudge about things long past

  // Claim rows by flipping the flag first, so two overlapping ticks never send twice.
  const { data: tasks, error: e1 } = await db.from('tasks').update({ reminded: true })
    .lte('remind_at', nowIso).eq('reminded', false).is('done_at', null).select('id,user_id,title,due_at,remind_at');
  const { data: blocks, error: e2 } = await db.from('blocks').update({ notified: true })
    .lte('starts_at', new Date(now + 6e4).toISOString()).eq('notify', true).eq('notified', false).select('id,user_id,title,starts_at,ends_at');
  if (e1 || e2) return Response.json({ error: (e1 ?? e2)!.message }, { status: 500 });

  // Relative times only: the server doesn't know the user's time zone.
  const mins = (a: string, b: number | string) => Math.round((new Date(a).getTime() - new Date(b).getTime()) / 6e4);
  const span = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) + ' min' : ''}` : `${Math.max(m, 0)} min`);
  const out: Parameters<typeof sendMany>[1] = [];
  for (const t of tasks ?? []) {
    if (stale(t.remind_at)) continue;
    out.push({ userId: t.user_id, msg: { title: t.title, body: t.due_at ? (mins(t.due_at, now) > 0 ? `Due in ${span(mins(t.due_at, now))}. One step at a time.` : 'Due now. One step at a time.') : 'Time to get this done.', url: '/tasks', tag: 'task-' + t.id } });
  }
  for (const b of blocks ?? []) {
    if (stale(b.starts_at)) continue;
    out.push({ userId: b.user_id, msg: { title: `${b.title} starts now`, body: `${span(mins(b.ends_at, b.starts_at))} block. Rope up.`, url: '/plan', tag: 'block-' + b.id } });
  }
  const health = await healthNudges(db, now).catch((e) => { console.error('health nudges failed', (e as Error).message); return []; });
  const sent = await sendMany(db, [...out, ...health]);
  return Response.json({ tasks: tasks?.length ?? 0, blocks: blocks?.length ?? 0, health: health.length, sent });
}

// Vercel Cron calls with GET once a day (free plan): a backup tick that also keeps the free Supabase project from pausing.
export const GET = POST;
