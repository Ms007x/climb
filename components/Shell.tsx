'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, ViewTransition, type ReactNode } from 'react';
import { clearCache, flushQueue, me, onToast, signedIn, supabase, useProfile, useRows, type Block, type Task, type Toast } from '@/lib/db';
import { isNative, onReminderTap, syncReminders } from '@/lib/native';
import { Peak } from './Climber';
import { Loading } from './ui';
import { QuickAddHost, openQuickAdd } from './QuickAdd';
import { EditHost } from './Edit';
import { Headlamp } from './Headlamp';

const TABS: [string, string, string[]][] = [
  ['Today', '/', ['/settings']],
  ['Plan', '/plan', ['/tasks']],
  ['Learn', '/learn', ['/focus', '/library', '/course']],
  ['Money', '/money', ['/savings', '/coach']],
  ['Fuel', '/fuel', []],
];
const SIDE: [string, string][] = [
  ['Today', '/'], ['Plan', '/plan'], ['Tasks', '/tasks'], ['Learn', '/learn'], ['Focus', '/focus'], ['Library', '/library'],
  ['Money', '/money'], ['Savings', '/savings'], ['Coach', '/coach'], ['Fuel', '/fuel'], ['Settings', '/settings'],
];

// Bottom bar icons: 24-unit grid, drawn with the text colour so the active tab lights up with it.
const ICONS: Record<string, string> = {
  Today: 'M3 20 9.5 9l4 6 2.5-3.5L21 20ZM17 7.5a2 2 0 1 0 0-.01',
  Plan: 'M4 6.5h16v13H4ZM4 10.5h16M8.5 4v4M15.5 4v4',
  Learn: 'M12 7c-2-1.6-4.6-2.2-8-2v13c3.4-.2 6 .4 8 2 2-1.6 4.6-2.2 8-2V5c-3.4-.2-6 .4-8 2Zm0 0v13',
  Money: 'M6.5 4.5h11M6.5 9h11M9.5 4.5a4.5 4.5 0 0 1 0 9h-3l8.5 6.5',
  Fuel: 'M3.5 11.5h17a8.5 8.5 0 0 1-17 0ZM9.5 8c-.8-1.2.8-2-.1-3.5M14.5 8c-.8-1.2.8-2-.1-3.5',
};
function TabIcon({ name }: { name: string }) {
  return <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={ICONS[name]} /></svg>;
}

function activeTab(path: string) {
  return TABS.find(([, href, more]) => (href === '/' ? path === '/' : path.startsWith(href)) || more.some((m) => path.startsWith(m)))?.[0];
}

type ViewTransitionLike = { skipTransition: () => void; finished: Promise<void> };
// Browsers use old and new names for one place (Asia/Calcutta, Asia/Kolkata).
function sameZone(a: string, b: string) {
  const name = (z: string) => { try { return new Intl.DateTimeFormat('en', { timeZone: z }).resolvedOptions().timeZone; } catch { return z; } };
  return a === b || name(a) === name(b);
}

