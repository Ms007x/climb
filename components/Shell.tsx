'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, ViewTransition, type ReactNode } from 'react';
import { clearCache, flushQueue, onToast, supabase, useProfile, useRows, type Block, type Task, type Toast } from '@/lib/db';
import { isNative, onReminderTap, syncReminders } from '@/lib/native';
import { Peak } from './Climber';
import { Loading } from './ui';
import { QuickAddHost, openQuickAdd } from './QuickAdd';
import { EditHost } from './Edit';
import { Headlamp } from './Headlamp';

const TABS: [string, string, string[]][] = [
  ['Today', '/', ['/insights', '/settings']],
  ['Plan', '/plan', ['/tasks']],
  ['Learn', '/learn', ['/focus', '/library', '/course']],
  ['Money', '/money', ['/savings', '/coach']],
  ['Fuel', '/fuel', []],
];
const SIDE: [string, string][] = [
  ['Today', '/'], ['Plan', '/plan'], ['Tasks', '/tasks'], ['Learn', '/learn'], ['Focus', '/focus'], ['Library', '/library'],
  ['Money', '/money'], ['Savings', '/savings'], ['Coach', '/coach'], ['Fuel', '/fuel'], ['Trail log', '/insights'], ['Settings', '/settings'],
];

function activeTab(path: string) {
  return TABS.find(([, href, more]) => (href === '/' ? path === '/' : path.startsWith(href)) || more.some((m) => path.startsWith(m)))?.[0];
}

export function Shell({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [msg, setMsg] = useState<Toast | null>(null);
  const [online, setOnline] = useState(true);
  const path = usePathname();
  const router = useRouter();

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { if (data.session) { setReady(true); flushQueue(); } else router.replace('/login'); });
    const { data } = supabase.auth.onAuthStateChange((e, s) => { if (!s) { clearCache(); router.replace('/login'); } });
    if (isNative()) document.documentElement.classList.add('native');
    else if ('serviceWorker' in navigator) navigator.serviceWorker.register(process.env.NODE_ENV === 'production' ? '/sw.js' : '/sw.js?dev', { scope: '/', updateViaCache: 'none' }).catch(() => {});
    const net = () => setOnline(navigator.onLine);
    net(); window.addEventListener('online', net); window.addEventListener('offline', net);
    return () => { data.subscription.unsubscribe(); window.removeEventListener('online', net); window.removeEventListener('offline', net); };
  }, [router]);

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

      <main className="mx-auto w-full min-w-0 max-w-5xl px-5 pt-[max(20px,env(safe-area-inset-top))] pb-[calc(176px+env(safe-area-inset-bottom))] md:px-10 md:pt-10 md:pb-16">
        {ready ? <ViewTransition default="page">{children}</ViewTransition> : <Loading />}
      </main>

      {path !== '/coach' && <button onClick={() => openQuickAdd()} aria-label="Add something"
        className="press fixed right-5 bottom-[calc(96px+env(safe-area-inset-bottom))] z-30 flex size-14 items-center justify-center rounded-full bg-summit text-snow shadow-[0_6px_20px_rgba(255,122,82,.3)] md:hidden">
        <svg width="20" height="20" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5v13M1.5 8h13" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
      </button>}

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-rule bg-nav/95 px-2 pt-1.5 pb-[max(10px,env(safe-area-inset-bottom))] backdrop-blur md:hidden">
        {TABS.map(([label, href]) => (
          <Link key={href} href={href} aria-current={tab === label ? 'page' : undefined}
            className={`flex min-h-12 flex-col items-center justify-center gap-1 text-[13px] ${tab === label ? 'font-bold text-lamp' : 'text-ink3'}`}>
            <Peak className={`transition-opacity ${tab === label ? '' : 'opacity-0'}`} />{label}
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
    if (profile && tz && profile.time_zone !== tz) supabase.from('profiles').update({ time_zone: tz }).eq('id', profile.id).then(() => {});
  }, [profile]);
  return null;
}
