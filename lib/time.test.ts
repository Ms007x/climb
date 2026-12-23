import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ageFrom, doneLabel, dueLabel } from './time.ts';

test('age counts whole years and turns over on the birthday', () => {
  assert.equal(ageFrom('2000-12-17', new Date(2026, 11, 16)), 25);
  assert.equal(ageFrom('2000-12-17', new Date(2026, 11, 17)), 26);
  assert.equal(ageFrom('2004-02-29', new Date(2026, 1, 28)), 21);
  assert.equal(ageFrom('2004-02-29', new Date(2026, 2, 1)), 22);
});

test('a finished task is never called overdue', () => {
  const old = new Date(Date.now() - 5 * 864e5).toISOString();
  assert.match(dueLabel(old), /, overdue$/);
  assert.equal(doneLabel(old), dueLabel(old).replace(', overdue', ''));
});
