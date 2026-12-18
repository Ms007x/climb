import { createHash } from 'node:crypto';
import type { admin } from './push';

// The sync key from Settings authorises the iPhone Shortcuts (watch sync, app lock). Only its SHA-256 is stored.

/** Bearer header first; a "key" field in the body as the fallback (Shortcuts headers are easy to get wrong). */
export function keyFrom(req: Request, body: Record<string, unknown>) {
  return (req.headers.get('authorization')?.replace(/^Bearer /, '') || (typeof body.key === 'string' ? body.key : '')).trim();
}

export const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

export async function userForKey(db: ReturnType<typeof admin>, key: string) {
  if (key.length < 32) return null;
  const { data } = await db.from('profiles').select('id').eq('health_key_hash', hashKey(key)).maybeSingle();
  return data as { id: string } | null;
}

const hits = new Map<string, number[]>();
/** shortcut: in memory per server instance; stops a looping automation, not a determined attacker. */
export function limited(id: string, perMin: number) {
  const now = Date.now(), recent = (hits.get(id) ?? []).filter((t) => now - t < 6e4);
  recent.push(now); hits.set(id, recent);
  return recent.length > perMin;
}
