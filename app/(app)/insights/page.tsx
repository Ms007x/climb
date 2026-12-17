'use client';
import { useMemo } from 'react';
import { useRows, type Session, type Task, useToday } from '@/lib/db';
import { addDays, dayIndex, perDay, startOfDay, startOfWeek } from '@/lib/time';
import { Peaks } from '@/components/charts';
import { Card, Loading, PageHead } from '@/components/ui';
import { useAiNote } from '@/lib/askAi';

export default function Insights() {
  const review = useAiNote('review');
  const day = useToday(); // re-read "today" when the date changes
  const from = useMemo(() => addDays(startOfDay(), -27), [day]);
  const sessions = useRows<Session>('study_sessions', { since: useMemo(() => addDays(startOfDay(), -55).toISOString(), [day]), sinceCol: 'started_at' });
  const tasks = useRows<Task>('tasks');
  if (!sessions || !tasks) return <Loading />;

  const daily = perDay(sessions, (s) => s.started_at, (s) => s.minutes, from, 28);
  const before = perDay(sessions, (s) => s.started_at, (s) => s.minutes, addDays(from, -28), 28);
  const total = daily.reduce((a, b) => a + b, 0), prev = before.reduce((a, b) => a + b, 0);
  const wk = dayIndex(startOfWeek(), from); // weeks start Monday, same as Learn
  const thisWeek = daily.slice(wk).reduce((a, b) => a + b, 0), lastWeek = daily.slice(wk - 7, wk).reduce((a, b) => a + b, 0);

  const byHour = Array(24).fill(0) as number[];
  for (const s of sessions) if (dayIndex(s.started_at, from) >= 0) byHour[new Date(s.started_at).getHours()] += s.minutes;
  const best = byHour.indexOf(Math.max(...byHour));
  const hours = byHour;

  // Tasks due in the last 30 days.
  const since = addDays(startOfDay(), -29), tomorrow = addDays(startOfDay(), 1);
  const due = tasks.filter((t) => t.due_at && new Date(t.due_at) >= since && new Date(t.due_at) < tomorrow);
  const finished = due.filter((t) => t.done_at);
  const onTime = finished.filter((t) => new Date(t.done_at!) <= new Date(t.due_at!));
  const cleared = new Set<number>(), missed = new Set<number>();
  for (const t of due) (t.done_at ? cleared : missed).add(dayIndex(t.due_at!, since));
  const clearedDays = [...cleared].filter((d) => !missed.has(d)).length;
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) + '%' : '–');
  const late = finished.length - onTime.length;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHead back="/" title="Trail log" sub="The last four weeks." />

      <div className="mt-4 grid grid-cols-3 gap-2.5">
        {[[total.toLocaleString('en-US') + ' m', `climbed (${prev ? (total >= prev ? '+' : '') + Math.round(((total - prev) / prev) * 100) + '%' : 'first month'})`],
          [thisWeek + ' m', `this week, ${lastWeek} last week`],
          [String(daily.filter((v) => v > 0).length), 'of 28 days you studied']].map(([v, k]) => (
          <div key={k} className="rounded-[20px] bg-card px-3 py-3.5"><div className="sign text-[32px]">{v}</div><div className="mt-1.5 text-[13px] leading-tight text-ink2">{k}</div></div>
        ))}
      </div>

      {review && <Card className="mt-3" label="Last week" dark>
        <b>Last week</b>
        <ul className="mt-2 space-y-1.5 text-[15px] leading-snug">{review.split('\n').filter((l) => l.trim()).map((l, i) => <li key={i}>{l.trim()}</li>)}</ul>
      </Card>}

      <Card className="mt-3" label="Daily climb">
        <b>Daily climb</b>
        <div className="mt-3"><Peaks values={daily} max={Math.max(...daily, 30)} label="Minutes studied each day, last 28 days" height={70}
          labels={daily.map((_, i) => (i % 7 === 0 ? String(addDays(from, i).getDate()) : ''))} highlight={daily.map((v) => v >= 60)} /></div>
        <p className="mt-2 text-[13px] text-ink2">Orange peaks are days over an hour.</p>
      </Card>

      <Card className="mt-3" label="When you focus best">
        <b>When you focus best</b>
        <div className="mt-3 flex h-24 items-end gap-[3px]" role="img" aria-label={total ? `Most minutes start around ${best}:00` : 'No sessions yet'}>
          {hours.map((v, i) => (
            <span key={i} className="grow flex-1 rounded-t-[3px]" style={{ height: `${Math.max((v / Math.max(...hours, 1)) * 100, 4)}%`, background: i === best && v ? 'var(--color-summit)' : 'var(--color-ridge)', animationDelay: i * 20 + 'ms' }} />
          ))}
        </div>
        <div className="mt-1 flex justify-between text-xs text-ink2"><span>0:00</span><span>6:00</span><span>12:00</span><span>18:00</span><span>23:00</span></div>
      </Card>

      <h2 className="sign mt-7 text-3xl">How you finish tasks</h2>
      <div data-lamp data-say={!due.length ? 'Give tasks a due date and this fills in.' : late > finished.length / 3 ? `${late} tasks finished late. Try smaller tasks with earlier reminders.` : total ? `You focus best around ${best}:00. Put the hard tasks there.` : 'Steady. Keep your tasks small and dated.'} className="mt-3 grid grid-cols-3 gap-2.5">
        {[[pct(finished.length, due.length), 'of tasks due were finished'], [pct(onTime.length, finished.length), 'finished on time'], [String(clearedDays), 'days you cleared everything']].map(([v, k]) => (
          <div key={k} className="rounded-[20px] bg-card px-3 py-3.5"><div className="sign text-[32px]">{v}</div><div className="mt-1.5 text-[13px] leading-tight text-ink2">{k}</div></div>
        ))}
      </div>
    </div>
  );
}
