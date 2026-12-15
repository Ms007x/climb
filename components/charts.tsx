// Hand-drawn SVG charts in the Climb language: altitude is effort.

/**
 * Month-so-far as a mountain: x = day of month, y = metres climbed so far (cumulative minutes).
 * The dashed line is the month's goal; the head marks today.
 */
export function Mountain({ daily, days, goal, label }: { daily: number[]; days: number; goal: number; label: string }) {
  const W = 360, H = 190, top = 26, base = H - 6;
  const cum: number[] = [];
  daily.reduce((a, v, i) => (cum[i] = a + v), 0);
  const max = Math.max(goal, cum.at(-1) ?? 0, 1);
  const x = (i: number) => 8 + (i / Math.max(days - 1, 1)) * (W - 16);
  const y = (v: number) => base - (v / max) * (base - top);
  const pts = cum.map((v, i) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`);
  const line = pts.length ? 'M' + pts.join(' L') : '';
  const area = pts.length ? `M8 ${base} L${pts.join(' L')} L${x(cum.length - 1).toFixed(1)} ${base} Z` : '';
  const gy = y(goal);
  const lx = x(Math.max(cum.length - 1, 0)), ly = y(cum.at(-1) ?? 0);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="block w-full">
      {[0.25, 0.5, 0.75].map((f) => <path key={f} d={`M0 ${(base - f * (base - top)).toFixed(1)} H${W}`} stroke="var(--color-rule)" strokeDasharray="2 5" />)}
      <path d={`M0 ${gy} H${W}`} stroke="var(--color-summit)" strokeWidth="1.5" strokeDasharray="6 5" />
      <path d={`M${W - 22} ${gy} V${gy - 18} L${W - 10} ${gy - 14} L${W - 22} ${gy - 10}`} fill="var(--color-summit)" stroke="var(--color-summit)" strokeWidth="1.5" strokeLinejoin="round" />
      {area && <path d={area} fill="var(--color-sky)" className="fade" />}
      {line && <path d={line} pathLength={1} fill="none" stroke="var(--color-granite)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" className="draw" />}
      {pts.length > 0 && (
        <g transform={`translate(${lx - 10} ${ly - 24})`}><g className="hop">
          <circle cx="10" cy="12" r="8" fill="var(--color-skin)" /><path d="M2 11 A8 8 0 0 1 18 11 Z" fill="#46527A" /><circle cx="10" cy="2.5" r="2.5" fill="var(--color-summit)" />
          <circle cx="7.3" cy="13.5" r="1.1" fill="#141B2D" /><circle cx="12.7" cy="13.5" r="1.1" fill="#141B2D" />
        </g></g>
      )}
    </svg>
  );
}

/** A row of small peaks, one per item; height = value/max. Highlighted peaks are orange and flagged. */
export function Peaks({ values, max, highlight, labels, label, height = 64, selected, onPick }: {
  values: number[]; max: number; highlight?: boolean[]; labels?: string[]; label: string; height?: number; selected?: number; onPick?: (i: number) => void;
}) {
  const n = values.length;
  return (
    <div role={onPick ? 'group' : 'img'} aria-label={label} className="grid" style={{ gridTemplateColumns: `repeat(${n}, minmax(0,1fr))` }}>
      {values.map((v, i) => {
        const h = v > 0 ? 0.18 + 0.82 * Math.min(v / Math.max(max, 1), 1) : 0;
        const hot = highlight?.[i];
        const peak = (
          <svg viewBox="0 0 20 40" preserveAspectRatio="none" className="block w-full" style={{ height }} aria-hidden="true">
            {h > 0
              ? <path d={`M1 40 L10 ${40 - h * 38} L19 40Z`} fill={hot ? 'var(--color-summit)' : i === selected ? 'var(--color-granite)' : 'var(--color-ridge)'} className="grow" style={{ animationDelay: i * 25 + 'ms' }} />
              : <path d="M4 39 H16" stroke="var(--color-line)" strokeWidth="2" strokeLinecap="round" />}
          </svg>
        );
        const cap = labels?.[i];
        return onPick ? (
          <button key={i} type="button" onClick={() => onPick(i)} aria-pressed={i === selected} aria-label={cap}
            className={`press flex flex-col items-center gap-1 rounded-xl px-0.5 pt-1 pb-1.5 ${i === selected ? 'bg-sky' : ''}`}>
            {peak}{cap && <span className={`text-xs ${i === selected ? 'font-bold' : 'text-ink2'}`}>{cap}</span>}
          </button>
        ) : (
          <div key={i} className="flex flex-col items-center gap-1">
            {peak}{cap && <span className="text-xs text-ink2">{cap}</span>}
          </div>
        );
      })}
    </div>
  );
}

/** N steps, filled up to value/max. Used for daily minutes and monthly saving targets. */
export function Steps({ value, max, n = 12, label, done = 'var(--color-granite)' }: { value: number; max: number; n?: number; label: string; done?: string }) {
  const filled = Math.min(Math.floor((value / Math.max(max, 1)) * n), n);
  const full = value >= max;
  return (
    <div role="img" aria-label={label} className="grid items-end gap-1" style={{ gridTemplateColumns: `repeat(${n}, minmax(0,1fr))` }}>
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className="grow rounded-[4px] transition-colors duration-500"
          style={{ height: 8 + (i / (n - 1)) * 18, background: i < filled ? (full ? 'var(--color-summit)' : done) : 'var(--color-sky)', animationDelay: i * 40 + 'ms' }} />
      ))}
    </div>
  );
}

/** Mountain icon filled from the base up to `frac`. Flag when full. */
export function FillPeak({ frac, size = 64, id }: { frac: number; size?: number; id: string }) {
  const shape = 'M2 62 L22 22 L30 32 L42 6 L62 62Z';
  const f = Math.min(Math.max(frac, 0), 1);
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="flex-none overflow-visible">
      <defs><clipPath id={id}><path d={shape} /></clipPath></defs>
      <path d={shape} fill="var(--color-sky)" />
      <g clipPath={`url(#${id})`}><rect x="0" y={(62 - f * 56).toFixed(1)} width="64" height="64" fill="var(--color-summit)" className="transition-[y] duration-700" /></g>
      <path d={shape} fill="none" stroke="var(--color-granite)" strokeWidth="2" strokeLinejoin="round" />
      {f >= 1 && <path d="M42 6 V-6 M42 -6 L52 -3 L42 0Z" stroke="var(--color-granite)" strokeWidth="2" fill="var(--color-granite)" />}
    </svg>
  );
}
