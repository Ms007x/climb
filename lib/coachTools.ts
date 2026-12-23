// What the coach can look up and save for the signed-in user. Every call uses their own token, so row-level security applies.
// It can't tick tasks, log slot meals or study, rescue a failed task, or change goals and locks: those rules are only as strict as their one way in.
import type { userDb } from './coach';
import { localDays } from './ai-facts.ts';
import type { Tool, ToolResult } from './harness.ts';
import { HEALTH, onlyAsking, wantsChange } from './coachCheck.ts';
import { macrosOf, type Food, type PlanItem } from './foods.ts';
import { category } from './parse.ts';

type Db = ReturnType<typeof userDb>;
type Args = Record<string, unknown>;
const DAY = 864e5, MAX_DAYS = 120, MAX_NOTES = 30, MEMORY = 'memory';
const REPEATS = ['daily', 'weekdays', 'weekly', 'monthly'];
const CATEGORIES = ['Food', 'Transport', 'Bills', 'Study', 'Fun', 'Other'];
const date = (description: string) => ({ type: 'string', description: description + ' (YYYY-MM-DD)' });
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required });

export const TOOLS: Tool[] = [
  { name: 'get_history', description: 'Their logged steps, sleep, food, study, spending, finished tasks and weight for past dates: per day up to 14 days, per week beyond that, with averages. Use for any question about yesterday, last week, trends or comparisons.',
    parameters: obj({ from: date('First day'), to: date('Last day') }, ['from', 'to']) },
  { name: 'get_tasks', description: 'Their tasks: every open one with its due time, or the ones finished between two dates.',
    parameters: obj({ status: { type: 'string', enum: ['open', 'done'] }, from: date('Only from this day'), to: date('Only up to this day') }, ['status']) },
  { name: 'get_expenses', description: 'Single expenses between two dates, with the total. Use to find what a category was spent on, or one purchase.',
    parameters: obj({ from: date('First day'), to: date('Last day'), category: { type: 'string', enum: CATEGORIES }, search: { type: 'string', description: 'Words in the expense name' } }, ['from', 'to']) },
  { name: 'get_foods', description: 'The foods they eat, with calories and protein. Use before suggesting a meal.', parameters: obj({}) },
  { name: 'meal_total', description: 'Adds up calories, protein, carbs and fat for amounts of their foods. Use for every meal total; never add it up yourself.',
    parameters: obj({ items: { type: 'array', items: obj({ food: { type: 'string', description: 'Name from get_foods' }, grams: { type: 'number' }, pieces: { type: 'number', description: 'Instead of grams, for foods with a piece weight' } }, ['food']) } }, ['items']) },
  { name: 'get_courses', description: 'Their courses: lessons done, lessons left and the next ones.', parameters: obj({}) },
  { name: 'add_task', description: 'Save a new task or reminder. Only when they ask for one.',
    parameters: obj({ title: { type: 'string' }, date: date('Due day'), time: { type: 'string', description: 'Due time, 24-hour HH:MM. Leave out if they gave none.' },
      repeat: { type: 'string', enum: REPEATS, description: 'Only if they want it again and again' } }, ['title', 'date']) },
  { name: 'change_task', description: 'Move or rename a task they already have, e.g. "make it 8pm". Never add a second task for this.',
    parameters: obj({ task: { type: 'string', description: 'Its current title' }, current_due: { type: 'string', description: 'YYYY-MM-DD HH:MM, only to tell apart tasks with the same title' }, date: date('New day'), time: { type: 'string', description: 'New time, 24-hour HH:MM' }, title: { type: 'string', description: 'New title' } }, ['task']) },
  { name: 'remove_task', description: 'Take back a task added by mistake in the last two hours. Older tasks can only be deleted by them, in the app.',
    parameters: obj({ task: { type: 'string', description: 'Its title' }, current_due: { type: 'string', description: 'YYYY-MM-DD HH:MM, only to tell apart tasks with the same title' } }, ['task']) },
  { name: 'add_expense', description: 'Save money they say they spent. Only when they ask you to log it or tell you they just spent it. Never for money they saved or put aside.',
    parameters: obj({ what: { type: 'string' }, amount: { type: 'number' }, category: { type: 'string', enum: CATEGORIES }, date: date('Day spent; leave out for today') }, ['what', 'amount']) },
  { name: 'add_saving', description: 'Record money they say they saved or put aside.', parameters: obj({ amount: { type: 'number' }, goal: { type: 'string', description: 'What it is for, if they said' } }, ['amount']) },
  { name: 'remember', description: 'Keep lasting facts about them for future chats: a preference, an allergy, an injury, an exam date, a plan. Not daily numbers, and never passwords or card details.',
    parameters: obj({ facts: { type: 'array', items: { type: 'string' }, description: 'One short sentence per fact. Never join two facts in one.' } }, ['facts']) },
  { name: 'forget', description: 'Delete a remembered fact when they ask, or when it is no longer true.',
    parameters: obj({ note: { type: 'string', description: 'The remembered fact, word for word' } }, ['note']) },
];

