import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dueNudges } from './nudges.ts';

const slots = { meal1_from: '13:00', meal1_to: '14:00', meal2_from: '20:30', meal2_to: '21:00' };
const zero = { kcal: 0, protein: 0, carbs: 0, fat: 0 }, goal = { kcal: 1800, protein: 115, carbs: 200, fat: 50 };
const base = { min: 9 * 60, weekday: 3, slots, planWritten: false, plan: { 1: 'Rice 150 g, Dal 200 g', 2: 'Roti 120 g' }, logged: [] as (1 | 2)[],
  steps: null as number | null, stepGoal: 8000, eaten: zero, goal, kg: 80, daysSinceWeighIn: 1 as number | null, sent: [] as string[],
  studyFrom: null as number | null, studyDue: [] as string[], atWork: false };
const kinds = (o: Partial<typeof base>) => dueNudges({ ...base, ...o }).map((n) => n.kind);

test('plan reminder from 10:00 only', () => { assert.deepEqual(kinds({ min: 599 }), []); assert.deepEqual(kinds({ min: 600 }), ['plan']); });
test('no plan reminder once written', () => assert.deepEqual(kinds({ min: 700, planWritten: true }), []));
test('meal 1 nudge in its slot carries the plan', () => {
  const n = dueNudges({ ...base, min: 13 * 60, planWritten: true }).find((x) => x.kind === 'meal1');
  assert.ok(n && n.body.includes('Rice 150 g'));
});
test('meal 1 nudge skipped when logged', () => assert.deepEqual(kinds({ min: 13 * 60 + 5, planWritten: true, logged: [1] }), []));
test('meal 2 under goal says what is left', () => {
  const n = dueNudges({ ...base, min: 20 * 60 + 30, planWritten: true, logged: [1], eaten: { kcal: 1200, protein: 60, carbs: 150, fat: 30 } }).find((x) => x.kind === 'meal2');
  assert.match(n!.body, /^600 kcal left\. Roti 120 g/);
});
test('meal 2 over goal says walk first', () => {
  const n = dueNudges({ ...base, min: 20 * 60 + 30, planWritten: true, logged: [1], eaten: { kcal: 2000, protein: 60, carbs: 150, fat: 30 } }).find((x) => x.kind === 'meal2');
  assert.match(n!.body, /^200 kcal over\. Walk 6,500 steps first\./);
});
test('steps nudge at 18:30 when under 60% of goal', () => {
  assert.ok(!kinds({ min: 18 * 60 + 29, planWritten: true, logged: [1], steps: 2000 }).includes('steps'));
  const n = dueNudges({ ...base, min: 18 * 60 + 30, planWritten: true, logged: [1], steps: 2000 }).find((x) => x.kind === 'steps');
  assert.match(n!.body, /6,000 steps to go/);
});
test('no steps nudge without watch data or when on track', () => {
  assert.ok(!kinds({ min: 19 * 60, planWritten: true, logged: [1], steps: null }).includes('steps'));
  assert.ok(!kinds({ min: 19 * 60, planWritten: true, logged: [1], steps: 5000 }).includes('steps'));
});
test('over nudge any time the day is over', () => assert.ok(kinds({ min: 15 * 60, planWritten: true, logged: [1], eaten: { kcal: 1000, protein: 0, carbs: 0, fat: 70 } }).includes('over')));
test('weigh-in only on Sunday from 9:00 after a week', () => {
  assert.ok(kinds({ weekday: 0, min: 540, daysSinceWeighIn: 7 }).includes('weigh'));
  assert.ok(kinds({ weekday: 0, min: 540, daysSinceWeighIn: null }).includes('weigh'));
  assert.ok(!kinds({ weekday: 0, min: 539, daysSinceWeighIn: 9 }).includes('weigh'));
  assert.ok(!kinds({ weekday: 1, min: 540, daysSinceWeighIn: 9 }).includes('weigh'));
  assert.ok(!kinds({ weekday: 0, min: 540, daysSinceWeighIn: 3 }).includes('weigh'));
});
test('already sent kinds are not repeated', () => assert.deepEqual(kinds({ min: 600, sent: ['plan'] }), []));

test('study nudge from the study lock time while a course is due', () => {
  assert.deepEqual(kinds({ min: 1139, planWritten: true, logged: [1, 2], studyFrom: 1140, studyDue: ['OS'] }), []);
  const n = dueNudges({ ...base, min: 1140, planWritten: true, logged: [1, 2], studyFrom: 1140, studyDue: ['OS', 'DBMS'] }).find((x) => x.kind === 'study');
  assert.equal(n?.body, 'Pass today’s OS quiz to unlock your apps (DBMS too).');
  assert.deepEqual(kinds({ min: 1200, planWritten: true, logged: [1, 2], studyFrom: null, studyDue: ['OS'] }), []);
  assert.deepEqual(kinds({ min: 1200, planWritten: true, logged: [1, 2], studyFrom: 1140, studyDue: [] }), []);
});

test('no study nudge while at the office', () => {
  assert.deepEqual(kinds({ min: 1140, planWritten: true, logged: [1, 2], studyFrom: 1140, studyDue: ['OS'], atWork: true }), []);
});
