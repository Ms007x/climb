// The climber. Mood changes the mouth and brows; `wave` raises the right arm once on arrival.
export type Mood = 'happy' | 'focus' | 'tired' | 'proud';

const MOUTH: Record<Mood, string> = {
  happy: 'M18.5 21.5 Q22 24.5 25.5 21.5',
  proud: 'M18 21 Q22 26 26 21 Z',
  focus: 'M19.5 22.5 H24.5',
  tired: 'M19 23.5 Q22 21.5 25 23.5',
};

export function Climber({ mood = 'happy', wave = false, size = 88, className = '' }: { mood?: Mood; wave?: boolean; size?: number; className?: string }) {
  return (
    <svg width={size * 0.6875} height={size} viewBox="0 0 44 64" aria-hidden="true" className={className}>
      <rect x="9" y="27" width="12" height="17" rx="3" fill="#5E6A8A" />
      <path d="M17 44 L15 58 M27 44 L29 58" stroke="#46527A" strokeWidth="5" strokeLinecap="round" />
      <rect x="11" y="56" width="8" height="5" rx="2" fill="#46527A" /><rect x="26" y="56" width="8" height="5" rx="2" fill="#46527A" />
      <rect x="13" y="26" width="18" height="20" rx="6" fill="#FF7A52" />
      <path d="M14 30 L8 40" stroke="#FF7A52" strokeWidth="5" strokeLinecap="round" />
      <g className={wave ? 'wave' : ''}><path d="M30 30 L37 22" stroke="#FF7A52" strokeWidth="5" strokeLinecap="round" /><circle cx="37.5" cy="21" r="2.8" fill="#E8B48F" /></g>
      <circle cx="22" cy="16" r="10" fill="#E8B48F" />
      <path d="M12 15 A10 10 0 0 1 32 15 Z" fill="#46527A" />
      <circle cx="22" cy="4.5" r="3" fill="#FF7A52" />
      {mood === 'focus' && <path d="M16.8 16.3 L20 16.5 M27.2 16.3 L24 16.5" stroke="#141B2D" strokeWidth="1.2" strokeLinecap="round" />}
      {mood === 'tired'
        ? <path d="M17 19 H20 M24 19 H27" stroke="#141B2D" strokeWidth="1.4" strokeLinecap="round" />
        : <><ellipse className="blink" cx="18.5" cy="18.6" rx="1.4" ry="1.6" fill="#141B2D" /><ellipse className="blink" cx="25.5" cy="18.6" rx="1.4" ry="1.6" fill="#141B2D" /></>}
      <path d={MOUTH[mood]} stroke="#141B2D" strokeWidth="1.4" fill={mood === 'proud' ? '#141B2D' : 'none'} strokeLinecap="round" />
    </svg>
  );
}

export function ClimberHead({ size = 28, light = false }: { size?: number; light?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="10 -2 24 26" aria-hidden="true" className="flex-none">
      <circle cx="22" cy="14" r="10" fill="#E8B48F" />
      <path d="M12 13 A10 10 0 0 1 32 13 Z" fill={light ? '#F4F6F7' : '#46527A'} />
      <circle cx="22" cy="2.5" r="3" fill="#FF7A52" />
      <circle cx="18.5" cy="16" r="1.4" fill="#141B2D" /><circle cx="25.5" cy="16" r="1.4" fill="#141B2D" />
    </svg>
  );
}

export function Peak({ className = '' }: { className?: string }) {
  return <svg width="14" height="8" viewBox="0 0 14 8" aria-hidden="true" className={className}><path d="M0 8 L5 2 L7.5 4.5 L9.5 0 L14 8Z" fill="var(--color-lamp)" /></svg>;
}
