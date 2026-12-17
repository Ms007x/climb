// Smart weight tracking: daily weight swings by a kilo or more with water and food, so decisions use the trend.
export type WeighIn = { kg: number; at: string };
const DAY = 864e5;

/**
 * Trend line: an exponentially smoothed average where each weigh-in pulls the trend 10% of the way per day since
 * the last one (the "Hacker's Diet" moving average). One heavy morning barely moves it; a real change does.
 */
export function trend(rows: WeighIn[]) {
  const out: { at: string; kg: number; trend: number }[] = [];
  let t = 0, last = 0;
  for (const r of rows) {
    const now = new Date(r.at).getTime();
    if (!out.length) t = r.kg;
    else t += (r.kg - t) * (1 - 0.9 ** Math.max((now - last) / DAY, 0.25));
    last = now;
    out.push({ at: r.at, kg: r.kg, trend: Math.round(t * 100) / 100 });
  }
  return out;
}

/** kg per week from a straight-line fit over the last 28 days; null until there are 2+ weigh-ins a week apart. */
export function ratePerWeek(rows: WeighIn[], now = Date.now()) {
  const pts = rows.map((r) => [(new Date(r.at).getTime() - now) / DAY, r.kg] as const).filter(([d]) => d >= -28).sort((a, z) => a[0] - z[0]);
  if (pts.length < 2 || pts.at(-1)![0] - pts[0][0] < 7) return null;
  const mx = pts.reduce((a, [x]) => a + x, 0) / pts.length, my = pts.reduce((a, [, y]) => a + y, 0) / pts.length;
  const slope = pts.reduce((a, [x, y]) => a + (x - mx) * (y - my), 0) / pts.reduce((a, [x]) => a + (x - mx) ** 2, 0);
  return Math.round(slope * 7 * 100) / 100;
}

/** What to tell the climber: rate, when the goal is reached at this pace, and whether the pace is safe. */
export function outlook(rows: WeighIn[], goal: number | null, now = Date.now()) {
  if (!rows.length) return null;
  const cur = trend(rows).at(-1)!.trend, rate = ratePerWeek(rows, now);
  const toGo = goal == null ? null : Math.round((cur - goal) * 10) / 10;
  // More than 1% of body weight a week is faster than generally advised.
  const tooFast = rate != null && rate < 0 && -rate > cur * 0.01;
  let eta: Date | null = null;
  if (toGo != null && toGo > 0 && rate != null && rate < 0) eta = new Date(now + (toGo / -rate) * 7 * DAY);
  return { trend: Math.round(cur * 10) / 10, rate, toGo, eta, tooFast, reached: toGo != null && toGo <= 0 };
}
