import { admin, sendToUser } from '@/lib/push';

// Sends a test notification to the signed-in user's devices.
export async function POST(req: Request) {
  const token = req.headers.get('authorization')?.replace(/^Bearer /, '');
  const db = admin();
  const { data, error } = token ? await db.auth.getUser(token) : { data: null, error: true };
  if (error || !data?.user) return new Response('Sign in again', { status: 401 });
  const sent = await sendToUser(db, data.user.id, { title: 'Climb', body: 'Notifications work. See you on the mountain.', url: '/' });
  return sent ? Response.json({ sent }) : new Response('No devices have notifications on', { status: 404 });
}