export function Shell({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [msg, setMsg] = useState<Toast | null>(null);
  const [online, setOnline] = useState(true);
  const path = usePathname();
  const router = useRouter();

  useEffect(() => {
    // The sign-in token lasts an hour and can't be renewed offline. That isn't signing out: open with the saved data.
    if (me() && !navigator.onLine) setReady(true);
    const slow = setTimeout(() => { if (me()) setReady(true); }, 1500); // nor is a connection that doesn't answer
    const out = () => { clearTimeout(slow); clearCache(); router.replace('/login'); };
    supabase.auth.getSession().then(({ data, error }) => {
      if (data.session) { signedIn(data.session.user.id); setReady(true); flushQueue(); }
      else if (me() && (!navigator.onLine || error?.name === 'AuthRetryableFetchError')) setReady(true);
      else out();
    });
    const { data } = supabase.auth.onAuthStateChange((e, s) => {
      if (e === 'SIGNED_OUT') out();
      else if (s && e === 'TOKEN_REFRESHED') setTimeout(() => { signedIn(s.user.id); flushQueue(); }, 0); // not inside the callback: Supabase would wait for itself
    });
    if (isNative()) document.documentElement.classList.add('native');
    else if ('serviceWorker' in navigator) navigator.serviceWorker.register(process.env.NODE_ENV === 'production' ? '/sw.js' : '/sw.js?dev', { scope: '/', updateViaCache: 'none' }).catch(() => {});
    const net = () => setOnline(navigator.onLine);
    net(); window.addEventListener('online', net); window.addEventListener('offline', net);
    return () => { clearTimeout(slow); data.subscription.unsubscribe(); window.removeEventListener('online', net); window.removeEventListener('offline', net); };
  }, [router]);

  // A double tap on a row's tick or bin: the row goes, the next one slides under the finger, and the second tap would hit that.
  // So a tap on something else in the same spot within half a second is dropped. Tapping the same button twice still works.
  useEffect(() => {
    let last = { t: 0, x: 0, y: 0, page: 0, tall: 0, is: null as unknown };
    const tall = () => document.documentElement.scrollHeight;
    const moved = (x: number, y: number) => Math.hypot(x - last.x, y - last.y) >= 24;
    // Scrolling means the next tap is meant, unless the page got shorter and scrolled itself.
    const wheel = () => { last.t = 0; }, drag = (e: TouchEvent) => { if (moved(e.touches[0].clientX, e.touches[0].clientY)) last.t = 0; };
    const find = (at: Element) => {
      const hit = at.closest('button, a, input, select, textarea, label, [role="button"]'), el = hit instanceof HTMLLabelElement ? hit.control : hit; // a label's tap is repeated on its box
      return !el || el.closest('li') ? el : el.getAttribute('aria-label') || el.textContent || el; // outside a list, a redrawn button (Plan's Back) is still the same button
    };
    const repeat = (e: MouseEvent, is: unknown) => e.timeStamp - last.t < 500 && is !== last.is && !moved(e.clientX, e.clientY) && (Math.abs(e.pageY - last.page) < 24 || tall() < last.tall);
    const press = (e: MouseEvent) => { if (e.isTrusted && repeat(e, find(e.target as Element))) e.preventDefault(); }; // nor may it take the focus from the box that just opened
    const h = (e: MouseEvent) => {
      if (!e.detail || !e.isTrusted) return; // keyboard, or a script
      // While a new page slides in, the browser gives every tap to the page itself: end the slide and pass the tap on.
      const slide = e.target === document.documentElement && (document as { activeViewTransition?: ViewTransitionLike | null }).activeViewTransition;
      if (slide) {
        slide.skipTransition();
        slide.finished.then(() => { const at = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('a, button'); if (at && !repeat(e, find(at))) at.click(); }, () => {});
        return;
      }
      const is = find(e.target as Element), stray = repeat(e, is);
      if (!is) return; // a tap on nothing can't move anything
      last = { t: e.timeStamp, x: e.clientX, y: e.clientY, page: e.pageY, tall: tall(), is: stray ? last.is : is }; // a third tap is as stray as the second
      if (stray) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener('click', h, true); window.addEventListener('mousedown', press, true); window.addEventListener('wheel', wheel, { passive: true }); window.addEventListener('touchmove', drag, { passive: true });
    return () => { window.removeEventListener('click', h, true); window.removeEventListener('mousedown', press, true); window.removeEventListener('wheel', wheel); window.removeEventListener('touchmove', drag); };
  }, []);

  useEffect(() => onToast((m) => { setMsg(m); setTimeout(() => setMsg((x) => (x === m ? null : x)), m.undo ? 5000 : 2800); }), []);

  const tab = activeTab(path);

  return (
    <div className="md:flex">
      <aside className="sticky top-0 hidden h-dvh w-56 flex-none flex-col border-r border-rule px-4 py-6 md:flex">
        <Link href="/" className="sign px-3 text-4xl">Climb</Link>
        <button onClick={() => openQuickAdd()} className="press mt-5 flex min-h-11 items-center justify-center gap-2 rounded-full bg-summit font-bold text-snow">
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5v13M1.5 8h13" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>Add
        </button>
        <nav aria-label="Main" className="mt-5 flex flex-col gap-0.5">
          {SIDE.map(([label, href]) => {
            const on = href === '/' ? path === '/' : path.startsWith(href);
            return (
              <Link key={href} href={href} aria-current={on ? 'page' : undefined}
                className={`flex min-h-10 items-center gap-2.5 rounded-xl px-3 text-[15px] ${on ? 'bg-card font-bold' : 'text-ink2 hover:bg-card/60'}`}>
                <Peak className={on ? '' : 'opacity-0'} />{label}
              </Link>
            );
          })}
        </nav>
      </aside>

      <main className={`mx-auto w-full min-w-0 max-w-5xl px-5 pt-[max(20px,env(safe-area-inset-top))] md:px-10 md:pt-10 md:pb-16 ${path === '/coach' ? 'pb-[calc(55px+max(10px,env(safe-area-inset-bottom)))]' : 'pb-[calc(176px+env(safe-area-inset-bottom))]'}`}>
        {ready ? <ViewTransition default="page">{children}</ViewTransition> : <Loading />}
      </main>

      {path !== '/coach' && <button onClick={() => openQuickAdd()} aria-label="Add something"
        className="press fixed right-5 bottom-[calc(96px+env(safe-area-inset-bottom))] z-30 flex size-14 items-center justify-center rounded-full bg-summit text-snow shadow-[0_6px_20px_rgba(255,122,82,.3)] md:hidden">
        <svg width="20" height="20" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5v13M1.5 8h13" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
      </button>}

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-rule bg-nav/95 px-2 pt-1.5 pb-[max(10px,env(safe-area-inset-bottom))] backdrop-blur md:hidden">
        {TABS.map(([label, href]) => (
          <Link key={href} href={href} aria-current={tab === label ? 'page' : undefined}
            className={`flex min-h-12 flex-col items-center justify-center gap-0.5 text-[12px] ${tab === label ? 'font-bold text-lamp' : 'text-ink3'}`}>
            <TabIcon name={label} />{label}
          </Link>
        ))}
      </nav>

      {ready && <Headlamp />}
      {ready && <TimeZone />}
      <QuickAddHost />
      <EditHost />
      {ready && isNative() && <NativeReminders />}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-[max(16px,env(safe-area-inset-top))] z-[60] flex justify-center px-5">
        {msg ? (
          <div key={msg.msg} className="drop pointer-events-auto flex items-center gap-3 rounded-full bg-granite py-1 pr-1 pl-4 text-[15px] text-snow shadow-lg">
            <span className="py-1.5">{msg.msg}</span>
            {msg.undo ? <button onClick={() => { setMsg(null); msg.undo!(); }} disabled={!msg} className="press min-h-9 rounded-full bg-snow/15 px-3.5 font-bold">Undo</button> : <span className="w-3" />}
          </div>
        ) : null}
      </div>
      {!online && (
        <div role="status" className="drop pointer-events-none fixed right-5 top-[max(16px,env(safe-area-inset-top))] z-30 rounded-full bg-card px-4 py-2.5 text-sm text-ink2 shadow">
          Offline. Showing what you saw last.
        </div>
      )}
    </div>
  );
}

/** In the native app, keeps the device's scheduled reminders in step with tasks and blocks (also edits from other devices). */
function NativeReminders() {
  const router = useRouter();
  const tasks = useRows<Task>('tasks');
  const blocks = useRows<Block>('blocks', { since: new Date(Date.now() - 864e5).toISOString().slice(0, 13) + ':00:00Z', sinceCol: 'starts_at' });
  useEffect(() => onReminderTap((url) => router.push(url)), [router]);
  useEffect(() => { if (tasks && blocks) syncReminders(tasks, blocks).catch(() => {}); }, [tasks, blocks]);
  return null;
}

// The server repeats "weekdays" tasks by the user's own calendar, so it needs their time zone.
function TimeZone() {
  const profile = useProfile();
  useEffect(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (profile && tz && !sameZone(profile.time_zone, tz)) supabase.from('profiles').update({ time_zone: tz }).eq('id', profile.id).then(() => {});
  }, [profile]);
  return null;
}
