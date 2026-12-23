'use client';
import { useEffect, useState } from 'react';
import { supabase } from './db';
import { localDays } from './ai-facts';
import { api } from './native';

type Kind = 'brief' | 'review' | 'meal' | 'food';

/** Tell the corner climber the AI is working (he thinks until every request is back, failed or not). */
function aiBusy<T>(p: Promise<T>): Promise<T> {
  const tell = (d: number) => window.dispatchEvent(new CustomEvent('climb:ai', { detail: d }));
  tell(1);
  return p.finally(() => tell(-1));
}

// One request per question at a time: a page that mounts twice (or two cards) shares the answer.
const pending = new Map<string, Promise<unknown>>();

/** Ask the server's small AI features. Throws with a readable message when it can't answer. */
export function askAi<T>(kind: Kind, text?: string): Promise<T> {
  const id = kind + '|' + (text ?? '');
  if (!pending.has(id)) pending.set(id, aiBusy(request(kind, text)).finally(() => pending.delete(id)));
  return pending.get(id) as Promise<T>;
}

async function request(kind: Kind, text?: string) {
  const { data } = await supabase.auth.getSession();
  const res = await api('/api/ai', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + data.session?.access_token },
    body: JSON.stringify({ kind, text, tzOffset: new Date().getTimezoneOffset() }),
  });
  if (!res.ok) throw new Error((await res.text()) || 'The AI couldn’t answer.');
  return res.json();
}

/**
 * Today's brief or last week's review. Kept on this device for its day or week, so opening the page again
 * costs nothing; the server keeps it too, so another device doesn't pay again either.
 */
export function useAiNote(kind: 'brief' | 'review') {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    const d = localDays(new Date().getTimezoneOffset());
    const key = `climb:ai:${kind}:${kind === 'brief' ? d.today : d.lastMonday}`;
    const kept = localStorage.getItem(key);
    if (kept) setText(kept);
    if (kept && kind === 'review') return; // the brief changes through the day; the server answers from its cache when nothing changed
    let live = true;
    askAi<{ text: string | null }>(kind).then((r) => {
      if (!live || !r.text) return;
      setText(r.text);
      try { localStorage.setItem(key, r.text); } catch { /* storage full: just ask the server next time */ }
    }).catch(() => { /* no brief today is fine; the page works without it */ });
    return () => { live = false; };
  }, [kind]);
  return text;
}

/** Slot meals go through the server's photo check (/api/meal); throws with the server's message on failure. */
export async function mealApi<T>(body: Record<string, unknown>): Promise<T> {
  return body.action === 'check' ? aiBusy(meal<T>(body)) : meal<T>(body); // only the photo check asks the AI
}
async function meal<T>(body: Record<string, unknown>): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const res = await api('/api/meal', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + data.session?.access_token }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error((await res.text()) || 'Couldn’t save that meal.');
  return res.json();
}

/** Study quizzes go through the server (/api/study); throws with the server's message on failure. */
export async function studyApi<T>(body: Record<string, unknown>): Promise<T> {
  return body.action === 'status' ? study<T>(body) : aiBusy(study<T>(body)); // status is a plain read
}
async function study<T>(body: Record<string, unknown>): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const res = await api('/api/study', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + data.session?.access_token }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error((await res.text()) || 'Something went wrong. Try again.');
  return res.json();
}
