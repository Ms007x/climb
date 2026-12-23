'use client';
import type { PlanItem } from './foods';
import type { SavedTable } from './harness';
import { createClient } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { tap } from './native';
import { adopt, applied, countsAgainst, dated, gist, nameOf, olderCopy, tableOf as tableAt, verdict, withIds, type Pending, type Row } from './offline';

export const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);

export type Profile = {
  id: string; daily_goal_min: number; monthly_climb_m: number; kcal_goal: number; protein_goal: number;
  water_goal: number; saving_target: number; currency: string; monthly_income: number | null; time_zone: string;
  full_name: string | null; dob: string | null; height_cm: number | null; goal_weight_kg: number | null; avatar: string | null; health_key_hash: string | null;
  sex: 'male' | 'female' | null; meal1_from: string; meal1_to: string; meal2_from: string; meal2_to: string;
  manual_goals: boolean; carbs_goal: number | null; fat_goal: number | null; step_goal: number | null; sleep_goal_min: number;
  study_from: string | null;
  bedtime: string | null;
  work_from: string | null;
  work_to: string | null;
};
export type Task = { id: string; title: string; area: string; due_at: string | null; remind_at: string | null; done_at: string | null; created_at: string; repeat: Repeat | null };
export type Repeat = 'daily' | 'weekdays' | 'weekly' | 'monthly';
export type Block = { id: string; title: string; starts_at: string; ends_at: string; notify: boolean };
export type Course = { id: string; title: string; created_at: string; camps: number; per_day: number };
export type Lesson = { id: string; course_id: string; camp: number; title: string; done: boolean; created_at: string; notes: string | null };
export type Resource = { id: string; course_id: string | null; camp: number | null; title: string; kind: 'Video' | 'Article' | 'Notes' | 'Code'; url: string | null; done: boolean; created_at: string };
export type Session = { id: string; course_id: string | null; topic: string; minutes: number; started_at: string };
export type Expense = { id: string; what: string; amount: number; category: string; spent_at: string };
export type Budget = { category: string; monthly: number };
export type Goal = { id: string; name: string; target: number; due_date: string | null; created_at: string };
export type Deposit = { id: string; goal_id: string | null; amount: number; created_at: string };
export type Meal = { id: string; kind: 'Breakfast' | 'Lunch' | 'Dinner' | 'Snack'; healthy: boolean; kcal: number | null; protein: number | null; note: string | null; eaten_at: string;
  slot: 1 | 2 | null; photo: string | null; status: 'on_plan' | 'off_plan' | 'skipped' | 'missed' | 'extra' | null; items: PlanItem[] | null; carbs: number | null; fat: number | null };
export type DayPlan = { day: string; meal: 1 | 2; items: PlanItem[]; updated_at: string };
export type { Food, PlanItem } from './foods';
export type Water = { id: string; glasses: number; logged_at: string };
export type Weight = { id: string; kg: number; at: string };
export type HealthDay = { day: string; steps: number | null; sleep_min: number | null; resting_hr: number | null; active_kcal: number | null; workout_min: number | null; distance_m: number | null; updated_at: string };

const CHANGED = 'climb:changed';
const TOAST = 'climb:toast';