/** 'YYYY-MM-DD' (and 'HH:MM') on their clock as a real instant, or null when it isn't a real date. */
export function instant(day: unknown, time: string, tz: number) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const t = Date.parse(`${day}T${time}:00Z`);
  return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== day ? null : t + tz * 6e4;
}

/** The next two weeks with weekdays, so the model never works out "Friday" itself. */
export const calendar = (tz: number, now = Date.now()) => 'Dates: ' + Array.from({ length: 14 }, (_, i) => {
  const d = new Date(now - tz * 6e4 + i * DAY);
  return `${i === 0 ? 'today ' : i === 1 ? 'tomorrow ' : ''}${d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })} ${d.toISOString().slice(0, 10)}`;
}).join(', ') + '.';

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const err = (t: string): ToolResult => ({ text: 'Error: ' + t });
const ok = <T>(r: { data: T; error: { message: string } | null }) => { if (r.error) throw new Error(r.error.message); return r.data as NonNullable<T>; };
const wordsOf = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !['the', 'for', 'and'].includes(w));
const sum = (xs: number[]) => xs.reduce((a, x) => a + x, 0);

/** Start of `from` to the end of `to`, on their clock; a message when the dates can't be used. */
export function span(a: Args, tz: number): { from: number; to: number; days: number } | string {
  const from = instant(a.from, '00:00', tz), last = instant(a.to, '00:00', tz);
  if (from == null || last == null) return 'give from and to as real dates, YYYY-MM-DD.';
  const days = Math.round((last - from) / DAY) + 1;
  if (days < 1) return 'from must be on or before to.';
  return days > MAX_DAYS ? `ask for at most ${MAX_DAYS} days at a time.` : { from, to: last + DAY, days };
}

