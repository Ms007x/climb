// Backend checks: account isolation, ownership-safe links, goal rules, reminders firing by themselves.
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { coachTools, memory } from '../lib/coachTools.ts';
const env = Object.fromEntries(readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const URL_ = env.NEXT_PUBLIC_SUPABASE_URL, KEY = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const fails = []; const check = (ok, name) => { console.log(ok ? 'ok   ' : 'FAIL ', name); if (!ok) fails.push(name); };
const user = async () => {
  const c = createClient(URL_, KEY, { auth: { persistSession: false } });
  const { error } = await c.auth.signUp({ email: `be${Date.now()}${Math.random().toString(36).slice(2, 6)}@example.com`, password: 'rope-up-123' });
  if (error) throw error; return c;
};
const A = await user(), B = await user();
const anon = createClient(URL_, KEY, { auth: { persistSession: false } });

const { data: course } = await A.from('courses').insert({ title: 'A course' }).select().single();
const { data: goal } = await A.from('savings_goals').insert({ name: 'A goal', target: 100 }).select().single();
const { data: task } = await A.from('tasks').insert({ title: 'A secret task' }).select().single();
check(course && goal && task, 'A can create rows');

check((await B.from('tasks').select('*')).data.length === 0, 'B sees none of A’s tasks');
check((await B.from('tasks').select('*').eq('id', task.id)).data.length === 0, 'B can’t fetch A’s task by id');
check((await B.from('tasks').update({ title: 'hacked' }).eq('id', task.id).select()).data.length === 0, 'B can’t change A’s task');
await B.from('tasks').delete().eq('id', task.id);
check((await A.from('tasks').select('title').eq('id', task.id)).data[0]?.title === 'A secret task', 'B can’t delete A’s task');
check(!!(await B.from('tasks').insert({ title: 'x', user_id: (await A.auth.getUser()).data.user.id })).error, 'B can’t create rows as A');
check(!!(await B.from('lessons').insert({ course_id: course.id, title: 'sneaky' })).error, 'B can’t attach a lesson to A’s course');
check(!!(await B.from('study_sessions').insert({ course_id: course.id, minutes: 5 })).error, 'B can’t log study against A’s course');
check(!!(await B.from('savings_deposits').insert({ goal_id: goal.id, amount: 5 })).error, 'B can’t deposit into A’s goal');
const anonRead = await anon.from('tasks').select('*');
check(!!anonRead.error || anonRead.data.length === 0, 'signed-out visitors see nothing');
check((await anon.from('profiles').select('*')).data?.length ? false : true, 'signed-out visitors see no profiles');

check(!!(await A.from('profiles').update({ water_goal: 0 }).eq('id', (await A.auth.getUser()).data.user.id)).error, 'database rejects a water goal of 0');
check(!!(await A.from('profiles').update({ currency: 'DOLLAR' }).eq('id', (await A.auth.getUser()).data.user.id)).error, 'database rejects a long currency');
check(!(await A.from('lessons').insert({ course_id: course.id, title: 'own lesson' })).error, 'A can attach a lesson to own course');
await A.from('courses').delete().eq('id', course.id);
check((await A.from('lessons').select('*')).data.length === 0, 'deleting a course removes its lessons');

const tick = await fetch((process.env.BASE || 'http://localhost:3000') + '/api/push/tick', { method: 'POST' });
check(tick.status === 401, 'reminder route refuses calls without the secret');

// The native app calls the server from capacitor://localhost: only its own origin, only the routes it needs.
const preflight = (path) => fetch((process.env.BASE || 'http://localhost:3000') + path, { method: 'OPTIONS', headers: { Origin: 'capacitor://localhost', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' } });
const allowed = async (path) => { const r = await preflight(path); return r.ok && r.headers.get('access-control-allow-origin') === 'capacitor://localhost' && /authorization/i.test(r.headers.get('access-control-allow-headers') ?? ''); };
check((await Promise.all(['/api/coach', '/api/ai', '/api/meal', '/api/study'].map(allowed))).every(Boolean), 'the native app may call the coach, AI, meal and study routes');
check((await Promise.all(['/api/health', '/api/lock', '/api/push/tick', '/api/push/test'].map(async (p) => (await preflight(p)).headers.get('access-control-allow-origin')))).every((x) => x === null), 'no other route is opened to other origins');

// The coach's tools, run as A and B against the real database (no AI involved).
const TZ = new Date().getTimezoneOffset(), ymd = (n) => new Date(Date.now() - TZ * 6e4 + n * 864e5).toISOString().slice(0, 10);
const runA = coachTools(A, TZ, '₹'), runB = coachTools(B, TZ, '₹');
const added = await runA('add_task', { title: 'Pay rent', date: ymd(2), time: '09:30' });
const rent = (await A.from('tasks').select('due_at,remind_at,done_at').eq('title', 'Pay rent')).data;
check(added.did && rent.length === 1 && new Date(rent[0].due_at).getHours() === 9 && rent[0].due_at === rent[0].remind_at, 'coach adds a task at the local time, and the reminder rings then');
check(!(await runA('add_task', { title: 'pay rent', date: ymd(2), time: '09:30' })).did, 'coach doesn’t add the same task twice');
check((await runA('add_task', { title: 'Too late', date: ymd(-1) })).text.startsWith('Error'), 'coach refuses a task in the past');
check((await runA('get_tasks', { status: 'open', from: ymd(1), to: ymd(3) })).text.includes('Pay rent'), 'coach finds a later task');
check(!(await runB('get_tasks', { status: 'open' })).text.includes('Pay rent'), 'B’s coach can’t see A’s tasks');
const biryani = await runA('add_expense', { what: 'Biryani', amount: 350 }); await runA('add_expense', { what: 'Metro ticket', amount: 60, date: ymd(-1) });
check((await runA('get_expenses', { from: ymd(-7), to: ymd(0) })).text.startsWith('2 expenses, total ₹410'), 'coach logs and totals expenses');
check((await runA('get_expenses', { from: ymd(-7), to: ymd(0), search: 'metro' })).text.includes('(Transport)'), 'coach picks the category and searches by name');
// Undo in the chat deletes the row the "✓" line names, as the signed-in user.
await B.from('expenses').delete().eq('id', biryani.row.id);
check((await A.from('expenses').select('what').eq('id', biryani.row.id)).data[0]?.what === 'Biryani', 'an added expense names its row, and B can’t undo it');
const slip = await runA('add_expense', { what: 'Biryani', amount: 350 }), copy = slip.row ?? (await coachTools(A, TZ, '₹')('add_expense', { what: 'Biryani', amount: 350 })).row;
await A.from('expenses').delete().eq('id', copy.id);
check((await A.from('expenses').select('id').eq('what', 'Biryani')).data.map((x) => x.id).join() === biryani.row.id, 'undoing a duplicate removes only that one');
const before = (await A.from('expenses').select('id')).data.length, twice = coachTools(A, TZ, '₹');
await twice('add_expense', { what: 'auto', amount: 250 }); await twice('add_expense', { what: 'Auto ride', amount: 250, category: 'Transport', date: ymd(0) }); await twice('add_expense', { what: 'lunch', amount: 250 });
check((await A.from('expenses').select('id')).data.length === before + 2, 'coach saves a reworded repeat once, and a different expense of the same amount too');
await A.from('expenses').delete().eq('amount', 250);
for (const amount of [-5, 0, NaN, 'lots']) check((await runA('add_expense', { what: 'x', amount })).text.startsWith('Error'), `coach refuses an expense of ${amount}`);
await A.from('study_sessions').insert({ minutes: 45, started_at: new Date(Date.now() - 864e5).toISOString() });
const week = (await runA('get_history', { from: ymd(-6), to: ymd(0) })).text;
check(week.split('\n').length === 9 && /WHOLE PERIOD.*study 45 min.*spent ₹410/.test(week), 'coach history: a line per day and a total');
check((await runA('get_history', { from: ymd(-59), to: ymd(0) })).text.split('\n').length === 11, 'coach history: long spans go by week');
await runA('add_task', { title: 'Take vitamin', date: ymd(0), time: '00:01', repeat: 'daily' }); // already passed today
const vit = (await A.from('tasks').select('repeat,due_at').eq('title', 'Take vitamin')).data[0];
check(vit?.repeat === 'daily' && new Date(vit.due_at) > new Date(), 'a daily reminder whose time has passed starts tomorrow');
check((await runA('add_task', { title: 'Reminder at 5 PM', date: ymd(1), time: '17:00' })).text.startsWith('Error'), 'coach refuses a task that doesn’t say what it’s for');
const fixer = coachTools(A, TZ, '₹', 'no wait, the rent one, make it 8pm');
check((await fixer('add_task', { title: 'Pay rent', date: ymd(2), time: '20:00' })).text.includes('change_task'), 'a change never becomes a second task');
await fixer('change_task', { task: 'pay rent', time: '20:00' });
const moved = (await A.from('tasks').select('due_at,remind_at').eq('title', 'Pay rent')).data;
check(moved.length === 1 && new Date(moved[0].due_at).getHours() === 20 && moved[0].due_at === moved[0].remind_at, 'coach moves the task and its reminder');
const { data: late } = await A.from('tasks').insert({ title: 'Library book', due_at: new Date(Date.now() - 2 * 864e5).toISOString() }).select().single();
check((await runA('change_task', { task: 'Library book', date: ymd(3) })).text.startsWith('Error') && (await A.from('tasks').select('due_at').eq('id', late.id)).data[0].due_at === late.due_at, 'coach can’t rescue a failed task');
await A.from('tasks').update({ created_at: new Date(Date.now() - 864e5).toISOString() }).eq('id', late.id);
check((await runA('remove_task', { task: 'Library book' })).text.startsWith('Error'), 'coach can’t delete an older task');
check((await runB('remove_task', { task: 'Take vitamin' })).text.startsWith('Error') && !!(await runA('remove_task', { task: 'Take vitamin' })).did, 'coach takes back its own fresh task; B’s coach can’t');
check((await coachTools(A, TZ, '₹', 'is the second one saved or not?')('add_expense', { what: 'Chai', amount: 20 })).text.startsWith('Error'), 'asking if it’s saved doesn’t save another');
await A.from('savings_goals').insert({ name: 'New laptop', target: 50000 });
const nExp = (await A.from('expenses').select('id')).data.length;
check((await runA('add_saving', { amount: 500, goal: 'laptop' })).did.includes('New laptop') && (await A.from('expenses').select('id')).data.length === nExp, 'coach records a saving as a deposit, not an expense');
await A.from('foods').insert([{ name: 'Roti', kcal_100: 297, protein_100: 9.8, piece_g: 40 }, { name: 'Boiled egg', kcal_100: 155, protein_100: 13, piece_g: 50 }]);
check(/TOTAL: 393 kcal, 21 g protein/.test((await runA('meal_total', { items: [{ food: 'roti', pieces: 2 }, { food: 'egg', pieces: 2 }] })).text), 'coach adds up a meal from their own foods');
await runA('remember', { facts: ['Allergic to peanuts; OS exam on 6 January'] });
await coachTools(A, TZ, '₹', 'exam got cancelled, forget the exam')('forget', { note: 'OS exam on 6 January' });
check((await memory(A)).includes('peanuts') && !(await memory(A)).includes('exam on'), 'forgetting one fact keeps the others');
check((await coachTools(A, TZ, '₹', 'forget the exam')('forget', { note: 'Allergic to peanuts' })).text.startsWith('Error') && (await memory(A)).includes('peanuts'), 'an allergy is never forgotten by accident');
await coachTools(A, TZ, '₹', 'forget my peanut allergy')('forget', { note: 'Allergic to peanuts' });
await runA('remember', { facts: ['Knee injury: no running'] });
check((await memory(A)).includes('Knee injury') && (await memory(B)) === '', 'coach remembers for A only');
check((await coachTools(A, TZ, '₹', 'forget my knee injury')('forget', { note: 'knee injury: no running' })).did && (await memory(A)) === '', 'coach forgets when asked');
for (const t of ['get_foods', 'get_courses']) check(!!(await runA(t, {})).text, `coach tool ${t} answers`);

// Repeats keep their date: tick a copy, look at the next one. Times are India's, whatever this machine's clock.
await A.from('profiles').update({ time_zone: 'Asia/Kolkata' }).eq('id', (await A.auth.getUser()).data.user.id);
const inIndia = (iso) => new Date(Date.parse(iso) + 330 * 6e4).toISOString().slice(0, 16), fromIndia = (s) => new Date(Date.parse(s + ':00Z') - 330 * 6e4).toISOString();
const nextOf = async (id, when) => { await A.from('tasks').update({ done_at: when }).eq('id', id); return (await A.from('tasks').select('id,due_at,remind_at').eq('spawned_from', id)).data[0]; };
const chain = async (repeat, start, times) => {
  let t = (await A.from('tasks').insert({ title: repeat + ' ' + start, repeat, due_at: fromIndia(start) }).select().single()).data; const out = [];
  for (let i = 0; i < times; i++) { t = await nextOf(t.id, t.due_at); out.push(inIndia(t.due_at).slice(5)); }
  return out.join(' ');
};
check((await chain('monthly', '2027-01-31T09:00', 4)) === '02-28T09:00 03-31T09:00 04-30T09:00 05-31T09:00', 'a monthly task on the 31st stays on the last day, not the 28th');
check((await chain('monthly', '2027-01-30T09:00', 2)) === '02-28T09:00 03-30T09:00' && (await chain('monthly', '2027-01-28T09:00', 2)) === '02-28T09:00 03-28T09:00', 'the 30th goes back to the 30th, and the 28th stays the 28th');
check((await chain('monthly', '2027-03-01T04:00', 2)) === '04-01T04:00 05-01T04:00', 'an early-morning monthly task on the 1st stays on the 1st');
check((await chain('weekdays', '2027-01-07T02:00', 3)) === '01-08T02:00 01-11T02:00 01-12T02:00' && (await chain('weekly', '2027-01-07T09:00', 2)) === '01-14T09:00 01-21T09:00', 'weekdays skip the weekend, weekly keeps its day');
const { data: gym } = await A.from('tasks').insert({ title: 'Gym', repeat: 'daily', due_at: fromIndia('2027-01-05T07:00') }).select().single();
const copy1 = await nextOf(gym.id, fromIndia('2027-01-09T08:00'));
check(inIndia(copy1.due_at) === '2027-01-10T07:00', 'a late tick jumps to the first date after it');
await A.from('tasks').update({ done_at: null }).eq('id', gym.id);
check((await A.from('tasks').select('id').eq('id', copy1.id)).data.length === 0, 'unticking takes back the untouched copy');
const copy2 = await nextOf(gym.id, fromIndia('2027-01-05T08:00'));
await A.from('tasks').update({ due_at: fromIndia('2027-01-20T07:00') }).eq('id', copy2.id);
await A.from('tasks').update({ done_at: null }).eq('id', gym.id);
check((await A.from('tasks').select('id').eq('id', copy2.id)).data.length === 1, 'unticking keeps a copy whose date you changed');

// Deleting a daily course and undoing it (the same calls as the course page) must not reset its quizzes. It is 8 in the morning for this person, when a daily course may be deleted.
{
  const Q = await user(), id = (await Q.auth.getUser()).data.user.id, svc = createClient(URL_, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const off = ((8 - new Date().getUTCHours() + 36) % 24) - 12, zone = off ? `Etc/GMT${off > 0 ? '-' : '+'}${Math.abs(off)}` : 'UTC';
  await Q.from('profiles').update({ time_zone: zone }).eq('id', id);
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: zone }).format(new Date()), token = (await Q.auth.getSession()).data.session.access_token;
  const status = async () => (await (await fetch((process.env.BASE || 'http://localhost:3000') + '/api/study', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: '{"action":"status"}' })).json()).courses;
  const make = async (title, passed) => {
    const c = (await Q.from('courses').insert({ title, per_day: 1 }).select().single()).data, l = (await Q.from('lessons').insert({ course_id: c.id, title: 'one' }).select().single()).data;
    const { error } = await svc.from('study_quizzes').insert({ user_id: id, course_id: c.id, day, lesson_ids: [l.id], questions: [], answers: [], score: passed ? 5 : 1, passed }); if (error) throw error;
    return [c, l];
  };
  const [failed, l1] = await make('Failed today', false), [done, l2] = await make('Passed today', true), before = await status();
  for (const [c, l] of [[failed, l1], [done, l2]]) {
    const gone = await Q.from('courses').delete().eq('id', c.id).select(); if (gone.data?.length !== 1) throw new Error('course not deleted: ' + gone.error?.message);
    await Q.from('courses').insert({ ...c, per_day: 0 }); await Q.from('lessons').insert(l); await Q.from('courses').update({ per_day: 1 }).eq('id', c.id);
  }
  const after = await status();
  check(before[failed.id]?.wait > 0 && after[failed.id]?.wait > 0 && !after[failed.id].passed, 'deleting a daily course and undoing it keeps the failed attempt and the wait');
  check(before[done.id]?.passed && after[done.id]?.passed === true, 'and keeps today’s pass');
  check(!(await Q.from('lessons').update({ done: true }).eq('id', l2.id)).error && !!(await Q.from('lessons').update({ done: true }).eq('id', l1.id)).error, 'the passed lesson can be ticked again, the failed one can’t');
  check(!(await Q.from('study_quizzes').select('*')).data?.length && !(await B.from('study_quizzes').select('*')).data?.length, 'nobody can read quizzes from the app');
  await svc.from('courses').update({ per_day: 0 }).eq('user_id', id); // the morning rule also stops the database removing an account with a daily course
  check(!(await svc.auth.admin.deleteUser(id)).error && (await svc.from('study_quizzes').select('id').eq('user_id', id)).data.length === 0, 'deleting the account removes its quizzes');
}

const { data: due } = await A.from('tasks').insert({ title: 'Reminder test', remind_at: new Date(Date.now() - 5000).toISOString() }).select().single();
let fired = false;
for (let i = 0; i < 16 && !fired; i++) { await new Promise((r) => setTimeout(r, 5000)); fired = (await A.from('tasks').select('reminded').eq('id', due.id)).data[0].reminded; }
check(fired, 'database fired the reminder by itself within 80 s');

console.log(fails.length ? `\n${fails.length} FAILED` : '\nall backend checks passed');
process.exitCode = fails.length ? 1 : 0;
