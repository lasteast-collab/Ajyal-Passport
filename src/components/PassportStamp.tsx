import type { ReactElement } from 'react';
import type { Stamp } from '../lib/types';
import { useI18n } from '../lib/i18n';
import { Flag } from './Brand';
import { cx } from './ui';

function hash(s: string) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); }

const FRAMES: Record<string, (c: string) => ReactElement> = {
  circle: (c) => (<>
    <circle cx="120" cy="120" r="112" fill="none" stroke={c} strokeWidth="7" />
    <circle cx="120" cy="120" r="98" fill="none" stroke={c} strokeWidth="2" />
    <circle cx="120" cy="120" r="70" fill="none" stroke={c} strokeWidth="1.5" strokeDasharray="3 4" />
  </>),
  rect: (c) => (<>
    <rect x="10" y="28" width="220" height="184" rx="10" fill="none" stroke={c} strokeWidth="7" />
    <rect x="22" y="40" width="196" height="160" rx="4" fill="none" stroke={c} strokeWidth="2" />
  </>),
  oval: (c) => (<>
    <ellipse cx="120" cy="120" rx="114" ry="96" fill="none" stroke={c} strokeWidth="7" />
    <ellipse cx="120" cy="120" rx="100" ry="82" fill="none" stroke={c} strokeWidth="2" />
  </>),
  hexagon: (c) => (<>
    <polygon points="120,6 219,63 219,177 120,234 21,177 21,63" fill="none" stroke={c} strokeWidth="7" strokeLinejoin="round" />
    <polygon points="120,22 205,71 205,169 120,218 35,169 35,71" fill="none" stroke={c} strokeWidth="2" strokeLinejoin="round" />
  </>),
  triangle: (c) => (<>
    <polygon points="120,8 234,226 6,226" fill="none" stroke={c} strokeWidth="7" strokeLinejoin="round" />
    <polygon points="120,30 216,214 24,214" fill="none" stroke={c} strokeWidth="2" strokeLinejoin="round" />
  </>),
};

/**
 * A personalised passport stamp: real-looking ink frame with the country,
 * flag, emblem, date & time, score, holder and verification code.
 */
export function PassportStamp({ stamp, holder, size = 220, animate = false, className = '' }:
  { stamp: Stamp; holder?: string; size?: number; animate?: boolean; className?: string }) {
  const { lang, fmtDate } = useI18n();
  const c = stamp.country;
  const color = c.stamp_color || '#1f3a8a';
  const rot = (hash(stamp.verification_code) % 17) - 8;
  const local = (c.tr?.[lang]?.name ?? c.tr?.en?.name ?? c.iso2);
  const enName = (c.tr?.en?.name ?? c.iso2).toUpperCase();
  const id = `s${hash(stamp.id) % 100000}`;
  const isTri = c.stamp_shape === 'triangle';
  return (
    <div className={cx('relative select-none', animate && 'anim-stamp-slam', className)} style={{ width: size, height: size, transform: animate ? undefined : `rotate(${rot}deg)`, fontSize: size / 20 }}
      aria-label={`${local} — ${stamp.score_pct}% — ${fmtDate(stamp.awarded_at, true)}`} role="img">
      <svg viewBox="0 0 240 240" className="absolute inset-0 h-full w-full" style={{ mixBlendMode: 'multiply', opacity: 0.92 }}>
        <defs>
          <filter id={`${id}-ink`}>
            <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed={hash(stamp.id) % 50} result="n" />
            <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1.6 1.25" result="m" />
            <feComposite in="SourceGraphic" in2="m" operator="in" />
          </filter>
          <path id={`${id}-top`} d="M 36 120 A 84 84 0 0 1 204 120" />
          <path id={`${id}-bot`} d="M 30 120 A 90 90 0 0 0 210 120" />
        </defs>
        <g filter={`url(#${id}-ink)`}>
          {(FRAMES[c.stamp_shape] ?? FRAMES.circle)(color)}
          {c.stamp_shape === 'circle' && (
            <g fill={color} fontFamily="Cinzel, Georgia, serif" fontWeight="700">
              <text fontSize="15" letterSpacing="2"><textPath href={`#${id}-top`} startOffset="50%" textAnchor="middle">★ {enName} ★</textPath></text>
              <text fontSize="11" letterSpacing="3"><textPath href={`#${id}-bot`} startOffset="50%" textAnchor="middle">AJYAL • ARRIVED • {stamp.stamp_type === 'bonus' ? 'BONUS' : 'ADMITTED'}</textPath></text>
            </g>
          )}
        </g>
      </svg>
      <div className={cx('absolute inset-0 flex flex-col items-center justify-center text-center leading-tight', isTri && 'pt-[22%]')} style={{ color }}>
        {c.stamp_shape !== 'circle' && <div className="font-display font-bold tracking-widest" style={{ fontSize: '0.8em' }}>{enName}</div>}
        <div className="flex items-center gap-[0.3em]" style={{ marginTop: '0.2em' }}>
          <Flag iso2={c.iso2} className="!rounded-[2px]" title={local} />
          <span style={{ fontSize: '1.5em' }} aria-hidden>{c.stamp_motif}</span>
        </div>
        <div className="font-bold" style={{ fontSize: '1.05em', marginTop: '0.15em' }}>{local}</div>
        <div className="font-mono font-semibold" style={{ fontSize: '0.72em' }}>{fmtDate(stamp.awarded_at, true)}</div>
        <div className="font-display font-bold" style={{ fontSize: '0.9em' }}>★ {stamp.score_pct}% ★</div>
        {holder && <div className="max-w-[70%] truncate font-semibold" style={{ fontSize: '0.68em' }}>{holder}</div>}
        <div className="font-mono" style={{ fontSize: '0.6em', opacity: 0.85 }}>{stamp.verification_code}</div>
      </div>
    </div>
  );
}

/** Faded placeholder for a stamp not yet earned. */
export function EmptyStampSlot({ label, size = 140 }: { label: string; size?: number }) {
  return (
    <div className="flex items-center justify-center rounded-full border-2 border-dashed border-navy-200 text-center text-xs text-slate-400" style={{ width: size, height: size }}>
      <span className="px-4">{label}</span>
    </div>
  );
}
