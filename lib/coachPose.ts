// What the corner climber is doing. Pure, so the priority rules are testable without a browser.

export const POSES = ['think', 'notes', 'summit', 'eat', 'sip', 'jog', 'read', 'pencil', 'deep', 'coin', 'tick', 'idle'] as const;
export type Pose = (typeof POSES)[number];

/** Screen poses that play for a few seconds, then settle to breathing. The rest last as long as their cause. */
export const LOOPS: Pose[] = ['summit', 'eat', 'sip', 'read', 'pencil', 'coin', 'tick'];

const BY_PATH: Record<string, Pose> = {
  '/': 'summit', '/fuel': 'sip', '/learn': 'read', '/course': 'read', '/library': 'read', '/focus': 'read',
  '/money': 'coin', '/savings': 'coin', '/plan': 'tick', '/tasks': 'tick',
};

/** AI working > typing > what the page asks for (data-pose) > the screen's default. */
export function poseFor(a: { path: string; busy: number; typing: boolean; page: string | null }): Pose {
  if (a.busy > 0) return 'think';
  if (a.typing) return 'notes';
  if (a.page && (POSES as readonly string[]).includes(a.page)) return a.page as Pose;
  return BY_PATH[a.path] ?? 'idle';
}

const TEXT = new Set(['', 'text', 'search', 'email', 'url', 'number', 'tel', 'password', 'date', 'time']);
/** A box you type into (not a checkbox, radio, select or button). */
export const isTyping = (el: { tagName: string; type?: string } | null) =>
  !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && TEXT.has(el.type ?? '')));
