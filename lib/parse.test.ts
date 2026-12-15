import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guess, parse } from './parse.ts';

// Tuesday 1 Dec 2026, 10:00 local
const now = new Date(2026, 11, 1, 10, 0);

test('guess picks the right kind', () => {
  const cases: [string, string][] = [
    ['lunch 12.50', 'Expense'], ['coffee 4', 'Expense'], ['2 glasses water', 'Water'], ['save 20 laptop', 'Saving'],
    ['dinner pizza 800 kcal', 'Meal'], ['ate breakfast', 'Meal'], ['study react hooks 45m', 'Study'],
    ['submit report fri', 'Task'], ['gym 6-7pm', 'Block'], ['buy monitor', 'Task'], ['call mom at 5pm', 'Task']
  ];
  for (const [t, k] of cases) assert.equal(guess(t), k, t);
});

test('task with a weekday gets 18:00 and a reminder an hour before', () => {
  const p = parse('submit report fri', 'Task', now);
  assert.equal(p.row.title, 'Submit report');
  const due = new Date(p.row.due_at as string);
  assert.equal(due.getDay(), 5); assert.equal(due.getHours(), 18);
  assert.equal(new Date(p.row.remind_at as string).getHours(), 17);
});

test('"monitor" is not Monday', () => {
  assert.equal(parse('buy monitor', 'Task', now).row.due_at, null);
});

test('a past time today rolls to tomorrow', () => {
  const due = new Date(parse('call mom 9am', 'Task', now).row.due_at as string);
  assert.equal(due.getDate(), 2); assert.equal(due.getHours(), 9);
});

test('blocks', () => {
  const a = parse('gym 6-7pm', 'Block', now).row;
  assert.equal(new Date(a.starts_at as string).getHours(), 18);
  assert.equal(new Date(a.ends_at as string).getHours(), 19);
  const b = parse('lecture 11-1pm', 'Block', now).row;
  assert.equal(new Date(b.starts_at as string).getHours(), 11);
  assert.equal(new Date(b.ends_at as string).getHours(), 13);
  const c = parse('deep work 9:30-11:00 tomorrow', 'Block', now).row;
  assert.equal(c.title, 'Deep work');
  assert.equal(new Date(c.starts_at as string).getDate(), 2);
  assert.equal(new Date(c.starts_at as string).getMinutes(), 30);
  assert.equal(parse('gym', 'Block', now).ok, false);
});

test('study links a course and counts minutes', () => {
  const p = parse('study react hooks 1.5h', 'Study', now, { courses: [{ id: 'c1', name: 'React' }] });
  assert.equal(p.row.minutes, 90); assert.equal(p.row.course_id, 'c1'); assert.equal(p.row.topic, 'React hooks');
});

test('expense, meal, water, saving rows', () => {
  assert.deepEqual(parse('lunch 12.50', 'Expense', now).row, { what: 'Lunch', amount: 12.5, category: 'Food' });
  const meal = parse('dinner pizza 800 kcal', 'Meal', now).row;
  assert.equal(meal.kind, 'Dinner'); assert.equal(meal.healthy, false); assert.equal(meal.kcal, 800);
  assert.equal(parse('ate oats 20g protein', 'Meal', now).row.protein, 20);
  assert.equal(parse('2 glasses water', 'Water', now).row.glasses, 2);
  assert.deepEqual(parse('save 20 laptop', 'Saving', now, { goals: [{ id: 'g1', name: 'New laptop' }] }).row, { amount: 20, goal_id: 'g1' });
});

test('block lands on the picked day unless the text names one', () => {
  const sat = new Date(now); sat.setDate(sat.getDate() + 3);
  const p = parse('gym 6-7', 'Block', now, { day: sat });
  assert.equal(new Date(p.row.starts_at as string).getDate(), sat.getDate());
  assert.equal(new Date(p.row.starts_at as string).getHours(), 18);
  const t = parse('gym tomorrow 6-7', 'Block', now, { day: sat });
  assert.equal(new Date(t.row.starts_at as string).getDate(), new Date(now.getTime() + 864e5).getDate());
});

test('repeating tasks', () => {
  const d = parse('gym every day 7am', 'Task', now);
  assert.equal(d.row.repeat, 'daily'); assert.equal(d.row.title, 'Gym'); assert.ok(d.row.due_at);
  assert.equal(parse('team sync every monday 10am', 'Task', now).row.repeat, 'weekly');
  assert.equal(parse('team sync every monday 10am', 'Task', now).row.title, 'Team sync');
  assert.equal(parse('standup weekdays 9:30', 'Task', now).row.repeat, 'weekdays');
  assert.equal(parse('pay rent monthly', 'Task', now).row.repeat, 'monthly');
  assert.ok(parse('pay rent monthly', 'Task', now).row.due_at, 'a repeat gets a first date');
  assert.equal(parse('call mom', 'Task', now).row.repeat, null);
});

