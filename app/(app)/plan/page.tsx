'use client';
import { useMemo, useState } from 'react';
import { act, supabase, useRows, useToday, type Block, type Task } from '@/lib/db';
import { addDays, dayIndex, hhmm, sameDay, startOfWeek } from '@/lib/time';
import { Peaks } from '@/components/charts';
import { Card, Empty, Loading, PageHead, Switch, btnGhost } from '@/components/ui';
import { openQuickAdd } from '@/components/QuickAdd';
import { openEdit } from '@/components/Edit';
import { blockSay, taskSay } from '@/lib/say';

export default function Plan() {
  const [week, setWeek] = useState(0);
  const [day, setDay] = useState(() => (new Date().getDay() + 6) % 7);
  const today = useToday(); // re-read "today" when the date changes
  const from = useMemo(() => addDays(startOfWeek(), week * 7), [week, today]);
  const blocks = useRows<Block>('blocks', { since: from.toISOString(), sinceCol: 'starts_at', order: 'starts_at' });
  const tasks = useRows<Task>('tasks');
  if (!blocks || !tasks) return <Loading />;

  const hours = Array(7).fill(0) as number[];
  for (const b of blocks) { const i = dayIndex(b.starts_at, from); if (i >= 0 && i < 7) hours[i] += (new Date(b.ends_at).getTime() - new Date(b.starts_at).getTime()) / 36e5; }
  const sel = addDays(from, day);
  const items: { at: string; b?: Block; t?: Task }[] = [
    ...blocks.filter((b) => sameDay(b.starts_at, sel)).map((b) => ({ at: b.starts_at, b })),
    ...tasks.filter((t) => t.due_at && sameDay(t.due_at, sel)).map((t) => ({ at: t.due_at!, t })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const now = new Date();
  // Lamp: on the selected day, the first thing not yet over.
  const lampAt = items.findIndex((x) => new Date(x.b ? x.b.ends_at : x.at) >= now && !x.t?.done_at);

  const total = hours.reduce((a, b) => a + b, 0).toFixed(1).replace('.0', '');

  return (
    <div className="mx-auto max-w-2xl">
      <PageHead title="Plan" sub={`${total} ${total === '1' ? 'hour' : 'hours'} blocked this week`} />
      <Switch items={[['Schedule', '/plan'], ['Tasks', '/tasks']]} current="Schedule" />

      <Card className="mt-4" label="Week">
        <div className="flex items-center justify-between">
          <button onClick={() => setWeek(week - 1)} className={btnGhost + ' !border-line'} aria-label="Previous week">Back</button>
          <b>{from.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })} to {addDays(from, 6).toLocaleDateString('en-US', { day: 'numeric', month: 'short' })}</b>
          <button onClick={() => setWeek(week + 1)} className={btnGhost + ' !border-line'} aria-label="Next week">Next</button>
        </div>
        <div className="mt-3">
          <Peaks values={hours} max={Math.max(...hours, 4)} label="Hours blocked per day" selected={day} onPick={setDay}
            highlight={hours.map((_, i) => sameDay(addDays(from, i), now))}
            labels={Array.from({ length: 7 }, (_, i) => addDays(from, i).toLocaleDateString('en-US', { weekday: 'narrow' }) + ' ' + addDays(from, i).getDate())} />
        </div>
      </Card>

      <div className="mt-5 flex items-center justify-between">
        <h2 className="sign text-3xl">{sameDay(sel, now) ? 'Today' : sel.toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'short' })}</h2>
        <button onClick={() => openQuickAdd('Block', sel)} data-lamp={lampAt < 0 ? '' : undefined} data-say={lampAt >= 0 ? 'Room for one more on this day?' : items.length ? 'Nothing left on this day. Add a block for later?' : 'Nothing planned. Block an hour for what matters.'} className={btnGhost}>Add block</button>
      </div>
      {items.length === 0 ? <Empty>Nothing planned. Try “deep work 9-11” in Add.</Empty> : (
        <ol className="mt-2 border-l-2 border-sky pl-4">
          {items.map((x, i) => {
            const past = new Date(x.b ? x.b.ends_at : x.at) < now;
            return (
              <li key={x.b ? x.b.id : x.t!.id} data-lamp={i === lampAt ? '' : undefined} data-say={x.b ? blockSay(x.b.title, x.b.starts_at, x.b.ends_at, now) : taskSay(x.t!, now)} className={`relative py-2 ${past ? 'opacity-60' : ''}`}>
                <span className={`absolute top-5 -left-[23px] size-3 rounded-full border-2 border-snow ${x.b ? 'bg-granite' : 'bg-summit'}`} />
                {x.b ? (
                  <div className="flex items-center gap-3 rounded-2xl bg-card px-4 py-3">
                    <button onClick={() => openEdit({ block: x.b! })} aria-label={`Edit ${x.b.title}`} className="min-w-0 flex-1 text-left">
                      <b className="block truncate">{x.b.title}</b>
                      <span className="text-sm text-ink2">{hhmm(x.b.starts_at)} to {hhmm(x.b.ends_at)}</span>
                    </button>
                    <button onClick={() => act(supabase.from('blocks').delete().eq('id', x.b!.id), 'Block removed', () => supabase.from('blocks').insert(x.b!))} aria-label={`Remove ${x.b.title}`} className="press min-h-11 px-2 text-sm font-bold text-ink2 underline">Remove</button>
                  </div>
                ) : (
                  <button onClick={() => openEdit({ task: x.t! })} aria-label={`Edit ${x.t!.title}`} className="press flex w-full items-center gap-3 rounded-2xl border-[1.5px] border-dashed border-line px-4 py-3 text-left">
                    <span className="min-w-0 flex-1 truncate">{x.t!.done_at ? <s>{x.t!.title}</s> : x.t!.title}</span>
                    <span className="text-sm text-ink2">due {hhmm(x.at)}</span>
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
