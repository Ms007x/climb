'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { act, deleteLesson, deleteTask, supabase, toast, useProfile, useRows, type Block, type Course, type Deposit, type Expense, type Goal, type Lesson, type Meal, type Repeat, type Resource, type Session, type Task } from '@/lib/db';
import { money } from '@/lib/time';
import { REPEAT_LABEL, webLink } from '@/lib/parse';
import { Field, Sheet, btnCls, btnGhost, inputCls } from './ui';

type Target = { task: Task } | { block: Block } | { expense: Expense } | { goal: Goal } | { course: Course } | { lesson: Lesson; camps: number }
  | { resource: Resource } | { session: Session } | { meal: Meal } | { deposit: Deposit | null; goalId?: string | null };
const OPEN = 'climb:edit';
export function openEdit(t: Target) { window.dispatchEvent(new CustomEvent(OPEN, { detail: t })); }

export function EditHost() {
  const [t, setT] = useState<Target | null>(null);
  const path = usePathname();
  useEffect(() => setT(null), [path]); // going back closes the sheet with its screen
  useEffect(() => {
    const h = (e: Event) => setT((e as CustomEvent<Target>).detail);
    window.addEventListener(OPEN, h);
    return () => window.removeEventListener(OPEN, h);
  }, []);
  if (!t) return null;
  const close = () => setT(null);
  if ('task' in t) return <EditTask key={t.task.id} task={t.task} onClose={close} />;
  if ('block' in t) return <EditBlock key={t.block.id} block={t.block} onClose={close} />;
  if ('expense' in t) return <EditExpense key={t.expense.id} expense={t.expense} onClose={close} />;
  if ('course' in t) return <EditCourse key={t.course.id} course={t.course} onClose={close} />;
  if ('lesson' in t) return <EditLesson key={t.lesson.id} lesson={t.lesson} camps={t.camps} onClose={close} />;
  if ('resource' in t) return <EditResource key={t.resource.id} resource={t.resource} onClose={close} />;
  if ('session' in t) return <EditSession key={t.session.id} session={t.session} onClose={close} />;
  if ('meal' in t) return <EditMeal key={t.meal.id} meal={t.meal} onClose={close} />;
  if ('deposit' in t) return <EditDeposit key={t.deposit?.id ?? 'new'} deposit={t.deposit} goalId={t.goalId ?? null} onClose={close} />;
  return <EditGoal key={t.goal.id} goal={t.goal} onClose={close} />;
}

// <input type="datetime-local"> speaks local time without a zone.
const local = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 6e4).toISOString().slice(0, 16) : '');
const iso = (v: string) => (v ? new Date(v).toISOString() : null);

const REMIND: [string, number | null][] = [['No reminder', null], ['When it’s due', 0], ['15 min before', 15], ['1 hour before', 60], ['1 day before', 1440]];
const AREAS = ['Life', 'Study', 'Work', 'Health', 'Money'];

