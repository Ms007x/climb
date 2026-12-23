'use client';
import Link from 'next/link';
import { useEffect, type ReactNode } from 'react';
import { ClimberHead } from './Climber';
import { clipIn } from './Headlamp';

export function Card({ children, className = '', dark = false, label, lamp, say }: { children: ReactNode; className?: string; dark?: boolean; label?: string; lamp?: boolean; say?: string }) {
  return <section aria-label={label} data-lamp={lamp ? '' : undefined} data-say={say} className={`rounded-3xl p-4 ${dark ? 'card-dark bg-granite text-snow' : 'bg-card'} ${className}`}>{children}</section>;
}

export function PageHead({ title, sub, back, right }: { title: ReactNode; sub?: ReactNode; back?: string; right?: ReactNode }) {
  // A long word (Electromagnetism) can't wrap, so it gets smaller letters rather than running over the button beside it.
  const word = typeof title === 'string' ? Math.max(...title.split(/\s+/).map((w) => w.length)) : 0;
  return (
    <header className="pt-2">
      <div className="flex items-center gap-3">
        {back && (
          <Link href={back} aria-label="Back" className="press flex size-11 flex-none items-center justify-center rounded-full border-[1.5px] border-line">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
          </Link>
        )}
        <h1 className={`sign min-w-0 flex-1 [overflow-wrap:anywhere] md:text-[56px] ${word > 13 ? 'text-[26px]' : word > 9 ? 'text-[34px]' : 'text-[44px]'}`}>{title}</h1>
        {right}
      </div>
      {sub && <p className="mt-2 text-[15px] text-ink2">{sub}</p>}
    </header>
  );
}

/** Two or more linked views of the same area, like Spending / Savings. */
export function Switch({ items, current }: { items: [string, string][]; current: string }) {
  return (
    <nav aria-label="Views" className="mt-4 grid rounded-full bg-sky p-1" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0,1fr))` }}>
      {items.map(([label, href]) => (
        <Link key={href} href={href} aria-current={label === current ? 'page' : undefined}
          className={`flex min-h-10 items-center justify-center rounded-full text-[15px] font-bold transition-colors ${label === current ? 'bg-card text-granite' : 'text-ink2'}`}>{label}</Link>
      ))}
    </nav>
  );
}

export function Chips<T extends string>({ options, value, onChange, label, names }: { options: readonly T[]; value: T; onChange: (v: T) => void; label: string; names?: Partial<Record<T, string>> }) {
  return (
    <div role="group" aria-label={label} className="flex gap-1.5 overflow-x-auto pb-1">
      {options.map((o) => (
        <button key={o} type="button" aria-pressed={o === value} onClick={() => onChange(o)}
          className={`press min-h-10 flex-none rounded-full border-[1.5px] px-3.5 text-sm font-bold transition-colors ${o === value ? 'border-granite bg-granite text-snow' : 'border-line bg-card text-granite'}`}>{names?.[o] ?? o}</button>
      ))}
    </div>
  );
}

export function Tick({ done, onClick, label }: { done: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={(e) => { if (!done) clipIn(e.currentTarget); onClick(); }} aria-pressed={done} aria-label={label} className="press flex size-11 flex-none items-center justify-center">
      <span className={`flex size-7 items-center justify-center rounded-full border-2 transition-colors ${done ? 'border-granite bg-granite' : 'border-line bg-card'}`}>
        {done && <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 7.5l2.6 2.6L11 4.5" stroke="var(--color-snow)" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>}
      </span>
    </button>
  );
}

export function Bar({ value, max, color = 'var(--color-granite)', label }: { value: number; max: number; color?: string; label: string }) {
  const pct = max > 0 ? Math.min(value / max, 1) * 100 : 0;
  return (
    <div role="img" aria-label={label} className="h-2.5 overflow-hidden rounded-full bg-sky">
      <div className="growx h-full rounded-full transition-[width] duration-500" style={{ width: pct + '%', background: color }} />
    </div>
  );
}

export function Note({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-[20px] border border-lamp/25 p-3.5">
      <ClimberHead size={30} />
      <p className="text-[15px] leading-snug text-lamp">{children}</p>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block text-[15px] text-ink2">{label}<div className="mt-1.5">{children}</div></label>;
}

export const inputCls = 'h-12 w-full rounded-2xl border-[1.5px] border-line bg-card px-4 text-granite placeholder:text-ink3';
export const btnCls = 'press inline-flex min-h-12 items-center justify-center rounded-full bg-summit px-5 font-bold text-snow disabled:opacity-50';
export const btnGhost = 'press inline-flex min-h-11 items-center justify-center rounded-full border-[1.5px] border-granite px-4 text-sm font-bold disabled:opacity-50';

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-[15px] text-ink2">{children}</p>;
}

export function Loading() {
  return <div className="flex min-h-[40vh] items-center justify-center"><span className="sign breathe text-2xl text-ridge">Roping up…</span></div>;
}

/** Bottom sheet on phones, centred dialog on wide screens. Closes on Escape or a tap outside. */
export function Sheet({ title, onClose, onSubmit, children }: { title: string; onClose: () => void; onSubmit: (e: React.FormEvent) => void; children: ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    document.documentElement.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', esc); document.documentElement.style.overflow = ''; };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50">
      <button aria-label="Close" onClick={onClose} className="fade absolute inset-0 bg-black/60" />
      <form onSubmit={onSubmit} role="dialog" aria-modal="true" aria-labelledby="sheet-title"
        className="sheet absolute inset-x-0 bottom-0 mx-auto max-h-[92dvh] max-w-xl overflow-y-auto overscroll-contain rounded-t-[30px] bg-snow px-5 pt-6 pb-[max(24px,env(safe-area-inset-bottom))] md:bottom-auto md:top-[12vh] md:rounded-[30px] md:pb-6">
        <div className="flex items-center justify-between">
          <h2 id="sheet-title" className="sign text-[38px]">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="press flex size-11 items-center justify-center rounded-full border-[1.5px] border-line">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
          </button>
        </div>
        {children}
      </form>
    </div>
  );
}
