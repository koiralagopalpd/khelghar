import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { Crown, RotateCcw, Target, Trophy } from 'lucide-react';
import { GameRoom, PlayMode, UserProfile } from '../../types/game';
import { soundFX } from '../../lib/sound';
import { recordMatchResult, submitRoomMove } from '../../lib/firestoreService';
import { loadAiGameState, saveAiGameState } from '../../lib/sessionStorage';

export interface CarromCoin {
  id: number;
  type: 'W' | 'B' | 'Q';
  x: number;
  y: number;
  vx: number;
  vy: number;
  pocketed: boolean;
}

export interface CarromShot {
  moveId: number;
  seat: number;
  strikerX: number;
  strikerY: number;
  vx: number;
  vy: number;
}

export interface CarromState {
  coins: CarromCoin[];
  turnSeat: number; // 0 = White (bottom), 1 = Black (top)
  queenOwnerSeat: number | null; // null = on board or unclaimed, 0/1 = covered!
  queenPendingSeat: number | null; // pocketed Queen, needs cover on this or next turn
  scores: [number, number];
  winnerSeat: number | null;
  lastShot: CarromShot | null;
  lastEvent: string;
}

const BOARD_SIZE = 640;
const RIM = 44;
const INNER_MIN = RIM;
const INNER_MAX = BOARD_SIZE - RIM;
const COIN_R = 13.5;
const STRIKER_R = 17.5;
const POCKET_R = 22;
const POCKETS: [number, number][] = [
  [66, 66],
  [574, 66],
  [66, 574],
  [574, 574],
];

const BASELINE_Y: [number, number] = [516, 124];
const BASELINE_X_MIN = 134;
const BASELINE_X_MAX = 506;

export function createInitialCarromState(): CarromState {
  const cx = 320;
  const cy = 320;
  const coins: CarromCoin[] = [];
  let id = 0;

  // Queen at center
  coins.push({ id: id++, type: 'Q', x: cx, y: cy, vx: 0, vy: 0, pocketed: false });

  // Inner ring of 6 coins
  const r1 = COIN_R * 2 + 0.8;
  for (let i = 0; i < 6; i++) {
    const ang = (i * Math.PI) / 3;
    coins.push({
      id: id++,
      type: i % 2 === 0 ? 'W' : 'B',
      x: cx + Math.cos(ang) * r1,
      y: cy + Math.sin(ang) * r1,
      vx: 0,
      vy: 0,
      pocketed: false,
    });
  }

  // Outer ring of 12 coins (6 on corners, 6 on midpoints -> total 9W, 9B, 1Q)
  const r2Corner = r1 * 2;
  const r2Mid = Math.sqrt(3) * r1;
  for (let i = 0; i < 12; i++) {
    const ang = (i * Math.PI) / 6;
    const dist = i % 2 === 0 ? r2Corner : r2Mid;
    const type: 'W' | 'B' = i % 2 === 0 ? 'W' : 'B';
    coins.push({
      id: id++,
      type,
      x: cx + Math.cos(ang) * dist,
      y: cy + Math.sin(ang) * dist,
      vx: 0,
      vy: 0,
      pocketed: false,
    });
  }

  // Adjust counts strictly to 9 White, 9 Black
  // Currently ring1 has 3W/3B, ring2 has 6W/6B => exact 9W + 9B + 1Q = 19!
  return {
    coins,
    turnSeat: 0,
    queenOwnerSeat: null,
    queenPendingSeat: null,
    scores: [0, 0],
    winnerSeat: null,
    lastShot: null,
    lastEvent: 'सेतो (तल्लो) पक्षको पालो: स्ट्राइकर सार्नुहोस् र तानेर हान्नुहोस्!',
  };
}