test('water chores are tasks, glasses are water', () => {
  assert.equal(guess('water plants every day 8pm'), 'Task');
  assert.equal(guess('water plants tomorrow'), 'Task');
  assert.equal(guess('2 glasses of water'), 'Water');
});

// Cases from the break test (Monday 14 Dec 2026, 11:00 local).
const mon = new Date(2026, 11, 14, 11, 0);
const at = (iso: unknown) => new Date(iso as string);

test('amounts: thousands, k, currency first, refunds', () => {
  assert.equal(parse('rent ₹1,200', 'Expense', mon).row.amount, 1200);
  assert.equal(parse('rent ₹1,200', 'Expense', mon).row.what, 'Rent');
  assert.equal(parse('uber 1,500', 'Expense', mon).row.amount, 1500);
  assert.equal(parse('lunch 12,50', 'Expense', mon).row.amount, 12.5);
  assert.equal(parse('flat 1,00,000', 'Expense', mon).row.amount, 100000);
  assert.equal(parse('laptop 1.2k', 'Expense', mon).row.amount, 1200);
  assert.equal(parse('save 1,500 laptop', 'Saving', mon).row.amount, 1500);
  assert.equal(parse('refund -500', 'Expense', mon).ok, false);
  assert.equal(parse('laptop 99999999999', 'Expense', mon).ok, false);
  for (const t of ['₹1,200 rent', 'laptop 1.2k', 'rent ₹1,200', 'paid water bill 500']) assert.equal(guess(t), 'Expense', t);
  assert.equal(parse('₹1,200 rent', 'Expense', mon).row.what, 'Rent');
});

test('water only means glasses drunk', () => {
  assert.equal(guess('water the plants'), 'Task');
  assert.equal(guess('drink water at 5pm'), 'Task');
  assert.equal(guess('500ml water'), 'Water');
  assert.equal(parse('500ml water', 'Water', mon).row.glasses, 2);
});

test('block ranges without am/pm', () => {
  const h = (t: string) => { const r = parse(t, 'Block', mon).row; return [at(r.starts_at).getHours(), at(r.ends_at).getHours()]; };
  assert.deepEqual(h('lunch 12-1'), [12, 13]);
  assert.deepEqual(h('meeting 11-1'), [11, 13]);
  assert.deepEqual(h('class 2pm-4'), [14, 16]);
  assert.deepEqual(h('gym 6-7'), [18, 19]);
  assert.equal(parse('x 25-26', 'Block', mon).ok, false);
});

test('study vs plans, and durations add up', () => {
  assert.equal(guess('read chapter 5 tomorrow 7pm'), 'Task');
  assert.equal(guess('submit course form friday'), 'Task');
  assert.equal(parse('study 2h 30m', 'Study', mon).row.minutes, 150);
  const c = [{ id: 'r', name: 'The Rust Book' }];
  assert.equal(parse('study the basics 20m', 'Study', mon, { courses: c }).row.course_id, null);
  assert.equal(parse('study rust traits 20m', 'Study', mon, { courses: c }).row.course_id, 'r');
});

test('times and dates', () => {
  assert.equal(guess('call mom at 5'), 'Task');
  assert.equal(at(parse('call mom at 5', 'Task', mon).row.due_at).getHours(), 17);
  const g = at(parse('gym at 6 30', 'Task', mon).row.due_at);
  assert.deepEqual([g.getHours(), g.getMinutes()], [18, 30]);
  assert.equal(parse('tomorrow 25:00 gym', 'Task', mon).ok, false);
  const nm = parse('next monday dentist', 'Task', mon);
  assert.equal(at(nm.row.due_at).getDate(), 21); assert.equal(nm.row.title, 'Dentist');
  const rep = at(parse('team sync every monday 10am', 'Task', mon).row.due_at);
  assert.equal(rep.getDate(), 21); assert.equal(rep.getHours(), 10);
  const late = new Date(2026, 11, 14, 20, 0);
  assert.ok(at(parse('call dad tonight', 'Task', late).row.due_at) > late);
  const sat = new Date(2026, 11, 19, 9, 0);
  assert.equal(at(parse('standup weekdays', 'Task', sat).row.due_at).getDay(), 1);
  assert.equal(parse('dinner 800 calories', 'Meal', mon).row.kcal, 800);
});
