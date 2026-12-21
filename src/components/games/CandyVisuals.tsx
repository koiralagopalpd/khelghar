import React from 'react';
import type { BeamFX, CandyPieceData, FloatingTextFX, ParticleFX, ShockwaveFX } from '../../game/types';

export function CandySVG({ piece }: { piece: CandyPieceData }) {
  const { color, special, isNew } = piece;
  const animClass = isNew ? 'animate-candy-drop' : '';

  if (special === 'color-bomb' || color === 'rainbow') {
    return (
      <div className={`relative w-[92%] h-[92%] flex items-center justify-center ${animClass}`}>
        <div className="pointer-events-none absolute inset-0 rounded-full bg-amber-300/25 blur-[4px] animate-pulse" />
        <svg viewBox="0 0 64 64" className="w-full h-full drop-shadow-[0_4px_7px_rgba(0,0,0,0.65)]">
          <defs>
            <radialGradient id="cb-choco" cx="34%" cy="28%" r="72%">
              <stop offset="0%" stopColor="#9c563a" />
              <stop offset="52%" stopColor="#4c2113" />
              <stop offset="100%" stopColor="#1b0904" />
            </radialGradient>
          </defs>
          <circle cx="32" cy="32" r="28" fill="url(#cb-choco)" stroke="#fde68a" strokeWidth="2.6" />
          <g className="origin-center animate-rainbow-spin">
            <circle cx="21" cy="20" r="4" fill="#fb7185" stroke="#fff" strokeWidth="0.9" />
            <circle cx="39" cy="17" r="4" fill="#facc15" stroke="#fff" strokeWidth="0.9" />
            <circle cx="47" cy="31" r="4" fill="#4ade80" stroke="#fff" strokeWidth="0.9" />
            <circle cx="38" cy="46" r="4" fill="#38bdf8" stroke="#fff" strokeWidth="0.9" />
            <circle cx="20" cy="44" r="4" fill="#c084fc" stroke="#fff" strokeWidth="0.9" />
            <circle cx="15" cy="31" r="3.6" fill="#fb923c" stroke="#fff" strokeWidth="0.9" />
            <circle cx="32" cy="32" r="5" fill="#ffffff" />
          </g>
          <ellipse cx="24" cy="17" rx="10" ry="4.5" transform="rotate(-24 24 17)" fill="#ffffff" opacity="0.45" />
        </svg>
      </div>
    );
  }

  const uid = `${color}-${piece.id}`;
  const isWrapped = special === 'wrapped';
  const isStripedH = special === 'striped-h';
  const isStripedV = special === 'striped-v';

  const palettes = {
    red: { c1: '#fecdd3', c2: '#f43f5e', c3: '#881337', stroke: '#fff1f2' },
    orange: { c1: '#fed7aa', c2: '#fb923c', c3: '#9a3412', stroke: '#fff7ed' },
    yellow: { c1: '#fef9c3', c2: '#facc15', c3: '#854d0e', stroke: '#fefce8' },
    green: { c1: '#bbf7d0', c2: '#22c55e', c3: '#14532d', stroke: '#f0fdf4' },
    blue: { c1: '#bae6fd', c2: '#0ea5e9', c3: '#0c4a6e', stroke: '#f0f9ff' },
    purple: { c1: '#f3e8ff', c2: '#a855f7', c3: '#581c87', stroke: '#faf5ff' },
  };
  const pal = palettes[color];

  return (
    <div className={`relative w-[90%] h-[90%] flex items-center justify-center ${animClass}`}>
      {isWrapped && (
        <div
          className="absolute -inset-[3px] rounded-xl border-2 border-amber-200 bg-amber-300/20 shadow-[0_0_14px_rgba(253,224,71,0.85)] pointer-events-none animate-pulse"
          style={{
            clipPath: 'polygon(10% 0%, 90% 0%, 100% 15%, 100% 85%, 90% 100%, 10% 100%, 0% 85%, 0% 15%)',
          }}
        />
      )}
      <svg viewBox="0 0 64 64" className="w-full h-full drop-shadow-[0_4px_5px_rgba(8,3,20,0.62)]">
        <defs>
          <radialGradient id={`g-${uid}`} cx="30%" cy="24%" r="74%">
            <stop offset="0%" stopColor={pal.c1} />
            <stop offset="48%" stopColor={pal.c2} />
            <stop offset="100%" stopColor={pal.c3} />
          </radialGradient>
          <clipPath id={`clip-${uid}`}>
            {color === 'red' && (
              <path d="M32 57 C14 48 9 33 11 20 C13 11 22 8 32 12 C42 8 51 11 53 20 C55 33 50 48 32 57 Z" />
            )}
            {color === 'orange' && (
              <ellipse cx="32" cy="32" rx="23" ry="18" transform="rotate(-24 32 32)" />
            )}
            {color === 'yellow' && (
              <path d="M32 8 C47 13 56 28 53 43 C50 53 40 56 32 56 C24 56 14 53 11 43 C8 28 17 13 32 8 Z" />
            )}
            {color === 'green' && (
              <rect x="10" y="10" width="44" height="44" rx="14" />
            )}
            {color === 'blue' && <circle cx="32" cy="32" r="23" />}
            {color === 'purple' && (
              <path d="M32 8 C40 8 45 13 46 19 C53 21 55 29 52 35 C54 43 48 51 40 51 C37 55 27 55 24 51 C16 51 10 43 12 35 C9 29 11 21 18 19 C19 13 24 8 32 8 Z" />
            )}
          </clipPath>
        </defs>

        <g clipPath={`url(#clip-${uid})`}>
          <rect x="0" y="0" width="64" height="64" fill={`url(#g-${uid})`} />

          {/* Facet & sugar sheen details */}
          {color === 'red' && (
            <path d="M20 20 C24 15, 29 16, 31 20" fill="none" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" opacity="0.5" />
          )}
          {color === 'blue' && (
            <path
              d="M14 32 C22 20, 42 20, 50 32 C42 44, 22 44, 14 32 Z"
              fill="#ffffff"
              opacity="0.22"
            />
          )}
          {color === 'green' && (
            <rect x="15" y="15" width="34" height="34" rx="10" fill="none" stroke="#ffffff" strokeWidth="2.4" opacity="0.32" />
          )}
          {color === 'purple' && (
            <g fill="#ffffff" opacity="0.2">
              <circle cx="25" cy="24" r="6.5" />
              <circle cx="39" cy="24" r="6.5" />
              <circle cx="32" cy="35" r="7.5" />
            </g>
          )}

          {/* Crisp Sugar Stripes for Striped Candies */}
          {isStripedH && (
            <g fill="#ffffff" opacity="0.92">
              <rect x="0" y="13" width="64" height="6" />
              <rect x="0" y="29" width="64" height="6.5" />
              <rect x="0" y="45" width="64" height="6" />
            </g>
          )}
          {isStripedV && (
            <g fill="#ffffff" opacity="0.92">
              <rect x="13" y="0" width="6" height="64" />
              <rect x="29" y="0" width="6.5" height="64" />
              <rect x="45" y="0" width="6" height="64" />
            </g>
          )}

          {/* Glossy Sugar Glaze Highlight + Bottom Rim Bounce */}
          <ellipse cx="24" cy="18" rx="11" ry="5" transform="rotate(-24 24 18)" fill="#ffffff" opacity="0.68" />
          <circle cx="17" cy="25" r="2.6" fill="#ffffff" opacity="0.55" />
          <ellipse cx="36" cy="50" rx="10" ry="3" fill="#ffffff" opacity="0.22" />
        </g>

        {/* Outer crisp candy rim */}
        {color === 'red' && (
          <path
            d="M32 57 C14 48 9 33 11 20 C13 11 22 8 32 12 C42 8 51 11 53 20 C55 33 50 48 32 57 Z"
            fill="none"
            stroke={pal.stroke}
            strokeWidth="2.4"
          />
        )}
        {color === 'orange' && (
          <ellipse
            cx="32"
            cy="32"
            rx="23"
            ry="18"
            transform="rotate(-24 32 32)"
            fill="none"
            stroke={pal.stroke}
            strokeWidth="2.4"
          />
        )}
        {color === 'yellow' && (
          <path
            d="M32 8 C47 13 56 28 53 43 C50 53 40 56 32 56 C24 56 14 53 11 43 C8 28 17 13 32 8 Z"
            fill="none"
            stroke={pal.stroke}
            strokeWidth="2.4"
          />
        )}
        {color === 'green' && (
          <rect x="10" y="10" width="44" height="44" rx="14" fill="none" stroke={pal.stroke} strokeWidth="2.4" />
        )}
        {color === 'blue' && <circle cx="32" cy="32" r="23" fill="none" stroke={pal.stroke} strokeWidth="2.4" />}
        {color === 'purple' && (
          <path
            d="M32 8 C40 8 45 13 46 19 C53 21 55 29 52 35 C54 43 48 51 40 51 C37 55 27 55 24 51 C16 51 10 43 12 35 C9 29 11 21 18 19 C19 13 24 8 32 8 Z"
            fill="none"
            stroke={pal.stroke}
            strokeWidth="2.4"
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