function stepCarromPhysics(
  bodies: { id: number; type: 'W' | 'B' | 'Q' | 'S'; x: number; y: number; vx: number; vy: number; r: number; mass: number; pocketed: boolean }[],
  dt: number,
  onPocketed: (type: 'W' | 'B' | 'Q' | 'S', id: number) => void,
  onClack: (speed: number) => void
) {
  const subSteps = 4;
  const subDt = dt / subSteps;

  for (let s = 0; s < subSteps; s++) {
    // Move & friction
    for (const b of bodies) {
      if (b.pocketed) continue;
      b.x += b.vx * subDt;
      b.y += b.vy * subDt;

      const drag = Math.pow(0.28, subDt);
      b.vx *= drag;
      b.vy *= drag;
      if (Math.hypot(b.vx, b.vy) < 8) {
        b.vx = 0;
        b.vy = 0;
      }

      // Cushion collisions
      if (b.x - b.r < INNER_MIN) {
        b.x = INNER_MIN + b.r;
        b.vx = Math.abs(b.vx) * 0.8;
      } else if (b.x + b.r > INNER_MAX) {
        b.x = INNER_MAX - b.r;
        b.vx = -Math.abs(b.vx) * 0.8;
      }
      if (b.y - b.r < INNER_MIN) {
        b.y = INNER_MIN + b.r;
        b.vy = Math.abs(b.vy) * 0.8;
      } else if (b.y + b.r > INNER_MAX) {
        b.y = INNER_MAX - b.r;
        b.vy = -Math.abs(b.vy) * 0.8;
      }

      // Pocket detection
      for (const [px, py] of POCKETS) {
        if (Math.hypot(b.x - px, b.y - py) < POCKET_R) {
          b.pocketed = true;
          b.vx = 0;
          b.vy = 0;
          onPocketed(b.type, b.id);
          break;
        }
      }
    }

    // Circle-circle elastic collisions
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      if (a.pocketed) continue;
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j];
        if (b.pocketed) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        const minDist = a.r + b.r;
        if (dist > 0 && dist < minDist) {
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = minDist - dist;
          const totalMass = a.mass + b.mass;
          a.x -= nx * overlap * (b.mass / totalMass);
          a.y -= ny * overlap * (b.mass / totalMass);
          b.x += nx * overlap * (a.mass / totalMass);
          b.y += ny * overlap * (a.mass / totalMass);

          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const velAlongNormal = rvx * nx + rvy * ny;
          if (velAlongNormal < 0) {
            const restitution = 0.86;
            const impulse = (-(1 + restitution) * velAlongNormal) / (1 / a.mass + 1 / b.mass);
            a.vx -= (impulse / a.mass) * nx;
            a.vy -= (impulse / a.mass) * ny;
            b.vx += (impulse / b.mass) * nx;
            b.vy += (impulse / b.mass) * ny;
            if (Math.abs(velAlongNormal) > 35) {
              onClack(Math.min(1.4, Math.abs(velAlongNormal) / 450));
            }
          }
        }
      }
    }
  }
}

