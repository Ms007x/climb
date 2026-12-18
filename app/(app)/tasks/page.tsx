'use client';
import Link from 'next/link';
import { useState } from 'react';
import { act, deleteTask, supabase, toggleTask, useProfile, useRows, type Task } from '@/lib/db';
import { taskFailedNow } from '@/lib/schedule';
import { addDays, dueLabel, startOfDay } from '@/lib/time';
import { Chips, Empty, Loading, PageHead, Switch, Tick } from '@/components/ui';
import { taskSay } from '@/lib/say';
import { openEdit } from '@/components/Edit';
import { REPEAT_LABEL } from '@/lib/parse';

const VIEWS = ['Today', 'Coming up', 'Someday', 'Done'] as const;
type View = (typeof VIEWS)[number];

export default function Tasks() {
  const [view, setView] = useState<View>('Today');
  const tasks = useRows<Task>('tasks', { order: 'due_at' });
  const profile = useProfile();
  if (!tasks || !profile) return <Loading />;

  const tomorrow = addDays(startOfDay(), 1).getTime();
  const pick: Record<View, (t: Task) => boolean> = {
    Today: (t) => !t.done_at && !!t.due_at && new Date(t.due_at).getTime() < tomorrow,
    'Coming up': (t) => !t.done_at && !!t.due_at && new Date(t.due_at).getTime() >= tomorrow,
    Someday: (t) => !t.done_at && !t.due_at,
    Done: (t) => !!t.done_at,
  };
  const list = tasks.filter(pick[view]);
  if (view === 'Done') list.sort((a, b) => b.done_at!.localeCompare(a.done_at!));
  const firstOpen = list.findIndex((t) => !t.done_at);
  const now = new Date();

  return (
    <div className="mx-auto max-w-2xl">
      <PageHead title="Tasks" sub={`${tasks.filter((t) => !t.done_at).length} open. The climber waits at the next one.`}
        right={<Link href="/insights" className="press flex min-h-11 items-center rounded-full border-[1.5px] border-line px-4 text-sm font-bold">How I finish</Link>} />
      <Switch items={[['Schedule', '/plan'], ['Tasks', '/tasks']]} current="Tasks" />
      <div className="mt-4"><Chips options={VIEWS} value={view} onChange={setView} label="Show" /></div>
      {list.length === 0 ? <Empty>{view === 'Done' ? 'Nothing finished yet.' : 'Clear. Add one with the plus button.'}</Empty> : (
        <ul className="mt-3 rounded-3xl bg-card px-2">
          {list.map((t, i) => (
            <li key={t.id} data-say={taskSay(t, now)} data-lamp={i === firstOpen ? '' : undefined} className="flex items-center gap-1 border-b border-sky last:border-0">
              <Tick done={!!t.done_at} label={`${t.done_at ? 'Mark not done' : 'Mark done'}: ${t.title}`}
                onClick={() => toggleTask(t)} />
              <button onClick={() => openEdit({ task: t })} aria-label={`Edit ${t.title}`} className="min-w-0 flex-1 py-3 text-left">
                <span className={`block truncate ${t.done_at ? 'text-ink3 line-through' : ''}`}>{t.title}</span>
                <span className={`text-sm ${!t.done_at && t.due_at && new Date(t.due_at) < now ? 'font-bold text-summit' : 'text-ink2'}`}>
                  {t.done_at ? 'Done ' + dueLabel(t.done_at) : taskFailedNow(t.due_at, profile.bedtime, now) ? 'Failed' : dueLabel(t.due_at)}{t.remind_at && !t.done_at ? ', reminder set' : ''}{t.repeat && !t.done_at ? ', ' + REPEAT_LABEL[t.repeat].toLowerCase() : ''}
                </span>
              </button>
              <button onClick={() => deleteTask(t)} aria-label={`Delete ${t.title}`}
                className="press flex size-11 flex-none items-center justify-center text-ink3">
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4h10M6 4V2.5h4V4M4.5 4l.7 9.5h5.6l.7-9.5" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
