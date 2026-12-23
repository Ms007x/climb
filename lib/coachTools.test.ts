import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calendar, instant, span } from './coachTools.ts';

const IST = -330; // getTimezoneOffset() in India

test('a local date and time becomes the right instant', () => {
  assert.equal(new Date(instant('2026-12-25', '18:00', IST)!).toISOString(), '2026-12-25T12:30:00.000Z');
});
test('dates and times that don’t exist are refused', () => {
  for (const [d, t] of [['2026-02-30', '10:00'], ['25-12-2026', '10:00'], ['2026-12-25', '6pm'], ['2026-12-25', '24:00'], [undefined, '10:00']]) assert.equal(instant(d, t as string, IST), null);
});
test('a span covers both end days', () => {
  const s = span({ from: '2026-12-14', to: '2026-12-20' }, IST);
  assert.ok(typeof s === 'object' && s.days === 7);
  assert.equal(new Date((s as { to: number }).to).toISOString(), '2026-12-20T18:30:00.000Z');
});
test('backwards, too long or missing spans explain themselves', () => {
  assert.match(span({ from: '2026-12-20', to: '2026-12-14' }, IST) as string, /on or before/);
  assert.match(span({ from: '2026-01-01', to: '2026-12-14' }, IST) as string, /at most/);
  assert.match(span({}, IST) as string, /real dates/);
});
test('the calendar uses the local day, not the UTC one', () => {
  assert.match(calendar(IST, Date.parse('2026-12-22T20:00:00Z')), /^Dates: today Wed 2026-12-23, tomorrow Thu 2026-12-24,/);
});
