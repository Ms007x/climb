import { test } from 'node:test';
import assert from 'node:assert/strict';
import { foodStatus, localClock, lockState, mealFailed, nightPhase, workPhase, phase, planEditable, sleepLock, slotAt, taskFailed } from './schedule.ts';

const slots = { meal1_from: '13:00', meal1_to: '14:00', meal2_from: '20:30:00', meal2_to: '21:00' };
const at = (h: number, m = 0) => h * 60 + m;

test('local clock uses the profile time zone, not UTC', () =>
  assert.deepEqual(localClock('Asia/Kolkata', Date.UTC(2026, 11, 18, 19, 45)), { date: '2026-12-19', min: 75, weekday: 6 }));
test('bad time zone falls back to UTC', () => assert.equal(localClock('Nowhere/Land', Date.UTC(2026, 11, 18, 10, 0)).min, 600));

test('phases through the day', () => {
  assert.deepEqual(phase(slots, at(12)), { now: 'fasting', next: 1, minsToNext: 60 });
  assert.equal(phase(slots, at(13, 30)).now, 'meal1');
  assert.deepEqual(phase(slots, at(15)), { now: 'between', next: 2, minsToNext: 330 });
  assert.equal(phase(slots, at(20, 45)).now, 'meal2');
  assert.deepEqual(phase(slots, at(21, 30)), { now: 'closed', next: null, minsToNext: null });
});
test('slotAt is end-exclusive', () => { assert.equal(slotAt(slots, at(13)), 1); assert.equal(slotAt(slots, at(14)), null); assert.equal(slotAt(slots, at(20, 59)), 2); });
test('a meal plan is editable only before its slot starts', () => {
  assert.equal(planEditable(slots, 1, at(12, 59)), true); assert.equal(planEditable(slots, 1, at(13)), false); assert.equal(planEditable(slots, 2, at(13, 30)), true);
});

const lock = (min: number, planWritten: boolean, resolved: { slot: 1 | 2; status: 'on_plan' | 'off_plan' | 'skipped' | 'missed' }[] = []) => lockState({ slots, min, planWritten, resolved });
test('morning is unlocked even without a plan', () => assert.equal(lock(at(12, 59), false).locked, false));
test('no plan by 1 PM locks', () => assert.deepEqual(lock(at(13), false), { locked: true, message: "Write today's plan first" }));
test('meal slot open and not logged locks', () => assert.deepEqual(lock(at(13, 5), true), { locked: true, message: 'Log Meal 1 photo' }));
test('a closed meal with no log is failed, not locked', () => assert.equal(lock(at(14, 30), true).locked, false));
test('a missed meal answered unlocks', () => assert.equal(lock(at(14, 30), true, [{ slot: 1, status: 'missed' }]).locked, false));
test('meal 2 locks at its own start', () => assert.deepEqual(lock(at(20, 31), true, [{ slot: 1, status: 'on_plan' }]), { locked: true, message: 'Log Meal 2 photo' }));
test('both meals done unlocks for the night', () => assert.equal(lock(at(22), true, [{ slot: 1, status: 'off_plan' }, { slot: 2, status: 'skipped' }]).locked, false));
test('no plan after Meal 2 opens never traps him (the plan can no longer be written)', () => {
  assert.notEqual(lock(at(20, 45), false).message, "Write today's plan first");
  assert.match(lock(at(20, 45), false).message, /Log Meal 2 photo/); // Meal 1 closed unlogged = failed, so Meal 2 is what's asked
  assert.equal(lock(at(22), false, [{ slot: 1, status: 'missed' }, { slot: 2, status: 'missed' }]).locked, false);
});

