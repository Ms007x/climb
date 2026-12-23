'use client';
import { useEffect, useMemo, useState } from 'react';
import { act, signOut, supabase, toast, useProfile, useRows, useToday, type Profile } from '@/lib/db';
import { askReminders, isNative, remindersAllowed, serverUrl } from '@/lib/native';
import { Card, Field, Loading, PageHead, btnCls, btnGhost, inputCls } from '@/components/ui';
import { Foods } from '@/components/Foods';
import { FoodGoals } from '@/components/FoodGoals';
import { ageFrom, startOfDay } from '@/lib/time';
import type { Attempt } from '@/lib/ai';

const GOALS: [keyof Profile, string][] = [
  ['daily_goal_min', 'Study minutes a day'], ['monthly_climb_m', 'Metres a month (summit)'],
  ['water_goal', 'Glasses of water a day'], ['saving_target', 'Savings target a month'],
];
// Upper limits that still make sense (and fit the database); a huge water goal would freeze Today.
const MAX: Partial<Record<keyof Profile, number>> = { daily_goal_min: 1440, monthly_climb_m: 50000, kcal_goal: 20000, protein_goal: 1000, water_goal: 40, saving_target: 999999999 };

// Crop to a square and shrink to 160 px, so the photo is ~10 KB and syncs with the profile row.
function shrink(file: File): Promise<string> {
  return new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = c.height = 160;
      const side = Math.min(img.width, img.height);
      c.getContext('2d')!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 160, 160);
      URL.revokeObjectURL(img.src); ok(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => fail(new Error('That file isn’t a photo this device can read.'));
    img.src = URL.createObjectURL(file);
  });
}

function ProfileCard({ profile }: { profile: Profile }) {
  const [f, setF] = useState({ full_name: '', dob: '', height_cm: '', goal_weight_kg: '', sex: '' });
  const fill = (p: Pick<Profile, 'full_name' | 'dob' | 'height_cm' | 'goal_weight_kg' | 'sex'>) => setF({ full_name: p.full_name ?? '', dob: p.dob ?? '', height_cm: p.height_cm == null ? '' : String(p.height_cm), goal_weight_kg: p.goal_weight_kg == null ? '' : String(p.goal_weight_kg), sex: p.sex ?? '' });
  useEffect(() => fill(profile), [profile.id]); // eslint-disable-line react-hooks/exhaustive-deps -- fill once: a background sync (time zone) must not wipe typing
  const num = (v: string) => (v === '' ? null : Math.round(+v * 10) / 10);
  const today = new Date().toLocaleDateString('en-CA');
  const age = f.dob && f.dob <= today ? ageFrom(f.dob) : null;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const before = { full_name: profile.full_name, dob: profile.dob, height_cm: profile.height_cm, goal_weight_kg: profile.goal_weight_kg, sex: profile.sex };
    await act(supabase.from('profiles').update({ full_name: f.full_name.trim() || null, dob: f.dob || null, height_cm: num(f.height_cm), goal_weight_kg: num(f.goal_weight_kg), sex: f.sex || null }).eq('id', profile.id),
      'Profile saved', () => { fill(before); return supabase.from('profiles').update(before).eq('id', profile.id); });
  }
  async function photo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    try {
      const before = profile.avatar;
      await act(supabase.from('profiles').update({ avatar: await shrink(file) }).eq('id', profile.id), 'Photo saved', () => supabase.from('profiles').update({ avatar: before }).eq('id', profile.id));
    } catch (err) { toast((err as Error).message); }
  }
  const removePhoto = () => { const before = profile.avatar; act(supabase.from('profiles').update({ avatar: null }).eq('id', profile.id), 'Photo removed', () => supabase.from('profiles').update({ avatar: before }).eq('id', profile.id)); };

  return (
    <form onSubmit={save}>
      <Card className="mt-4" label="Profile" say={profile.full_name ? `Hey ${profile.full_name.split(' ')[0]}. Good to see you on the rope.` : 'Tell me who’s climbing. All of this is optional.'}>
        <div className="flex items-center gap-4">
          {profile.avatar
            ? <img src={profile.avatar} alt="Your photo" className="size-16 rounded-full object-cover" />
            : <span aria-hidden="true" className="sign flex size-16 items-center justify-center rounded-full bg-sky text-2xl">{(profile.full_name || '?').trim()[0]?.toUpperCase()}</span>}
          <div className="flex flex-wrap gap-2">
            <label className={btnGhost + ' cursor-pointer'}>{profile.avatar ? 'Change photo' : 'Add photo'}<input type="file" accept="image/*" onChange={photo} className="sr-only" /></label>
            {profile.avatar && <button type="button" onClick={removePhoto} className="min-h-11 px-1 text-sm text-ink3 underline">Remove</button>}
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="col-span-2"><Field label="Name"><input value={f.full_name} maxLength={80} autoComplete="name" placeholder="Optional" onChange={(e) => setF({ ...f, full_name: e.target.value })} className={inputCls} /></Field></div>
          <Field label={age != null ? `Date of birth (age ${age})` : 'Date of birth'}><input type="date" value={f.dob} min="1900-01-01" max={today} onChange={(e) => setF({ ...f, dob: e.target.value })} className={inputCls} /></Field>
          <Field label="Height (cm)"><input type="number" min={50} max={272} step="any" inputMode="decimal" value={f.height_cm} placeholder="Optional" onChange={(e) => setF({ ...f, height_cm: e.target.value })} className={inputCls} /></Field>
          <Field label="Goal weight (kg)"><input type="number" min={20} max={400} step="any" inputMode="decimal" value={f.goal_weight_kg} placeholder="Optional" onChange={(e) => setF({ ...f, goal_weight_kg: e.target.value })} className={inputCls} /></Field>
          <Field label="Sex (for calorie goals)"><select value={f.sex} onChange={(e) => setF({ ...f, sex: e.target.value })} className={inputCls}><option value="">Not set</option><option value="male">Male</option><option value="female">Female</option></select></Field>
        </div>
        <button className={btnCls + ' mt-4 w-full'}>Save profile</button>
      </Card>
    </form>
  );
}

