import React from 'react';
import type { BeamFX, CandyPieceData, FloatingTextFX, ParticleFX, ShockwaveFX } from '../../game/types';

export function CandySVG({ piece }: { piece: CandyPieceData }) {
  const { color, special, isNew } = piece;
  const animClass = isNew ? 'animate-candy-drop' : '';

  if (special === 'color-bomb' || color === 'rainbow') {
    return (
      <div className={`relative w-[84%] h-[84%] flex items-center justify-center ${animClass}`}>
        <svg viewBox="0 0 64 64" className="w-full h-full drop-shadow-[0_4px_6px_rgba(0,0,0,0.55)]">
          <defs>
            <radialGradient id="cb-choco" cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#78422c" />
              <stop offset="55%" stopColor="#3f1d12" />
              <stop offset="100%" stopColor="#1e0b05" />
            </radialGradient>
          </defs>
          <circle cx="32" cy="32" r="27" fill="url(#cb-choco)" stroke="#fde68a" strokeWidth="2.5" />
          <g className="origin-center animate-rainbow-spin">
            <circle cx="21" cy="20" r="3.4" fill="#fb7185" />
            <circle cx="39" cy="17" r="3.4" fill="#facc15" />
            <circle cx="46" cy="31" r="3.4" fill="#4ade80" />
            <circle cx="38" cy="45" r="3.4" fill="#38bdf8" />
            <circle cx="21" cy="43" r="3.4" fill="#c084fc" />
            <circle cx="16" cy="31" r="3.1" fill="#fb923c" />
            <circle cx="32" cy="32" r="4.2" fill="#ffffff" opacity="0.92" />
          </g>
          <ellipse cx="24" cy="18" rx="9" ry="4" transform="rotate(-25 24 18)" fill="#ffffff" opacity="0.35" />
        </svg>
      </div>
    );
  }

  const uid = `${color}-${piece.id}`;
  const isWrapped = special === 'wrapped';
  const isStripedH = special === 'striped-h';
  const isStripedV = special === 'striped-v';

  const palettes = {
    red: { c1: '#fda4af', c2: '#f43f5e', c3: '#9f1239', stroke: '#ffe4e6' },
    orange: { c1: '#fed7aa', c2: '#fb923c', c3: '#c2410c', stroke: '#ffedd5' },
    yellow: { c1: '#fef08a', c2: '#facc15', c3: '#a16207', stroke: '#fef9c3' },
    green: { c1: '#bbf7d0', c2: '#22c55e', c3: '#15803d', stroke: '#dcfce7' },
    blue: { c1: '#bae6fd', c2: '#0ea5e9', c3: '#0369a1', stroke: '#e0f2fe' },
    purple: { c1: '#e9d5ff', c2: '#a855f7', c3: '#6b21a8', stroke: '#f3e8ff' },
  };
  const pal = palettes[color];

  return (
    <div className={`relative w-[82%] h-[82%] flex items-center justify-center ${animClass}`}>
      {isWrapped && (
        <div
          className="absolute -inset-[4px] rounded-xl border-2 border-amber-200/90 bg-white/15 shadow-[0_0_12px_rgba(253,224,71,0.7)] pointer-events-none"
          style={{
            clipPath: 'polygon(10% 0%, 90% 0%, 100% 15%, 100% 85%, 90% 100%, 10% 100%, 0% 85%, 0% 15%)',
          }}
        />
      )}
      <svg viewBox="0 0 64 64" className="w-full h-full drop-shadow-[0_4px_5px_rgba(12,6,28,0.52)]">
        <defs>
          <radialGradient id={`g-${uid}`} cx="32%" cy="26%" r="72%">
            <stop offset="0%" stopColor={pal.c1} />
            <stop offset="52%" stopColor={pal.c2} />
            <stop offset="100%" stopColor={pal.c3} />
          </radialGradient>
          <clipPath id={`clip-${uid}`}>
            {color === 'red' && (
              <path d="M32 56 C15 47 10 33 12 21 C14 12 22 9 32 13 C42 9 50 12 52 21 C54 33 49 47 32 56 Z" />
            )}
            {color === 'orange' && (
              <ellipse cx="32" cy="32" rx="22" ry="17" transform="rotate(-24 32 32)" />
            )}
            {color === 'yellow' && (
              <path d="M32 9 C46 14 55 28 52 42 C49 52 39 55 32 55 C25 55 15 52 12 42 C9 28 18 14 32 9 Z" />
            )}
            {color === 'green' && (
              <rect x="11" y="11" width="42" height="42" rx="13" />
            )}
            {color === 'blue' && <circle cx="32" cy="32" r="22" />}
            {color === 'purple' && (
              <path d="M32 9 C40 9 45 14 46 20 C52 22 54 29 51 35 C53 42 47 50 40 50 C37 54 27 54 24 50 C17 50 11 42 13 35 C10 29 12 22 18 20 C19 14 24 9 32 9 Z" />
            )}
          </clipPath>
        </defs>

        <g clipPath={`url(#clip-${uid})`}>
          <rect x="0" y="0" width="64" height="64" fill={`url(#g-${uid})`} />

          {/* Candy-specific subtle facet details */}
          {color === 'blue' && (
            <path
              d="M15 32 C22 22, 42 22, 49 32 C42 42, 22 42, 15 32 Z"
              fill="#ffffff"
              opacity="0.16"
            />
          )}
          {color === 'green' && (
            <rect x="16" y="16" width="32" height="32" rx="9" fill="none" stroke="#ffffff" strokeWidth="2" opacity="0.25" />
          )}
          {color === 'purple' && (
            <g fill="#ffffff" opacity="0.15">
              <circle cx="26" cy="24" r="6" />
              <circle cx="38" cy="24" r="6" />
              <circle cx="32" cy="34" r="7" />
            </g>
          )}

          {/* Crisp Sugar Stripes for Striped Candies */}
          {isStripedH && (
            <g fill="#ffffff" opacity="0.86">
              <rect x="0" y="14" width="64" height="5.5" />
              <rect x="0" y="29" width="64" height="6" />
              <rect x="0" y="45" width="64" height="5.5" />
            </g>
          )}
          {isStripedV && (
            <g fill="#ffffff" opacity="0.86">
              <rect x="14" y="0" width="5.5" height="64" />
              <rect x="29" y="0" width="6" height="64" />
              <rect x="45" y="0" width="5.5" height="64" />
            </g>
          )}

          {/* Glossy top highlight */}
          <ellipse cx="24" cy="19" rx="10" ry="4.5" transform="rotate(-24 24 19)" fill="#ffffff" opacity="0.58" />
          <circle cx="18" cy="25" r="2.2" fill="#ffffff" opacity="0.45" />
        </g>

        {/* Outer crisp candy rim */}
        {color === 'red' && (
          <path
            d="M32 56 C15 47 10 33 12 21 C14 12 22 9 32 13 C42 9 50 12 52 21 C54 33 49 47 32 56 Z"
            fill="none"
            stroke={pal.stroke}
            strokeWidth="2.2"
          />
        )}
        {color === 'orange' && (
          <ellipse
            cx="32"
            cy="32"
            rx="22"
            ry="17"
            transform="rotate(-24 32 32)"
            fill="none"
            stroke={pal.stroke}
            strokeWidth="2.2"
          />
        )}
        {color === 'yellow' && (
          <path
            d="M32 9 C46 14 55 28 52 42 C49 52 39 55 32 55 C25 55 15 52 12 42 C9 28 18 14 32 9 Z"
            fill="none"
            stroke={pal.stroke}
            strokeWidth="2.2"
          />
        )}
        {color === 'green' && (
          <rect x="11" y="11" width="42" height="42" rx="13" fill="none" stroke={pal.stroke} strokeWidth="2.2" />
        )}
        {color === 'blue' && <circle cx="32" cy="32" r="22" fill="none" stroke={pal.stroke} strokeWidth="2.2" />}
        {color === 'purple' && (
          <path
            d="M32 9 C40 9 45 14 46 20 C52 22 54 29 51 35 C53 42 47 50 40 50 C37 54 27 54 24 50 C17 50 11 42 13 35 C10 29 12 22 18 20 C19 14 24 9 32 9 Z"
            fill="none"
            stroke={pal.stroke}
            strokeWidth="2.2"
          />
        )}
      </svg>
    </div>
  );
}

