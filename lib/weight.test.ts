import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outlook, ratePerWeek, trend } from './weight.ts';

const now = Date.UTC(2026, 11, 29);
const day = (n: number, kg: number) => ({ kg, at: new Date(now - n * 864e5).toISOString() });

test('trend smooths a one-off spike', () => {
  const t = trend([day(3, 80), day(2, 80), day(1, 83), day(0, 80)]);
  assert.ok(t[2].trend < 80.4, 'a 3 kg spike moves the trend only a little');
  assert.ok(Math.abs(t[3].trend - 80) < 0.4);
});

test('rate needs a week of data, then fits a line', () => {
  assert.equal(ratePerWeek([day(3, 81), day(0, 80)], now), null);
  // 0.5 kg a week down over four weeks
  const rows = [28, 21, 14, 7, 0].map((d) => day(d, 80 + d / 14));
  assert.equal(ratePerWeek(rows, now), -0.5);
});

test('outlook: eta at the current pace, too-fast warning, reached', () => {
  const steady = [28, 21, 14, 7, 0].map((d) => day(d, 80 + d / 14));
  const o = outlook(steady, 75, now)!;
  assert.equal(o.rate, -0.5);
  assert.ok(o.eta && o.eta.getTime() > now, 'goal is ahead');
  assert.equal(o.tooFast, false);
  const crash = [14, 7, 0].map((d) => day(d, 80 + d / 7 * 1.5)); // 1.5 kg a week at ~80 kg
  assert.equal(outlook(crash, 70, now)!.tooFast, true);
  assert.equal(outlook([day(0, 69)], 70, now)!.reached, true);
  assert.equal(outlook([day(0, 80)], null, now)!.eta, null);
});
