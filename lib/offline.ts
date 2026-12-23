// Writes made offline, kept as plain data until they can be sent. Pure, so it runs under `node --test`; lib/db.ts stores and sends them.
export type Pending = { method: string; url: string; body?: unknown; prefer?: string; tries?: number; failedAt?: number; user?: string }; // user: whose it is, so it's only ever shown to and sent as them
export type Row = Record<string, unknown>;
export type View = { since?: string; sinceCol?: string; order?: string };

// Tables whose rows are found by something other than an id of their own.
const KEYS: Record<string, string[]> = { budgets: ['category'], day_plans: ['day', 'meal'], profiles: ['id'], push_subscriptions: ['endpoint'], health_days: ['day'], ai_notes: ['key'] };
// The column that says when it happened. The database would fill in the time it syncs, which can be the next day.
const WHEN: Record<string, string> = { expenses: 'spent_at', water: 'logged_at', meals: 'eaten_at', weights: 'at', study_sessions: 'started_at',
  savings_deposits: 'created_at', savings_goals: 'created_at', tasks: 'created_at', courses: 'created_at', lessons: 'created_at', resources: 'created_at', foods: 'created_at' };

export const tableOf = (url: URL | string) => new URL(url).pathname.split('/').pop()!;

const uuid = () => crypto.randomUUID?.() ?? '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (+c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (+c / 4)))).toString(16)); // plain http has no randomUUID

/** New rows get their id here, not in the database: sending one twice then can't make two, and later edits can name it. */
export function withIds(url: URL, body: unknown): unknown {
  const table = tableOf(url);
  if (KEYS[table] || !body || typeof body !== 'object') return body;
  if (!Array.isArray(body)) return 'id' in body ? body : { id: uuid(), ...body };
  const cols = url.searchParams.get('columns');
  if (cols && !cols.includes('"id"')) url.searchParams.set('columns', cols + ',"id"');
  return body.map((r) => ('id' in r ? r : { id: uuid(), ...r }));
}

/** A change queued by an older version, from before changes carried an owner and new rows an id. */
export function adopt(p: Pending, owner: string): Pending {
  if (p.user) return p;
  const url = new URL(p.url), body = p.method === 'POST' ? withIds(url, p.body) : p.body;
  return { ...p, user: owner, body, url: url.toString() };
}

/** New rows saved offline are dated now. */
export function dated(url: URL | string, body: unknown, now = new Date().toISOString()): unknown {
  const col = WHEN[tableOf(url)];
  if (!col || !body || typeof body !== 'object') return body;
  return Array.isArray(body) ? body.map((r) => ({ [col]: now, ...r })) : { [col]: now, ...body };
}

/** What makes two taps the same write: everything but the id and the moment. */
export const gist = (body: unknown) => JSON.stringify(body ?? null, (k, v) => (k === 'id' || k === 'at' || k.endsWith('_at') ? undefined : v));

/** Which rows a write is about, from its address: ?id=eq.… (also in.(…)). Anything else matches nothing. */
function matcher(url: URL) {
  const tests = [...url.searchParams].filter(([k]) => !['select', 'columns', 'on_conflict', 'order', 'limit'].includes(k)).map(([k, v]) => {
    const many = v.match(/^in\.\((.*)\)$/)?.[1].split(',').map((x) => x.replace(/^"|"$/g, ''));
    return (r: Row) => (many ? many.includes(String(r[k])) : v === 'eq.' + r[k]);
  });
  return (r: Row) => tests.length > 0 && tests.every((t) => t(r));
}

/** The rows as they will be once this write is sent. */
export function applied(rows: Row[], op: Pending, view: View = {}): Row[] {
  const url = new URL(op.url), hit = matcher(url);
  const inView = (r: Row) => !view.since || !view.sinceCol || !r[view.sinceCol] || Date.parse(String(r[view.sinceCol])) >= Date.parse(view.since);
  if (op.method === 'PATCH') return rows.flatMap((r) => { if (!hit(r)) return [r]; const now = { ...r, ...(op.body as Row) }; return inView(now) ? [now] : []; }); // moved to last month: gone from this one
  if (op.method === 'DELETE') return rows.filter((r) => !hit(r));
  if (op.method !== 'POST') return rows;
  const keys = KEYS[tableOf(url)] ?? ['id'], same = (a: Row, b: Row) => keys.every((k) => String(a[k]) === String(b[k]));
  const out = [...rows];
  for (const row of (Array.isArray(op.body) ? op.body : [op.body]) as Row[]) {
    const i = out.findIndex((r) => same(r, row));
    if (i >= 0) out[i] = { ...out[i], ...row };
    else if (inView(row)) out.push(row);
  }
  const by = view.order;
  return by ? out.sort((a, b) => (a[by] == null ? (b[by] == null ? 0 : 1) : b[by] == null ? -1 : a[by]! < b[by]! ? -1 : a[by]! > b[by]! ? 1 : 0)) : out;
}

/** What the server's answer means for a queued write. An id that's already there means an earlier try got through. */
export function verdict(status: number, body: string, range?: string | null): 'sent' | 'refused' | 'later' {
  if (status >= 500 || [401, 408, 429].includes(status)) return 'later';
  const twice = status === 409 && /23505/.test(body) && body.match(/unique constraint \\?"(\w+?)_(?:pkey|id_user|id_user_id_key)\\?"/); // our own id, not a food's name or a budget's category
  if (twice && !KEYS[twice[1]]) return 'sent';
  if (status >= 400) return 'refused';
  return range?.endsWith('/0') && range.startsWith('*') ? 'refused' : 'sent'; // an edit that found nothing: deleted elsewhere
}

/** A server that is down says nothing about the write, so it waits as long as it takes. An error from the database itself about this write counts against it. */
export const countsAgainst = (status: number, body: string) => status === 500 && /"code"\s*:/.test(body);

/** The saved copy to show when there's none for exactly this period: on a new day offline, yesterday's list cut to today. `keys` are table|since|sinceCol|order|columns. */
export function olderCopy(key: string, keys: string[]): string | null {
  const [table, since, ...rest] = key.split('|');
  if (!since) return null;
  return keys.filter((k) => { const [t, s, ...r] = k.split('|'); return t === table && !!s && s < since && r.join('|') === rest.join('|'); }).sort((a, b) => (a.split('|')[1] < b.split('|')[1] ? 1 : -1))[0] ?? null;
}

const KIND: Record<string, string> = { savings_deposits: 'a saving', savings_goals: 'a goal', expenses: 'an expense', tasks: 'a task', blocks: 'a block', water: 'water', weights: 'a weight', meals: 'a meal', lessons: 'a lesson', courses: 'a course', resources: 'a link', study_sessions: 'a study session' };
/** A short name for a write, for "couldn't be saved" messages. */
export function nameOf(op: Pending) {
  const r = (Array.isArray(op.body) ? op.body[0] : op.body) as Row | undefined;
  const name = r && ['title', 'what', 'name', 'topic', 'note', 'category'].map((k) => r[k]).find((v) => typeof v === 'string' && v);
  return name ? String(name).slice(0, 40) : KIND[tableOf(op.url)] ?? '';
}