// Watch sync: an iPhone Shortcut posts Apple Health data (from the Fastrack app) with this key.
// The key is shown once; only its SHA-256 is saved, so it can't be read back from the database.
function WatchSync({ profile }: { profile: Profile }) {
  const [key, setKey] = useState<string | null>(null);
  const url = serverUrl() + '/api/health';
  async function make() {
    const k = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(k))), (b) => b.toString(16).padStart(2, '0')).join('');
    if (await act(supabase.from('profiles').update({ health_key_hash: hash }).eq('id', profile.id), 'New sync key made. Copy it into your Shortcut.')) setKey(k);
  }
  const off = () => act(supabase.from('profiles').update({ health_key_hash: null }).eq('id', profile.id), 'Watch sync turned off').then(() => setKey(null));
  const copy = (t: string, what: string) => navigator.clipboard.writeText(t).then(() => toast(what + ' copied'), () => toast('Couldn’t copy. Select it and copy by hand.'));
  return (
    <Card className="mt-3" label="Watch sync">
      <b className="text-[17px]">Watch sync</b>
      <p className="mt-1 text-[15px] text-ink2">Brings steps, sleep, resting heart rate and weight from Apple Health (your Fastrack app syncs there) into Climb, through an iPhone Shortcut.</p>
      {key ? (
        <div className="mt-3 rounded-2xl bg-sky p-3">
          <p className="text-sm font-bold">Your sync key (shown once)</p>
          <code className="mt-1 block break-all text-[13px]">{key}</code>
          <div className="mt-2 flex flex-wrap gap-2">
            <button onClick={() => copy(key, 'Key')} className={btnGhost}>Copy key</button>
            <button onClick={() => copy(url, 'Address')} className={btnGhost}>Copy address</button>
          </div>
          <p className="mt-2 text-[13px] text-ink2">In the Shortcut, send a POST to {url} with the header Authorization: Bearer and this key.</p>
        </div>
      ) : (
        <p className="mt-2 text-sm text-ink2">{profile.health_key_hash ? 'Sync is on. Making a new key stops the old one working.' : 'Make a key, then set up the Shortcut.'}</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button onClick={make} className={btnCls}>{profile.health_key_hash ? 'Make a new key' : 'Make a sync key'}</button>
        {profile.health_key_hash && <button onClick={off} className={btnGhost}>Turn off</button>}
      </div>
    </Card>
  );
}

const FEATURE: Record<string, string> = { brief: 'Daily brief', review: 'Weekly review', meal: 'Meal guesses', food: 'Food lookups', photo: 'Meal photos', syllabus: 'Syllabus splits', quiz: 'Study quizzes', grade: 'Quiz grading' };

// Tokens the AI used today, from the AI log (every answer records what it cost). Coach answers have no feature tag.
function AiToday() {
  const day = useToday();
  const runs = useRows<{ id: string; at: string; attempts: Attempt[] }>('coach_runs', { since: useMemo(() => startOfDay().toISOString(), [day]), sinceCol: 'at' });
  if (!runs) return null;
  const by: Record<string, { tokens: number; n: number }> = {};
  for (const r of runs) for (const [i, a] of r.attempts.filter((a) => a.ok).entries()) {
    const f = FEATURE[a.feature ?? ''] ?? 'Coach';
    by[f] = { tokens: (by[f]?.tokens ?? 0) + (a.tokens ?? 0), n: (by[f]?.n ?? 0) + (i ? 0 : 1) }; // the coach's lookups are steps of one answer
  }
  const total = Object.values(by).reduce((t, x) => t + x.tokens, 0), answers = Object.values(by).reduce((t, x) => t + x.n, 0);
  return (
    <Card className="mt-3" label="AI today">
      <div className="flex items-baseline justify-between"><b className="text-[17px]">AI today</b><span className="sign text-[26px]">{total.toLocaleString('en-IN')} tokens</span></div>
      {answers ? (
        <ul className="mt-2 space-y-1 text-[15px] text-ink2">
          {Object.entries(by).sort((a, z) => z[1].tokens - a[1].tokens).map(([f, x]) => (
            <li key={f} className="flex justify-between"><span>{f} ({x.n} {x.n === 1 ? 'answer' : 'answers'})</span><span>{x.tokens.toLocaleString('en-IN')}</span></li>
          ))}
        </ul>
      ) : <p className="mt-1 text-[15px] text-ink2">No AI answers yet today. Saved answers (repeat meals, today’s brief) cost nothing.</p>}
    </Card>
  );
}

function b64ToBytes(b64: string) {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

export default function Settings() {
  const profile = useProfile();
  const [form, setForm] = useState<Record<string, string>>({});
  const [push, setPush] = useState<'unsupported' | 'install' | 'off' | 'on' | 'blocked'>('off');

  useEffect(() => {
    if (profile) setForm(Object.fromEntries([...GOALS.map(([k]) => [k, String(profile[k])]), ['currency', profile.currency], ['monthly_income', profile.monthly_income == null ? '' : String(profile.monthly_income)], ['study_from', profile.study_from?.slice(0, 5) ?? ''], ['bedtime', profile.bedtime?.slice(0, 5) ?? ''], ['work_from', profile.work_from?.slice(0, 5) ?? ''], ['work_to', profile.work_to?.slice(0, 5) ?? '']]));
  }, [profile?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- fill once: a background sync must not wipe typing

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
    if (!form.work_from !== !form.work_to) return toast('Fill in both office times, or clear both.');
    // Goals are whole numbers of at least 1 (they divide charts); the money target may be 0 or have cents.
    const row = Object.fromEntries(GOALS.map(([k]) => [k, k === 'saving_target' ? Math.max(0, +form[k] || 0) : Math.max(1, Math.round(+form[k] || 1))]).map(([k, v]) => [k, Math.min(v as number, MAX[k as keyof Profile] ?? Infinity)]));
    await act(supabase.from('profiles').update({ ...row, currency: form.currency, study_from: form.study_from || null, bedtime: form.bedtime || null, work_from: (form.work_to && form.work_from) || null, work_to: (form.work_from && form.work_to) || null, monthly_income: form.monthly_income === '' ? null : Math.min(Math.max(0, +form.monthly_income || 0), 999999999) }).eq('id', profile!.id), 'Goals saved');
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
      <ProfileCard profile={profile} />
      <FoodGoals profile={profile} />
      <Foods />

      <Card className="mt-3" label="Notifications" lamp={push === 'off'} say={push === 'on' ? 'Notifications are on. I’ll nudge you when things are due.' : 'Turn on notifications and I can nudge you when things are due.'}>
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
              <input type="number" min={0} max={999999999} step="any" inputMode="decimal" value={form.monthly_income ?? ''} placeholder="Optional" onChange={(e) => setForm({ ...form, monthly_income: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Currency">
              <select value={form.currency ?? '₹'} onChange={(e) => setForm({ ...form, currency: e.target.value })} className={inputCls}>
                {['₹', '$', '€', '£', '¥'].map((c) => <option key={c}>{c}</option>)}
              </select>
            </Field>
            <div className="col-span-2"><Field label="Study lock from (apps lock until today’s quizzes pass; empty = off)">
              <input type="time" value={form.study_from ?? ''} onChange={(e) => setForm({ ...form, study_from: e.target.value })} className={inputCls} />
            </Field></div>
            <div className="col-span-2"><Field label="Bedtime (apps lock for 7 hours of sleep; empty = off)">
              <input type="time" value={form.bedtime ?? ''} onChange={(e) => setForm({ ...form, bedtime: e.target.value })} className={inputCls} />
            </Field></div>
            <Field label="Office from (Mon–Fri)">
              <input type="time" value={form.work_from ?? ''} onChange={(e) => setForm({ ...form, work_from: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Office until (no study asked in between)">
              <input type="time" value={form.work_to ?? ''} onChange={(e) => setForm({ ...form, work_to: e.target.value })} className={inputCls} />
            </Field>
          </div>
          <button className={btnCls + ' mt-4 w-full'}>Save goals</button>
        </Card>
      </form>

      <WatchSync profile={profile} />
      <AiToday />

      {!isNative() && <Card className="mt-3" label="Install">
        <b className="text-[17px]">Install the app</b>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[15px] text-ink2">
          <li>iPhone: open in Safari, tap Share, then Add to Home Screen.</li>
          <li>Mac: open in Safari, choose File, then Add to Dock. In Chrome, use the install icon in the address bar.</li>
        </ul>
      </Card>}

      <button onClick={signOut} className={btnGhost + ' mt-4 w-full !min-h-12'}>Sign out</button>
    </div>
  );
}