function EditTask({ task, onClose }: { task: Task; onClose: () => void }) {
  const before = task.due_at && task.remind_at ? Math.round((+new Date(task.due_at) - +new Date(task.remind_at)) / 6e4) : null;
  const [title, setTitle] = useState(task.title);
  const [area, setArea] = useState(task.area);
  const [due, setDue] = useState(local(task.due_at));
  const [remind, setRemind] = useState<number | null>(before);
  const [repeat, setRepeat] = useState<Repeat | ''>(task.repeat ?? '');

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    const due_at = iso(due);
    const remind_at = due_at && remind !== null ? new Date(+new Date(due_at) - remind * 6e4).toISOString() : null;
    if (await act(supabase.from('tasks').update({ title: title.trim(), area, due_at, remind_at, ...(remind_at !== task.remind_at && { reminded: false }), repeat: due_at ? repeat || null : null }).eq('id', task.id), 'Task saved', () => supabase.from('tasks').update({ title: task.title, area: task.area, due_at: task.due_at, remind_at: task.remind_at, repeat: task.repeat }).eq('id', task.id))) onClose();
  }
  async function remove() {
    if (await deleteTask(task)) onClose();
  }

  return (
    <Sheet title="Edit task" onClose={onClose} onSubmit={save}>
      <div className="mt-4 grid gap-3">
        <Field label="Task"><input value={title} onChange={(e) => setTitle(e.target.value)} required className={inputCls} /></Field>
        {/* A row of its own: a date with a time doesn't fit half a phone's width. */}
        <Field label="Due"><input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} className={inputCls} /></Field>
        <Field label="Area">
          <select value={area} onChange={(e) => setArea(e.target.value)} className={inputCls}>
            {[...new Set([...AREAS, area])].map((a) => <option key={a}>{a}</option>)}
          </select>
        </Field>
        <Field label="Reminder">
          <select value={remind ?? ''} disabled={!due} onChange={(e) => setRemind(e.target.value === '' ? null : +e.target.value)} className={inputCls + ' disabled:opacity-50'}>
            {[...REMIND, ...(REMIND.some(([, m]) => m === before) ? [] : [[`${before} min before`, before] as [string, number]])].map(([l, m]) => <option key={l} value={m ?? ''}>{l}</option>)}
          </select>
          {due && remind != null && +new Date(due) > Date.now() && +new Date(due) - remind * 6e4 <= Date.now() && <p className="mt-1.5 text-sm text-summit">That moment has already passed, so it won’t ring.</p>}
        </Field>
        <Field label="Repeat">
          <select value={repeat} disabled={!due} onChange={(e) => setRepeat(e.target.value as Repeat | '')} className={inputCls + ' disabled:opacity-50'}>
            <option value="">Doesn’t repeat</option>
            {Object.entries(REPEAT_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        {due && <button type="button" onClick={() => setDue('')} className="min-h-11 justify-self-start text-sm text-ink2 underline">Move to Someday (no date)</button>}
      </div>
      <div className="mt-5 flex gap-2">
        <button type="button" onClick={remove} className={btnGhost + ' !min-h-12'}>Delete</button>
        <button disabled={!title.trim()} className={btnCls + ' flex-1'}>Save task</button>
      </div>
    </Sheet>
  );
}

function EditBlock({ block, onClose }: { block: Block; onClose: () => void }) {
  const [title, setTitle] = useState(block.title);
  const [day, setDay] = useState(local(block.starts_at).slice(0, 10));
  const [from, setFrom] = useState(local(block.starts_at).slice(11));
  const [to, setTo] = useState(local(block.ends_at).slice(11));
  const [notify, setNotify] = useState(block.notify);
  const start = new Date(`${day}T${from}`), end = new Date(`${day}T${to}`);
  if (end <= start) end.setDate(end.getDate() + 1); // 23:00 to 01:00 runs past midnight
  const ok = title.trim() && day && from && to && end.getTime() - start.getTime() < 864e5;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!ok) return;
    const row = { title: title.trim(), starts_at: start.toISOString(), ends_at: end.toISOString(), notify, notified: false };
    if (await act(supabase.from('blocks').update(row).eq('id', block.id), 'Block saved', () => supabase.from('blocks').update({ title: block.title, starts_at: block.starts_at, ends_at: block.ends_at, notify: block.notify }).eq('id', block.id))) onClose();
  }
  async function remove() {
    if (await act(supabase.from('blocks').delete().eq('id', block.id), 'Block removed', () => supabase.from('blocks').insert(block))) onClose();
  }

  return (
    <Sheet title="Edit block" onClose={onClose} onSubmit={save}>
      <div className="mt-4 grid gap-3">
        <Field label="What"><input value={title} onChange={(e) => setTitle(e.target.value)} required className={inputCls} /></Field>
        <Field label="Day"><input type="date" value={day} onChange={(e) => setDay(e.target.value)} required className={inputCls} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="From"><input type="time" value={from} onChange={(e) => setFrom(e.target.value)} required className={inputCls} /></Field>
          <Field label="To"><input type="time" value={to} onChange={(e) => setTo(e.target.value)} required className={inputCls} /></Field>
        </div>
        <label className="flex min-h-11 items-center gap-3 text-[15px]">
          <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="size-5 accent-summit" />
          Notify me when it starts
        </label>
      </div>
      <div className="mt-5 flex gap-2">
        <button type="button" onClick={remove} className={btnGhost + ' !min-h-12'}>Delete</button>
        <button disabled={!ok} className={btnCls + ' flex-1'}>Save block</button>
      </div>
    </Sheet>
  );
}

