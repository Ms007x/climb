import type { Pose } from '@/lib/coachPose';

// The corner climber, with a prop for every pose. Only the current pose's group shows (CSS: .pose-<name> .p-<name>).
// Motion lives in globals.css and only runs while `moving`; Reduce Motion stops all of it.
const ARM = { stroke: 'var(--color-summit)', strokeWidth: 4, strokeLinecap: 'round' as const, fill: 'none' };
const PAPER = '#EEF1F6', INK = '#8691AE';
const Hand = ({ x, y }: { x: number; y: number }) => <circle cx={x} cy={y} r="2.2" fill="var(--color-skin)" />;

export function Coach({ pose, moving, talk, hop }: { pose: Pose; moving: boolean; talk: boolean; hop: number }) {
  return (
    <svg key={hop} width="60" height="50" viewBox="0 0 60 50" aria-hidden="true" data-pose-now={pose}
      className={`coach flex-none overflow-visible pose-${pose} ${moving ? 'moving' : ''} ${talk ? 'talk' : ''} ${hop ? 'lamp-hop' : ''}`}>
      <g className="c-body">
        <path d="M14 30 Q22 26 30 30 L32 48 H12 Z" fill="var(--color-summit)" />

        {/* Head: tilts up for the summit, eyes half shut in deep work, mouth moves when he talks. */}
        <g className="c-head">
          <circle cx="22" cy="18" r="10" fill="var(--color-skin)" />
          <path d="M12 16a10 10 0 0 1 20 0z" fill="#2E3856" />
          <rect x="12" y="13.5" width="20" height="3" fill="#46527A" />
          <circle className="c-glow" cx="22" cy="13" r="7" fill="var(--color-lamp)" opacity="0" />
          <circle className="lamp-bulb" cx="22" cy="13" r="3.2" fill="var(--color-lamp)" />
          <g className="c-eyes"><circle cx="18.5" cy="19" r="1.4" fill="var(--color-snow)" /><circle cx="25.5" cy="19" r="1.4" fill="var(--color-snow)" /></g>
          <path className="c-mouth" d="M19.6 23.4 Q22 24.8 24.4 23.4" stroke="var(--color-snow)" strokeWidth="1.2" fill="none" strokeLinecap="round" />
        </g>

        {/* think: hand on chin, three thought dots */}
        <g className="p p-think">
          <path d="M28 32 Q32 30 26 27.5" {...ARM} /><Hand x={25.5} y={27.4} />
          <circle className="dot d1" cx="34" cy="10" r="1.5" fill="var(--color-lamp)" />
          <circle className="dot d2" cx="39" cy="7" r="2.1" fill="var(--color-lamp)" />
          <circle className="dot d3" cx="45.5" cy="4.2" r="2.7" fill="var(--color-lamp)" />
        </g>

        {/* notes: notepad, pencil scribbling */}
        <g className="p p-notes">
          <rect x="31" y="33" width="14" height="12" rx="1.5" fill={PAPER} stroke={INK} strokeWidth="0.6" />
          <path d="M33.5 37 H42.5 M33.5 40 H41" stroke={INK} strokeWidth="0.9" />
          <g className="scribble"><path d="M28 32 L37 38" {...ARM} /><Hand x={37.4} y={38.3} /><path d="M38 38 L42 33" stroke="#F2C14E" strokeWidth="1.8" strokeLinecap="round" /></g>
        </g>

        {/* pencil (quiz): the same pad, pencil tapping */}
        <g className="p p-pencil">
          <rect x="31" y="33" width="14" height="12" rx="1.5" fill={PAPER} stroke={INK} strokeWidth="0.6" />
          <path d="M33.5 37 H36 M33.5 40.5 H36" stroke={INK} strokeWidth="0.9" />
          <g className="tap"><path d="M28 32 L37 37" {...ARM} /><Hand x={37.4} y={37.3} /><path d="M38 37 L42 31.5" stroke="#F2C14E" strokeWidth="1.8" strokeLinecap="round" /></g>
        </g>

        {/* read: open book, a page turning */}
        <g className="p p-read">
          <path d="M38 34 L30 32 L30 43 L38 45 Z" fill={PAPER} stroke={INK} strokeWidth="0.6" />
          <path d="M38 34 L46 32 L46 43 L38 45 Z" fill={PAPER} stroke={INK} strokeWidth="0.6" />
          <path className="page" d="M38 34 L46 32 L46 43 L38 45 Z" fill="#DDE3EE" stroke={INK} strokeWidth="0.6" />
          <path d="M28 33 L32 41" {...ARM} /><Hand x={32.4} y={41.6} />
        </g>

        {/* summit: arm pointing up the mountain */}
        <g className="p p-summit"><path d="M28 32 L37 21" {...ARM} /><Hand x={37.6} y={20.2} /></g>

        {/* eat: bowl, spoon going to the mouth */}
        <g className="p p-eat">
          <path d="M33 39 H47 A7 5 0 0 1 33 39 Z" fill="#5E6A8A" />
          <path className="steam" d="M38 36 q-1.5 -2 0 -4 M42 36 q-1.5 -2 0 -4" stroke={INK} strokeWidth="0.9" fill="none" strokeLinecap="round" />
          <g className="spoon"><path d="M28 32 L37 36" {...ARM} /><Hand x={37.4} y={36.3} /><path d="M38 36 L41 37.5" stroke="#C7CEDB" strokeWidth="1.6" strokeLinecap="round" /></g>
        </g>

        {/* sip: water bottle up to the mouth */}
        <g className="p p-sip">
          <g className="bottle"><path d="M28 32 L35 37" {...ARM} /><Hand x={35.4} y={37.3} />
            <rect x="34" y="28" width="4.6" height="9.5" rx="1.4" fill="#6FB3E8" /><rect x="34.8" y="26.4" width="3" height="2" rx="0.6" fill="#2E3856" /></g>
        </g>

        {/* jog: arm pumping, a drop of sweat */}
        <g className="p p-jog">
          <g className="pump"><path d="M28 32 L34 38" {...ARM} /><Hand x={34.4} y={38.4} /></g>
          <path className="sweat" d="M33 12 q1.4 2.4 0 3.2 q-1.4 -0.8 0 -3.2 Z" fill="#6FB3E8" />
        </g>

        {/* coin: a ₹ coin flipped and caught */}
        <g className="p p-coin">
          <path d="M28 32 L36 31" {...ARM} /><Hand x={36.6} y={30.8} />
          <g className="coin"><circle cx="37" cy="26" r="3.4" fill="#F2C14E" stroke="#C9962B" strokeWidth="0.7" />
            <text x="37" y="27.6" textAnchor="middle" fontSize="4.4" fontWeight="700" fill="#7A5A12">₹</text></g>
        </g>

        {/* tick: checklist, ticks drawn one by one */}
        <g className="p p-tick">
          <rect x="32" y="29" width="13" height="16" rx="1.5" fill={PAPER} stroke={INK} strokeWidth="0.6" />
          <rect x="35.5" y="27.8" width="6" height="2.4" rx="0.8" fill="#46527A" />
          <path d="M38 34 H43 M38 38 H43 M38 42 H43" stroke={INK} strokeWidth="0.9" />
          <path className="chk c1" d="M33.5 34 l1 1 l1.8 -2" stroke="var(--color-summit)" strokeWidth="1.1" fill="none" pathLength="1" />
          <path className="chk c2" d="M33.5 38 l1 1 l1.8 -2" stroke="var(--color-summit)" strokeWidth="1.1" fill="none" pathLength="1" />
          <path className="chk c3" d="M33.5 42 l1 1 l1.8 -2" stroke="var(--color-summit)" strokeWidth="1.1" fill="none" pathLength="1" />
          <path d="M28 33 L32 40" {...ARM} /><Hand x={32.3} y={40.5} />
        </g>
      </g>
    </svg>
  );
}
