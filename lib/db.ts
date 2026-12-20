'use client';
import type { PlanItem } from './foods';
import { createClient } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { tap } from './native';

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
  if (!cache.has(key)) try { const s = localStorage.getItem(DISK + key); if (s) cache.set(key, JSON.parse(s)); } catch {}
  return cache.get(key) ?? null;
}
// shortcut: keys that include a date (today, this month) pile up slowly; cleared on sign-out. Prune by age if storage ever fills.
export function clearCache() {
  cache.clear();
  saveQueue([]); // never send one account's offline writes as another's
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
    let req = supabase.from(q.table).select((q.columns ?? '*') as '*'); // typed as '*': columns only drops big fields
    if (q.since && q.sinceCol) req = req.gte(q.sinceCol, q.since);
    if (q.order) req = req.order(q.order, { ascending: true });
    const { data, error } = await req;
    if (error) { if (navigator.onLine) toast(error.message); break; }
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

export async function act(p: Write, done?: string, undo?: () => Write) {
  const b = p as { method?: string; url?: URL; body?: unknown };
  const sig = b.method && b.url ? b.method + ' ' + b.url + ' ' + JSON.stringify(b.body ?? null) : null;
  if (sig && inflight.has(sig)) return false;
  if (sig) inflight.add(sig);
  let error: { message: string } | null;
  try { ({ error } = await p); } finally { if (sig) inflight.delete(sig); }
  if (error && !navigator.onLine && enqueue(p)) { tap(); toast('Saved on this device. It syncs when you’re back online.'); return true; }
  if (error) { toast(friendly(error.message)); return false; }
  window.dispatchEvent(new CustomEvent(CHANGED, { detail: tableOf(p) }));
  tap();
  if (done) toast(done, undo && (() => act(undo(), 'Undone')));
  return true;
}

// Database wording the user can't act on, said plainly.
function friendly(msg: string) {
  if (/out of range|overflow|too long|value too/i.test(msg)) return 'That number or text is too big.';
  if (/check constraint|invalid input|NaN/i.test(msg)) return 'That value isn’t allowed. Check it and try again.';
  if (/JWT|not authenticated|permission denied/i.test(msg)) return 'Sign in again to save.';
  if (/duplicate key/i.test(msg)) return 'That’s already there.';
  if (/foreign key/i.test(msg)) return 'Something it belongs to was deleted. Refresh and try again.';
  return msg;
}

// Writes made offline wait here (on disk) and are sent, in order, when the connection returns.
type Pending = { method: string; url: string; body?: unknown; prefer?: string };
const QUEUE = 'climb:queue';
const queued = (): Pending[] => { try { return JSON.parse(localStorage.getItem(QUEUE) ?? '[]'); } catch { return []; } };
const saveQueue = (q: Pending[]) => { try { if (q.length) localStorage.setItem(QUEUE, JSON.stringify(q)); else localStorage.removeItem(QUEUE); } catch {} };

function enqueue(p: Write) {
  const b = p as { method?: string; url?: URL; body?: unknown; headers?: Headers };
  if (!b.method || !b.url) return false;
  saveQueue([...queued(), { method: b.method, url: b.url.toString(), body: b.body, prefer: b.headers?.get('Prefer') ?? undefined }]);
  showOffline(b.method, b.url, b.body);
  return true;
}

// Show an offline write on screen right away, so it doesn't look lost and invite repeat taps.
function showOffline(method: string, url: URL, body: unknown) {
  const table = url.pathname.split('/').pop(), id = url.searchParams.get('id')?.replace(/^eq\./, '');
  for (const [key, q] of queries) {
    if (q.table !== table) continue;
    let rows = (cache.get(key) ?? []) as Record<string, unknown>[];
    if (method === 'POST') {
      const now = new Date().toISOString();
      const add = (Array.isArray(body) ? body : [body]).map((r) => ({ id: 'offline-' + Math.random(), created_at: now, logged_at: now, eaten_at: now, spent_at: now, started_at: now, ...(r as object) }));
      rows = [...rows, ...add];
    } else if (id && method === 'PATCH') rows = rows.map((r) => (r.id === id ? { ...r, ...(body as object) } : r));
    else if (id && method === 'DELETE') rows = rows.filter((r) => r.id !== id);
    cache.set(key, rows);
    q.subs.forEach((f) => f());
  }
}

let flushing = false;
/** Send writes saved while offline. Runs when the app opens and whenever the connection comes back. */
export async function flushQueue() {
  if (flushing || !queued().length || !navigator.onLine) return;
  flushing = true;
  // Every open tab shares one queue: a lock across tabs makes sure only one sends it.
  try { await (navigator.locks ? navigator.locks.request('climb:flush', sendQueue) : sendQueue()); } finally { flushing = false; }
}

async function sendQueue() {
  const q = queued();
  if (!q.length) return;
  {
    const token = (await supabase.auth.getSession()).data.session?.access_token;
    if (!token) return;
    const left: Pending[] = [];
    let failed = 0;
    for (const r of q) {
      try {
        const res = await fetch(r.url, {
          method: r.method, body: r.body === undefined ? undefined : JSON.stringify(r.body),
          headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...(r.prefer && { Prefer: r.prefer }) },
        });
        if (res.status >= 500) left.push(r); // server trouble: try again later
        else if (!res.ok) failed++; // refused for good (e.g. the course it belonged to was deleted)
      } catch { left.push(r); }
    }
    saveQueue([...left, ...queued().slice(q.length)]); // keep anything queued while we were sending
    const sent = q.length - left.length - failed;
    if (sent) { toast(`Synced ${sent} offline ${sent === 1 ? 'change' : 'changes'}.`); window.dispatchEvent(new CustomEvent(CHANGED)); }
    if (failed) toast(`${failed} offline ${failed === 1 ? 'change' : 'changes'} couldn’t be saved.`);
  }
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
export async function deleteTask(t: Task) {
  const copies = ((await supabase.from('tasks').select('id').eq('spawned_from', t.id)).data ?? []).map((x) => x.id as string);
  return act(supabase.from('tasks').delete().eq('id', t.id), 'Task deleted', () => ({
    then: (ok, fail) => (async () => {
      const { error } = await supabase.from('tasks').insert(t);
      if (error || !copies.length) return { error };
      return { error: (await supabase.from('tasks').update({ spawned_from: t.id }).in('id', copies)).error };
    })().then(ok, fail),
  }));
}

/** Undo of a lesson delete. A done lesson on a daily plan that no quiz passed (ticked by hand earlier) comes back not done. */
export async function restoreLesson(l: Lesson) {
  const r = await supabase.from('lessons').insert(l);
  return r.error?.code === 'P0001' ? supabase.from('lessons').insert({ ...l, done: false }) : r;
}