const CATS = ['Food', 'Transport', 'Bills', 'Study', 'Fun', 'Other'];

function EditExpense({ expense, onClose }: { expense: Expense; onClose: () => void }) {
  const [what, setWhat] = useState(expense.what);
  const [amount, setAmount] = useState(String(expense.amount));
  const [category, setCategory] = useState(expense.category);
  const [day, setDay] = useState(local(expense.spent_at).slice(0, 10));
  const ok = what.trim() && +amount > 0 && day;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!ok) return;
    // Keep the original time of day; only the date changes.
    const at = new Date(expense.spent_at), [y, m, d] = day.split('-').map(Number);
    at.setFullYear(y, m - 1, d);
    if (await act(supabase.from('expenses').update({ what: what.trim(), amount: +amount, category, spent_at: at.toISOString() }).eq('id', expense.id), 'Expense saved', () => supabase.from('expenses').update({ what: expense.what, amount: expense.amount, category: expense.category, spent_at: expense.spent_at }).eq('id', expense.id))) onClose();
  }
  async function remove() {
    if (await act(supabase.from('expenses').delete().eq('id', expense.id), 'Expense deleted', () => supabase.from('expenses').insert(expense))) onClose();
  }

  return (
    <Sheet title="Edit expense" onClose={onClose} onSubmit={save}>
      <div className="mt-4 grid gap-3">
        <Field label="What"><input value={what} onChange={(e) => setWhat(e.target.value)} required className={inputCls} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount"><input type="number" min={0.01} step="any" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required className={inputCls} /></Field>
          <Field label="Category">
            <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
              {[...new Set([...CATS, category])].map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Date"><input type="date" value={day} onChange={(e) => setDay(e.target.value)} required className={inputCls} /></Field>
      </div>
      <div className="mt-5 flex gap-2">
        <button type="button" onClick={remove} className={btnGhost + ' !min-h-12'}>Delete</button>
        <button disabled={!ok} className={btnCls + ' flex-1'}>Save expense</button>
      </div>
    </Sheet>
  );
}

function EditGoal({ goal, onClose }: { goal: Goal; onClose: () => void }) {
  const [name, setName] = useState(goal.name);
  const [target, setTarget] = useState(String(goal.target));
  const [due, setDue] = useState(goal.due_date ?? '');
  const ok = name.trim() && +target > 0;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (ok && (await act(supabase.from('savings_goals').update({ name: name.trim(), target: +target, due_date: due || null }).eq('id', goal.id), 'Goal saved', () => supabase.from('savings_goals').update({ name: goal.name, target: goal.target, due_date: goal.due_date }).eq('id', goal.id)))) onClose();
  }
  async function remove() {
    if (confirm(`Delete the ${goal.name} goal? Money already put away still counts toward its months.`)
      && (await act(supabase.from('savings_goals').delete().eq('id', goal.id), 'Goal deleted'))) onClose();
  }

  return (
    <Sheet title="Edit goal" onClose={onClose} onSubmit={save}>
      <div className="mt-4 grid gap-3">
        <Field label="What for"><input value={name} onChange={(e) => setName(e.target.value)} required className={inputCls} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Target"><input type="number" min={1} step="any" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} required className={inputCls} /></Field>
          <Field label="By (optional)"><input type="date" value={due} onChange={(e) => setDue(e.target.value)} className={inputCls} /></Field>
        </div>
      </div>
      <div className="mt-5 flex gap-2">
        <button type="button" onClick={remove} className={btnGhost + ' !min-h-12'}>Delete</button>
        <button disabled={!ok} className={btnCls + ' flex-1'}>Save goal</button>
      </div>
    </Sheet>
  );
}

function EditCourse({ course, onClose }: { course: Course; onClose: () => void }) {
  const [title, setTitle] = useState(course.title);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (title.trim() && (await act(supabase.from('courses').update({ title: title.trim() }).eq('id', course.id), 'Course renamed',
      () => supabase.from('courses').update({ title: course.title }).eq('id', course.id)))) onClose();
  }
  return (
    <Sheet title="Rename course" onClose={onClose} onSubmit={save}>
      <div className="mt-4"><Field label="Course name"><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={500} required autoFocus className={inputCls} /></Field></div>
      <button disabled={!title.trim() || title.trim() === course.title} className={btnCls + ' mt-5 w-full'}>Save name</button>
    </Sheet>
  );
}

