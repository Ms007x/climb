import { afterEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { dayFacts, localDays, weekFacts } from './ai-facts.ts';
import { summary } from './coach.ts';
import { db, type Row } from './fake-db.ts';

const IST = -330;
/** An IST wall-clock time as Postgres returns it. */
const ist = (s: string) => new Date(Date.parse(s + ':00Z') - 330 * 6e4).toISOString().replace('.000Z', '+00:00');
const at = (s: string) => mock.timers.enable({ apis: ['Date'], now: Date.parse(ist(s)) });
afterEach(() => mock.timers.reset());
const profile = { full_name: 'Asha Rao', currency: '₹', daily_goal_min: 60, kcal_goal: 2000, protein_goal: 100, carbs_goal: 200, fat_goal: 60, water_goal: 8, goal_weight_kg: 70, step_goal: 8000, sleep_goal_min: 480, time_zone: 'Asia/Kolkata',
  meal1_from: '12:00:00', meal1_to: '14:00:00', meal2_from: '18:00:00', meal2_to: '20:00:00', bedtime: '23:00:00', work_from: null, work_to: null };
const today = (t: Record<string, Row[]>, p: Row = {}) => dayFacts(db({ profiles: [{ ...profile, ...p }], ...t }), IST) as Promise<string>;
const week = (t: Record<string, Row[]>) => weekFacts(db({ profiles: [profile], ...t }), IST) as Promise<string>;

test('local days follow the user’s clock, weeks start on Monday', () => {
  // Thu 17 Dec 2026, 01:00 in India (UTC+5:30) is still Wed 16 Dec in UTC.
  const ist = localDays(-330, Date.UTC(2026, 11, 16, 19, 30));
  assert.equal(ist.today, '2026-12-17');
  assert.equal(ist.lastMonday, '2026-12-07');
  assert.equal(new Date(ist.midnight).toISOString(), '2026-12-16T18:30:00.000Z');
  // Monday itself: last week is the one before.
  assert.equal(localDays(0, Date.UTC(2026, 11, 14, 9)).lastMonday, '2026-12-07');
  // Sunday belongs to the week that began the Monday before.
  assert.equal(localDays(0, Date.UTC(2026, 11, 20, 9)).lastMonday, '2026-12-07');
});

test('today: tasks fall in the right day by the user’s clock, not UTC', async () => {
  at('2026-12-17T10:00');
  const f = await today({ tasks: [
    { title: 'Late last night', due_at: ist('2026-12-16T23:50'), done_at: null }, { title: 'Early today', due_at: ist('2026-12-17T00:10'), done_at: null },
    { title: 'Tomorrow', due_at: ist('2026-12-18T00:00'), done_at: null }, { title: 'Finished', due_at: ist('2026-12-17T09:00'), done_at: ist('2026-12-17T08:00') }] });
  assert.match(f, /FAILED tasks .*: Late last night \(was due 2026-12-16\)\./);
  assert.match(f, /Due today: Early today \(by 00:10\)\./);
  assert.doesNotMatch(f, /Tomorrow|Finished/);
});
test('today: a pile of old failed tasks never hides what is due today', async () => {
  at('2026-12-17T10:00');
  const f = await today({ tasks: [...Array.from({ length: 9 }, (_, i) => ({ title: 'Old ' + i, due_at: ist('2026-12-10T0' + i + ':00') })), { title: 'Pay rent', due_at: ist('2026-12-17T18:00') }] });
  assert.match(f, /Old 7 .*; and 1 more\./);
  assert.match(f, /Due today: Pay rent \(by 18:00\)\./);
  assert.doesNotMatch(f, /Nothing due today/);
});
test('today: at bedtime what is still open has failed', async () => {
  at('2026-12-17T23:30');
  const f = await today({ tasks: [{ title: 'Pay rent', due_at: ist('2026-12-17T18:00') }] });
  assert.match(f, /FAILED today .*: Pay rent\./);
  assert.doesNotMatch(f, /Due today|Nothing due today/);
});
test('today: study, money and yesterday’s food count only their own days', async () => {
  at('2026-12-17T10:00');
  const f = await today({
    study_sessions: [{ minutes: 70, started_at: ist('2026-12-16T21:00') }, { minutes: 25, started_at: ist('2026-12-17T00:05') }, { minutes: 500, started_at: ist('2026-12-15T23:59') }],
    expenses: [{ amount: '100.40', spent_at: ist('2026-12-01T00:00') }, { amount: '900', spent_at: ist('2026-11-30T23:59') }], budgets: [{ monthly: '50' }, { monthly: '40' }],
    meals: [{ healthy: false, kcal: 700, status: 'extra', eaten_at: ist('2026-12-16T20:00') }, { healthy: true, kcal: null, status: 'skipped', slot: 1, eaten_at: ist('2026-12-16T13:00') }, { healthy: true, kcal: null, status: 'missed', slot: 2, eaten_at: ist('2026-12-16T21:00') }],
    water: [{ glasses: 3, logged_at: ist('2026-12-16T09:00') }, { glasses: -1, logged_at: ist('2026-12-16T09:01') }] });
  assert.match(f, /Study today so far: 25 of 60/);
  assert.match(f, /Study yesterday: 70 of 60 min goal \(goal met\)/);
  assert.match(f, /Spent this month so far: ₹100 in total of ₹90 budgeted \(over budget\)/);
  assert.match(f, /Yesterday's food: 1 meals, 0 healthy, 700 of 2000 kcal; water 2 of 8/); // a skipped or missed meal is not a healthy meal
});
test('today: meals, calories left and the watch’s own day', async () => {
  at('2026-12-17T15:00');
  const foods = [{ id: 'r', name: 'Roti', kcal_100: '300', protein_100: '10', carbs_100: '60', fat_100: '2' }];
  const t = { foods, day_plans: [{ day: '2026-12-17', meal: 2, items: [{ food_id: 'r', name: 'Roti', grams: 200 }] }],
    meals: [{ slot: 1, status: 'on_plan', kcal: 800, protein: 40, carbs: 90, fat: 20, eaten_at: ist('2026-12-17T12:30') }], health_days: [{ day: '2026-12-16', steps: 9000, sleep_min: 390 }] };
  const f = await today(t);
  assert.match(f, /between meals, Meal 2 opens in 3 h 0 min/);
  assert.match(f, /Meals today: Meal 1 on plan, Meal 2 not logged yet/);
  assert.match(f, /still to eat today: 600 kcal; eating it would end the day at 1400 of 2000/);
  assert.match(f, /Eaten today: 800 of 2000 kcal, protein 40 of 100 g.* 1200 kcal left/);
  assert.match(f, /Steps goal: 8000; no watch sync yet today/); // yesterday's 9000 is not today's
  assert.match(f, /Last recorded sleep: 6\.5 h \(strict minimum 7 h, BROKEN; goal 8\.0 h\)/);
  mock.timers.reset(); at('2026-12-17T20:30');
  assert.match(await today(t), /Meal 2 FAILED[\s\S]*NOT COMPLETED/);
});
test('today: over the goal says by how much, and office hours rule out study', async () => {
  at('2026-12-17T11:00'); // a Thursday
  const f = await today({ weights: [{ kg: '80', at: ist('2026-12-10T07:00') }], meals: [{ slot: null, status: 'extra', kcal: 2300, eaten_at: ist('2026-12-17T09:00') }] }, { work_from: '09:30:00', work_to: '18:30:00' });
  assert.match(f, /Over by 300 kcal: burning it takes 9800 steps/);
  assert.match(f, /AT THE OFFICE until 18:30/);
  mock.timers.reset(); at('2026-12-19T11:00'); // Saturday
  assert.match(await today({ weights: [{ kg: '80', at: ist('2026-12-10T07:00') }] }, { work_from: '09:30:00', work_to: '18:30:00' }), /No office today/);
});
test('today: nothing logged gives no facts, but a first meal today counts', async () => {
  at('2026-12-17T15:00');
  assert.equal(await today({}), null);
  assert.match(await today({ meals: [{ slot: null, status: 'extra', kcal: 450, eaten_at: ist('2026-12-17T09:00') }] }), /Eaten today: 450 of 2000/);
});

test('last week runs Monday to Sunday by the user’s clock, midnight included', async () => {
  at('2026-12-17T10:00'); // Thursday: last week is 7 to 13 December
  const f = await week({
    expenses: [{ amount: '100', category: 'Food', spent_at: ist('2026-12-07T00:00') }, { amount: '50', category: 'Fun', spent_at: ist('2026-12-13T23:59') }, { amount: '7', category: 'Food', spent_at: ist('2026-12-06T23:59') }, { amount: '999', category: 'Food', spent_at: ist('2026-12-14T00:00') }],
    study_sessions: [{ minutes: 40, started_at: ist('2026-12-08T00:10') }, { minutes: 20, started_at: ist('2026-12-08T23:50') }, { minutes: 30, started_at: ist('2026-12-09T10:00') }],
    tasks: [{ id: 1, done_at: ist('2026-12-10T10:00') }, { id: 2, done_at: ist('2026-12-14T10:00') }],
    weights: [{ kg: '81.0', at: ist('2026-12-12T07:00') }, { kg: '82.5', at: ist('2026-12-01T07:00') }, { kg: '70', at: ist('2026-12-16T07:00') }],
    health_days: [{ day: '2026-12-07', steps: 4000, sleep_min: 400 }, { day: '2026-12-13', steps: 8000, sleep_min: null }, { day: '2026-12-14', steps: 90000, sleep_min: 900 }] });
  assert.match(f, /^Week Monday 2026-12-07 to Sunday\./);
  assert.match(f, /Spent: ₹150 \(week before ₹7\); biggest first: Food ₹100, Fun ₹50/);
  assert.match(f, /Study: 90 min on 2 of 7 days; daily goal of 60 min met on 1 days; 21% of the week's 420/);
  assert.match(f, /Tasks done: 1\./);
  assert.match(f, /Weight: 82\.5 to 81 kg \(down 1\.5 kg\), goal 70 kg/);
  assert.match(f, /Steps: 6000 a day/);
  assert.match(f, /Sleep: 6\.7 h a night/);
});
test('last week: a skipped or missed meal is not a healthy meal, nor food outside the window', async () => {
  at('2026-12-17T10:00');
  const f = await week({ meals: [
    { healthy: true, kcal: 600, slot: 1, status: 'on_plan', eaten_at: ist('2026-12-08T13:00') }, { healthy: true, kcal: null, slot: 2, status: 'missed', eaten_at: ist('2026-12-08T21:00') },
    { healthy: false, kcal: 500, slot: null, status: 'extra', eaten_at: ist('2026-12-09T22:00') }, { healthy: true, kcal: null, slot: 1, status: 'skipped', eaten_at: ist('2026-12-10T12:30') }] });
  assert.match(f, /Meals logged: 2, 50% healthy/);
  assert.match(f, /1 on plan, 0 off plan, 1 skipped, 1 missed; 1 extra/);
  assert.match(f, /Eating window kept .* on 1 of 2 days/);
});

test('money: each budget says whether it is over, and months follow the user’s clock', async () => {
  at('2026-12-17T10:00');
  const f = await summary(db({ profiles: [{ currency: '₹', monthly_income: '60000', saving_target: '10000' }], budgets: [{ category: 'Food', monthly: '3000' }, { category: 'Fun', monthly: '500' }, { category: 'Bills', monthly: '100' }],
    expenses: [{ what: 'Rice', amount: '980', category: 'Food', spent_at: ist('2026-12-01T00:10') }, { what: 'Movie', amount: '700', category: 'Fun', spent_at: ist('2026-12-05T20:00') }, { what: 'Old', amount: '400', category: 'Food', spent_at: ist('2026-11-30T23:50') }],
    savings_goals: [{ id: 'g', name: 'Bike', target: '5000', due_date: null }], savings_deposits: [{ goal_id: 'g', amount: '500', created_at: ist('2026-11-20T10:00') }, { goal_id: null, amount: '200', created_at: ist('2026-12-02T10:00') }] }), IST) as string;
  assert.match(f, /- Food: ₹980 \(budget ₹3,000, ₹2,020 left, not over\)/);
  assert.match(f, /- Fun: ₹700 \(budget ₹500, OVER budget by ₹200\)/);
  assert.match(f, /- Bills: ₹0 \(budget ₹100, nothing spent yet\)/);
  assert.match(f, /Can still spend this month and hit the savings target: ₹48,320/);
  assert.match(f, /- November: ₹400 \(Food ₹400\)/);
  assert.match(f, /Savings: ₹700 put away in total, ₹200 this month/);
  assert.match(f, /Goal "Bike": ₹500 of ₹5,000/);
});