test('bedtime lock: 7 hours from bedtime, across midnight, off when unset', () => {
  assert.equal(sleepLock(null, at(23, 30)).locked, false);
  assert.equal(sleepLock('23:00', at(22, 59)).locked, false);
  assert.equal(sleepLock('23:00:00', at(23, 0)).locked, true);
  assert.equal(sleepLock('23:00', at(2)).locked, true);
  assert.equal(sleepLock('23:00', at(5, 59)).locked, true);
  assert.equal(sleepLock('23:00', at(6)).locked, false);
  assert.match(sleepLock('23:00', at(1)).message, /06:00/);
  assert.equal(sleepLock('01:00', at(7, 59)).locked, true);
  assert.equal(sleepLock('01:00', at(0, 30)).locked, false);
});

test('night phase: wind-down an hour before bedtime, sleep for 7 h, 10 pm default with no bedtime', () => {
  assert.equal(nightPhase('23:00', at(21, 59)), 'day');
  assert.equal(nightPhase('23:00', at(22)), 'wind-down');
  assert.equal(nightPhase('23:00', at(1)), 'sleep');
  assert.equal(nightPhase('23:00', at(6)), 'day');
  assert.equal(nightPhase('00:30', at(23, 45)), 'wind-down');
  assert.equal(nightPhase(null, at(21, 30)), 'day');
  assert.equal(nightPhase(null, at(22, 30)), 'sleep');
  assert.equal(nightPhase(null, at(4)), 'sleep');
  assert.equal(nightPhase(null, at(5)), 'day');
});

test('meal failed: window closed with no log, or logged missed', () => {
  assert.equal(mealFailed(slots, 1, at(13, 59)), false);
  assert.equal(mealFailed(slots, 1, at(14)), true);
  assert.equal(mealFailed(slots, 1, at(14), 'missed'), true);
  assert.equal(mealFailed(slots, 1, at(15), 'on_plan'), false);
  assert.equal(mealFailed(slots, 1, at(15), 'skipped'), false);
});
test('food day: not completed once the window closes with a failed meal', () => {
  assert.equal(foodStatus(slots, at(20), [{ slot: 1, status: 'on_plan' }]), 'open');
  assert.equal(foodStatus(slots, at(21), [{ slot: 1, status: 'on_plan' }]), 'not completed');
  assert.equal(foodStatus(slots, at(21), []), 'not completed');
  assert.equal(foodStatus(slots, at(21), [{ slot: 1, status: 'on_plan' }, { slot: 2, status: 'off_plan' }]), 'completed');
});
test('task failed: due an earlier day, or due today once the sleep window starts', () => {
  const day = Date.UTC(2026, 11, 19), h = 36e5; // local midnight, as an instant
  assert.equal(taskFailed(day - h, day + 10 * h, day, at(10), '23:00'), true);
  assert.equal(taskFailed(day + 9 * h, day + 22 * h, day, at(22), '23:00'), false);
  assert.equal(taskFailed(day + 9 * h, day + 23 * h, day, at(23), '23:00'), true);
  assert.equal(taskFailed(day + 9 * h, day + 22.5 * h, day, at(22, 30), null), true); // 10 pm default
  assert.equal(taskFailed(day + 20 * h, day + 1 * h, day, at(1), '23:00'), false); // after midnight: today's work is still ahead
  assert.equal(taskFailed(null, day + 23 * h, day, at(23), '23:00'), false); // someday tasks never fail
});

test('work phase: Mon-Fri office hours, off on weekends or when unset', () => {
  assert.equal(workPhase('10:00', '19:00', 1, at(7)), 'before');
  assert.equal(workPhase('10:00', '19:00', 1, at(10)), 'at');
  assert.equal(workPhase('10:00', '19:00', 5, at(18, 59)), 'at');
  assert.equal(workPhase('10:00', '19:00', 5, at(19)), 'after');
  assert.equal(workPhase('10:00', '19:00', 6, at(12)), 'off');
  assert.equal(workPhase('10:00', '19:00', 0, at(12)), 'off');
  assert.equal(workPhase(null, null, 2, at(12)), 'off');
});