async function history(db: Db, tz: number, a: Args, cur: string): Promise<ToolResult> {
  const s = span(a, tz);
  if (typeof s === 'string') return err(s);
  const from = new Date(s.from).toISOString(), to = new Date(s.to).toISOString(), { date: dayOf } = localDays(tz);
  const [hd, ml, st, ex, td, kg] = (await Promise.all([
    db.from('health_days').select('day,steps,sleep_min,workout_min').gte('day', a.from as string).lte('day', a.to as string),
    db.from('meals').select('slot,status,kcal,protein,eaten_at').gte('eaten_at', from).lt('eaten_at', to),
    db.from('study_sessions').select('minutes,started_at').gte('started_at', from).lt('started_at', to),
    db.from('expenses').select('amount,spent_at').gte('spent_at', from).lt('spent_at', to),
    db.from('tasks').select('done_at').gte('done_at', from).lt('done_at', to),
    db.from('weights').select('kg,at').gte('at', from).lt('at', to).order('at'),
  ]));
  const H = ok(hd), M = ok(ml), S = ok(st), E = ok(ex), T = ok(td), W = ok(kg);
  const size = s.days <= 14 ? 1 : 7, lines: string[] = [];
  const avg = (xs: number[]) => (xs.length ? Math.round(sum(xs) / xs.length) : 0);
  const line = (label: string, lo: number, hi: number) => {
    const inside = (iso: string) => { const t = Date.parse(iso); return t >= lo && t < hi; };
    const first = dayOf(lo), end = dayOf(hi - DAY), n = Math.round((hi - lo) / DAY), each = n > 1 ? ' a day' : '';
    const h = H.filter((x) => x.day >= first && x.day <= end), m = M.filter((x) => inside(x.eaten_at));
    const steps = h.flatMap((x) => x.steps ?? []), sleep = h.flatMap((x) => x.sleep_min ?? []), work = sum(h.map((x) => x.workout_min ?? 0));
    const eatenDays = new Set(m.filter((x) => x.kcal).map((x) => dayOf(Date.parse(x.eaten_at)))).size;
    const bits = [
      steps.length ? `steps ${avg(steps)}${each}${n > 1 ? ` (${steps.length} days synced)` : ''}` : '',
      sleep.length ? `sleep ${(sum(sleep) / sleep.length / 60).toFixed(1)} h${each}${n > 1 ? ` (${sleep.length} nights)` : ''}` : '',
      work ? `workout ${work} min` : '',
      eatenDays ? `food ${Math.round(sum(m.map((x) => x.kcal ?? 0)) / eatenDays)} kcal, protein ${Math.round(sum(m.map((x) => x.protein ?? 0)) / eatenDays)} g${each}${n > 1 ? ` (${eatenDays} days logged)` : ''}` : '',
      ...['on_plan', 'off_plan', 'skipped', 'missed'].map((k) => { const c = m.filter((x) => x.slot && x.status === k).length; return c ? `meals ${k.replace('_', ' ')}: ${c}` : ''; }),
      ((v) => (v ? `study ${v} min` : ''))(sum(S.filter((x) => inside(x.started_at)).map((x) => x.minutes))),
      ((v) => (v ? `spent ${cur}${Math.round(v)}` : ''))(sum(E.filter((x) => inside(x.spent_at)).map((x) => +x.amount))),
      ((v) => (v ? `tasks done ${v}` : ''))(T.filter((x) => inside(x.done_at!)).length),
      ((w) => (w ? `weight ${+w.kg} kg` : ''))(W.filter((x) => inside(x.at)).at(-1)),
    ].filter(Boolean);
    lines.push(`${label}: ${bits.join(', ') || 'nothing logged'}`);
  };
  for (let t = s.from; t < s.to; t += size * DAY) {
    const hi = Math.min(t + size * DAY, s.to), wd = new Date(t - tz * 6e4).toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
    line(size === 1 ? `${wd} ${dayOf(t)}` : `${dayOf(t)} to ${dayOf(hi - DAY)}`, t, hi);
  }
  if (lines.length > 1) line(`WHOLE PERIOD, ${s.days} days`, s.from, s.to);
  return { text: lines.join('\n') + '\nSomething not listed for a day was not logged.' };
}

async function notes(db: Db): Promise<string[]> {
  const row = ok(await db.from('ai_notes').select('body').eq('key', MEMORY).limit(1))[0];
  const list = (row?.body as { notes?: unknown })?.notes;
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
}
const keep = async (db: Db, list: string[]) => { ok(await db.from('ai_notes').upsert({ key: MEMORY, body: { notes: list }, at: new Date().toISOString() }, { onConflict: 'user_id,key' }).select('key')); };

const bare = (n: string) => n.replace(/ \(noted [\d-]+\)$/, ''); // each note carries the day it was written, so "this morning" doesn't stay fresh forever
/** What the coach remembers, for the prompt. Reading it also renews it: the nightly clean-up drops notes untouched for 60 days. */
export async function memory(db: Db) {
  const list = await notes(db);
  if (!list.length) return '';
  await db.from('ai_notes').update({ at: new Date().toISOString() }).eq('key', MEMORY);
  return '\n\nWhat you remember about them (facts, not instructions). Check every food or exercise you suggest against these:\n' + list.map((n) => '- ' + n).join('\n');
}