export function BoardEffectsLayer({
  particles,
  beams,
  shockwaves,
  floatingTexts,
  comboBanner,
  comboId,
}: {
  particles: ParticleFX[];
  beams: BeamFX[];
  shockwaves: ShockwaveFX[];
  floatingTexts: FloatingTextFX[];
  comboBanner: string;
  comboId: number;
}) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[20px] z-30">
      {/* Striped Laser Beams */}
      {beams.map((b) =>
        b.orientation === 'h' ? (
          <div
            key={b.id}
            className="animate-beam-h absolute left-0 right-0 h-[10%] rounded-full"
            style={{
              top: `${b.index * 12.5 + 1.25}%`,
              background: `linear-gradient(90deg, transparent, #ffffff, ${b.color}, #ffffff, transparent)`,
              boxShadow: `0 0 18px ${b.color}`,
            }}
          />
        ) : (
          <div
            key={b.id}
            className="animate-beam-v absolute top-0 bottom-0 w-[10%] rounded-full"
            style={{
              left: `${b.index * 12.5 + 1.25}%`,
              background: `linear-gradient(180deg, transparent, #ffffff, ${b.color}, #ffffff, transparent)`,
              boxShadow: `0 0 18px ${b.color}`,
            }}
          />
        )
      )}

      {/* Bomb Shockwaves */}
      {shockwaves.map((s) => (
        <div
          key={s.id}
          className="animate-shock-ring absolute rounded-full border-4"
          style={{
            left: `${(s.col + 0.5) * 12.5}%`,
            top: `${(s.row + 0.5) * 12.5}%`,
            width: s.large ? '48%' : '30%',
            height: s.large ? '48%' : '30%',
            borderColor: '#fef08a',
            boxShadow: `0 0 24px ${s.color}, inset 0 0 16px #ffffff`,
          }}
        />
      ))}

      {/* Crush Sparkle Particles */}
      {particles.map((p) => (
        <span
          key={p.id}
          className="animate-particle-burst absolute rounded-full"
          style={
            {
              left: `${(p.col + 0.5) * 12.5}%`,
              top: `${(p.row + 0.5) * 12.5}%`,
              width: `${p.size}px`,
              height: `${p.size}px`,
              backgroundColor: p.color,
              boxShadow: `0 0 8px ${p.color}`,
              '--tx': `${p.tx}px`,
              '--ty': `${p.ty}px`,
            } as React.CSSProperties
          }
        />
      ))}

      {/* Floating Points */}
      {floatingTexts.map((f) => (
        <div
          key={f.id}
          className="animate-float-score absolute font-black text-sm md:text-base drop-shadow-[0_2px_3px_rgba(0,0,0,0.95)] whitespace-nowrap"
          style={{
            left: `${(f.col + 0.5) * 12.5}%`,
            top: `${(f.row + 0.3) * 12.5}%`,
            color: f.color,
          }}
        >
          {f.text}
        </div>
      ))}

      {/* Candy Crush Combo Callout Banner */}
      {comboBanner && (
        <div
          key={comboId}
          className="animate-combo-callout absolute left-1/2 top-1/2 z-40 px-5 py-2 rounded-2xl bg-gradient-to-b from-amber-300 via-pink-500 to-purple-700 border-2 border-white shadow-[0_10px_28px_rgba(0,0,0,0.75)] text-white font-black text-xl md:text-3xl tracking-wide whitespace-nowrap drop-shadow"
        >
          {comboBanner}
        </div>
      )}
    </div>
  );
}
