import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guess, parse, webLink } from './parse.ts';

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

// Phrases a tester typed that came out wrong. Wednesday 23 Dec 2026, 16:10 local.
const wed = new Date(2026, 11, 23, 16, 10);
/** What the app would do with it: kind, title, and local "month-day hour:minute". */
const typed = (t: string) => { const k = guess(t), r = parse(t, k, wed), d = r.row.due_at ?? r.row.starts_at; const x = d ? at(d) : null; return [k, r.row.title ?? r.row.topic ?? r.row.what, x && `${x.getMonth() + 1}-${x.getDate()} ${x.toTimeString().slice(0, 5)}`]; };
test('times with a dot, dates by name or number, and weekdays that have gone', () => {
  assert.deepEqual(typed('call mom at 5.30pm'), ['Task', 'Call mom', '12-23 17:30']);
  assert.deepEqual(typed('submit form on 28 december 5pm'), ['Task', 'Submit form', '12-28 17:00']);
  assert.deepEqual(typed('exam 5 jan 10am'), ['Task', 'Exam', '1-5 10:00']);
  assert.equal(at(parse('exam 5 jan 10am', 'Task', wed).row.due_at).getFullYear(), 2027);
  assert.deepEqual(typed('exam 28/12 10am'), ['Task', 'Exam', '12-28 10:00']);
  assert.deepEqual(typed('dentist jan 5th'), ['Task', 'Dentist', '1-5 18:00']);
  assert.deepEqual(typed('standup wednesday 9am'), ['Task', 'Standup', '12-30 09:00']);
  assert.deepEqual(typed('gym wednesday 6pm'), ['Task', 'Gym', '12-23 18:00']);
  assert.deepEqual(typed('gym tomorrow morning'), ['Task', 'Gym', '12-24 09:00']);
  assert.deepEqual(typed('movie tomorrow evening at 8'), ['Task', 'Movie', '12-24 20:00']);
  assert.deepEqual(typed('standup weekdays 9:30'), ['Task', 'Standup', '12-24 09:30']);
  for (const t of ['call support 24/7', 'buy 1/2 kg paneer', 'march past practice']) assert.equal(parse(t, 'Task', wed).row.due_at, null, t);
  assert.equal(at(parse('call mom jan 5pm', 'Task', wed).row.due_at).getHours(), 17); // 5pm, not the 5th
});
test('"in 30 min" is a reminder, and rings then', () => {
  assert.deepEqual(typed('call mom in 30 min'), ['Task', 'Call mom', '12-23 16:40']);
  const p = parse('call mom in 2 hours', 'Task', wed).row;
  assert.equal(p.remind_at, p.due_at);
  assert.equal(guess('study os 30 min'), 'Study');
});
test('blocks with "to"; the same time twice is 12 hours, never 24', () => {
  assert.deepEqual(typed('gym 6pm to 7pm'), ['Block', 'Gym', '12-23 18:00']);
  assert.equal(at(parse('gym 6.30pm to 7.30pm', 'Block', wed).row.ends_at).toTimeString().slice(0, 5), '19:30');
  const r = parse('shift 9-9', 'Block', wed).row;
  assert.deepEqual([at(r.starts_at).getHours(), at(r.ends_at).getHours()], [9, 21]);
  assert.equal(parse('x 9pm-9pm', 'Block', wed).ok, false);
  assert.equal(at(parse('nap 9:30-9:45', 'Block', wed).row.ends_at).getHours(), 9);
  assert.equal(guess('read 5 to 10 pages'), 'Study');
});
test('glasses that aren’t water, and "1h30m"', () => {
  assert.equal(guess('glass repair'), 'Task');
  assert.equal(guess('new glasses 2000'), 'Expense');
  for (const t of ['a glass', '3 glasses', 'glass of water']) assert.equal(guess(t), 'Water', t);
  assert.equal(parse('study os 1h30m', 'Study', wed).row.minutes, 90);
});
test('links: a real address or nothing', () => {
  assert.equal(webLink('youtube.com/watch?v=1'), 'https://youtube.com/watch?v=1');
  assert.equal(webLink(' http://a.co '), 'http://a.co');
  for (const t of ['hello world', 'https://not a link at all', 'notalink', '']) assert.equal(webLink(t), null, t);
});
test('amounts and numbers typed oddly', () => {
  assert.deepEqual([parse('petrol 101.255', 'Expense', wed).row.amount, parse('petrol 101.255', 'Expense', wed).row.what], [101.26, 'Petrol']);
  assert.equal(parse('dosa 300.5 kcal', 'Meal', wed).row.kcal, 301);
  assert.equal(parse('dosa 300.5 kcal', 'Meal', wed).row.note, 'dosa');
  assert.equal(parse('breakfast -200 kcal', 'Meal', wed).ok, false);
  assert.equal(parse('save for iphone 15 2000', 'Saving', wed).row.amount, 2000);
  assert.equal(parse('save 500 for iphone 15', 'Saving', wed).row.amount, 500);
  assert.equal(guess('movie ticket 300 yesterday'), 'Expense');
  const m = parse('movie ticket 300 yesterday', 'Expense', wed).row;
  assert.deepEqual([m.what, m.amount, at(m.spent_at).getDate()], ['Movie ticket', 300, 22]);
  for (const t of ['500ml', '1.5 l', '750 ml']) assert.equal(guess(t), 'Water', t);
  assert.equal(parse('1.5 l', 'Water', wed).row.glasses, 6);
  for (const t of ['0 glasses', '-3 glasses']) assert.equal(parse(t, 'Water', wed).ok, false, t);
});
test('what the second round of testing typed', () => {
  // Wednesday 23 Dec 2026, 16:57
  const w = new Date(2026, 11, 23, 16, 57), due = (t: string) => { const p = parse(t, 'Task', w).row, d = new Date(p.due_at as string); return `${p.title}: ${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const kinds: [string, string][] = [['pay rent monthly on 31', 'Task'], ['rent every month 1st', 'Task'], ['deep work 9 to 11', 'Block'], ['gym 6 to 7 tomorrow', 'Block'], ['read chapter 3 to 5', 'Study'], ['meeting 31/12/2026', 'Task'],
    ['buy 6 glasses 900', 'Expense'], ['water tanker 800', 'Expense'], ['two glasses water', 'Water'], ['a glass', 'Water'], ['drink water every 2 hours', 'Task'], ['protein powder 2500', 'Expense'], ['protein shake 25g protein', 'Meal'],
    ['call mom after 2 hours', 'Task'], ['chai 20 rs', 'Expense'], ['auto 80 rupees', 'Expense'], ['chai rs. 20', 'Expense'], ['spent 300 on groceries', 'Expense'], ['paid 500 to ravi', 'Expense'], ['laptop 1.2 lakh', 'Expense'], ['coffee 120 today', 'Expense'], ['gym 6 today', 'Task'], ['call 9876543210', 'Task']];
  for (const [t, k] of kinds) assert.equal(guess(t), k, t);
  assert.notEqual(guess('a glass of milk'), 'Water');
  assert.equal(due('meeting wednesday morning'), 'Meeting: 30/12/2026 9:00');
  assert.equal(due('dentist tomorrow 4:30'), 'Dentist: 24/12/2026 16:30');
  assert.equal(due('train tomorrow 04:30'), 'Train: 24/12/2026 4:30');
  assert.equal(due('run tomorrow morning at 6'), 'Run: 24/12/2026 6:00');
  assert.equal(due('doctor sunday 11'), 'Doctor: 27/12/2026 11:00');
  assert.equal(due('party tonight 8'), 'Party: 23/12/2026 20:00');
  assert.equal(due('call mom 28 december morning'), 'Call mom: 28/12/2026 9:00');
  assert.equal(due('exam dec 5 2027'), 'Exam: 5/12/2027 18:00');
  assert.equal(due('meeting 31/12/2026'), 'Meeting: 31/12/2026 18:00');
  assert.equal(due('rent every month 1st'), 'Rent: 1/1/2027 18:00');
  assert.equal(due('pay rent monthly on 31'), 'Pay rent: 31/12/2026 18:00');
  for (const t of ['read 1/3 of book', 'buy 1/4 kg paneer', 'read 2nd chapter']) { const r = parse(t, 'Task', w).row; assert.equal(r.due_at, null, t); assert.equal((r.title as string).toLowerCase(), t); }
  const spent = (t: string) => { const r = parse(t, 'Expense', w).row; return r.what + ' ' + r.amount; };
  assert.deepEqual(['chai 20 rs', 'spent 300 on groceries', 'paid 500 to ravi', 'laptop 1.2 lakh', 'coffee 120 today'].map(spent), ['Chai 20', 'Groceries 300', 'Ravi 500', 'Laptop 120000', 'Coffee 120']);
  assert.equal(parse('refund -20 rs', 'Expense', w).ok, false);
  assert.equal(parse('two glasses water', 'Water', w).row.glasses, 2);
  assert.equal(parse('save 500 for trip 2027', 'Saving', w).row.amount, 500);
  assert.equal(parse('save 2025', 'Saving', w).row.amount, 2025);
  assert.equal(at(parse('gym tomorrow morning 6-7', 'Block', w).row.starts_at).getHours(), 6);
  for (const t of ['12.30', '1.5', 'mailto:a@b.com', 'user@gmail.com', 'chapter3.pdf']) assert.equal(webLink(t), null, t);
  assert.equal(webLink('a.co/chapter3.pdf'), 'https://a.co/chapter3.pdf');
});
test('what the last round of testing typed', () => {
  const w = new Date(2026, 11, 23, 16, 57), due = (t: string) => { const p = parse(t, 'Task', w).row, d = new Date(p.due_at as string); return `${p.title}: ${d.getDate()}/${d.getMonth() + 1} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const kinds: [string, string][] = [['water bottle 40', 'Expense'], ['water can 60', 'Expense'], ['call 98765 43210', 'Task'], ['call +91 98765 43210', 'Task'], ['lunch with mom tomorrow 1pm', 'Task'], ['call dad after lunch', 'Task'], ['ate lunch at 1pm', 'Meal'], ['lunch', 'Meal'],
    ['slept 7 hours', 'Task'], ['call home 10 min', 'Task'], ['submit form by 5', 'Task'], ['wake up 5', 'Task'], ['coffee 120/-', 'Expense'], ['gave 200 to amma', 'Expense'], ['room rent 6500 paid', 'Expense'], ['save contact of plumber', 'Task'], ['save 200', 'Saving']];
  for (const [t, k] of kinds) assert.equal(guess(t), k, t);
  assert.equal(due('wake up at 5 tomorrow'), 'Wake up: 24/12 5:00');
  assert.equal(due('wake up 5'), 'Wake up: 24/12 5:00');
  assert.equal(due('wake up 5:30 tomorrow'), 'Wake up: 24/12 5:30');
  assert.equal(due('haircut sunday 11.30'), 'Haircut: 27/12 11:30');
  assert.equal(due('submit form by 6'), 'Submit form: 23/12 18:00');
  const r = parse('gave 200 to amma', 'Expense', w).row; assert.deepEqual([r.what, r.amount], ['Amma', 200]);
  assert.equal(parse('coffee 120/-', 'Expense', w).row.amount, 120);
});
test('an amount after a date is money spent, and food named today is a meal', () => {
  const w = new Date(2026, 11, 23, 15, 30);
  for (const [t, amount] of [['petrol 22/12 500', 500], ['rent 1 dec 15000', 15000], ['milk 20 dec 60', 60], ['netflix 5/12 649', 649], ['uber on 20th 300', 300], ['uber on 20th ₹300', 300], ['chai 22/12 20', 20]] as const) {
    assert.equal(guess(t), 'Expense', t); assert.equal(parse(t, 'Expense', w).row.amount, amount, t);
  }
  for (const t of ['doctor 28 dec 11', 'train 28 dec 18.30', 'meeting 28/12 17:30', 'exam dec 5 2027', 'exam on 5th', 'rent every month 1st 15000', 'submit project 28 dec', 'cook dinner tonight', 'dinner with mom tonight', 'lunch today at 1', 'dinner tomorrow pizza']) assert.equal(guess(t), 'Task', t);
  for (const t of ['lunch today rice and dal', 'dinner tonight pizza', 'today lunch rice']) assert.equal(guess(t), 'Meal', t);
});
