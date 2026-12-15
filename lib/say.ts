// What the climber says about a thing when the headlamp lands on it. Short, plain, one job each.
import type { Task } from './db';
import { dueLabel, hhmm, startOfDay } from './time';

// "Yesterday 12:00" reads as "yesterday 12:00" mid-sentence; dates and weekdays keep their capitals.
const when = (iso: string) => dueLabel(iso).replace(', overdue', '').replace(/^(Today|Tomorrow|Yesterday)/, (m) => m.toLowerCase());

export function taskSay(t: Task, now = new Date()): string {
  if (t.done_at) return `${t.title} is done. That one's behind you.`;
  if (!t.due_at) return `${t.title} has no date. Give it one, or let it go.`;
  if (new Date(t.due_at) < startOfDay(now)) return `${t.title} slipped, it was due ${when(t.due_at)}. Clear it first.`;
  if (new Date(t.due_at) < now) return `${t.title} was due at ${hhmm(t.due_at)}. Still worth doing today.`;
  return `${t.title}, ${when(t.due_at)}. Tick it when it's done.`;
}

export function blockSay(title: string, starts: string, ends: string, now = new Date()): string {
  const s = new Date(starts), e = new Date(ends);
  if (e < now) return `${title} is over.`;
  if (s <= now) return `${title} is on until ${hhmm(ends)}. Stay with it.`;
  const min = Math.round((s.getTime() - now.getTime()) / 6e4);
  return min < 60 ? `${title} in ${min} minutes. Get your gear ready.` : `${title} at ${hhmm(starts)}.`;
}