// Last rows seen per query, kept in memory and on disk so screens open instantly and work offline.
const cache = new Map<string, unknown[]>();
const DISK = 'climb:rows:';
function cached(key: string) {
  if (!cache.has(key)) try { const s = localStorage.getItem(DISK + key); if (s) cache.set(key, JSON.parse(s));
    else {
      const [, since, sinceCol] = key.split('|'), old = olderCopy(key, Object.keys(localStorage).filter((k) => k.startsWith(DISK)).map((k) => k.slice(DISK.length)));
      if (old) cache.set(key, (JSON.parse(localStorage.getItem(DISK + old)!) as Row[]).filter((r) => Date.parse(String(r[sinceCol])) >= Date.parse(since)));
    }
  } catch {}
  return withPending(key, cache.get(key) ?? null);
}
// Writes still waiting to be sent are laid over the saved rows each time, so they show on every screen, after a reload too.
const laid = new Map<string, { base: unknown[]; waiting: string; rows: unknown[] }>();
function withPending(key: string, base: unknown[] | null) {
  const waiting = base && typeof localStorage !== 'undefined' ? localStorage.getItem(QUEUE) : null;
  if (!base || !waiting) return base;
  const was = laid.get(key);
  if (was?.base === base && was.waiting === waiting) return was.rows;
  const [table, since, sinceCol, order] = key.split('|');
  const rows = queued().filter((p) => tableAt(p.url) === table).reduce((r, p) => applied(r, p, { since, sinceCol, order }), base as Row[]);
  laid.set(key, { base, waiting, rows });
  return rows;
}
// Who is using the app, remembered so it opens offline when the hour-long sign-in token has run out and can't be renewed.
const USER = 'climb:user';
export const me = () => { try { return localStorage.getItem(USER); } catch { return null; } };
export function signedIn(id: string) {
  if (me() && me() !== id) clearCache(); // someone else was using it: none of theirs is shown
  try { localStorage.setItem(USER, id); } catch {}
}
// shortcut: keys that include a date (today, this month) pile up slowly; cleared on sign-out. Prune by age if storage ever fills.
export function clearCache() {
  cache.clear(); laid.clear();
  // Changes still waiting to be sent stay on the device: they carry their owner, and go out when that person signs in here again.
  try { localStorage.removeItem(USER); } catch {}
  try { localStorage.removeItem('climb:coach'); localStorage.removeItem('climb:focus'); } catch {} // nor show them their chat or timer
  for (const ch of channels.values()) supabase.removeChannel(ch);
  channels.clear();
  try { Object.keys(localStorage).filter((k) => k.startsWith(DISK) || k.startsWith('climb:ai:')).forEach((k) => localStorage.removeItem(k)); } catch {} // AI briefs too
}

/**
 * Live queries shared by every screen. Each distinct query (table + filter) is fetched once, however many
 * components show it; each table has one realtime channel; a write reloads only the table it touched;
 * reloads that overlap are merged into one.
 */
type Query = { table: string; since?: string; sinceCol?: string; order?: string; columns?: string; subs: Set<() => void>; busy: boolean; again: boolean };
const queries = new Map<string, Query>();
const channels = new Map<string, ReturnType<typeof supabase.channel>>();

async function refresh(key: string) {
  const q = queries.get(key);
  if (!q) return;
  if (q.busy) { q.again = true; return; }
  q.busy = true;
  do {
    q.again = false;
    const whose = me();
    let req = supabase.from(q.table).select((q.columns ?? '*') as '*'); // typed as '*': columns only drops big fields
    if (q.since && q.sinceCol) req = req.gte(q.sinceCol, q.since);
    if (q.order) req = req.order(q.order, { ascending: true });
    const { data, error } = await req;
    if (me() !== whose) continue; // they signed out while it loaded: it isn't the next person's to see
    if (error) { if (!unreachable(error.message)) toast(error.message); break; } // no connection: the saved copy stays up
    const rows = data.map(numify);
    cache.set(key, rows);
    try { localStorage.setItem(DISK + key, JSON.stringify(rows)); } catch {}
    q.subs.forEach((f) => f());
  } while (q.again && queries.has(key));
  q.busy = false;
}

/** Reload every live query of one table, or of all tables. */
function refreshTable(table?: string) {
  for (const [key, q] of queries) if (!table || q.table === table) refresh(key);
}

if (typeof window !== 'undefined') {
  window.addEventListener(CHANGED, (e) => refreshTable((e as CustomEvent<string | undefined>).detail));
  window.addEventListener('online', () => { flushQueue(); refreshTable(); });
  window.addEventListener('storage', (e) => { if (e.key === QUEUE) for (const q of queries.values()) q.subs.forEach((f) => f()); }); // changed offline in another tab
}

