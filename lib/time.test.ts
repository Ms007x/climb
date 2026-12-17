import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ageFrom } from './time.ts';

test('age counts whole years and turns over on the birthday', () => {
  assert.equal(ageFrom('2000-12-17', new Date(2026, 11, 16)), 25);
  assert.equal(ageFrom('2000-12-17', new Date(2026, 11, 17)), 26);
  assert.equal(ageFrom('2004-02-29', new Date(2026, 1, 28)), 21);
  assert.equal(ageFrom('2004-02-29', new Date(2026, 2, 1)), 22);
});
