'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { KINDS, guess, parse, type Kind } from '@/lib/parse';
import { act, supabase, useRows, type Course, type Goal } from '@/lib/db';
import { Sheet, btnCls } from './ui';

const OPEN = 'climb:add';
/** `day` is the date a block lands on when the text doesn't name one (Plan passes the day you picked). */
export function openQuickAdd(kind?: Kind, day?: Date) { window.dispatchEvent(new CustomEvent(OPEN, { detail: { kind, day, kinds: sectionKinds(location.pathname) } })); }

/** What the + offers on each section: only that section's things. Today (and anywhere else) offers everything. */
export function sectionKinds(path: string): Kind[] {
  if (/^\/(plan|tasks)/.test(path)) return ['Task', 'Block'];
  if (/^\/(learn|focus|library|course)/.test(path)) return ['Study'];
  if (/^\/(money|savings|coach)/.test(path)) return ['Expense', 'Saving'];
  if (path.startsWith('/fuel')) return ['Meal', 'Water'];
  return KINDS;
}

const HINT: Record<Kind, string> = {
  Task: 'You’ll get a notification at the reminder time.',
  Block: 'Blocks show on Plan and Today, with a nudge when they start.',
  Study: 'Logged minutes become metres on your mountain.',
  Expense: 'Counted against this month’s budget.',
  Meal: 'Logged now counts as eaten today.',
  Water: 'Tip: one glass with every focus session.',
  Saving: 'Counts toward the goal and this month’s target.',
};
const PLACEHOLDER: Record<Kind | 'all', string> = { all: 'lunch 12.50, gym 6-7pm, study react 45m', Task: 'pay rent friday 6pm', Block: 'gym 6-7pm', Study: 'study react 45m', Expense: 'lunch 250', Saving: 'save 500 trip', Meal: 'dosa 300 kcal', Water: '2 glasses' };
const DONE: Record<Kind, string> = { Task: 'Task added', Block: 'Block added', Study: 'Study logged', Expense: 'Expense saved', Meal: 'Meal logged', Water: 'Water logged', Saving: 'Saving added' };

export function QuickAddHost() {
  const [open, setOpen] = useState(false);
  const [preset, setPreset] = useState<{ kind?: Kind; day?: Date; kinds?: Kind[] }>({});
  const path = usePathname();
  useEffect(() => setOpen(false), [path]); // going back closes the sheet with its screen
  useEffect(() => {
    const h = (e: Event) => { setPreset((e as CustomEvent).detail); setOpen(true); };
    window.addEventListener(OPEN, h);
    return () => window.removeEventListener(OPEN, h);
  }, []);
  return open ? <Add preset={preset.kind ?? null} day={preset.day} kinds={preset.kinds ?? KINDS} onClose={() => setOpen(false)} /> : null;
}

function Add({ preset, day, kinds, onClose }: { preset: Kind | null; day?: Date; kinds: Kind[]; onClose: () => void }) {
  const [text, setText] = useState('');
  const [picked, setPicked] = useState<Kind | null>(preset);
  const [busy, setBusy] = useState(false);
  const courses = useRows<Course>('courses') ?? [];
  const goals = useRows<Goal>('savings_goals') ?? [];
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.focus(), []);

  const g = guess(text), kind = picked ?? (kinds.includes(g) ? g : kinds[0]);
  const p = parse(text, kind, new Date(), { courses: courses.map((c) => ({ id: c.id, name: c.title })), goals, day });
  const ready = text.trim() !== '' && p.ok;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    const id = crypto.randomUUID?.(); // our own id lets the toast's Undo remove exactly this row
    const ok = await act(supabase.from(p.table).insert({ ...p.row, ...(id && { id }) }), DONE[kind], id ? () => supabase.from(p.table).delete().eq('id', id) : undefined);
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Sheet title="Add something" onClose={onClose} onSubmit={save}>
        <label htmlFor="qa-in" className="mt-4 block text-[15px] text-ink2">Type it the way you’d say it</label>
        <input id="qa-in" ref={input} value={text} maxLength={500} onChange={(e) => { setText(e.target.value); if (!preset && !e.target.value) setPicked(null); }} autoComplete="off"
          placeholder={PLACEHOLDER[kinds.length === KINDS.length ? 'all' : kinds[0]]}
          className="mt-2 h-14 w-full rounded-2xl border-2 border-granite bg-card px-4 text-[17px]" />
        <div role="group" aria-label="What is it?" className="mt-3.5 grid grid-cols-4 gap-1.5">
          {kinds.map((k) => (
            <button key={k} type="button" aria-pressed={k === kind} onClick={() => setPicked(k)}
              className={`press min-h-12 rounded-full border-[1.5px] text-[15px] font-bold transition-colors ${k === kind ? 'border-granite bg-granite text-snow' : 'border-line bg-card'}`}>{k}</button>
          ))}
        </div>
        <div aria-live="polite" className="mt-3.5 rounded-[18px] bg-card px-4 py-1">
          {p.fields.map(([k, v]) => (
            <div key={k} className="flex min-h-[46px] items-center justify-between gap-4 border-b border-sky last:border-0">
              <span className="text-ink2">{k}</span><b className="line-clamp-2 min-w-0 text-right [overflow-wrap:anywhere]">{v}</b>
            </div>
          ))}
        </div>
        <p className="mt-3 text-sm text-ink2">{HINT[kind]}</p>
        <button type="submit" disabled={!ready || busy} className={btnCls + ' mt-3.5 w-full !min-h-14 text-[17px]'}>{busy ? 'Saving…' : 'Save ' + kind.toLowerCase()}</button>
    </Sheet>
  );
}