function watch(key: string, init: Omit<Query, 'subs' | 'busy' | 'again'>, fn: () => void) {
  let q = queries.get(key);
  if (!q) queries.set(key, (q = { ...init, subs: new Set(), busy: false, again: false }));
  q.subs.add(fn);
  if (!channels.has(init.table)) channels.set(init.table, supabase.channel('live:' + init.table)
    .on('postgres_changes', { event: '*', schema: 'public', table: init.table }, () => refreshTable(init.table)).subscribe());
  refresh(key);
  return () => {
    q.subs.delete(fn);
    if (q.subs.size) return;
    queries.delete(key);
    const ch = channels.get(init.table);
    if (ch && ![...queries.values()].some((x) => x.table === init.table)) { supabase.removeChannel(ch); channels.delete(init.table); }
  };
}

/**
 * All rows of a table (optionally since a timestamp), kept live.
 * Shows the last saved copy at once, then reloads after our own writes (via act),
 * on realtime changes from other devices, and when the connection comes back.
 */
/** columns: leave out big ones (like meal photos) where a page doesn't show them. Default all. */
export function useRows<T>(table: string, opts: { since?: string; sinceCol?: string; order?: string; columns?: string } = {}): T[] | null {
  const { since, sinceCol, order, columns } = opts;
  const key = [table, since, sinceCol, order, columns].join('|');
  const [, bump] = useState(0);
  useEffect(() => watch(key, { table, since, sinceCol, order, columns }, () => bump((n) => n + 1)), [key, table, since, sinceCol, order, columns]);
  return cached(key) as T[] | null;
}

// Postgres numeric arrives as a string; amounts are always small enough for a JS number.
function numify(r: Record<string, unknown>) {
  for (const k of ['amount', 'monthly', 'target', 'saving_target', 'monthly_income', 'kg', 'height_cm', 'goal_weight_kg', 'kcal_100', 'protein_100', 'carbs_100', 'fat_100', 'piece_g']) if (typeof r[k] === 'string') r[k] = +(r[k] as string);
  return r;
}

export function useProfile(): Profile | null {
  return useRows<Profile>('profiles')?.[0] ?? null;
}

type Write = PromiseLike<{ error: { message: string } | null }>;

/** The table a Supabase query writes to, from its REST address (…/rest/v1/<table>). */
const tableOf = (p: Write) => (p as { url?: URL }).url?.pathname.split('/').pop();

/** Run a write; on success reload that table's lists, on failure show why. `undo` makes the toast offer Undo. */
// Writes still on their way. The same write again before the first returns is a double tap: ignore it.
const inflight = new Set<string>();
/** The request behind a Supabase query, before it's sent. Queries built by hand (a few Undos) don't have one. */
type Request = { method?: string; url?: URL; body?: unknown; headers?: Headers };
const unreachable = (msg: string) => !navigator.onLine || /failed to fetch|load failed|networkerror|network connection was lost|^(Abort|Timeout)Error/i.test(msg);

