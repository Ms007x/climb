'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { applyDaylight, isNight } from '@/lib/daylight';
import { LOOPS, isTyping, poseFor } from '@/lib/coachPose';
import { Coach } from './Coach';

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
  // What he's acting out: AI working (thinking), a text box in use (notes), or the screen's own pose.
  const [busy, setBusy] = useState(0);
  const [typing, setTyping] = useState(false);
  const [pagePose, setPagePose] = useState<string | null>(null);
  const [moving, setMoving] = useState(true);
  const [talk, setTalk] = useState(false);
  const pose = poseFor({ path, busy, typing, page: pagePose });
  useEffect(() => {
    const ai = (e: Event) => setBusy((b) => Math.max(0, b + (e as CustomEvent<number>).detail));
    // focusout fires before the next box gets focus, so look once focus has settled.
    const focus = () => setTimeout(() => setTyping(isTyping(document.activeElement as HTMLInputElement | null)), 0);
    window.addEventListener('climb:ai', ai);
    document.addEventListener('focusin', focus); document.addEventListener('focusout', focus);
    return () => { window.removeEventListener('climb:ai', ai); document.removeEventListener('focusin', focus); document.removeEventListener('focusout', focus); };
  }, []);
  useEffect(() => { // screen loops play ~10 s then settle; thinking, notes, deep work and jogging last as long as they do
    setMoving(true);
    if (!LOOPS.includes(pose)) return;
    const t = setTimeout(() => setMoving(false), 10_000);
    return () => clearTimeout(t);
  }, [pose, path]);
  useEffect(() => { if (!say) return; setTalk(true); const t = setTimeout(() => setTalk(false), 1200); return () => clearTimeout(t); }, [say]);
  const readPose = () => setPagePose(shown('main [data-pose]')?.dataset.pose ?? null);
  useEffect(() => {
    const tick = () => { const n = isNight(); applyDaylight(n); setNight(n); };
    tick();
    const t = setInterval(tick, 60_000);
    const wake = () => document.visibilityState === 'visible' && tick();
    document.addEventListener('visibilitychange', wake);
    const head = new MutationObserver(() => applyDaylight(isNight())); // each new page brings its own daytime theme colour
    head.observe(document.head, { childList: true });
    return () => { head.disconnect(); clearInterval(t); document.removeEventListener('visibilitychange', wake); };
  }, []);

  const aim = (el: Element | null, speak = true) => {
    document.querySelectorAll('[data-lit]').forEach((x) => x.removeAttribute('data-lit'));
    target.current = el;
    if (el) { el.setAttribute('data-lit', ''); if (speak) setSay((el as HTMLElement).dataset.say ?? ''); }
  };

  // New screen: lamp off, then find what the page wants lit once its data has loaded.
  useEffect(() => {
    aim(null); setSay(''); readPose();
    let tries = 0;
    const t = setInterval(() => {
      readPose();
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
    const mo = new MutationObserver((changes) => {
      readPose();
      const el = target.current;
      // The lamp moved off what it was on (another day picked on Plan): follow it.
      const moved = el && !el.hasAttribute('data-lamp') && changes.some((c) => c.target === el && c.attributeName === 'data-lamp');
      if (el && el.isConnected && !moved) {
        const s = (el as HTMLElement).dataset.say ?? ''; setSay((x) => (x === s ? x : s));
      } else { const next = shown('main [data-lamp]'); if (next || el) aim(next); if (!next && el) setSay(''); }
    });
    mo.observe(main, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-say', 'data-lamp', 'data-pose'] });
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
        <Coach pose={pose} moving={moving} talk={talk} hop={hop} />
        {say && <p key={say} aria-live="polite" className="lamp-say mb-1 rounded-2xl rounded-bl-sm bg-bubble/92 px-3 py-2 text-[15px] leading-snug text-lamp shadow-sm ring-1 ring-lamp/15 backdrop-blur-sm"><span className="line-clamp-3">{say}</span></p>}
      </div>
    </div>
  );
}

/** Tell the headlamp something was just finished (the climber hops if it was the lit thing). */
export const clipIn = (el: EventTarget | null) => el?.dispatchEvent(new Event('climb:done', { bubbles: true }));
