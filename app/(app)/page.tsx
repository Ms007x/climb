'use client';
import Link from 'next/link';
import { useMemo } from 'react';
import { act, supabase, toggleTask, useProfile, useRows, type Block, type Deposit, type Goal, type Meal, type Session, type Task, type Water, useToday } from '@/lib/db';
import { daysInMonth, dueLabel, hhmm, isToday, money, monthName, perDay, startOfDay, startOfMonth, weekday } from '@/lib/time';
import { Mountain, Steps } from '@/components/charts';
import { Bar, Card, Empty, Loading, Tick } from '@/components/ui';
import { openEdit } from '@/components/Edit';
import { ClimberHead } from '@/components/Climber';
import { blockSay, taskSay } from '@/lib/say';
import { useAiNote } from '@/lib/askAi';
import { foodStatus, localClock, phase, taskFailedNow, type Slots } from '@/lib/schedule';

export default function Today() {
  const day = useToday(); // re-read "today" when the date changes
  const now = new Date();
  const month = useMemo(() => startOfMonth().toISOString(), [day]);
  const today = useMemo(() => startOfDay().toISOString(), [day]);
  const profile = useProfile();
  const sessions = useRows<Session>('study_sessions', { since: month, sinceCol: 'started_at' });
  const tasks = useRows<Task>('tasks');
  const blocks = useRows<Block>('blocks', { since: today, sinceCol: 'ends_at', order: 'starts_at' });
  const meals = useRows<Meal>('meals', { since: today, sinceCol: 'eaten_at' });
  const water = useRows<Water>('water', { since: today, sinceCol: 'logged_at' });
  const deposits = useRows<Deposit>('savings_deposits');
  const goals = useRows<Goal>('savings_goals', { order: 'created_at' });
  const brief = useAiNote('brief');

  if (!profile || !sessions || !tasks || !blocks || !meals || !water || !deposits || !goals) return <Loading />;

  const cur = profile.currency;
  const days = daysInMonth();
  const daily = perDay(sessions, (s) => s.started_at, (s) => s.minutes, startOfMonth(), now.getDate());
  const altitude = daily.reduce((a, b) => a + b, 0);
  const todayMin = daily.at(-1) ?? 0;

  const open = tasks.filter((t) => !t.done_at);
  const overdue = open.filter((t) => t.due_at && new Date(t.due_at) < startOfDay());
  const upTo = open
    .filter((t) => !t.due_at || new Date(t.due_at) < startOfDay(new Date(now.getTime() + 864e5)))
    .sort((a, b) => (a.due_at ?? '9').localeCompare(b.due_at ?? '9'));
  // Old slipped tasks take at most what today's leave free, and never fewer than two rows, so neither hides the other.
  const current = upTo.filter((t) => !overdue.includes(t)), late = upTo.filter((t) => overdue.includes(t)).slice(0, Math.max(2, 4 - current.length));
  const next = [...late, ...current].slice(0, 4), more = upTo.length - next.length;
  const doneToday = tasks.filter((t) => isToday(t.done_at));
  const nextBlock = blocks.find((b) => new Date(b.ends_at) > now && isToday(b.starts_at));

  const glasses = water.reduce((a, w) => a + w.glasses, 0);
  const kcal = meals.reduce((a, m) => a + (m.kcal ?? 0), 0);
  const monthSaved = deposits.filter((d) => d.created_at >= month).reduce((a, d) => a + d.amount, 0);
  const firstGoal = goals.find((g) => deposits.filter((d) => d.goal_id === g.id).reduce((a, d) => a + d.amount, 0) < g.target);
  const firstGoalSaved = firstGoal ? deposits.filter((d) => d.goal_id === firstGoal.id).reduce((a, d) => a + d.amount, 0) : 0;

  // What the climber says: the most useful single thing right now.
  let line: string;
  const soon = nextBlock && new Date(nextBlock.starts_at).getTime() - now.getTime() < 36e5 && new Date(nextBlock.starts_at) > now;
  if (todayMin >= profile.daily_goal_min) line = 'Daily goal done. The view’s better from up here.';
  else if (soon) line = `${nextBlock!.title} at ${hhmm(nextBlock!.starts_at)}. Get your gear ready.`;
  else if (overdue.length) line = `${overdue.length} ${overdue.length === 1 ? 'task' : 'tasks'} slipped. Clear one first.`;
  else if (todayMin === 0 && now.getHours() >= 18) line = 'No metres yet today. Even ten minutes counts.';
  else if (todayMin === 0) line = 'Fresh day. First step is the hardest.';
  else line = `${profile.daily_goal_min - todayMin} more minutes to today’s goal.`;

  // The lamp starts on whatever the line is about: a slipped task, a block that's close, or today's climb.
  const lampOn = overdue.length && !soon ? 'task' : soon ? 'block' : 'study';

  const toggle = toggleTask;

  return (
    <div className="grid gap-4 lg:grid-cols-2 lg:gap-5">
      <header className="flex items-center justify-between lg:col-span-2">
        <div>
          <b className="text-[15px]">{weekday(now)}</b>
          {(() => { const ph = phase(profile as Slots, localClock(profile.time_zone).min), h = (m: number) => m >= 60 ? `${Math.floor(m / 60)} h` : `${m} min`;
            return <Link href="/fuel" className="relative z-10 -mb-3 flex min-h-11 items-center pb-1 text-sm text-ink2">{{ fasting: `Fasting · Meal 1 in ${h(ph.minsToNext ?? 0)}`, meal1: 'Meal 1 window open', between: `Meal 2 in ${h(ph.minsToNext ?? 0)}`, meal2: 'Meal 2 window open', closed: 'Eating window closed' }[ph.now]}</Link>; })()}
        </div>
        <div className="flex gap-2">
          <Link href="/coach" aria-label="Ask your trainer" className="press flex size-11 items-center justify-center rounded-full border-[1.5px] border-line"><ClimberHead size={26} /></Link>
          <Link href="/settings" aria-label="Settings" className="press flex size-11 items-center justify-center rounded-full border-[1.5px] border-line">
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" /></svg>
          </Link>
        </div>
      </header>

      <section aria-label="This month" className="lg:row-span-2">
        <h1 className="sign text-[72px] md:text-[88px]">{altitude.toLocaleString('en-US')} m</h1>
        <p className="mt-1 text-[15px] text-ink2">climbed in {monthName()}, summit at {profile.monthly_climb_m.toLocaleString('en-US')} m</p>
        <div className="mt-2"><Mountain daily={daily} days={days} goal={profile.monthly_climb_m} label={`${altitude} of ${profile.monthly_climb_m} metres this month`} /></div>
        <Card className="mt-3" label="Today" lamp={lampOn === 'study'} say={line}>
          <div className="flex items-baseline justify-between">
            <b>Today</b>
            <span className="sign text-[26px]">{todayMin} of {profile.daily_goal_min} min</span>
          </div>
          <div className="mt-3"><Steps value={todayMin} max={profile.daily_goal_min} label={`${todayMin} of ${profile.daily_goal_min} minutes studied today`} /></div>
          <Link href="/focus" className="press mt-4 flex min-h-12 items-center justify-center rounded-full bg-lamp font-bold text-snow">Keep climbing</Link>
        </Card>
      </section>

      {brief && <Card label="Today’s brief" dark><p className="text-[13px] font-bold opacity-70">Today’s brief</p><p className="mt-1 text-[15px] leading-snug">{brief}</p></Card>}

      <Card label="Next up">
        <div className="flex items-baseline justify-between">
          <b>Next up</b>
          <Link href="/tasks" className="flex min-h-11 items-center text-sm font-bold underline underline-offset-4">{doneToday.length} done today</Link>
        </div>
        {nextBlock && (
          <Link href="/plan" data-say={lampOn === 'block' ? line : blockSay(nextBlock.title, nextBlock.starts_at, nextBlock.ends_at, now)} data-lamp={lampOn === 'block' ? '' : undefined} className="mt-2 flex items-center gap-3 rounded-2xl bg-sky px-3 py-2.5">
            <span className="sign text-xl">{hhmm(nextBlock.starts_at)}</span>
            <span className="min-w-0 flex-1 truncate font-bold">{nextBlock.title}</span>
            <span className="text-sm text-ink2">until {hhmm(nextBlock.ends_at)}</span>
          </Link>
        )}
        {next.length === 0 ? <Empty>Nothing due. Add a task with the plus button.</Empty> : (
          <ul className="mt-1">
            {next.map((t, i) => (
              <li key={t.id} data-say={taskSay(t, now)} data-lamp={i === 0 && lampOn === 'task' ? '' : undefined} className="flex items-center gap-1 border-b border-sky last:border-0">
                <Tick done={!!t.done_at} onClick={() => toggle(t)} label={`Mark done: ${t.title}`} />
                <button onClick={() => openEdit({ task: t })} aria-label={`Edit ${t.title}`} className="min-h-11 min-w-0 flex-1 truncate text-left">{t.title}</button>
                <span className={`text-sm ${t.due_at && new Date(t.due_at) < now ? 'font-bold text-summit' : 'text-ink2'}`}>{taskFailedNow(t.due_at, profile.bedtime, now) ? 'Failed' : dueLabel(t.due_at)}</span>
              </li>
            ))}
          </ul>
        )}
        {more > 0 && <Link href="/tasks" className="flex min-h-11 items-center text-sm font-bold text-ink2 underline underline-offset-4">{more} more in Tasks</Link>}
      </Card>

      <div className="grid grid-cols-2 gap-3">
        <Link href="/fuel" className="press rounded-3xl bg-card p-4">
          <b>Fuel</b>
          {(() => { const f = foodStatus(profile as Slots, localClock(profile.time_zone).min, meals);
            return <div className={`mt-1 text-sm ${f === 'not completed' ? 'font-bold text-summit' : 'text-ink2'}`}>{f === 'not completed' ? 'Not completed' : f === 'completed' ? 'Both meals done' : `${meals.filter((m) => m.slot != null).length} of 2 meals`}</div>; })()}
          <div className="mt-3 grid gap-1" role="img" aria-label={`${glasses} of ${profile.water_goal} glasses of water`} style={{ gridTemplateColumns: `repeat(${profile.water_goal}, minmax(0,1fr))` }}>
            {Array.from({ length: profile.water_goal }, (_, i) => <span key={i} className="h-5 rounded-[4px]" style={{ background: i < glasses ? 'var(--color-water)' : 'var(--color-sky)' }} />)}
          </div>
          <div className="mt-2 text-sm"><b>{kcal.toLocaleString('en-US')}</b> kcal</div>
        </Link>
        <Link href="/savings" className="press rounded-3xl bg-card p-4">
          <b>Savings</b>
          <div className="mt-1 text-sm text-ink2">{money(monthSaved, cur)} of {money(profile.saving_target, cur)}</div>
          <div className="mt-3"><Bar value={monthSaved} max={profile.saving_target} color={monthSaved >= profile.saving_target ? 'var(--color-summit)' : 'var(--color-granite)'} label={`${monthSaved} of ${profile.saving_target} saved this month`} /></div>
          <div className="mt-3 text-sm">{firstGoal ? <>{firstGoal.name} at <b>{Math.round((firstGoalSaved / firstGoal.target) * 100)}%</b></> : 'Add a goal'}</div>
        </Link>
      </div>
    </div>
  );
}