/** `undone` runs once the Undo is through. */
export async function act(p: Write, done?: string, undo?: () => Write, undone?: () => void) {
  const b = p as Request, real = !!b.method && !!b.url;
  // Glasses of water are tapped in one after another, so each tap counts.
  const sig = real && tableOf(p) !== 'water' ? b.method + ' ' + b.url + ' ' + (b.method === 'POST' ? gist(b.body) : JSON.stringify(b.body ?? null)) : null;
  if (sig && inflight.has(sig)) return false;
  if (sig) inflight.add(sig);
  const owner = me(); // taken now: the session can end while this is on its way
  const edit = b.method === 'PATCH' && !!b.url?.searchParams.has('id');
  let error: { message: string; code?: string } | null = null, count: number | null | undefined, waiting = false, down = false;
  try {
    if (real && b.method === 'POST') b.body = withIds(b.url!, b.body);
    // Ask how many rows an edit changed: none means it was deleted meanwhile, on another screen or device.
    if (edit) b.headers?.append('Prefer', 'count=exact');
    // Anything saved offline goes first, so an edit never overtakes the row it's about.
    if (real && queued().length) { await Promise.race([flushQueue(), new Promise((ok) => setTimeout(ok, 4000))]); waiting = queued().length > 0; }
    if (real && !navigator.onLine) waiting = true; // don't wait for a sign-in renewal that can't happen
    if (!waiting) {
      if (real) (p as { abortSignal?: (s: AbortSignal) => void }).abortSignal?.(AbortSignal.timeout(15_000)); // a connection that hangs: keep it here instead
      let status: number | undefined;
      ({ error, count, status } = await (p as PromiseLike<{ error: { message: string; code?: string } | null; count?: number | null; status?: number }>));
      down = !!error && !!status && status > 500;
      if (error && real && owner && (status === 401 || error.code === '42501') && !(await supabase.auth.getSession()).data.session && enqueue(b, owner)) { toast('Your sign-in ended. That’s kept on this device: sign in again to save it.'); return true; }
    }
  } finally { if (sig) inflight.delete(sig); }
  const keep = waiting || down || (!!error && unreachable(error.message));
  if (keep && enqueue(b, owner)) { tap(); toast('Saved on this device. It syncs when you’re back online.'); return true; }
  if (keep && real) { toast('This device’s storage is full, so that wasn’t saved.'); return false; }
  if (error) { toast(friendly(error.message)); return false; }
  window.dispatchEvent(new CustomEvent(CHANGED, { detail: tableOf(p) }));
  if (edit && count === 0) { toast('That was deleted somewhere else, so nothing was saved.'); return false; }
  tap();
  if (done) toast(done, undo && (async () => { if (await act(undo(), 'Undone')) undone?.(); }));
  return true;
}

// Database wording the user can't act on, said plainly.
export function friendly(msg: string) {
  if (unreachable(msg)) return 'No connection. Try again when you’re back online.';
  if (/out of range|overflow|too long|value too|text_len/i.test(msg)) return 'That number or text is too big.';
  if (/check constraint|invalid input|NaN/i.test(msg)) return 'That value isn’t allowed. Check it and try again.';
  if (/JWT|not authenticated|permission denied|row-level security/i.test(msg)) return 'Sign in again to save.';
  if (/duplicate key/i.test(msg)) return 'That’s already there.';
  if (/foreign key/i.test(msg)) return 'Something it belongs to was deleted. Refresh and try again.';
  return msg;
}

// Writes made offline wait here (on disk) and are sent, in order, when the connection returns.
const QUEUE = 'climb:queue';
const waitingAll = (): Pending[] => { try { return JSON.parse(localStorage.getItem(QUEUE) ?? '[]'); } catch { return []; } };
const mine = (p: Pending) => !!p.user && p.user === me();
const queued = () => waitingAll().filter(mine);
const saveQueue = (q: Pending[]) => { try { if (q.length) localStorage.setItem(QUEUE, JSON.stringify(q)); else localStorage.removeItem(QUEUE); return true; } catch { return false; } };

// Changes saved before they carried an owner belong to whoever was signed in then: this page loads before anyone else can sign in.
if (typeof window !== 'undefined') try {
  const all = waitingAll(), session = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k));
  const owner = me() ?? (session ? JSON.parse(localStorage.getItem(session)!)?.user?.id : null);
  if (owner && all.some((p) => !p.user)) saveQueue(all.map((p) => adopt(p, owner)));
} catch {}

