'use client';
import { useEffect, useState } from 'react';
import { act, supabase, toast, useProfile, type Profile } from '@/lib/db';
import { askReminders, isNative, remindersAllowed } from '@/lib/native';
import { Card, Field, Loading, PageHead, btnCls, btnGhost, inputCls } from '@/components/ui';

const GOALS: [keyof Profile, string][] = [
  ['daily_goal_min', 'Study minutes a day'], ['monthly_climb_m', 'Metres a month (summit)'], ['kcal_goal', 'Calories a day'],
  ['protein_goal', 'Protein a day (g)'], ['water_goal', 'Glasses of water a day'], ['saving_target', 'Savings target a month'],
];
// Upper limits that still make sense (and fit the database); a huge water goal would freeze Today.
const MAX: Partial<Record<keyof Profile, number>> = { daily_goal_min: 1440, monthly_climb_m: 50000, kcal_goal: 20000, protein_goal: 1000, water_goal: 40, saving_target: 1e9 };

function b64ToBytes(b64: string) {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

export default function Settings() {
  const profile = useProfile();
  const [form, setForm] = useState<Record<string, string>>({});
  const [push, setPush] = useState<'unsupported' | 'install' | 'off' | 'on' | 'blocked'>('off');

  useEffect(() => {
    if (profile) setForm(Object.fromEntries([...GOALS.map(([k]) => [k, String(profile[k])]), ['currency', profile.currency], ['monthly_income', profile.monthly_income == null ? '' : String(profile.monthly_income)]]));
  }, [profile]);

  useEffect(() => {
    if (isNative()) { remindersAllowed().then((ok) => setPush(ok ? 'on' : 'off')); return; }
    const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone;
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return setPush(ios && !standalone ? 'install' : 'unsupported');
    if (Notification.permission === 'denied') return setPush('blocked');
    navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription()).then((s) => setPush(s ? 'on' : 'off'));
  }, []);

  if (!profile) return <Loading />;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    // Goals are whole numbers of at least 1 (they divide charts); the money target may be 0 or have cents.
    const row = Object.fromEntries(GOALS.map(([k]) => [k, k === 'saving_target' ? Math.max(0, +form[k] || 0) : Math.max(1, Math.round(+form[k] || 1))]).map(([k, v]) => [k, Math.min(v as number, MAX[k as keyof Profile] ?? Infinity)]));
    await act(supabase.from('profiles').update({ ...row, currency: form.currency, monthly_income: form.monthly_income === '' ? null : Math.min(Math.max(0, +form.monthly_income || 0), 1e9) }).eq('id', profile!.id), 'Goals saved');
  }

  async function enable() {
    if (isNative()) {
      const ok = await askReminders();
      setPush(ok ? 'on' : 'blocked');
      if (ok) { toast('Reminders on'); window.dispatchEvent(new Event('climb:changed')); }
      return;
    }
    try {
      if ((await Notification.requestPermission()) !== 'granted') return setPush('blocked');
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!) });
      const j = sub.toJSON();
      if (await act(supabase.from('push_subscriptions').upsert({ endpoint: j.endpoint, p256dh: j.keys!.p256dh, auth: j.keys!.auth }), 'Notifications on')) setPush('on');
    } catch (err) { toast('Could not turn on notifications: ' + (err as Error).message); }
  }
  async function disable() {
    const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
    if (sub) { await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint); await sub.unsubscribe(); }
    setPush('off'); toast('Notifications off on this device');
  }
  async function test() {
    const { data } = await supabase.auth.getSession();
    const r = await fetch('/api/push/test', { method: 'POST', headers: { Authorization: 'Bearer ' + data.session?.access_token } });
    toast(r.ok ? 'Sent. It should arrive in a few seconds.' : 'Test failed: ' + (await r.text()));
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHead back="/" title="Settings" />

      <Card className="mt-4" label="Notifications" lamp={push === 'off'} say={push === 'on' ? 'Notifications are on. I’ll nudge you when things are due.' : 'Turn on notifications and I can nudge you when things are due.'}>
        <b className="text-[17px]">Notifications</b>
        <p className="mt-1 text-[15px] text-ink2">
          {{ unsupported: 'This browser can’t receive push notifications.', install: 'On iPhone, add Climb to your Home Screen first: tap Share, then “Add to Home Screen”. Open it from there and come back here.',
            off: 'Get a nudge when a task’s reminder is due and when a block starts.', on: isNative() ? 'On. This device reminds you when a task’s reminder is due and when a block starts, even offline.' : 'On for this device. Turn it on on each device you use.', blocked: 'Blocked. Allow notifications for Climb in your device’s Settings, then come back.' }[push]}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {push === 'off' && <button onClick={enable} className={btnCls}>Turn on</button>}
          {push === 'on' && !isNative() && <><button onClick={test} className={btnCls}>Send a test</button><button onClick={disable} className={btnGhost}>Turn off here</button></>}
        </div>
      </Card>

      <form onSubmit={save}>
        <Card className="mt-3" label="Goals" lamp={push !== 'off'} say="Goals set the summit. Make them honest, not heroic.">
          <b className="text-[17px]">Goals</b>
          <div className="mt-3 grid grid-cols-2 gap-3">
            {GOALS.map(([k, label]) => (
              <Field key={k} label={label}><input type="number" required min={k === 'saving_target' ? 0 : 1} max={MAX[k]} step="any" inputMode="decimal" value={form[k] ?? ''} onChange={(e) => setForm({ ...form, [k]: e.target.value })} className={inputCls} /></Field>
            ))}
            <Field label="Monthly income, after tax (for the coach)">
              <input type="number" min={0} step="any" inputMode="decimal" value={form.monthly_income ?? ''} placeholder="Optional" onChange={(e) => setForm({ ...form, monthly_income: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Currency">
              <select value={form.currency ?? '$'} onChange={(e) => setForm({ ...form, currency: e.target.value })} className={inputCls}>
                {['$', '€', '£', '₹', '¥'].map((c) => <option key={c}>{c}</option>)}
              </select>
            </Field>
          </div>
          <button className={btnCls + ' mt-4 w-full'}>Save goals</button>
        </Card>
      </form>

      {!isNative() && <Card className="mt-3" label="Install">
        <b className="text-[17px]">Install the app</b>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[15px] text-ink2">
          <li>iPhone: open in Safari, tap Share, then Add to Home Screen.</li>
          <li>Mac: open in Safari, choose File, then Add to Dock. In Chrome, use the install icon in the address bar.</li>
        </ul>
      </Card>}

      <button onClick={() => supabase.auth.signOut()} className={btnGhost + ' mt-4 w-full !min-h-12'}>Sign out</button>
    </div>
  );
}