function EditLesson({ lesson, camps, onClose }: { lesson: Lesson; camps: number; onClose: () => void }) {
  const [title, setTitle] = useState(lesson.title);
  const [camp, setCamp] = useState(lesson.camp);
  const [done, setDone] = useState(lesson.done);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const { title: t0, camp: c0, done: d0 } = lesson;
    if (title.trim() && (await act(supabase.from('lessons').update({ title: title.trim(), camp, done }).eq('id', lesson.id), 'Lesson saved',
      () => supabase.from('lessons').update({ title: t0, camp: c0, done: d0 }).eq('id', lesson.id)))) onClose();
  }
  async function remove() {
    if (await deleteLesson(lesson)) onClose();
  }
  // Any camp up to one past the last, so a lesson can start a new camp.
  const options = Array.from({ length: Math.max(camps, lesson.camp) + 1 }, (_, i) => i + 1);
  return (
    <Sheet title="Edit lesson" onClose={onClose} onSubmit={save}>
      <div className="mt-4 grid gap-3">
        <Field label="Lesson"><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={500} required className={inputCls} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Camp">
            <select value={camp} onChange={(e) => setCamp(+e.target.value)} className={inputCls}>
              {options.map((c) => <option key={c} value={c}>{c === 1 ? 'Base camp' : c > camps ? `Camp ${c} (new)` : 'Camp ' + c}</option>)}
            </select>
          </Field>
          <Field label="Status">
            <select value={done ? 'done' : 'todo'} onChange={(e) => setDone(e.target.value === 'done')} className={inputCls}>
              <option value="todo">To do</option><option value="done">Done</option>
            </select>
          </Field>
        </div>
      </div>
      <div className="mt-5 flex gap-2">
        <button type="button" onClick={remove} className={btnGhost + ' !min-h-12'}>Delete</button>
        <button disabled={!title.trim()} className={btnCls + ' flex-1'}>Save lesson</button>
      </div>
    </Sheet>
  );
}

const KINDS_RES = ['Video', 'Article', 'Notes', 'Code'] as const;

function EditResource({ resource: r, onClose }: { resource: Resource; onClose: () => void }) {
  const courses = useRows<Course>('courses', { order: 'created_at' }) ?? [];
  const [f, setF] = useState({ title: r.title, url: r.url ?? '', kind: r.kind, course_id: r.course_id ?? '', camp: r.camp ? String(r.camp) : '', done: r.done });
  const ok = f.title.trim() !== '';
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const url = f.url.trim() && webLink(f.url);
    if (url === null) return toast('That doesn’t look like a link.');
    const row = { title: f.title.trim(), url: url || null, kind: f.kind, course_id: f.course_id || null, camp: f.course_id && f.camp ? +f.camp : null, done: f.done };
    if (ok && (await act(supabase.from('resources').update(row).eq('id', r.id), 'Saved',
      () => supabase.from('resources').update({ title: r.title, url: r.url, kind: r.kind, course_id: r.course_id, camp: r.camp, done: r.done }).eq('id', r.id)))) onClose();
  }
  async function remove() {
    if (await act(supabase.from('resources').delete().eq('id', r.id), 'Removed from Library', () => supabase.from('resources').insert(r))) onClose();
  }
  return (
    <Sheet title="Edit resource" onClose={onClose} onSubmit={save}>
      <div className="mt-4 grid gap-3">
        <Field label="Title"><input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={500} required className={inputCls} /></Field>
        <Field label="Link"><input value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} inputMode="url" autoCapitalize="none" placeholder="https://…" className={inputCls} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type"><select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as Resource['kind'] })} className={inputCls}>{KINDS_RES.map((k) => <option key={k}>{k}</option>)}</select></Field>
          <Field label="Status"><select value={f.done ? 'done' : 'todo'} onChange={(e) => setF({ ...f, done: e.target.value === 'done' })} className={inputCls}><option value="todo">To do</option><option value="done">Done</option></select></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Course"><select value={f.course_id} onChange={(e) => setF({ ...f, course_id: e.target.value })} className={inputCls}><option value="">None</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></Field>
          <Field label="Camp"><input type="number" min={1} max={50} value={f.camp} disabled={!f.course_id} onChange={(e) => setF({ ...f, camp: e.target.value })} className={inputCls + ' disabled:opacity-50'} /></Field>
        </div>
      </div>
      <div className="mt-5 flex gap-2">
        <button type="button" onClick={remove} className={btnGhost + ' !min-h-12'}>Delete</button>
        <button disabled={!ok} className={btnCls + ' flex-1'}>Save</button>
      </div>
    </Sheet>
  );
}