function enqueue(b: Request, owner: string | null) {
  if (!b.method || !b.url) return false;
  const body = b.method === 'POST' ? dated(b.url, b.body) : b.body;
  if (!saveQueue([...waitingAll(), { user: owner ?? undefined, method: b.method, url: b.url.toString(), body, prefer: b.headers?.get('Prefer') ?? undefined }])) return false; // storage full: say it wasn't saved
  redraw(tableAt(b.url)); // on screen right away, so it doesn't look lost and invite repeat taps
  retryLater();
  return true;
}
function redraw(table: string) { for (const q of queries.values()) if (q.table === table) q.subs.forEach((f) => f()); }

// A connection that looks fine but reaches nothing never says it's back, so keep trying while anything waits.
let retry: ReturnType<typeof setTimeout> | undefined;
function retryLater() { clearTimeout(retry); if (queued().length && navigator.onLine) retry = setTimeout(flushQueue, 30_000); }

let flushing: Promise<void> | null = null;
/** Send writes saved while offline. Runs when the app opens, whenever the connection comes back, and before the next write. */
export function flushQueue(): Promise<void> {
  if (flushing) return flushing;
  if (!queued().length || !navigator.onLine) return Promise.resolve();
  // Every open tab shares one queue: a lock across tabs makes sure only one sends it.
  const run = async () => { try { await (navigator.locks ? navigator.locks.request('climb:flush', sendQueue) : sendQueue()); } finally { flushing = null; retryLater(); } };
  return (flushing = run());
}

async function sendQueue() {
  const session = (await supabase.auth.getSession()).data.session, token = session?.access_token;
  const owner = session?.user.id;
  if (!token || owner !== me()) return;
  // Someone else can sign in on another tab while a change is on its way: this token still only sends its own person's.
  const theirs = (p: Pending) => p.user === owner, next = () => (me() === owner ? waitingAll().find(theirs) : undefined);
  const settle = (r?: Pending) => { const q = waitingAll(), i = q.findIndex(theirs); if (i >= 0) q.splice(i, 1, ...(r ? [r] : [])); saveQueue(q); }; // the first one: done with, or put back
  let sent = 0;
  const lost: string[] = [];
  // One at a time, and off the list the moment it's in: closing the app half-way then repeats nothing.
  for (let r = next(); r; r = next()) {
    let got: ReturnType<typeof verdict> = 'later', failed = false;
    try {
      const res = await fetch(r.url, {
        method: r.method, body: r.body === undefined ? undefined : JSON.stringify(r.body), signal: AbortSignal.timeout(20_000),
        headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...(r.prefer && { Prefer: r.prefer }) },
      });
      const text = res.ok ? '' : await res.text();
      got = verdict(res.status, text, res.headers.get('content-range')); failed = countsAgainst(res.status, text);
    } catch { /* no answer: try again later */ }
    if (got === 'later') {
      const count = failed && Date.now() - (r.failedAt ?? 0) > 30_000, tries = (r.tries ?? 0) + (count ? 1 : 0); // every save tries again, so count at most two a minute
      if (tries < 20) { if (count) settle({ ...r, tries, failedAt: Date.now() }); break; } // the rest may depend on it, so they wait too
      got = 'refused'; // the database keeps failing on this one: don't let it hold up the others for ever
    }
    if (me() !== owner) { if (got === 'sent') settle(); return; } // not this person's screen any more
    if (got === 'sent') { // keep it on screen until the reload below brings the real row
      for (const [key, rows] of cache) {
        const [table, since, sinceCol, order] = key.split('|');
        if (table === tableAt(r.url)) cache.set(key, applied(rows as Row[], r, { since, sinceCol, order }));
      }
      sent++;
    } else lost.push(nameOf(r));
    settle();
  }
  if (sent || lost.length) window.dispatchEvent(new CustomEvent(CHANGED));
  if (sent) toast(`Synced ${sent} offline ${sent === 1 ? 'change' : 'changes'}.`);
  if (lost.length) { const names = [...new Set(lost.filter(Boolean))].slice(0, 3).join(', '); toast(`${lost.length} offline ${lost.length === 1 ? 'change' : 'changes'} couldn’t be saved${names ? ': ' + names : ''}.`); }
}

