'use client';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { Block, Task } from './db';

export const isNative = () => Capacitor.isNativePlatform();

export function tap() {
  if (isNative()) Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
}

// Notification ids must be 32-bit ints; derive a stable one from the row's uuid.
const nid = (s: string) => { let h = 0; for (const c of s) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0; return Math.abs(h) || 1; };

const span = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) + ' min' : ''}` : `${m} min`);

/** What the device should remind about: task reminders and block starts still ahead. iOS keeps at most 64 pending. */
export function plan(tasks: Task[], blocks: Block[], now = Date.now()) {
  const out: { id: number; title: string; body: string; at: Date; url: string }[] = [];
  for (const t of tasks) {
    if (t.done_at || !t.remind_at || new Date(t.remind_at).getTime() <= now) continue;
    const left = t.due_at ? Math.round((new Date(t.due_at).getTime() - new Date(t.remind_at).getTime()) / 6e4) : 0;
    out.push({ id: nid('t' + t.id), title: t.title, body: left > 0 ? `Due in ${span(left)}. One step at a time.` : 'Time to get this done.', at: new Date(t.remind_at), url: '/tasks' });
  }
  for (const b of blocks) {
    if (!b.notify || new Date(b.starts_at).getTime() <= now) continue;
    const len = Math.round((new Date(b.ends_at).getTime() - new Date(b.starts_at).getTime()) / 6e4);
    out.push({ id: nid('b' + b.id), title: `${b.title} starts now`, body: `${span(len)} block. Rope up.`, at: new Date(b.starts_at), url: '/plan' });
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, 60);
}

/** Replace every pending reminder with the current plan. Cheap enough to run after each change. */
export async function syncReminders(tasks: Task[], blocks: Block[]) {
  if (!isNative()) return;
  if ((await LocalNotifications.checkPermissions()).display !== 'granted') return;
  const { notifications } = await LocalNotifications.getPending();
  if (notifications.length) await LocalNotifications.cancel({ notifications: notifications.map((n) => ({ id: n.id })) });
  const next = plan(tasks, blocks);
  if (next.length) await LocalNotifications.schedule({
    notifications: next.map((n) => ({ id: n.id, title: n.title, body: n.body, schedule: { at: n.at, allowWhileIdle: true }, extra: { url: n.url } })),
  });
}

export async function askReminders() {
  return (await LocalNotifications.requestPermissions()).display === 'granted';
}
export async function remindersAllowed() {
  return (await LocalNotifications.checkPermissions()).display === 'granted';
}

export function onReminderTap(go: (url: string) => void) {
  const h = LocalNotifications.addListener('localNotificationActionPerformed', (e) => go(e.notification.extra?.url ?? '/'));
  return () => { h.then((x) => x.remove()); };
}
