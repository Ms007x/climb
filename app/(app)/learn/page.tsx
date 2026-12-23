'use client';
import Link from 'next/link';
import { openEdit } from '@/components/Edit';
import { useMemo, useState } from 'react';
import { act, supabase, useRows, type Course, type Lesson, type Session, useToday } from '@/lib/db';
import { addDays, hhmm, perDay, shortDate, startOfDay, startOfWeek } from '@/lib/time';
import { FillPeak, Peaks } from '@/components/charts';
import { Card, Empty, Loading, PageHead, btnCls, inputCls } from '@/components/ui';
import { TodaySyllabus } from '@/components/Study';

export default function Learn() {
  const [allRecent, setAllRecent] = useState(false); // Recent shows 8 until asked for the rest
  const day = useToday(); // re-read "today" when the date changes
  const from = useMemo(() => addDays(startOfDay(), -13), [day]);
  const sessions = useRows<Session>('study_sessions', { since: useMemo(() => addDays(startOfDay(), -60).toISOString(), [day]), sinceCol: 'started_at' });
  const courses = useRows<Course>('courses', { order: 'created_at' });
  const lessons = useRows<Lesson>('lessons');
  const [title, setTitle] = useState('');
  if (!sessions || !courses || !lessons) return <Loading />;

  const daily = perDay(sessions, (s) => s.started_at, (s) => s.minutes, from, 14);
  // Streak: consecutive days with study, ending today (or yesterday if today is still empty).
  const all = perDay(sessions, (s) => s.started_at, (s) => s.minutes, addDays(startOfDay(), -59), 60);
  const end = all[59] ? 59 : 58;
  let streak = 0;
  for (let i = end; i >= 0 && all[i] > 0; i--) streak++;
  const week = startOfWeek().toISOString();
  // Lamp: nothing studied today -> the focus button; otherwise the first course with lessons left.
  const studiedToday = daily[13] > 0;
  const nextCourse = courses.find((c) => lessons.some((l) => l.course_id === c.id && !l.done));

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (title.trim() && (await act(supabase.from('courses').insert({ title: title.trim() }), 'Course added'))) setTitle('');
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHead title="Learn" sub={streak ? `${streak}-day streak. Don’t break the chain.` : 'Study today to start a streak.'}
        right={<Link href="/library" className="press flex min-h-11 items-center rounded-full border-[1.5px] border-line px-4 text-sm font-bold">Library</Link>} />

      <TodaySyllabus courses={courses} lessons={lessons} />
      <Card className="mt-4" label="Last 14 days">
        <div className="flex items-baseline justify-between"><b>Last 14 days</b><span className="text-sm text-ink2">{daily.reduce((a, b) => a + b, 0)} min</span></div>
        <div className="mt-3">
          <Peaks values={daily} max={Math.max(...daily, 30)} label={`Minutes studied each day for the last 14 days. Current streak ${streak} days.`}
            highlight={daily.map((_, i) => 46 + i > end - streak && 46 + i <= end)} labels={daily.map((_, i) => String(addDays(from, i).getDate()))} height={56} />
        </div>
      </Card>

      <Link href="/focus" data-lamp={studiedToday && nextCourse ? undefined : ''} data-say={studiedToday ? `${daily[13]} ${daily[13] === 1 ? 'minute' : 'minutes'} today. Another 25 keeps the streak warm.` : streak ? `Nothing yet today. 25 minutes keeps your ${streak}-day streak alive.` : 'Nothing yet today. Start with 25 minutes.'} className="press mt-3 flex min-h-14 items-center justify-center rounded-full bg-lamp text-[17px] font-bold text-snow">Start a focus session</Link>

      <h2 className="sign mt-7 text-3xl">Your mountains</h2>
      {courses.length === 0 && <Empty>No courses yet. Add the first one below.</Empty>}
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        {courses.map((c, i) => {
          const ls = lessons.filter((l) => l.course_id === c.id);
          const done = ls.filter((l) => l.done).length;
          const mins = sessions.filter((s) => s.course_id === c.id && s.started_at >= week).reduce((a, s) => a + s.minutes, 0);
          return (
            <Link key={c.id} href={`/course?id=${c.id}`} data-lamp={studiedToday && c === nextCourse ? '' : undefined}
              data-say={ls.length === done ? (ls.length ? `${c.title}: every lesson done. Summit.` : `${c.title} has no lessons yet. Add the first one.`) : `${c.title}: ${ls.length - done} ${ls.length - done === 1 ? 'lesson' : 'lessons'} left. Next is ${ls.find((l) => !l.done)!.title}.`}
              className="press flex items-center gap-4 rounded-3xl bg-card p-4">
              <FillPeak frac={ls.length ? done / ls.length : 0} id={'cp' + i} size={60} />
              <div className="min-w-0">
                <b className="block truncate text-[17px]">{c.title}</b>
                <span className="text-sm text-ink2">{ls.length ? `${done} of ${ls.length} lessons` : 'No lessons yet'}, {mins} min this week</span>
              </div>
            </Link>
          );
        })}
      </div>
      <form onSubmit={add} className="mt-3 flex gap-2">
        <label htmlFor="new-course" className="sr-only">New course</label>
        <input id="new-course" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New course, like Operating Systems" className={inputCls} />
        <button className={btnCls + ' flex-none'} disabled={!title.trim()}>Add</button>
      </form>

      <h2 className="sign mt-7 text-3xl">Recent sessions</h2>
      {sessions.length === 0 ? <Empty>Nothing logged yet. Start a focus session or type “study 30m” in Add.</Empty> : (
        <ul className="mt-2 rounded-3xl bg-card px-4">
          {[...sessions].sort((a, b) => b.started_at.localeCompare(a.started_at)).slice(0, allRecent ? undefined : 8).map((s) => (
            <li key={s.id} className="flex min-h-14 items-center gap-3 border-b border-sky last:border-0">
              <button onClick={() => openEdit({ session: s })} aria-label={`Edit ${s.topic}, ${s.minutes} minutes`} className="min-w-0 flex-1 py-2 text-left">
                <b className="block truncate">{s.topic}</b>
                <span className="text-sm text-ink2">{[courses.find((c) => c.id === s.course_id)?.title, `${shortDate(s.started_at)} ${hhmm(s.started_at)}`].filter(Boolean).join(', ')}</span>
              </button>
              <b className="flex-none">{s.minutes} m</b>
              <button onClick={() => act(supabase.from('study_sessions').delete().eq('id', s.id), 'Session deleted', () => supabase.from('study_sessions').insert(s))}
                aria-label={`Delete ${s.topic}, ${s.minutes} minutes`} className="min-h-11 px-1 text-sm text-ink3 underline">Delete</button>
            </li>
          ))}
        </ul>
      )}
      {sessions.length > 8 && <button onClick={() => setAllRecent(!allRecent)} className="mt-2 min-h-11 w-full text-sm font-bold text-ink2 underline">{allRecent ? 'Show fewer' : `Show all ${sessions.length}`}</button>}
    </div>
  );
}