function EditSession({ session: x, onClose }: { session: Session; onClose: () => void }) {
  const courses = useRows<Course>('courses', { order: 'created_at' }) ?? [];
  const [f, setF] = useState({ topic: x.topic, minutes: String(x.minutes), course_id: x.course_id ?? '', at: local(x.started_at) });
  const ok = f.topic.trim() !== '' && +f.minutes >= 1 && +f.minutes <= 720 && !!f.at && f.at <= local(new Date().toISOString());
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (ok && (await act(supabase.from('study_sessions').update({ topic: f.topic.trim(), minutes: Math.round(+f.minutes), course_id: f.course_id || null, started_at: iso(f.at) }).eq('id', x.id), 'Session saved',
      () => supabase.from('study_sessions').update({ topic: x.topic, minutes: x.minutes, course_id: x.course_id, started_at: x.started_at }).eq('id', x.id)))) onClose();
  }
  async function remove() {
    if (await act(supabase.from('study_sessions').delete().eq('id', x.id), 'Session deleted', () => supabase.from('study_sessions').insert(x))) onClose();
  }
  return (
    <Sheet title="Edit session" onClose={onClose} onSubmit={save}>
      <div className="mt-4 grid gap-3">
        <Field label="Topic"><input value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })} maxLength={500} required className={inputCls} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Minutes"><input type="number" min={1} max={720} step={1} inputMode="numeric" value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} required className={inputCls} /></Field>
          <Field label="Course"><select value={f.course_id} onChange={(e) => setF({ ...f, course_id: e.target.value })} className={inputCls}><option value="">None</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></Field>
        </div>
        <Field label="Started"><input type="datetime-local" value={f.at} max={local(new Date().toISOString())} onChange={(e) => setF({ ...f, at: e.target.value })} required className={inputCls} /></Field>
      </div>
      <div className="mt-5 flex gap-2">
        <button type="button" onClick={remove} className={btnGhost + ' !min-h-12'}>Delete</button>
        <button disabled={!ok} className={btnCls + ' flex-1'}>Save session</button>
      </div>
    </Sheet>
  );
}

const MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snack'] as const;

function EditMeal({ meal: m, onClose }: { meal: Meal; onClose: () => void }) {
  const [f, setF] = useState({ kind: m.kind, healthy: m.healthy, kcal: m.kcal == null ? '' : String(m.kcal), protein: m.protein == null ? '' : String(m.protein), note: m.note ?? '', at: local(m.eaten_at) });
  const num = (v: string) => (v.trim() === '' ? null : Math.round(+v));
  const tonight = local(new Date().toISOString()).slice(0, 10) + 'T23:59';
  const ok = !!f.at && f.at <= tonight && [f.kcal, f.protein].every((v) => v.trim() === '' || +v >= 0);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (ok && (await act(supabase.from('meals').update({ kind: f.kind, healthy: f.healthy, kcal: num(f.kcal), protein: num(f.protein), note: f.note.trim() || null, eaten_at: iso(f.at) }).eq('id', m.id), 'Meal saved',
      () => supabase.from('meals').update({ kind: m.kind, healthy: m.healthy, kcal: m.kcal, protein: m.protein, note: m.note, eaten_at: m.eaten_at }).eq('id', m.id)))) onClose();
  }
  async function remove() {
    if (await act(supabase.from('meals').delete().eq('id', m.id), `${m.kind} removed`, () => supabase.from('meals').insert(m))) onClose();
  }
  return (
    <Sheet title="Edit meal" onClose={onClose} onSubmit={save}>
      <div className="mt-4 grid gap-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Meal"><select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as Meal['kind'] })} className={inputCls}>{MEALS.map((k) => <option key={k}>{k}</option>)}</select></Field>
          <Field label="Healthy or junk"><select value={f.healthy ? 'h' : 'j'} onChange={(e) => setF({ ...f, healthy: e.target.value === 'h' })} className={inputCls}><option value="h">Healthy</option><option value="j">Junk</option></select></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Calories"><input type="number" min={0} max={20000} inputMode="numeric" value={f.kcal} onChange={(e) => setF({ ...f, kcal: e.target.value })} placeholder="Optional" className={inputCls} /></Field>
          <Field label="Protein (g)"><input type="number" min={0} max={2000} inputMode="numeric" value={f.protein} onChange={(e) => setF({ ...f, protein: e.target.value })} placeholder="Optional" className={inputCls} /></Field>
        </div>
        <Field label="What you ate"><input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={500} placeholder="Optional" className={inputCls} /></Field>
        <Field label="When"><input type="datetime-local" value={f.at} max={tonight} onChange={(e) => setF({ ...f, at: e.target.value })} required className={inputCls} /></Field>
      </div>
      <div className="mt-5 flex gap-2">
        <button type="button" onClick={remove} className={btnGhost + ' !min-h-12'}>Delete</button>
        <button disabled={!ok} className={btnCls + ' flex-1'}>Save meal</button>
      </div>
    </Sheet>
  );
}

