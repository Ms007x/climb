// Backend checks: account isolation, ownership-safe links, goal rules, reminders firing by themselves.
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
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

const { data: due } = await A.from('tasks').insert({ title: 'Reminder test', remind_at: new Date(Date.now() - 5000).toISOString() }).select().single();
let fired = false;
for (let i = 0; i < 16 && !fired; i++) { await new Promise((r) => setTimeout(r, 5000)); fired = (await A.from('tasks').select('reminded').eq('id', due.id)).data[0].reminded; }
check(fired, 'database fired the reminder by itself within 80 s');

console.log(fails.length ? `\n${fails.length} FAILED` : '\nall backend checks passed');
process.exitCode = fails.length ? 1 : 0;