function resolveShotOutcome(
  prevState: CarromState,
  settledCoins: CarromCoin[],
  pocketedThisShot: ('W' | 'B' | 'Q' | 'S')[],
  seat: number,
  shot: CarromShot,
  playerNames: string[]
): CarromState {
  const coins = settledCoins.map((c) => ({ ...c, vx: 0, vy: 0 }));
  const myType: 'W' | 'B' = seat === 0 ? 'W' : 'B';
  const myPocketedCount = pocketedThisShot.filter((t) => t === myType).length;
  const strikerFoul = pocketedThisShot.includes('S');
  const queenPocketed = pocketedThisShot.includes('Q');

  let queenOwnerSeat = prevState.queenOwnerSeat;
  let queenPendingSeat = prevState.queenPendingSeat;
  let keepTurn = false;
  let msg = '';

  const returnCoinToCenter = (type: 'W' | 'B' | 'Q') => {
    const target = coins.find((c) => c.type === type && c.pocketed);
    if (target) {
      target.pocketed = false;
      target.x = 320 + (Math.random() - 0.5) * 18;
      target.y = 320 + (Math.random() - 0.5) * 18;
    }
  };

  if (strikerFoul) {
    soundFX.playFoul();
    returnCoinToCenter(myType);
    if (queenPendingSeat === seat) {
      returnCoinToCenter('Q');
      queenPendingSeat = null;
    }
    msg = `${playerNames[seat]} ले स्ट्राइकर खसाल्नुभयो (Foul)! १ गोटी फिर्ता।`;
    keepTurn = false;
  } else {
    if (queenPocketed) {
      queenPendingSeat = seat;
    }

    if (queenPendingSeat === seat) {
      if (myPocketedCount > 0) {
        queenOwnerSeat = seat;
        queenPendingSeat = null;
        keepTurn = true;
        msg = `${playerNames[seat]} ले रानी (Queen) कभर गर्नुभयो! (+३ अंक)`;
      } else if (queenPocketed) {
        keepTurn = true;
        msg = `${playerNames[seat]} ले रानी खसाल्नुभयो — अब अर्को शटमा कभर गर्नुहोस्!`;
      } else {
        returnCoinToCenter('Q');
        queenPendingSeat = null;
        keepTurn = false;
        msg = `${playerNames[seat]} ले रानी कभर गर्न सक्नुभएन, रानी बीचमा फर्कियो।`;
      }
    } else if (myPocketedCount > 0) {
      keepTurn = true;
      msg = `${playerNames[seat]} ले गोटी खसाल्नुभयो — फेरि पालो!`;
    } else {
      keepTurn = false;
      msg = `${playerNames[seat === 0 ? 1 : 0]} को पालो।`;
    }
  }

  const wPocketed = coins.filter((c) => c.type === 'W' && c.pocketed).length;
  const bPocketed = coins.filter((c) => c.type === 'B' && c.pocketed).length;
  const scores: [number, number] = [
    wPocketed + (queenOwnerSeat === 0 ? 3 : 0),
    bPocketed + (queenOwnerSeat === 1 ? 3 : 0),
  ];

  let winnerSeat: number | null = null;
  if (wPocketed === 9 && queenPendingSeat === null) winnerSeat = 0;
  else if (bPocketed === 9 && queenPendingSeat === null) winnerSeat = 1;

  const nextSeat = winnerSeat !== null ? seat : keepTurn ? seat : seat === 0 ? 1 : 0;

  return {
    coins,
    turnSeat: nextSeat,
    queenOwnerSeat,
    queenPendingSeat,
    scores,
    winnerSeat,
    lastShot: shot,
    lastEvent: winnerSeat !== null ? `${playerNames[winnerSeat]} ले क्याराम बोर्ड जित्नुभयो!` : msg,
  };
}

interface Props {
  mode: PlayMode;
  room: GameRoom | null;
  currentUser: UserProfile | null;
  onExit: () => void;
  onScoreSaved?: () => void;
}

