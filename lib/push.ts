import 'server-only';
import { createClient } from '@supabase/supabase-js';
import * as webpush from 'web-push';

export const admin = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

webpush.setVapidDetails(process.env.VAPID_SUBJECT!, process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);

export type Push = { title: string; body: string; url?: string; tag?: string };

/** Send each message to every device its user turned notifications on for: one lookup, all sends in parallel.
 *  Drops subscriptions the push service says are gone. Returns how many notifications went out. */
export async function sendMany(db: ReturnType<typeof admin>, msgs: { userId: string; msg: Push }[]) {
  if (!msgs.length) return 0;
  const { data: subs, error } = await db.from('push_subscriptions').select('*').in('user_id', [...new Set(msgs.map((m) => m.userId))]);
  if (error) throw new Error(error.message);
  const sends = msgs.flatMap(({ userId, msg }) => (subs ?? []).filter((s) => s.user_id === userId).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg), { TTL: 3600 });
      return 1;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint);
      else console.error('push failed', code, (e as Error).message);
      return 0;
    }
  }));
  return (await Promise.all(sends)).reduce<number>((a, b) => a + b, 0);
}

export const sendToUser = (db: ReturnType<typeof admin>, userId: string, msg: Push) => sendMany(db, [{ userId, msg }]);