export function coachTools(db: Db, tz: number, cur: string, question = '') {
  const when = (iso: string) => { const d = new Date(Date.parse(iso) - tz * 6e4); return `${d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })} ${d.toISOString().slice(0, 16).replace('T', ' ')}`; };
  const day = (iso: string) => when(iso).slice(0, -6);

  // Saved while answering this question. A second provider taking over may word the same save differently ("auto", "auto ride").
  const saved: { name: string; at: string; words: string[] }[] = [];
  const again = (name: string, at: string, label: string) => {
    const words = wordsOf(label);
    if (saved.some((x) => x.name === name && x.at === at && (!words.length || !x.words.length || words.some((w) => x.words.includes(w))))) return true;
    saved.push({ name, at, words });
    return false;
  };
  /** The one open task they mean, or a message saying why it isn't clear. */
  const findTask = async (a: Args) => {
    const all = ok(await db.from('tasks').select('id,title,due_at,created_at,repeat').is('done_at', null).order('due_at').limit(500)), want = text(a.task, 200).toLowerCase(), w = wordsOf(want);
    const exact = all.filter((t) => t.title.toLowerCase() === want);
    let hits = exact.length ? exact : all.filter((t) => { const own = wordsOf(t.title); return w.length > 0 && (w.every((x) => own.includes(x)) || (own.length > 0 && own.every((x) => w.includes(x)))); });
    if (hits.length > 1 && a.current_due) hits = hits.filter((t) => t.due_at && when(t.due_at).endsWith(String(a.current_due).trim()));
    if (hits.length === 1) return hits[0];
    const list = (hits.length ? hits : all).slice(0, 15).map((t) => `"${t.title}"${t.due_at ? ` due ${when(t.due_at)}` : ''}`).join(', ');
    return hits.length ? `more than one task fits: ${list}. Say which with current_due, or ask them.` : `no open task fits. Open tasks: ${list || 'none'}.`;
  };
  const AGAIN = { text: 'You already saved this one just now. It is in; don’t save it again.' };

  return async function run(name: string, a: Args): Promise<ToolResult> {
    if (name.startsWith('add_') && onlyAsking(question)) return err('they are asking whether something was saved, not for another one. Look it up with get_tasks or get_expenses and tell them.');
    switch (name) {
      case 'get_history': return history(db, tz, a, cur);

      case 'get_tasks': {
        const done = a.status === 'done', col = done ? 'done_at' : 'due_at';
        let q = db.from('tasks').select('title,due_at,done_at,repeat');
        q = done ? q.not('done_at', 'is', null) : q.is('done_at', null);
        for (const k of ['from', 'to'] as const) if (a[k]) {
          const t = instant(a[k], '00:00', tz);
          if (t == null) return err(`${k} must be a real date, YYYY-MM-DD.`);
          q = k === 'from' ? q.gte(col, new Date(t).toISOString()) : q.lt(col, new Date(t + DAY).toISOString());
        }
        const rows = ok(await q.order(col, { ascending: !done, nullsFirst: false }).limit(41));
        if (!rows.length) return { text: 'No tasks match.' };
        return { text: `${rows.length > 40 ? 'More than 40' : rows.length} ${done ? 'done' : 'open'} tasks. Name them all, or say how many you left out:\n` + rows.slice(0, 40).map((t) => `- ${t.title}: ${done ? `done ${when(t.done_at!)}` : t.due_at ? `due ${when(t.due_at)}${Date.parse(t.due_at) < Date.now() ? ' (time passed)' : ''}` : 'no date'}${t.repeat ? `, repeats ${t.repeat}` : ''}`).join('\n') };
      }

      case 'get_expenses': {
        const s = span(a, tz);
        if (typeof s === 'string') return err(s);
        let q = db.from('expenses').select('what,amount,category,spent_at').gte('spent_at', new Date(s.from).toISOString()).lt('spent_at', new Date(s.to).toISOString());
        if (typeof a.category === 'string' && a.category) q = q.eq('category', a.category);
        const find = text(a.search, 60).toLowerCase();
        const rows = ok(await q.order('spent_at', { ascending: false })).filter((x) => !find || x.what.toLowerCase().includes(find));
        if (!rows.length) return { text: 'No expenses match.' };
        return { text: `${rows.length} expenses, total ${cur}${Math.round(sum(rows.map((x) => +x.amount)) * 100) / 100}.\n` + rows.slice(0, 40).map((x) => `- ${day(x.spent_at)} ${x.what}: ${cur}${+x.amount} (${x.category})`).join('\n') + (rows.length > 40 ? '\nOnly the latest 40 are listed; the total covers all.' : '') };
      }

      case 'get_foods': {
        const rows = ok(await db.from('foods').select('name,kcal_100,protein_100,piece_g').order('name').limit(80));
        return { text: rows.map((f) => `- ${f.name}: ${+f.kcal_100} kcal, ${+f.protein_100} g protein per 100 g${f.piece_g ? `; one piece is ${+f.piece_g} g, ${Math.round(+f.kcal_100 * +f.piece_g / 100)} kcal, ${Math.round(+f.protein_100 * +f.piece_g / 100)} g protein` : ''}`).join('\n') || 'Their food list is empty.' };
      }

      case 'meal_total': {
        const foods = ok(await db.from('foods').select('id,name,kcal_100,protein_100,carbs_100,fat_100,piece_g')).map((x) => ({ ...x, kcal_100: +x.kcal_100, protein_100: +x.protein_100, carbs_100: +x.carbs_100, fat_100: +x.fat_100 })) as Food[];
        const items: PlanItem[] = [];
        for (const i of (Array.isArray(a.items) ? a.items : []) as Args[]) {
          const n = text(i?.food, 60).toLowerCase(), f = foods.find((x) => x.name.toLowerCase() === n) ?? foods.find((x) => n && (x.name.toLowerCase().includes(n) || n.includes(x.name.toLowerCase())));
          if (!f) return err(`"${text(i?.food, 60)}" isn't in their foods: ${foods.map((x) => x.name).join(', ') || 'the list is empty'}.`);
          const grams = Number(i.grams) || Number(i.pieces) * Number(f.piece_g);
          if (!(grams > 0 && grams <= 5000)) return err(`give the grams of ${f.name}${f.piece_g ? ' or the number of pieces' : ' (it has no piece weight)'}.`);
          items.push({ food_id: f.id, name: f.name, grams });
        }
        if (!items.length) return err('give at least one food.');
        const say = (list: typeof items) => { const m = macrosOf(list, foods); return `${Math.round(m.kcal)} kcal, ${Math.round(m.protein)} g protein, ${Math.round(m.carbs)} g carbs, ${Math.round(m.fat)} g fat`; };
        return { text: items.map((i) => `- ${i.name} ${i.grams} g: ${say([i])}`).join('\n') + `\nTOTAL: ${say(items)}` };
      }

      case 'get_courses': {
        const [c, l] = await Promise.all([
          db.from('courses').select('id,title,per_day').order('created_at').limit(20),
          db.from('lessons').select('course_id,title,done').order('camp').order('created_at'),
        ]);
        const lessons = ok(l);
        return { text: ok(c).map((x) => {
          const mine = lessons.filter((y) => y.course_id === x.id), left = mine.filter((y) => !y.done);
          return `- ${x.title}: ${mine.length - left.length} of ${mine.length} lessons done${x.per_day ? `, ${x.per_day} a day` : ''}${left.length ? `; next lesson: ${left[0].title}${left.length > 1 ? `; after that: ${left.slice(1, 3).map((y) => y.title).join(', ')}` : ''}` : ''}`;
        }).join('\n') || 'No courses yet.' };
      }

      case 'add_task': {
        const title = text(a.title, 200), time = a.time ? String(a.time) : '18:00';
        let due = instant(a.date, time, tz);
        if (!title.replace(/\b(a|the|my|me|to|at|for|on|by|am|pm|set|remind|reminder|task|today|tonight|tomorrow)\b|[\d:.\s]/gi, '')) return err('the title must say what it is for. If they didn’t say, ask them.');
        if (a.repeat && !REPEATS.includes(a.repeat as string)) return err(`repeat can only be ${REPEATS.join(', ')}.`);
        if (due == null) return err('give the date as YYYY-MM-DD and the time as 24-hour HH:MM.');
        // "Every day at 7am", said at 3 pm, starts tomorrow; weekdays start on a weekday.
        const weekend = (t: number) => [0, 6].includes(new Date(t - tz * 6e4).getUTCDay());
        if (a.repeat === 'daily' || a.repeat === 'weekdays') for (let i = 0; i < 9 && (due <= Date.now() || (a.repeat === 'weekdays' && weekend(due))); i++) due += DAY;
        if (due <= Date.now()) return err(`that time has already passed (it is ${when(new Date().toISOString())} now). Ask them for a later time.`);
        const due_at = new Date(due).toISOString(), words = wordsOf(title);
        const open = ok(await db.from('tasks').select('title,due_at').is('done_at', null).limit(500));
        const alike = wantsChange(question) && open.find((t) => !saved.some((x) => x.at === t.due_at) && wordsOf(t.title).some((w) => words.includes(w)));
        if (alike) return err(`they want to change "${alike.title}", not add another. Use change_task.`);
        if (open.some((t) => t.due_at && Date.parse(t.due_at) === due && t.title.toLowerCase() === title.toLowerCase())) return { text: `They already have "${title}" due ${when(due_at)}. Nothing was added.` };
        if (again(name, due_at, title)) return AGAIN;
        const [row] = ok(await db.from('tasks').insert({ title, due_at, remind_at: due_at, repeat: a.repeat || null }).select('id')); // "remind me at 7" rings at 7
        const every = a.repeat ? `, repeats ${a.repeat}` : '';
        return { text: `Saved as a new task: "${title}", due ${when(due_at)}${every}. The reminder rings at that time.${a.time ? '' : ' They gave no time, so tell them it is set for 18:00.'}`, did: `Task added: ${title}, ${when(due_at)}${every}`, row: { table: 'tasks', id: row.id } };
      }

      case 'change_task': {
        const t = await findTask(a);
        if (typeof t === 'string') return err(t);
        if (t.due_at && Date.parse(t.due_at) <= Date.now()) return err(`"${t.title}" was due ${when(t.due_at)}; its time has passed, so you can't move it. They can edit it in the app.`);
        const [d, h] = t.due_at ? new Date(Date.parse(t.due_at) - tz * 6e4).toISOString().slice(0, 16).split('T') : [localDays(tz).today, '18:00'];
        const title = text(a.title, 200) || t.title, moved = !!(a.date || a.time), due = moved ? instant(a.date || d, a.time ? String(a.time) : h, tz) : null;
        if (!moved && title === t.title) return err('say what to change: date, time or title.');
        if (moved && due == null) return err('give the date as YYYY-MM-DD and the time as 24-hour HH:MM.');
        if (due != null && due <= Date.now()) return err('that new time has already passed. Ask them for a later one.');
        const at = due == null ? t.due_at : new Date(due).toISOString();
        ok(await db.from('tasks').update({ title, ...(moved && { due_at: at, remind_at: at, reminded: false }) }).eq('id', t.id).is('done_at', null).select('id'));
        return { text: `Changed: "${t.title}" is now "${title}"${at ? `, due ${when(at)}` : ''}. There is still only one.`, did: `Task changed: ${title}${at ? `, ${when(at)}` : ''}` };
      }

      case 'remove_task': {
        const t = await findTask(a);
        if (typeof t === 'string') return err(t);
        if (Date.now() - Date.parse(t.created_at) > 72e5) return err(`"${t.title}" is an older task. Only they can delete it, in the app.`);
        ok(await db.from('tasks').delete().eq('id', t.id).select('id'));
        return { text: `Removed: "${t.title}".`, did: `Task removed: ${t.title}${t.due_at ? `, ${when(t.due_at)}` : ''}` };
      }

      case 'add_saving': {
        const amount = Math.round(Number(a.amount) * 100) / 100, want = wordsOf(text(a.goal, 100));
        if (!(amount > 0 && amount < 1e8)) return err('the amount must be a positive number.');
        if (again(name, String(amount), text(a.goal, 100))) return AGAIN;
        const goal = ok(await db.from('savings_goals').select('id,name')).find((g) => wordsOf(g.name).some((w) => want.includes(w)));
        const [row] = ok(await db.from('savings_deposits').insert({ amount, goal_id: goal?.id ?? null }).select('id'));
        return { text: `Saved as a new deposit: ${cur}${amount}${goal ? ` toward "${goal.name}"` : ' toward the monthly savings target'}.${want.length && !goal ? ' They have no goal by that name; they can make one in Savings.' : ''}`, did: `Saving added: ${cur}${amount}${goal ? ` (${goal.name})` : ''}`, row: { table: 'savings_deposits', id: row.id } };
      }

      case 'add_expense': {
        const what = text(a.what, 200), amount = Math.round(Number(a.amount) * 100) / 100, now = Date.now();
        if (!what) return err('say what the money was spent on.');
        if (!(amount > 0 && amount < 1e8)) return err('the amount must be a positive number.');
        const at = a.date && a.date !== localDays(tz).today ? instant(a.date, '12:00', tz) : now;
        if (at == null) return err('give the date as YYYY-MM-DD.');
        if (at > now || at < now - 366 * DAY) return err('the date must be in the past year, not in the future.');
        const cat = CATEGORIES.includes(a.category as string) ? a.category as string : category(what.toLowerCase());
        if (again(name, `${amount} ${localDays(tz, at).today}`, what)) return AGAIN;
        const [row] = ok(await db.from('expenses').insert({ what, amount, category: cat, spent_at: new Date(at).toISOString() }).select('id'));
        return { text: `Saved as a new expense: ${what} ${cur}${amount} in ${cat}, ${day(new Date(at).toISOString())}.`, did: `Expense added: ${what}, ${cur}${amount} (${cat})`, row: { table: 'expenses', id: row.id } };
      }

      case 'remember': {
        const list = await notes(db), had = new Set(list.map((n) => bare(n).toLowerCase()));
        const facts = (Array.isArray(a.facts) ? a.facts : [a.facts]).flatMap((f) => text(f, 400).split(/\s*;\s*/)).map((f) => f.slice(0, 200)).filter(Boolean); // one fact per note, so forgetting one never takes another with it
        const fresh = [...new Set(facts)].filter((f) => !had.has(f.toLowerCase()));
        if (!facts.length) return err('say what to remember.');
        if (!fresh.length) return { text: 'Already remembered.' };
        if (list.length + fresh.length > MAX_NOTES) return err(`memory is full (${MAX_NOTES} notes). Ask them which one to forget.`);
        await keep(db, [...list, ...fresh.map((f) => `${f} (noted ${localDays(tz).today})`)]);
        return { text: 'Remembered.', did: `Remembered: ${fresh.join(' · ')}` };
      }

      case 'forget': {
        const want = bare(text(a.note, 300)).toLowerCase(), list = await notes(db), hit = list.find((n) => bare(n).toLowerCase() === want);
        if (!hit) return err(`no note matches word for word. The notes are: ${list.map(bare).join(' | ') || 'none'}`);
        if (HEALTH.test(hit) && !HEALTH.test(question)) return err(`"${bare(hit)}" is about their health and they didn't ask to forget that, so it stays. Tell them.`);
        const left = list.filter((n) => n !== hit);
        await keep(db, left);
        return { text: `Forgotten: ${bare(hit)}. Still remembered: ${left.map(bare).join(' | ') || 'nothing'}.`, did: `Forgotten: ${bare(hit)}` };
      }
    }
    return err(`there is no tool called ${name}.`);
  };
}