export const CarromGame: React.FC<Props> = ({
  mode,
  room,
  currentUser,
  onExit,
  onScoreSaved,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [localState, setLocalState] = useState<CarromState>(() => {
    const saved = loadAiGameState<CarromState>('carrom');
    if (saved && Array.isArray(saved.coins) && saved.coins.length === 19) {
      return saved;
    }
    return createInitialCarromState();
  });
  const [strikerX, setStrikerX] = useState(320);
  const [isSimulating, setIsSimulating] = useState(false);
  const [dragAim, setDragAim] = useState<{ x: number; y: number } | null>(null);
  const [scoreSaved, setScoreSaved] = useState(false);
  const lastPlayedMoveIdRef = useRef<number>(0);

  useEffect(() => {
    if (mode === 'ai') {
      saveAiGameState('carrom', localState);
    }
  }, [mode, localState]);

  useEffect(() => {
    const persist = () => {
      if (mode === 'ai') saveAiGameState('carrom', localState);
    };
    window.addEventListener('pagehide', persist);
    document.addEventListener('visibilitychange', persist);
    return () => {
      window.removeEventListener('pagehide', persist);
      document.removeEventListener('visibilitychange', persist);
    };
  }, [mode, localState]);

  const state: CarromState = useMemo(() => {
    if (mode === 'online' && room?.gameState && Array.isArray((room.gameState as unknown as CarromState).coins)) {
      return room.gameState as unknown as CarromState;
    }
    return localState;
  }, [mode, room, localState]);

  const playerNames = useMemo(() => {
    if (mode === 'online' && room) {
      return [
        room.players.find((p) => p.seatIndex === 0)?.displayName || 'सेतो पक्ष',
        room.players.find((p) => p.seatIndex === 1)?.displayName || 'कालो पक्ष',
      ];
    }
    if (mode === 'ai') {
      return [currentUser?.displayName || 'तपाईं (सेतो)', 'चौतारी AI (कालो)'];
    }
    return ['खेलाडी १ (सेतो)', 'खेलाडी २ (कालो)'];
  }, [mode, room, currentUser]);

  const mySeat = useMemo(() => {
    if (mode !== 'online' || !room || !currentUser) return 0;
    return room.players.find((p) => p.uid === currentUser.uid)?.seatIndex ?? -1;
  }, [mode, room, currentUser]);

  const canShoot = useMemo(() => {
    if (isSimulating || state.winnerSeat !== null) return false;
    if (mode === 'online') return room?.status === 'playing' && mySeat === state.turnSeat;
    if (mode === 'ai') return state.turnSeat === 0;
    return true;
  }, [isSimulating, state.winnerSeat, state.turnSeat, mode, room, mySeat]);

  // Ref-based simulation state so 60fps animation never triggers React renders per frame
  const simBodiesRef = useRef<
    { id: number; type: 'W' | 'B' | 'Q' | 'S'; x: number; y: number; vx: number; vy: number; r: number; mass: number; pocketed: boolean }[] | null
  >(null);

  // Check if striker position overlaps any coin on baseline
  const isStrikerBlocked = useMemo(() => {
    const sy = BASELINE_Y[state.turnSeat];
    return state.coins.some(
      (c) => !c.pocketed && Math.hypot(c.x - strikerX, c.y - sy) < COIN_R + STRIKER_R + 1
    );
  }, [state.coins, state.turnSeat, strikerX]);

  useEffect(() => {
    if (state.winnerSeat !== null) {
      soundFX.playWin();
      confetti({ particleCount: 95, spread: 75, origin: { y: 0.6 } });
      if (currentUser && !scoreSaved) {
        setScoreSaved(true);
        const didWin = mode === 'online' ? state.winnerSeat === mySeat : state.winnerSeat === 0;
        recordMatchResult({
          uid: currentUser.uid,
          gameType: 'carrom',
          won: didWin,
          roomId: room?.id,
        })
          .then(() => onScoreSaved?.())
          .catch(() => {});
      }
    }
  }, [state.winnerSeat, currentUser, scoreSaved, mode, mySeat, room?.id, onScoreSaved]);

  const commitState = useCallback(
    async (next: CarromState) => {
      if (mode === 'online' && room) {
        const winnerPlayer =
          next.winnerSeat !== null ? room.players.find((p) => p.seatIndex === next.winnerSeat) : undefined;
        await submitRoomMove({
          roomId: room.id,
          moveCount: room.moveCount + 1,
          currentTurnSeat: next.turnSeat,
          gameState: next as unknown as Record<string, unknown>,
          winnerUid: winnerPlayer?.uid || '',
          winnerName: winnerPlayer?.displayName || '',
        });
      } else {
        setLocalState(next);
      }
    },
    [mode, room]
  );

  // Run animated physics shot
  const executeShot = useCallback(
    (shot: CarromShot, baseCoins: CarromCoin[], shouldCommit: boolean) => {
      setIsSimulating(true);
      soundFX.playClack(1.1);

      const bodies = [
        ...baseCoins.map((c) => ({
          ...c,
          vx: 0,
          vy: 0,
          r: COIN_R,
          mass: 1,
        })),
        {
          id: 999,
          type: 'S' as const,
          x: shot.strikerX,
          y: shot.strikerY,
          vx: shot.vx,
          vy: shot.vy,
          r: STRIKER_R,
          mass: 2.1,
          pocketed: false,
        },
      ];
      simBodiesRef.current = bodies;
      const pocketedList: ('W' | 'B' | 'Q' | 'S')[] = [];
      let lastClackAt = 0;

      let rafId = 0;
      let simElapsed = 0;

      const tick = (now: number) => {
        stepCarromPhysics(
          bodies,
          1 / 60,
          (type) => {
            pocketedList.push(type);
            if (type === 'S') soundFX.playFoul();
            else soundFX.playPocket();
          },
          (spd) => {
            if (now - lastClackAt > 45) {
              lastClackAt = now;
              soundFX.playClack(spd);
            }
          }
        );
        simElapsed += 1 / 60;

        const maxSpd = bodies.reduce((m, b) => (b.pocketed ? m : Math.max(m, Math.hypot(b.vx, b.vy))), 0);
        if (maxSpd > 0.5 && simElapsed < 5.5) {
          rafId = requestAnimationFrame(tick);
        } else {
          simBodiesRef.current = null;
          setIsSimulating(false);
          if (shouldCommit) {
            const settledCoins: CarromCoin[] = bodies
              .filter((b) => b.type !== 'S')
              .map((b) => ({
                id: b.id,
                type: b.type as 'W' | 'B' | 'Q',
                x: Math.round(b.x * 100) / 100,
                y: Math.round(b.y * 100) / 100,
                vx: 0,
                vy: 0,
                pocketed: b.pocketed,
              }));
            const next = resolveShotOutcome(state, settledCoins, pocketedList, shot.seat, shot, playerNames);
            commitState(next);
          }
        }
      };

      rafId = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(rafId);
    },
    [commitState, playerNames, state]
  );

  // Play sound on remote shot arrival
  useEffect(() => {
    if (mode === 'online' && state.lastShot && state.lastShot.moveId !== lastPlayedMoveIdRef.current) {
      lastPlayedMoveIdRef.current = state.lastShot.moveId;
      soundFX.playClack(0.9);
    }
  }, [mode, state.lastShot]);

  // AI Turn for seat 1 (Black)
  useEffect(() => {
    if (mode !== 'ai' || isSimulating || state.winnerSeat !== null || state.turnSeat !== 1) return;
    const timer = setTimeout(() => {
      const targets = state.coins.filter((c) => !c.pocketed && (c.type === 'B' || c.type === 'Q'));
      const chosen = targets[Math.floor(Math.random() * targets.length)] || state.coins.find((c) => !c.pocketed);
      if (!chosen) return;

      // Find nearest pocket to chosen coin and aim along pocket line
      let bestPocket = POCKETS[2];
      let bestDist = Infinity;
      for (const p of POCKETS) {
        const d = Math.hypot(p[0] - chosen.x, p[1] - chosen.y);
        if (d < bestDist) {
          bestDist = d;
          bestPocket = p;
        }
      }

      // Compute ghost ball impact point
      const pDx = chosen.x - bestPocket[0];
      const pDy = chosen.y - bestPocket[1];
      const pLen = Math.hypot(pDx, pDy) || 1;
      const aimX = chosen.x + (pDx / pLen) * (COIN_R + STRIKER_R * 0.7);
      const aimY = chosen.y + (pDy / pLen) * (COIN_R + STRIKER_R * 0.7);

      // Find non-overlapping striker X on top baseline
      let sx = Math.max(BASELINE_X_MIN, Math.min(BASELINE_X_MAX, aimX + (Math.random() - 0.5) * 60));
      const sy = BASELINE_Y[1];
      for (let attempt = 0; attempt < 10; attempt++) {
        const blocked = state.coins.some((c) => !c.pocketed && Math.hypot(c.x - sx, c.y - sy) < COIN_R + STRIKER_R + 2);
        if (!blocked) break;
        sx = BASELINE_X_MIN + Math.random() * (BASELINE_X_MAX - BASELINE_X_MIN);
      }

      const dx = aimX - sx;
      const dy = aimY - sy;
      const len = Math.hypot(dx, dy) || 1;
      const power = 980 + Math.random() * 240;

      executeShot(
        {
          moveId: Date.now(),
          seat: 1,
          strikerX: sx,
          strikerY: sy,
          vx: (dx / len) * power,
          vy: (dy / len) * power,
        },
        state.coins,
        true
      );
    }, 750);
    return () => clearTimeout(timer);
  }, [mode, isSimulating, state, executeShot]);

  // Canvas Render Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    const render = () => {
      ctx.clearRect(0, 0, BOARD_SIZE, BOARD_SIZE);

      // Outer Rosewood Frame
      ctx.fillStyle = '#4A2616';
      ctx.fillRect(0, 0, BOARD_SIZE, BOARD_SIZE);
      ctx.strokeStyle = '#7C4328';
      ctx.lineWidth = 4;
      ctx.strokeRect(4, 4, BOARD_SIZE - 8, BOARD_SIZE - 8);

      // Inner Birch Playfield
      ctx.fillStyle = '#EED7B4';
      ctx.fillRect(INNER_MIN, INNER_MIN, INNER_MAX - INNER_MIN, INNER_MAX - INNER_MIN);

      // Center Mandala & Circles
      ctx.strokeStyle = '#9E2A2B';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(320, 320, 74, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#2B2118';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(320, 320, 18, 0, Math.PI * 2);
      ctx.stroke();

      // Baselines (Top & Bottom)
      for (const by of BASELINE_Y) {
        ctx.strokeStyle = '#2B2118';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(BASELINE_X_MIN, by - 14);
        ctx.lineTo(BASELINE_X_MAX, by - 14);
        ctx.moveTo(BASELINE_X_MIN, by + 14);
        ctx.lineTo(BASELINE_X_MAX, by + 14);
        ctx.stroke();

        for (const endX of [BASELINE_X_MIN, BASELINE_X_MAX]) {
          ctx.fillStyle = '#B91C1C';
          ctx.beginPath();
          ctx.arc(endX, by, 14, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#2B2118';
          ctx.stroke();
        }
      }

      // Corner Foul Arrows
      ctx.strokeStyle = '#3E2B1E';
      ctx.lineWidth = 1.6;
      const arrows: [number, number, number, number][] = [
        [170, 170, 95, 95],
        [470, 170, 545, 95],
        [170, 470, 95, 545],
        [470, 470, 545, 545],
      ];
      for (const [x1, y1, x2, y2] of arrows) {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }

      // 4 Pockets
      for (const [px, py] of POCKETS) {
        ctx.fillStyle = '#140E0A';
        ctx.beginPath();
        ctx.arc(px, py, POCKET_R, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#785032';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // Coins & Striker
      const activeBodies = simBodiesRef.current;
      const coinsToDraw = activeBodies ? activeBodies.filter((b) => b.type !== 'S') : state.coins;

      for (const c of coinsToDraw) {
        if (c.pocketed) continue;
        ctx.save();
        ctx.beginPath();
        ctx.arc(c.x, c.y, COIN_R, 0, Math.PI * 2);
        if (c.type === 'W') {
          ctx.fillStyle = '#FAF5E8';
          ctx.strokeStyle = '#A89070';
        } else if (c.type === 'B') {
          ctx.fillStyle = '#1E1B18';
          ctx.strokeStyle = '#575049';
        } else {
          ctx.fillStyle = '#BE123C';
          ctx.strokeStyle = '#FDA4AF';
        }
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.stroke();

        // Inner turned ring
        ctx.beginPath();
        ctx.arc(c.x, c.y, COIN_R * 0.56, 0, Math.PI * 2);
        ctx.strokeStyle = c.type === 'W' ? '#D6C3A5' : c.type === 'B' ? '#44403C' : '#FDE047';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
      }

      // Draw Striker
      const strikerBody = activeBodies?.find((b) => b.type === 'S');
      if (strikerBody && !strikerBody.pocketed) {
        ctx.beginPath();
        ctx.arc(strikerBody.x, strikerBody.y, STRIKER_R, 0, Math.PI * 2);
        ctx.fillStyle = '#FDE68A';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#92400E';
        ctx.stroke();
      } else if (!isSimulating && state.winnerSeat === null) {
        const sx = strikerX;
        const sy = BASELINE_Y[state.turnSeat];

        // Aim guide line when pulling back
        if (dragAim && canShoot) {
          const dx = sx - dragAim.x;
          const dy = sy - dragAim.y;
          const pullDist = Math.min(140, Math.hypot(dx, dy));
          if (pullDist > 10) {
            const ang = Math.atan2(dy, dx);
            ctx.save();
            ctx.setLineDash([7, 6]);
            ctx.strokeStyle = '#059669';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(sx + Math.cos(ang) * (pullDist * 2.1), sy + Math.sin(ang) * (pullDist * 2.1));
            ctx.stroke();

            // Pull ring
            ctx.setLineDash([]);
            ctx.strokeStyle = pullDist > 105 ? '#DC2626' : '#D97706';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(sx, sy, STRIKER_R + pullDist * 0.35, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
        }

        ctx.beginPath();
        ctx.arc(sx, sy, STRIKER_R, 0, Math.PI * 2);
        ctx.fillStyle = isStrikerBlocked ? '#EF4444' : '#FFFBEB';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = isStrikerBlocked ? '#991B1B' : '#B45309';
        ctx.stroke();
      }

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, [state, strikerX, isSimulating, dragAim, canShoot, isStrikerBlocked]);

  const toBoardCoord = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * BOARD_SIZE,
      y: ((e.clientY - rect.top) / rect.height) * BOARD_SIZE,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canShoot || isStrikerBlocked) return;
    const pt = toBoardCoord(e);
    const sy = BASELINE_Y[state.turnSeat];
    if (Math.hypot(pt.x - strikerX, pt.y - sy) <= STRIKER_R + 28) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragAim(pt);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragAim) return;
    setDragAim(toBoardCoord(e));
  };

  const handlePointerUp = () => {
    if (!dragAim || !canShoot || isStrikerBlocked) {
      setDragAim(null);
      return;
    }
    const sy = BASELINE_Y[state.turnSeat];
    const dx = strikerX - dragAim.x;
    const dy = sy - dragAim.y;
    const dist = Math.hypot(dx, dy);
    setDragAim(null);

    if (dist < 14) return;
    const power = Math.min(140, dist) * 10.5;
    const nx = dx / dist;
    const ny = dy / dist;

    executeShot(
      {
        moveId: Date.now(),
        seat: state.turnSeat,
        strikerX,
        strikerY: sy,
        vx: nx * power,
        vy: ny * power,
      },
      state.coins,
      true
    );
  };

  const handleRestart = () => {
    setLocalState(createInitialCarromState());
    setStrikerX(320);
    setScoreSaved(false);
  };

  return (
    <div className="min-h-[calc(100vh-4.5rem)] w-full flex flex-col lg:flex-row items-center justify-center gap-8 px-4 py-4 max-w-6xl mx-auto">
      {/* Canvas Board + Striker Slider */}
      <div className="w-full max-w-[560px] flex flex-col items-center gap-3">
        <div className="w-full aspect-square rounded-2xl overflow-hidden shadow-2xl border border-amber-500/30 bg-[#3B1E10]">
          <canvas
            ref={canvasRef}
            width={BOARD_SIZE}
            height={BOARD_SIZE}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            className="w-full h-full touch-none cursor-crosshair block"
          />
        </div>

        {/* Baseline Striker Slider */}
        <div className="w-full bg-[#1E1712] border border-amber-500/20 rounded-xl px-4 py-3 flex items-center gap-4">
          <span className="text-xs font-medium text-amber-200 whitespace-nowrap">
            स्ट्राइकर स्थिति
          </span>
          <input
            type="range"
            min={BASELINE_X_MIN}
            max={BASELINE_X_MAX}
            value={strikerX}
            disabled={!canShoot}
            onChange={(e) => setStrikerX(Number(e.target.value))}
            className="w-full accent-amber-500 cursor-pointer"
          />
          <span className="text-xs text-[#A89682] whitespace-nowrap">
            {isStrikerBlocked ? 'अवरोध!' : 'तानेर हान्नुहोस्'}
          </span>
        </div>
      </div>

      {/* Right Score & Rules HUD */}
      <div className="w-full max-w-[420px] flex flex-col gap-4">
        <div className="bg-[#1E1712] border border-amber-500/20 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-semibold text-amber-100">
                क्याराम बोर्ड (Carrom)
              </h2>
              <p className="text-xs text-[#A89682]">
                स्ट्राइकरलाई पछाडि तानेर निशाना लगाउनुहोस्
              </p>
            </div>
            <button
              onClick={onExit}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-white/15 hover:bg-white/10 text-[#E6D9C7] whitespace-nowrap shrink-0 cursor-pointer"
            >
              लबीमा फर्कनुहोस्
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {[0, 1].map((seat) => {
              const isTurn = state.turnSeat === seat && state.winnerSeat === null;
              const hasQueen = state.queenOwnerSeat === seat;
              return (
                <div
                  key={seat}
                  className={`p-3.5 rounded-xl border ${
                    isTurn ? 'bg-emerald-500/15 border-emerald-400/60' : 'bg-black/25 border-white/10'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[#A89682]">
                      {seat === 0 ? 'सेतो (तल्लो)' : 'कालो (माथिल्लो)'}
                    </span>
                    {hasQueen && <Crown className="w-4 h-4 text-rose-400" />}
                  </div>
                  <div className="mt-1 text-sm font-semibold text-[#F5EFE6] truncate">
                    {playerNames[seat]}
                  </div>
                  <div className="mt-1 font-mono-tabular text-lg font-bold text-amber-300">
                    {state.scores[seat]} अंक
                  </div>
                </div>
              );
            })}
          </div>

          <div className="p-4 rounded-xl bg-black/30 border border-white/10 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-300">
              <Target className="w-4 h-4" />
              <span>{state.winnerSeat !== null ? 'खेल समाप्त' : `${playerNames[state.turnSeat]} को पालो`}</span>
            </div>
            <p className="text-sm text-[#E6D9C7]">{state.lastEvent}</p>
          </div>

          {mode !== 'online' && (
            <div className="flex items-center justify-between pt-2 border-t border-white/10">
              <span className="text-xs text-[#A89682]">
                रानी (Queen) पकेट गरेपछि अर्को शटमा कभर गर्नुपर्छ (+३ अंक)
              </span>
              <button
                type="button"
                onClick={handleRestart}
                className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-[#CBBBA6] cursor-pointer shrink-0"
                title="नयाँ बोर्ड"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {state.winnerSeat !== null && (
          <div className="bg-gradient-to-br from-emerald-900/50 to-[#1E1712] border border-emerald-400/50 rounded-2xl p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Trophy className="w-7 h-7 text-amber-300 shrink-0" />
              <div>
                <h3 className="font-display text-lg font-semibold text-amber-100">
                  {playerNames[state.winnerSeat]} विजयी!
                </h3>
                <p className="text-xs text-emerald-200/80">
                  {currentUser ? 'स्कोर प्रोफाइलमा सेभ भयो।' : 'शानदार शट!'}
                </p>
              </div>
            </div>
            {mode !== 'online' && (
              <button
                type="button"
                onClick={handleRestart}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
              >
                फेरि खेल्नुहोस्
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
