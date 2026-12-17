import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localDays } from './ai-facts.ts';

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
