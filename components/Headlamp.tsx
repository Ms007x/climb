'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { applyDaylight, isNight } from '@/lib/daylight';

/**
 * Night mode's one idea: the climber's headlamp lights the one thing that matters on each screen.
 * The light is CSS on the card itself ([data-lit]), so it scrolls with the card and can't lag behind it.
 * Pages mark it with data-lamp (the default target) and data-say (what the climber says about it).
 * Tapping anything else with data-say moves the light there.
 */
// Next keeps recently visited pages mounted but hidden; only aim at what's on screen.
const shown = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.checkVisibility()) ?? null;

export function Headlamp() {
  const path = usePathname();
  const target = useRef<Element | null>(null);
  const [say, setSay] = useState('');
  const [hop, setHop] = useState(0);
  const [night, setNight] = useState(isNight);
  useEffect(() => {
    const tick = () => { const n = isNight(); applyDaylight(n); setNight(n); };
    tick();
    const t = setInterval(tick, 60_000);
    const wake = () => document.visibilityState === 'visible' && tick();
    document.addEventListener('visibilitychange', wake);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', wake); };
  }, []);

  const aim = (el: Element | null, speak = true) => {
    document.querySelectorAll('[data-lit]').forEach((x) => x.removeAttribute('data-lit'));
    target.current = el;
    if (el) { el.setAttribute('data-lit', ''); if (speak) setSay((el as HTMLElement).dataset.say ?? ''); }
  };

  // New screen: lamp off, then find what the page wants lit once its data has loaded.
  useEffect(() => {
    aim(null); setSay('');
    let tries = 0;
    const t = setInterval(() => {
      const el = shown('main [data-lamp]') ?? (tries > 8 ? shown('main [data-say]') : null);
      if (el || ++tries > 16) {
        clearInterval(t); if (!el) return;
        aim(el);
      }
    }, 200);
    return () => clearInterval(t);
  }, [path]);

  // Pages re-render with fresh data: keep following the lamp target (or its replacement).
  useEffect(() => {
    const main = document.querySelector('main'); if (!main) return;
    const mo = new MutationObserver(() => {
      const el = target.current;
      if (el && el.isConnected) {
        const s = (el as HTMLElement).dataset.say ?? ''; setSay((x) => (x === s ? x : s));
      } else if (el) { const next = shown('main [data-lamp]'); aim(next); if (!next) setSay(''); }
    });
    mo.observe(main, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-say', 'data-lamp'] });
    return () => mo.disconnect();
  }, []);

  // Tap something with something to say: look at it. Buttons inside still do their job.
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const el = (e.target as Element).closest?.('main [data-say]');
      if (el && el !== target.current) aim(el);
    };
    // Finishing the lit thing makes the climber hop.
    const done = (e: Event) => { if (target.current?.contains(e.target as Node)) setHop((h) => h + 1); };
    document.addEventListener('pointerdown', down);
    document.addEventListener('climb:done', done);
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('climb:done', done); };
  }, []);

  // Snow falls behind the cards, never over text.
  const snow = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = snow.current; if (!cv || !night || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const g = cv.getContext('2d')!, dpr = Math.min(devicePixelRatio, 2);
    const size = () => { cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; };
    size(); addEventListener('resize', size);
    const flakes = Array.from({ length: 48 }, (_, i) => ({ x: ((i * 137) % 100) / 100, y: ((i * 251) % 100) / 100, r: (1 + (i % 3)) * dpr * 0.6, v: (0.25 + (i % 5) * 0.1) / 1000 }));
    let raf = 0;
    const fall = () => {
      g.clearRect(0, 0, cv.width, cv.height); g.fillStyle = 'rgba(233,238,248,.7)';
      for (const f of flakes) {
        f.y += f.v; if (f.y > 1) f.y = -0.01;
        g.beginPath(); g.arc((f.x + Math.sin(f.y * 12) * 0.01) * cv.width, f.y * cv.height, f.r, 0, 7); g.fill();
      }
      raf = requestAnimationFrame(fall);
    };
    raf = requestAnimationFrame(fall);
    return () => { cancelAnimationFrame(raf); removeEventListener('resize', size); g.clearRect(0, 0, cv.width, cv.height); };
  }, [night]);

  const quiet = path === '/coach';
  return (
    <div className="headlamp">
      <canvas ref={snow} className="pointer-events-none fixed inset-0 -z-10 h-full w-full" aria-hidden="true" />
      <div className={`pointer-events-none fixed left-4 right-24 bottom-[calc(84px+env(safe-area-inset-bottom))] z-30 flex items-end gap-2.5 md:left-60 md:bottom-6 ${quiet ? 'invisible' : ''}`}>
        <svg key={hop} width="44" height="50" viewBox="0 0 44 50" aria-hidden="true" className={`flex-none ${hop ? 'lamp-hop' : ''}`}>
          <path d="M14 30 Q22 26 30 30 L32 48 H12 Z" fill="var(--color-summit)" />
          <circle cx="22" cy="18" r="10" fill="var(--color-skin)" />
          <path d="M12 16a10 10 0 0 1 20 0z" fill="#2E3856" />
          <rect x="12" y="13.5" width="20" height="3" fill="#46527A" />
          <circle className="lamp-bulb" cx="22" cy="13" r="3.2" fill="var(--color-lamp)" />
          <circle cx="18.5" cy="19" r="1.4" fill="var(--color-snow)" /><circle cx="25.5" cy="19" r="1.4" fill="var(--color-snow)" />
        </svg>
        {say && <p key={say} aria-live="polite" className="lamp-say mb-1 line-clamp-3 rounded-2xl rounded-bl-sm bg-bubble/92 px-3 py-2 text-[15px] leading-snug text-lamp shadow-sm ring-1 ring-lamp/15 backdrop-blur-sm">{say}</p>}
      </div>
    </div>
  );
}

/** Tell the headlamp something was just finished (the climber hops if it was the lit thing). */
export const clipIn = (el: EventTarget | null) => el?.dispatchEvent(new Event('climb:done', { bubbles: true }));