/** Sign out, after sending what's still waiting. What can't be sent now waits on the device for them. */
export async function signOut() {
  await flushQueue();
  const n = queued().length;
  if (n && navigator.onLine && !confirm(`${n} ${n === 1 ? 'change hasn’t' : 'changes haven’t'} been sent yet. ${n === 1 ? 'It stays' : 'They stay'} on this device until you sign in here again. Sign out anyway?`)) return;
  const { error } = await supabase.auth.signOut();
  if (error) toast(unreachable(error.message) ? 'Signing out needs a connection. Try again when you’re back online.' : friendly(error.message));
}

export type Toast = { msg: string; undo?: () => void };
export function toast(msg: string, undo?: () => void) { window.dispatchEvent(new CustomEvent<Toast>(TOAST, { detail: { msg, undo } })); }
export function onToast(fn: (t: Toast) => void) {
  const h = (e: Event) => fn((e as CustomEvent<Toast>).detail);
  window.addEventListener(TOAST, h);
  return () => window.removeEventListener(TOAST, h);
}

/** The current local day (its midnight, in ms). Changes at midnight, so "today" lists roll over while the app stays open. */
export function useToday() {
  const day = () => new Date().setHours(0, 0, 0, 0);
  const [d, setD] = useState(day);
  useEffect(() => {
    const check = () => setD(day());
    const t = setInterval(check, 6e4);
    document.addEventListener('visibilitychange', check);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', check); };
  }, []);
  return d;
}

/** Tick or untick a task. Ticking says so and offers Undo (which also removes the repeat copy it made). */
export function toggleTask(t: Task) {
  const q = supabase.from('tasks').update({ done_at: t.done_at ? null : new Date().toISOString() }).eq('id', t.id);
  return t.done_at ? act(q) : act(q, 'Done. One step higher.', () => supabase.from('tasks').update({ done_at: null }).eq('id', t.id));
}

/** Delete a task. Undo puts it back and re-links its repeat copy, so a later untick still cleans that copy up. */
export async function deleteTask(t: Task, restored?: () => void) {
  const copies = !navigator.onLine ? [] : ((await supabase.from('tasks').select('id').eq('spawned_from', t.id)).data ?? []).map((x) => x.id as string);
  return act(supabase.from('tasks').delete().eq('id', t.id), 'Task deleted', () => supabase.from('tasks').insert(t),
    () => { restored?.(); if (copies.length) act(supabase.from('tasks').update({ spawned_from: t.id }).in('id', copies)); });
}

/** Take back one row the coach added, whatever has happened to it since. `mark` hears when it's gone, and when the toast's Undo puts it back. */
export async function takeBack(table: SavedTable, id: string, mark: (gone: boolean) => void) {
  if (!navigator.onLine) return toast('Undo needs a connection. Try again when you’re back online.');
  const { data: row, error } = await supabase.from(table).select().eq('id', id).maybeSingle();
  if (error) return toast(friendly(error.message));
  if (!row) { mark(true); return toast('That one is already gone.'); }
  const restored = () => mark(false);
  const ok = table === 'tasks' ? await deleteTask(row as Task, restored)
    : await act(supabase.from(table).delete().eq('id', id), table === 'expenses' ? 'Expense removed' : 'Saving removed', () => supabase.from(table).insert(row), restored);
  if (ok) mark(true);
}

/** Delete a lesson. Undo brings it back not done, then ticks it: on a daily plan the tick is refused unless a quiz passed it, and the lesson still stays. */
export function deleteLesson(l: Lesson) {
  return act(supabase.from('lessons').delete().eq('id', l.id), 'Lesson deleted', () => supabase.from('lessons').insert({ ...l, done: false }),
    () => { if (l.done) act(supabase.from('lessons').update({ done: true }).eq('id', l.id)); });
}