/** Put away any amount (deposit = null), or fix one already made. */
function EditDeposit({ deposit: d, goalId, onClose }: { deposit: Deposit | null; goalId: string | null; onClose: () => void }) {
  const goals = useRows<Goal>('savings_goals') ?? [];
  const cur = useProfile()?.currency ?? '', today = local(new Date().toISOString()).slice(0, 10);
  const [f, setF] = useState({ amount: d ? String(d.amount) : '', goal_id: d ? d.goal_id ?? '' : goalId ?? '', day: (d ? local(d.created_at) : local(new Date().toISOString())).slice(0, 10) });
  const ok = +f.amount > 0 && +f.amount < 1e9 && !!f.day && f.day <= today;
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!ok) return;
    const at = new Date(d?.created_at ?? Date.now()), [y, m, day] = f.day.split('-').map(Number);
    at.setFullYear(y, m - 1, day);
    const row = { amount: +f.amount, goal_id: f.goal_id || null, created_at: at.toISOString() };
    const name = goals.find((g) => g.id === row.goal_id)?.name;
    if (!d) {
      const id = crypto.randomUUID();
      if (await act(supabase.from('savings_deposits').insert({ id, ...row }), `Put away ${money(row.amount, cur)}${name ? ' for ' + name : ''}`, () => supabase.from('savings_deposits').delete().eq('id', id))) onClose();
    } else if (await act(supabase.from('savings_deposits').update(row).eq('id', d.id), 'Deposit saved',
      () => supabase.from('savings_deposits').update({ amount: d.amount, goal_id: d.goal_id, created_at: d.created_at }).eq('id', d.id))) onClose();
  }
  async function remove() {
    if (d && (await act(supabase.from('savings_deposits').delete().eq('id', d.id), 'Deposit removed', () => supabase.from('savings_deposits').insert(d)))) onClose();
  }
  return (
    <Sheet title={d ? 'Edit deposit' : 'Put money away'} onClose={onClose} onSubmit={save}>
      <div className="mt-4 grid gap-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label={`Amount (${cur})`}><input type="number" min={0.01} step="any" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required autoFocus={!d} className={inputCls} /></Field>
          <Field label="Date"><input type="date" value={f.day} max={today} onChange={(e) => setF({ ...f, day: e.target.value })} required className={inputCls} /></Field>
        </div>
        <Field label="For"><select value={f.goal_id} onChange={(e) => setF({ ...f, goal_id: e.target.value })} className={inputCls}><option value="">This month’s target only</option>{goals.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></Field>
      </div>
      <div className="mt-5 flex gap-2">
        {d && <button type="button" onClick={remove} className={btnGhost + ' !min-h-12'}>Delete</button>}
        <button disabled={!ok} className={btnCls + ' flex-1'}>{d ? 'Save deposit' : 'Put away'}</button>
      </div>
    </Sheet>
  );
}
