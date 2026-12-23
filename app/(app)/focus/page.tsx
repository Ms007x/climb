'use client';
import { useEffect, useState } from 'react';
import { act, supabase, useRows, type Course } from '@/lib/db';
import { PageHead, btnCls, btnGhost, inputCls } from '@/components/ui';

// The running timer lives in localStorage so it survives closing the app mid-session.
type Run = { startedAt: number | null; carried: number; courseId: string | null; topic: string };
const KEY = 'climb:focus';
const idle: Run = { startedAt: null, carried: 0, courseId: null, topic: '' };
function load(): Run { try { return { ...idle, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return idle; } }
function store(r: Run) { try { localStorage.setItem(KEY, JSON.stringify(r)); } catch {} }

export default function Focus() {
  const courses = useRows<Course>('courses', { order: 'created_at' }) ?? [];
  const [run, setRun] = useState<Run>(load);
  const [now, setNow] = useState(Date.now());
  const set = (r: Run) => { setRun(r); store(r); };

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  // Another tab started, paused or finished the timer: follow it, so it's never logged twice.
  useEffect(() => { const h = (e: StorageEvent) => { if (e.key === KEY) setRun(load()); }; addEventListener('storage', h); return () => removeEventListener('storage', h); }, []);

  const ms = run.carried + (run.startedAt ? Math.max(0, now - run.startedAt) : 0); // the clock ticks once a second, so it can be behind the start
  const mins = Math.floor(ms / 6e4), secs = Math.floor(ms / 1000) % 60;
  const running = run.startedAt !== null, started = running || run.carried > 0;
  const holds = 30, lit = mins % holds, lap = Math.floor(mins / holds);

  async function finish() {
    const minutes = Math.min(720, Math.max(1, Math.round(ms / 6e4))); // one session holds at most 12 hours
    // The course may have been deleted since the timer started: log the minutes without it.
    const course = courses.find((c) => c.id === run.courseId), was = run, id = crypto.randomUUID();
    set({ ...idle, courseId: course?.id ?? null }); // clear first: a double tap or another tab finds nothing left to log
    const ok = await act(supabase.from('study_sessions').insert({
      id, minutes, course_id: course?.id ?? null, topic: was.topic.trim().slice(0, 500) || course?.title || 'Focus',
      started_at: new Date(Date.now() - minutes * 6e4).toISOString(),
    }), `+${minutes} m. Nice climb.`, () => { const r = load(); if (r.startedAt === null && !r.carried) set(was); return supabase.from('study_sessions').delete().eq('id', id); });
    if (!ok) set(was);
  }

  return (
    <div className="mx-auto max-w-xl">
      <PageHead back="/learn" title="Focus" sub="One hold for every minute. Phone face down." />

      {!started && (
        <div className="mt-4 grid gap-3">
          <label className="text-[15px] text-ink2">Course
            <select value={run.courseId ?? ''} onChange={(e) => set({ ...run, courseId: e.target.value || null })} className={inputCls + ' mt-1.5'}>
              <option value="">No course</option>
              {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </label>
          <label className="text-[15px] text-ink2">What are you working on?
            <input value={run.topic} maxLength={500} onChange={(e) => set({ ...run, topic: e.target.value })} placeholder="Chapter 3, practice problems…" className={inputCls + ' mt-1.5'} />
          </label>
        </div>
      )}

      <div className="mt-6">
        <div role="img" aria-label={`${lit} of ${holds} holds on this pitch`} className="grid flex-1 grid-cols-6 gap-2.5 rounded-3xl bg-sky p-4">
          {Array.from({ length: holds }, (_, i) => holds - 1 - i).map((i) => (
            <span key={i} className="aspect-square rounded-[40%_60%_55%_45%] transition-colors duration-500"
              style={{ background: i < lit ? 'var(--color-granite)' : i === lit && running ? 'var(--color-summit)' : 'var(--color-line)', transform: `rotate(${(i * 47) % 90}deg) scale(${0.7 + ((i * 13) % 4) / 10})` }} />
          ))}
        </div>
      </div>

      <div data-lamp data-pose={running ? 'deep' : undefined} data-say={!started ? 'Pick what you’re working on, then start. I’ll hold the light.' : running ? 'Going quiet. Phone face down, I’ve got the light.' : 'Breather. The rope’s got you. Come back when you’re ready.'}>
      <p className="sign mt-6 text-center text-[96px] tabular-nums" aria-live="off">{String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}</p>
      <p className="text-center text-[15px] text-ink2" aria-live="polite">
        {!started ? 'Ready when you are.' : running ? (lap ? `Pitch ${lap + 1}. Holding on.` : 'Holding on. Take your time.') : 'Taking a breather. The rope’s got you.'}
      </p>
      </div>

      <div className="mt-6 grid gap-3">
        {!running
          ? <button onClick={() => set({ ...run, startedAt: Date.now() })} className={btnCls + ' !min-h-14 text-[17px]'}>{started ? 'Back on the wall' : 'Start climbing'}</button>
          : <button onClick={() => set({ ...run, startedAt: null, carried: Math.max(1, run.carried + Date.now() - run.startedAt!) })} className="press min-h-14 rounded-full bg-lamp text-[17px] font-bold text-snow">Take a breather</button>}
        {started && (
          <div className="grid grid-cols-2 gap-3">
            <button onClick={finish} className={btnGhost + ' !min-h-12'}>Finish and log {Math.min(720, Math.max(1, Math.round(ms / 6e4)))} min</button>
            <button onClick={() => confirm('Drop this session without logging it?') && set({ ...idle, courseId: run.courseId })} className={btnGhost + ' !min-h-12 !border-line text-ink2'}>Discard</button>
          </div>
        )}
      </div>
    </div>
  );
}
