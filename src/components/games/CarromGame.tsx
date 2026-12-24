import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { Crown, Target, Trophy, Users } from 'lucide-react';
import { GameRoom, PlayMode, UserProfile } from '../../types/game';
import { soundFX } from '../../lib/sound';
import { getGamePref, setGamePref } from '../../lib/gameSettings';
import { recordMatchResult, submitRoomMove } from '../../lib/cloudflareService';
import { loadAiGameState, saveAiGameState } from '../../lib/sessionStorage';
import { InGameChatTrigger, InGameSpeechBubble } from '../InGameChatCorner';
import { GameTopMenu } from './GameTopMenu';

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
  preShotCoins?: CarromCoin[];
}

export interface CarromState {
  playerCount?: number;
  coins: CarromCoin[];
  turnSeat: number;
  queenOwnerSeat: number | null;
  queenPendingSeat: number | null;
  scores: [number, number]; // Team scores: [White (even seats), Black (odd seats)]
  seatScores?: number[]; // Per-seat points pocketed
  winnerSeat: number | null;
  lastShot: CarromShot | null;
  lastEvent: string;
}

const BOARD_SIZE = 640;
const CENTER = 320;
const RIM = 44;
const INNER_MIN = RIM;
const INNER_MAX = BOARD_SIZE - RIM;
const COIN_R = 13.5;
const STRIKER_R = 23.5;
const POCKET_R = 25;
const MAX_PULL_DIST = 190;
const BASE_SHOT_POWER = 2900;
const POCKETS: [number, number][] = [
  [66, 66],
  [574, 66],
  [66, 574],
  [574, 574],
];

const BASELINE_DIST = 196; // 516 - 320 = 196; 320 - 196 = 124
const SLIDER_MAX_OFFSET = 186; // 320 ± 186 => [134, 506]

function seatToSide(seat: number, playerCount: number): number {
  if (playerCount <= 2) return seat === 0 ? 0 : 2;
  return seat % 4; // 0=Bottom, 1=Right, 2=Top, 3=Left
}

// Given a canonical side (0=Bottom, 1=Right, 2=Top, 3=Left) and viewer's left-to-right offset [-186..+186]
export function getCanonicalStrikerPos(side: number, offset: number): { x: number; y: number } {
  if (side === 0) return { x: CENTER + offset, y: CENTER + BASELINE_DIST };
  if (side === 1) return { x: CENTER + BASELINE_DIST, y: CENTER - offset };
  if (side === 2) return { x: CENTER - offset, y: CENTER - BASELINE_DIST };
  return { x: CENTER - BASELINE_DIST, y: CENTER + offset };
}

function unrotatePoint(vx: number, vy: number, viewTurns: number): { x: number; y: number } {
  const dx = vx - CENTER;
  const dy = vy - CENTER;
  const t = ((viewTurns % 4) + 4) % 4;
  if (t === 0) return { x: vx, y: vy };
  if (t === 1) return { x: CENTER + dy, y: CENTER - dx };
  if (t === 2) return { x: CENTER - dx, y: CENTER - dy };
  return { x: CENTER - dy, y: CENTER + dx };
}

export function findFreeCenterSpot(coins: CarromCoin[], excludeId?: number): { x: number; y: number } {
  const minDist = COIN_R * 2 + 1.5;
  const minCoord = INNER_MIN + COIN_R + 4;
  const maxCoord = INNER_MAX - COIN_R - 4;
  const isClear = (x: number, y: number) => {
    if (x < minCoord || x > maxCoord || y < minCoord || y > maxCoord) return false;
    return !coins.some(
      (c) =>
        !c.pocketed &&
        c.id !== excludeId &&
        Math.hypot(c.x - x, c.y - y) < minDist
    );
  };

  if (isClear(CENTER, CENTER)) return { x: CENTER, y: CENTER };

  for (let radius = COIN_R * 2 + 2; radius <= 210; radius += 14) {
    const steps = Math.max(8, Math.round((2 * Math.PI * radius) / 24));
    for (let k = 0; k < steps; k++) {
      const ang = (k * Math.PI * 2) / steps;
      const cx = Math.round((CENTER + Math.cos(ang) * radius) * 100) / 100;
      const cy = Math.round((CENTER + Math.sin(ang) * radius) * 100) / 100;
      if (isClear(cx, cy)) return { x: cx, y: cy };
    }
  }
  return { x: CENTER, y: CENTER };
}

function findNearestUnblockedOffset(side: number, preferredOffset: number, coins: CarromCoin[]): number {
  const isFree = (off: number) => {
    const pos = getCanonicalStrikerPos(side, off);
    return !coins.some(
      (c) => !c.pocketed && Math.hypot(c.x - pos.x, c.y - pos.y) < COIN_R + STRIKER_R + 1.5
    );
  };
  const clamped = Math.max(-SLIDER_MAX_OFFSET, Math.min(SLIDER_MAX_OFFSET, preferredOffset));
  if (isFree(clamped)) return clamped;

  for (let delta = 10; delta <= SLIDER_MAX_OFFSET * 2; delta += 10) {
    const right = clamped + delta;
    if (right <= SLIDER_MAX_OFFSET && isFree(right)) return right;
    const left = clamped - delta;
    if (left >= -SLIDER_MAX_OFFSET && isFree(left)) return left;
  }
  return clamped;
}

export function createInitialCarromState(playerCount = 2): CarromState {
  const count = playerCount >= 4 ? 4 : 2;
  const coins: CarromCoin[] = [];
  let id = 0;

  coins.push({ id: id++, type: 'Q', x: CENTER, y: CENTER, vx: 0, vy: 0, pocketed: false });

  const r1 = COIN_R * 2 + 0.8;
  for (let i = 0; i < 6; i++) {
    const ang = (i * Math.PI) / 3;
    coins.push({
      id: id++,
      type: i % 2 === 0 ? 'W' : 'B',
      x: CENTER + Math.cos(ang) * r1,
      y: CENTER + Math.sin(ang) * r1,
      vx: 0,
      vy: 0,
      pocketed: false,
    });
  }

  const r2Corner = r1 * 2;
  const r2Mid = Math.sqrt(3) * r1;
  for (let i = 0; i < 12; i++) {
    const ang = (i * Math.PI) / 6;
    const dist = i % 2 === 0 ? r2Corner : r2Mid;
    coins.push({
      id: id++,
      type: i % 2 === 0 ? 'W' : 'B',
      x: CENTER + Math.cos(ang) * dist,
      y: CENTER + Math.sin(ang) * dist,
      vx: 0,
      vy: 0,
      pocketed: false,
    });
  }

  return {
    playerCount: count,
    coins,
    turnSeat: 0,
    queenOwnerSeat: null,
    queenPendingSeat: null,
    scores: [0, 0],
    seatScores: Array.from({ length: count }, () => 0),
    winnerSeat: null,
    lastShot: null,
    lastEvent: 'स्ट्राइकर सार्नुहोस् र तानेर हान्नुहोस्',
  };
}

export function stepCarromPhysics(
  bodies: {
    id: number;
    type: 'W' | 'B' | 'Q' | 'S';
    x: number;
    y: number;
    vx: number;
    vy: number;
    r: number;
    mass: number;
    pocketed: boolean;
  }[],
  dt: number,
  onPocketed: (type: 'W' | 'B' | 'Q' | 'S', id: number) => void,
  onClack: (speed: number) => void
) {
  const subSteps = 6;
  const subDt = dt / subSteps;

  for (let s = 0; s < subSteps; s++) {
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

function nextActiveCarromSeat(
  currentSeat: number,
  playerCount: number,
  forfeitedSeats: number[]
): number {
  for (let offset = 1; offset <= playerCount; offset++) {
    const candidate = (currentSeat + offset) % playerCount;
    if (!forfeitedSeats.includes(candidate)) return candidate;
  }
  return (currentSeat + 1) % playerCount;
}

export function resolveShotOutcome(
  prevState: CarromState,
  settledCoins: CarromCoin[],
  pocketedThisShot: ('W' | 'B' | 'Q' | 'S')[],
  seat: number,
  shot: CarromShot,
  playerNames: string[],
  forfeitedSeats: number[] = []
): CarromState {
  const playerCount = prevState.playerCount ?? 2;
  const coins = settledCoins.map((c) => ({ ...c, vx: 0, vy: 0 }));
  const myTeam = seat % 2; // 0 = White, 1 = Black
  const myType: 'W' | 'B' = myTeam === 0 ? 'W' : 'B';
  const myPocketedCount = pocketedThisShot.filter((t) => t === myType).length;
  const strikerFoul = pocketedThisShot.includes('S');
  const queenPocketed = pocketedThisShot.includes('Q');

  let queenOwnerSeat = prevState.queenOwnerSeat;
  let queenPendingSeat = prevState.queenPendingSeat;
  const seatScores = Array.from(
    { length: playerCount },
    (_, idx) => prevState.seatScores?.[idx] ?? (idx < 2 ? prevState.scores[idx] : 0)
  );
  let keepTurn = false;
  let msg = '';

  const returnCoinToCenter = (type: 'W' | 'B' | 'Q') => {
    const target = coins.find((c) => c.type === type && c.pocketed);
    if (target) {
      const spot = findFreeCenterSpot(coins, target.id);
      target.pocketed = false;
      target.x = spot.x;
      target.y = spot.y;
    }
  };

  if (strikerFoul) {
    if (typeof window !== 'undefined') soundFX.playFoul();
    returnCoinToCenter(myType);
    if (seatScores[seat] > 0) seatScores[seat] -= 1;
    // CRITICAL: If Queen was pocketed on the same foul shot OR already pending for shooter, return Queen cleanly
    if (queenPocketed || queenPendingSeat === seat) {
      returnCoinToCenter('Q');
      queenPendingSeat = null;
    }
    msg = `${playerNames[seat]}: Foul! १ गोटी फिर्ता`;
    keepTurn = false;
  } else {
    if (queenPocketed) {
      queenPendingSeat = seat;
    }

    if (queenPendingSeat === seat) {
      if (myPocketedCount > 0) {
        queenOwnerSeat = seat;
        queenPendingSeat = null;
        seatScores[seat] += myPocketedCount + 3;
        keepTurn = true;
        msg = `${playerNames[seat]}: रानी कभर! (+३)`;
      } else if (queenPocketed) {
        keepTurn = true;
        msg = `${playerNames[seat]}: रानी खस्यो, अब कभर!`;
      } else {
        returnCoinToCenter('Q');
        queenPendingSeat = null;
        keepTurn = false;
        msg = `रानी कभर भएन, बीचमा फर्कियो`;
      }
    } else if (myPocketedCount > 0) {
      seatScores[seat] += myPocketedCount;
      keepTurn = true;
      msg = `${playerNames[seat]}: +${myPocketedCount} गोटी`;
    } else {
      keepTurn = false;
      const upcoming = nextActiveCarromSeat(seat, playerCount, forfeitedSeats);
      msg = `${playerNames[upcoming]} को पालो`;
    }
  }

  const wPocketed = coins.filter((c) => c.type === 'W' && c.pocketed).length;
  const bPocketed = coins.filter((c) => c.type === 'B' && c.pocketed).length;
  const queenTeam = queenOwnerSeat !== null ? queenOwnerSeat % 2 : null;
  const scores: [number, number] = [
    wPocketed + (queenTeam === 0 ? 3 : 0),
    bPocketed + (queenTeam === 1 ? 3 : 0),
  ];

  // If both teams finish simultaneously on the final shot, prioritize the active shooter's team
  let winnerSeat: number | null = null;
  if (queenPendingSeat === null) {
    if (myTeam === 0) {
      if (wPocketed === 9) winnerSeat = seat;
      else if (bPocketed === 9) winnerSeat = 1;
    } else {
      if (bPocketed === 9) winnerSeat = seat;
      else if (wPocketed === 9) winnerSeat = 0;
    }
  }

  const nextSeat = winnerSeat !== null ? seat : keepTurn ? seat : nextActiveCarromSeat(seat, playerCount, forfeitedSeats);

  return {
    playerCount,
    coins,
    turnSeat: nextSeat,
    queenOwnerSeat,
    queenPendingSeat,
    scores,
    seatScores,
    winnerSeat,
    lastShot: shot,
    lastEvent: winnerSeat !== null ? `${playerNames[winnerSeat]} विजयी!` : msg,
  };
}

interface Props {
  mode: PlayMode;
  room: GameRoom | null;
  currentUser: UserProfile | null;
  onExit: () => void;
  onScoreSaved?: () => void;
  chatBubbles?: Record<string, string>;
  onSendInGameChat?: (text: string) => void;
}

export const CarromGame: React.FC<Props> = ({
  mode,
  room,
  currentUser,
  onExit,
  onScoreSaved,
  chatBubbles,
  onSendInGameChat,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [localState, setLocalState] = useState<CarromState>(() => {
    const saved = loadAiGameState<CarromState>('carrom');
    if (saved && Array.isArray(saved.coins) && saved.coins.length === 19) {
      return saved;
    }
    return createInitialCarromState(2);
  });
  const [localPlayerCount, setLocalPlayerCount] = useState<number>(
    () => localState.playerCount ?? 2
  );
  const [shotSpeedMode, setShotSpeedMode] = useState<'normal' | 'turbo'>(() =>
    getGamePref<'normal' | 'turbo'>('carrom_shot_speed', 'normal')
  );
  const [strikerOffset, setStrikerOffset] = useState(0);
  const [isSimulating, setIsSimulating] = useState(false);
  const [dragAim, setDragAim] = useState<{ x: number; y: number } | null>(null);
  const dragModeRef = useRef<'slide' | 'aim' | null>(null);
  const bottomSlideRef = useRef<HTMLDivElement | null>(null);
  const [scoreSaved, setScoreSaved] = useState(() => mode === 'ai' && localState.winnerSeat !== null);
  const [moveNotice, setMoveNotice] = useState('');
  const localStateRef = useRef(localState);
  localStateRef.current = localState;
  const lastPlayedMoveIdRef = useRef<number>(
    (room?.gameState as unknown as CarromState | undefined)?.lastShot?.moveId ?? 0
  );

  useEffect(() => {
    if (mode === 'ai') {
      saveAiGameState('carrom', localState);
    }
  }, [mode, localState]);

  useEffect(() => {
    const persist = () => {
      if (mode === 'ai') saveAiGameState('carrom', localStateRef.current);
    };
    window.addEventListener('pagehide', persist);
    document.addEventListener('visibilitychange', persist);
    return () => {
      window.removeEventListener('pagehide', persist);
      document.removeEventListener('visibilitychange', persist);
    };
  }, [mode]);

  const state: CarromState = useMemo(() => {
    if (mode === 'online' && room?.gameState && Array.isArray((room.gameState as unknown as CarromState).coins)) {
      return room.gameState as unknown as CarromState;
    }
    return localState;
  }, [mode, room, localState]);

  const playerCount = state.playerCount ?? (mode === 'online' && room ? room.maxPlayers : 2);

  const playerNames = useMemo(() => {
    if (mode === 'online' && room) {
      return Array.from({ length: playerCount }, (_, idx) => {
        const found = room.players.find((p) => p.seatIndex === idx);
        return found ? found.displayName : `खेलाडी ${idx + 1}`;
      });
    }
    if (playerCount === 4) {
      return [currentUser?.displayName || 'तपाईं', 'AI पूर्व', 'AI जोडी', 'AI पश्चिम'];
    }
    return [currentUser?.displayName || 'तपाईं', 'चौतारी AI'];
  }, [mode, room, currentUser, playerCount]);

  const forfeitedUids = Array.isArray(
    (room?.gameState as { _forfeitedUids?: string[] } | undefined)?._forfeitedUids
  )
    ? ((room?.gameState as { _forfeitedUids?: string[] })._forfeitedUids as string[])
    : [];
  const forfeitedSeats = Array.isArray(
    (room?.gameState as { _forfeitedSeats?: number[] } | undefined)?._forfeitedSeats
  )
    ? ((room?.gameState as { _forfeitedSeats?: number[] })._forfeitedSeats as number[])
    : [];
  const forfeitedSeatsRef = useRef(forfeitedSeats);
  forfeitedSeatsRef.current = forfeitedSeats;
  const isSpectator = Boolean(
    mode === 'online' &&
      room &&
      currentUser &&
      (!room.playerUids.includes(currentUser.uid) || forfeitedUids.includes(currentUser.uid))
  );

  const mySeat = useMemo(() => {
    if (mode !== 'online' || !room || !currentUser) return 0;
    return room.players.find((p) => p.uid === currentUser.uid)?.seatIndex ?? -1;
  }, [mode, room, currentUser]);

  // Rotation so my own baseline ALWAYS appears at the bottom!
  const mySide = seatToSide(Math.max(0, mySeat), playerCount);
  const viewTurns = mySide;

  const activeSide = seatToSide(state.turnSeat, playerCount);
  const activeStrikerCanonical = useMemo(() => {
    const offset = state.turnSeat === mySeat ? strikerOffset : 0;
    return getCanonicalStrikerPos(activeSide, offset);
  }, [activeSide, state.turnSeat, mySeat, strikerOffset]);

  const roomControlPhase = (
    room?.gameState as { _roomControl?: { phase?: string } } | undefined
  )?._roomControl?.phase;
  const roomControlPhaseRef = useRef(roomControlPhase);
  roomControlPhaseRef.current = roomControlPhase;

  const canShoot = useMemo(() => {
    if (isSpectator || isSimulating || state.winnerSeat !== null) return false;
    if (mode === 'online') {
      if (roomControlPhase && roomControlPhase !== 'active') return false;
      return mySeat >= 0 && room?.status === 'playing' && mySeat === state.turnSeat;
    }
    return state.turnSeat === 0;
  }, [isSpectator, isSimulating, state.winnerSeat, state.turnSeat, mode, room, mySeat, roomControlPhase]);

  const simBodiesRef = useRef<
    {
      id: number;
      type: 'W' | 'B' | 'Q' | 'S';
      x: number;
      y: number;
      vx: number;
      vy: number;
      r: number;
      mass: number;
      pocketed: boolean;
    }[] | null
  >(null);

  const isStrikerBlocked = useMemo(() => {
    return state.coins.some(
      (c) =>
        !c.pocketed &&
        Math.hypot(c.x - activeStrikerCanonical.x, c.y - activeStrikerCanonical.y) <
          COIN_R + STRIKER_R + 1
    );
  }, [state.coins, activeStrikerCanonical]);

  // Auto-nudge human striker away from overlapping coins when turn begins
  useEffect(() => {
    if (!canShoot || !isStrikerBlocked) return;
    const unblocked = findNearestUnblockedOffset(mySide, strikerOffset, state.coins);
    if (unblocked !== strikerOffset) {
      setStrikerOffset(unblocked);
    }
  }, [canShoot, isStrikerBlocked, mySide, strikerOffset, state.coins]);

  useEffect(() => {
    if (state.winnerSeat !== null) {
      soundFX.playWin();
      confetti({ particleCount: 95, spread: 75, origin: { y: 0.6 } });
      if (currentUser && !scoreSaved && !isSpectator) {
        setScoreSaved(true);
        const didWin = state.winnerSeat % 2 === Math.max(0, mySeat) % 2;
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
  }, [state.winnerSeat, currentUser, scoreSaved, isSpectator, mySeat, room?.id, onScoreSaved]);

  const latestStateRef = useRef(state);
  latestStateRef.current = state;

  const commitState = useCallback(
    async (next: CarromState) => {
      setMoveNotice('');
      if (mode === 'online' && room) {
        if (roomControlPhaseRef.current && roomControlPhaseRef.current !== 'active') return;
        const winnerPlayer =
          next.winnerSeat !== null ? room.players.find((p) => p.seatIndex === next.winnerSeat) : undefined;
        const existingCtrl = (room.gameState as Record<string, unknown> | undefined)?._roomControl;
        const payloadState: Record<string, unknown> = {
          ...(next as unknown as Record<string, unknown>),
          ...(existingCtrl ? { _roomControl: existingCtrl } : {}),
        };
        try {
          await submitRoomMove({
            roomId: room.id,
            moveCount: room.moveCount + 1,
            currentTurnSeat: next.turnSeat,
            gameState: payloadState,
            winnerUid: winnerPlayer?.uid || '',
            winnerName: winnerPlayer?.displayName || '',
          });
        } catch (err) {
          setMoveNotice(err instanceof Error ? err.message : 'शट सुरक्षित गर्न सकिएन।');
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('khelghar:force-resync'));
          }
        }
      } else {
        setLocalState(next);
      }
    },
    [mode, room]
  );

  const commitStateRef = useRef(commitState);
  commitStateRef.current = commitState;
  const playerNamesRef = useRef(playerNames);
  playerNamesRef.current = playerNames;
  const activeSimRafRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      if (activeSimRafRef.current) {
        cancelAnimationFrame(activeSimRafRef.current);
      }
    };
  }, []);

  const executeShot = useCallback(
    (shot: CarromShot, baseCoins: CarromCoin[], shouldCommit: boolean) => {
      if (activeSimRafRef.current) {
        cancelAnimationFrame(activeSimRafRef.current);
        activeSimRafRef.current = 0;
      }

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
          mass: 2.5,
          pocketed: false,
        },
      ];
      simBodiesRef.current = bodies;
      const pocketedList: ('W' | 'B' | 'Q' | 'S')[] = [];
      let lastClackAt = 0;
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
          activeSimRafRef.current = requestAnimationFrame(tick);
        } else {
          activeSimRafRef.current = 0;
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
            const compactPreCoins = baseCoins.map((c) => ({
              id: c.id,
              type: c.type,
              x: c.x,
              y: c.y,
              vx: 0,
              vy: 0,
              pocketed: c.pocketed,
            }));
            const next = resolveShotOutcome(
              latestStateRef.current,
              settledCoins,
              pocketedList,
              shot.seat,
              { ...shot, preShotCoins: compactPreCoins },
              playerNamesRef.current,
              forfeitedSeatsRef.current
            );
            lastPlayedMoveIdRef.current = shot.moveId;
            commitStateRef.current(next);
          }
        }
      };

      activeSimRafRef.current = requestAnimationFrame(tick);
    },
    []
  );

  // Replay opponent's shot visually on arrival in Online mode
  useEffect(() => {
    if (mode !== 'online' || !state.lastShot) return;
    if (state.lastShot.moveId === lastPlayedMoveIdRef.current) return;
    lastPlayedMoveIdRef.current = state.lastShot.moveId;

    if (state.lastShot.seat !== mySeat && Array.isArray(state.lastShot.preShotCoins)) {
      executeShot(state.lastShot, state.lastShot.preShotCoins, false);
    } else {
      soundFX.playClack(0.9);
    }
  }, [mode, state.lastShot, mySeat, executeShot]);

  // Khelghar takes bot seats in Group Rooms; only the host simulates and commits bot shots.
  useEffect(() => {
    const isLocalAiTurn = mode === 'ai' && state.turnSeat !== 0;
    const activeRoomPlayer = mode === 'online' && room
      ? room.players.find((player) => player.seatIndex === state.turnSeat)
      : null;
    const isGroupKhelgharTurn = Boolean(
      mode === 'online' && room?.status === 'playing' &&
      room.hostUid === currentUser?.uid &&
      activeRoomPlayer?.uid.startsWith('khelghar-ai')
    );
    if ((!isLocalAiTurn && !isGroupKhelgharTurn) || isSimulating || state.winnerSeat !== null) return;
    const aiSeat = state.turnSeat;
    const aiSide = seatToSide(aiSeat, playerCount);
    const aiType: 'W' | 'B' = aiSeat % 2 === 0 ? 'W' : 'B';

    const timer = setTimeout(() => {
      const myCoins = state.coins.filter((c) => !c.pocketed && c.type === aiType);
      const queen = state.coins.find((c) => !c.pocketed && c.type === 'Q');
      const pool = myCoins.length > 0 ? myCoins : queen ? [queen] : state.coins.filter((c) => !c.pocketed);
      // Prefer coin closest to any pocket
      let chosen = pool[0];
      let bestPocket = POCKETS[0];
      let bestScore = Infinity;
      for (const coin of pool) {
        for (const p of POCKETS) {
          const d = Math.hypot(p[0] - coin.x, p[1] - coin.y) + Math.random() * 45;
          if (d < bestScore) {
            bestScore = d;
            chosen = coin;
            bestPocket = p;
          }
        }
      }
      if (!chosen) return;

      const pDx = chosen.x - bestPocket[0];
      const pDy = chosen.y - bestPocket[1];
      const pLen = Math.hypot(pDx, pDy) || 1;
      const aimX = chosen.x + (pDx / pLen) * (COIN_R + STRIKER_R * 0.72);
      const aimY = chosen.y + (pDy / pLen) * (COIN_R + STRIKER_R * 0.72);

      // Deterministic scan across baseline offsets to guarantee unblocked striker spawn
      const preferred = Math.round((Math.random() - 0.5) * 220);
      const validOffset = findNearestUnblockedOffset(aiSide, preferred, state.coins);
      const strikerPos = getCanonicalStrikerPos(aiSide, validOffset);

      const dx = aimX - strikerPos.x;
      const dy = aimY - strikerPos.y;
      const len = Math.hypot(dx, dy) || 1;
      const power = 990 + Math.random() * 230;

      executeShot(
        {
          moveId: Date.now(),
          seat: aiSeat,
          strikerX: strikerPos.x,
          strikerY: strikerPos.y,
          vx: (dx / len) * power,
          vy: (dy / len) * power,
        },
        state.coins,
        true
      );
    }, 680);
    return () => clearTimeout(timer);
  }, [mode, isSimulating, state, executeShot, playerCount, room, currentUser?.uid]);

  // Canvas Render Loop with player-perspective rotation
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    const render = () => {
      ctx.clearRect(0, 0, BOARD_SIZE, BOARD_SIZE);
      ctx.save();
      ctx.translate(CENTER, CENTER);
      ctx.rotate((viewTurns * Math.PI) / 2);
      ctx.translate(-CENTER, -CENTER);

      // Rich Rosewood Outer Frame with Bevel
      const rimGrad = ctx.createLinearGradient(0, 0, BOARD_SIZE, BOARD_SIZE);
      rimGrad.addColorStop(0, '#5C301C');
      rimGrad.addColorStop(0.5, '#432112');
      rimGrad.addColorStop(1, '#2D140A');
      ctx.fillStyle = rimGrad;
      ctx.fillRect(0, 0, BOARD_SIZE, BOARD_SIZE);

      ctx.strokeStyle = '#9C623B';
      ctx.lineWidth = 3.5;
      ctx.strokeRect(5, 5, BOARD_SIZE - 10, BOARD_SIZE - 10);

      // Brass Corner Brackets
      ctx.fillStyle = '#D97706';
      for (const [cx, cy] of [[12, 12], [BOARD_SIZE - 12, 12], [12, BOARD_SIZE - 12], [BOARD_SIZE - 12, BOARD_SIZE - 12]]) {
        ctx.beginPath();
        ctx.arc(cx, cy, 4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Inner Birch Playfield with subtle center glow
      const woodGrad = ctx.createRadialGradient(CENTER, CENTER, 30, CENTER, CENTER, 340);
      woodGrad.addColorStop(0, '#F7E5C8');
      woodGrad.addColorStop(1, '#E6CAA0');
      ctx.fillStyle = woodGrad;
      ctx.fillRect(INNER_MIN, INNER_MIN, INNER_MAX - INNER_MIN, INNER_MAX - INNER_MIN);

      // Subtle inner shadow border
      ctx.strokeStyle = 'rgba(43, 24, 12, 0.35)';
      ctx.lineWidth = 4;
      ctx.strokeRect(INNER_MIN + 2, INNER_MIN + 2, INNER_MAX - INNER_MIN - 4, INNER_MAX - INNER_MIN - 4);

      // Center Mandala & 8-Point Lotus Star
      ctx.strokeStyle = '#9E2A2B';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(CENTER, CENTER, 75, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(158, 42, 43, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(CENTER, CENTER, 68, 0, Math.PI * 2);
      ctx.stroke();

      ctx.save();
      ctx.translate(CENTER, CENTER);
      for (let i = 0; i < 8; i++) {
        ctx.rotate(Math.PI / 4);
        ctx.beginPath();
        ctx.moveTo(0, -18);
        ctx.lineTo(10, -44);
        ctx.lineTo(0, -68);
        ctx.lineTo(-10, -44);
        ctx.closePath();
        ctx.fillStyle = i % 2 === 0 ? 'rgba(158, 42, 43, 0.18)' : 'rgba(43, 33, 24, 0.1)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(158, 42, 43, 0.45)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();

      ctx.fillStyle = '#B91C1C';
      ctx.beginPath();
      ctx.arc(CENTER, CENTER, 17, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FDE047';
      ctx.lineWidth = 2;
      ctx.stroke();

      // 4 Side Baselines
      const hMin = CENTER - SLIDER_MAX_OFFSET;
      const hMax = CENTER + SLIDER_MAX_OFFSET;
      for (const by of [CENTER + BASELINE_DIST, CENTER - BASELINE_DIST]) {
        ctx.strokeStyle = '#2B2118';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(hMin, by - 13);
        ctx.lineTo(hMax, by - 13);
        ctx.moveTo(hMin, by + 13);
        ctx.lineTo(hMax, by + 13);
        ctx.stroke();

        for (const endX of [hMin, hMax]) {
          ctx.fillStyle = '#B91C1C';
          ctx.beginPath();
          ctx.arc(endX, by, 13, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#2B2118';
          ctx.lineWidth = 1.8;
          ctx.stroke();
          ctx.fillStyle = '#FEF3C7';
          ctx.beginPath();
          ctx.arc(endX, by, 4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      for (const bx of [CENTER + BASELINE_DIST, CENTER - BASELINE_DIST]) {
        ctx.strokeStyle = '#2B2118';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(bx - 13, hMin);
        ctx.lineTo(bx - 13, hMax);
        ctx.moveTo(bx + 13, hMin);
        ctx.lineTo(bx + 13, hMax);
        ctx.stroke();

        for (const endY of [hMin, hMax]) {
          ctx.fillStyle = '#B91C1C';
          ctx.beginPath();
          ctx.arc(bx, endY, 13, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#2B2118';
          ctx.lineWidth = 1.8;
          ctx.stroke();
          ctx.fillStyle = '#FEF3C7';
          ctx.beginPath();
          ctx.arc(bx, endY, 4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Corner Foul Arrows with Arrowheads
      ctx.strokeStyle = '#3E2B1E';
      ctx.fillStyle = '#3E2B1E';
      ctx.lineWidth = 1.8;
      const arrows: [number, number, number, number][] = [
        [176, 176, 102, 102],
        [464, 176, 538, 102],
        [176, 464, 102, 538],
        [464, 464, 538, 538],
      ];
      for (const [x1, y1, x2, y2] of arrows) {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        const ang = Math.atan2(y2 - y1, x2 - x1);
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - 9 * Math.cos(ang - 0.45), y2 - 9 * Math.sin(ang - 0.45));
        ctx.lineTo(x2 - 9 * Math.cos(ang + 0.45), y2 - 9 * Math.sin(ang + 0.45));
        ctx.closePath();
        ctx.fill();
      }

      // 4 Pockets with netted rim depth
      for (const [px, py] of POCKETS) {
        const pGrad = ctx.createRadialGradient(px, py, 4, px, py, POCKET_R + 3);
        pGrad.addColorStop(0, '#050403');
        pGrad.addColorStop(0.78, '#1A110B');
        pGrad.addColorStop(1, '#785032');
        ctx.fillStyle = pGrad;
        ctx.beginPath();
        ctx.arc(px, py, POCKET_R, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#A87344';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // Coins with 3D specular shading
      const activeBodies = simBodiesRef.current;
      const coinsToDraw = activeBodies ? activeBodies.filter((b) => b.type !== 'S') : state.coins;

      for (const c of coinsToDraw) {
        if (c.pocketed) continue;
        ctx.save();
        // Drop shadow
        ctx.beginPath();
        ctx.arc(c.x + 1.5, c.y + 2, COIN_R, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        ctx.fill();

        const cg = ctx.createRadialGradient(c.x - 4, c.y - 4, 2, c.x, c.y, COIN_R);
        if (c.type === 'W') {
          cg.addColorStop(0, '#FFFFFF');
          cg.addColorStop(0.7, '#F5ECD8');
          cg.addColorStop(1, '#C9B491');
          ctx.strokeStyle = '#9A8261';
        } else if (c.type === 'B') {
          cg.addColorStop(0, '#44403C');
          cg.addColorStop(0.6, '#1C1917');
          cg.addColorStop(1, '#0C0A09');
          ctx.strokeStyle = '#57534E';
        } else {
          cg.addColorStop(0, '#FB7185');
          cg.addColorStop(0.65, '#BE123C');
          cg.addColorStop(1, '#881337');
          ctx.strokeStyle = '#FECDD3';
        }

        ctx.beginPath();
        ctx.arc(c.x, c.y, COIN_R, 0, Math.PI * 2);
        ctx.fillStyle = cg;
        ctx.fill();
        ctx.lineWidth = 1.8;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(c.x, c.y, COIN_R * 0.54, 0, Math.PI * 2);
        ctx.strokeStyle = c.type === 'W' ? '#CEBA99' : c.type === 'B' ? '#44403C' : '#FDE047';
        ctx.lineWidth = 1.4;
        ctx.stroke();

        if (c.type === 'Q') {
          ctx.beginPath();
          ctx.arc(c.x, c.y, 3, 0, Math.PI * 2);
          ctx.fillStyle = '#FDE047';
          ctx.fill();
        }
        ctx.restore();
      }

      {/* Clean wooden playfield without flashing baseline signals */}

      // Helper to paint ornate tournament Carrom Striker
      const drawOrnateStriker = (x: number, y: number, blocked: boolean) => {
        ctx.save();
        // Elevated soft shadow
        ctx.beginPath();
        ctx.arc(x + 2, y + 3.2, STRIKER_R + 0.5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(0,0,0,0.36)';
        ctx.fill();

        // Outer metallic gold/bronze chamfer rim
        const sg = ctx.createRadialGradient(x - 6, y - 6, 3, x, y, STRIKER_R);
        if (blocked) {
          sg.addColorStop(0, '#FECACA');
          sg.addColorStop(0.65, '#EF4444');
          sg.addColorStop(1, '#991B1B');
        } else {
          sg.addColorStop(0, '#FFFFFF');
          sg.addColorStop(0.58, '#FEF3C7');
          sg.addColorStop(0.86, '#F59E0B');
          sg.addColorStop(1, '#78350F');
        }
        ctx.beginPath();
        ctx.arc(x, y, STRIKER_R, 0, Math.PI * 2);
        ctx.fillStyle = sg;
        ctx.fill();
        ctx.lineWidth = 2.6;
        ctx.strokeStyle = blocked ? '#7F1D1D' : '#451A03';
        ctx.stroke();

        // Ivory inner pearl disc
        ctx.beginPath();
        ctx.arc(x, y, STRIKER_R * 0.74, 0, Math.PI * 2);
        ctx.fillStyle = blocked ? '#FEE2E2' : '#FFFDF7';
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = blocked ? '#B91C1C' : '#B45309';
        ctx.stroke();

        // Geometric 8-point mandala star in center
        ctx.save();
        ctx.translate(x, y);
        for (let k = 0; k < 8; k++) {
          ctx.rotate(Math.PI / 4);
          ctx.beginPath();
          ctx.moveTo(0, -STRIKER_R * 0.2);
          ctx.lineTo(STRIKER_R * 0.14, -STRIKER_R * 0.45);
          ctx.lineTo(0, -STRIKER_R * 0.68);
          ctx.lineTo(-STRIKER_R * 0.14, -STRIKER_R * 0.45);
          ctx.closePath();
          ctx.fillStyle = blocked
            ? 'rgba(185, 28, 28, 0.7)'
            : k % 2 === 0
            ? 'rgba(185, 28, 28, 0.85)'
            : 'rgba(217, 119, 6, 0.85)';
          ctx.fill();
        }
        ctx.restore();

        // Center jewel dot
        ctx.beginPath();
        ctx.arc(x, y, STRIKER_R * 0.22, 0, Math.PI * 2);
        ctx.fillStyle = blocked ? '#991B1B' : '#B91C1C';
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = '#FDE047';
        ctx.stroke();

        // Top-left glossy specular highlight
        ctx.beginPath();
        ctx.ellipse(x - STRIKER_R * 0.34, y - STRIKER_R * 0.36, STRIKER_R * 0.32, STRIKER_R * 0.16, -Math.PI / 4, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
        ctx.fill();
        ctx.restore();
      };

      // Striker
      const strikerBody = activeBodies?.find((b) => b.type === 'S');
      if (strikerBody && !strikerBody.pocketed) {
        drawOrnateStriker(strikerBody.x, strikerBody.y, false);
      } else if (!isSimulating && state.winnerSeat === null) {
        const sx = activeStrikerCanonical.x;
        const sy = activeStrikerCanonical.y;

        if (dragAim && canShoot) {
          const dx = sx - dragAim.x;
          const dy = sy - dragAim.y;
          const pullDist = Math.min(MAX_PULL_DIST, Math.hypot(dx, dy));
          if (pullDist > 10) {
            const ang = Math.atan2(dy, dx);
            const pullEndX = sx - Math.cos(ang) * pullDist;
            const pullEndY = sy - Math.sin(ang) * pullDist;
            const tensionColor =
              pullDist > MAX_PULL_DIST * 0.72
                ? '#F97316'
                : pullDist > MAX_PULL_DIST * 0.38
                ? '#FBBF24'
                : '#34D399';

            ctx.save();
            // Subtle rear pullback band behind the striker only (no forward aiming arrows)
            ctx.strokeStyle = tensionColor;
            ctx.lineWidth = 3.2;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(pullEndX, pullEndY);
            ctx.stroke();

            ctx.beginPath();
            ctx.arc(pullEndX, pullEndY, 7.5, 0, Math.PI * 2);
            ctx.fillStyle = tensionColor;
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.strokeStyle = '#FFFFFF';
            ctx.stroke();
            ctx.restore();
          }
        }

        drawOrnateStriker(sx, sy, canShoot && isStrikerBlocked);
      }

      ctx.restore();
      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, [state, activeStrikerCanonical, activeSide, isSimulating, dragAim, canShoot, isStrikerBlocked, viewTurns]);

  const toCanonicalBoardCoord = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const vx = ((e.clientX - rect.left) / rect.width) * BOARD_SIZE;
    const vy = ((e.clientY - rect.top) / rect.height) * BOARD_SIZE;
    return { ...unrotatePoint(vx, vy, viewTurns), vx, vy };
  };

  // Board pointer control:
  // - Touch & drag on striker -> pullback to set shot direction & speed (no arrows shown)
  // - Touch along bottom region below striker -> slide striker smoothly without touching striker
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canShoot) return;
    const pt = toCanonicalBoardCoord(e);
    const distFromStriker = Math.hypot(
      pt.x - activeStrikerCanonical.x,
      pt.y - activeStrikerCanonical.y
    );

    const onLowerSlideZone =
      pt.vy >= CENTER + BASELINE_DIST - 42 &&
      Math.abs(pt.vx - CENTER) <= SLIDER_MAX_OFFSET + 65;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}

    if (distFromStriker <= STRIKER_R + 28 && !isStrikerBlocked) {
      dragModeRef.current = 'aim';
      setDragAim({ x: pt.x, y: pt.y });
      return;
    }

    if (onLowerSlideZone) {
      dragModeRef.current = 'slide';
      const nextOff = Math.max(-SLIDER_MAX_OFFSET, Math.min(SLIDER_MAX_OFFSET, pt.vx - CENTER));
      setStrikerOffset(nextOff);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const modeKind = dragModeRef.current;
    if (!modeKind) return;
    const pt = toCanonicalBoardCoord(e);
    if (modeKind === 'slide') {
      const nextOff = Math.max(-SLIDER_MAX_OFFSET, Math.min(SLIDER_MAX_OFFSET, pt.vx - CENTER));
      setStrikerOffset(nextOff);
    } else if (modeKind === 'aim') {
      setDragAim({ x: pt.x, y: pt.y });
    }
  };

  const handlePointerUp = () => {
    const modeKind = dragModeRef.current;
    dragModeRef.current = null;
    if (modeKind !== 'aim' || !dragAim || !canShoot || isStrikerBlocked) {
      setDragAim(null);
      return;
    }
    const sx = activeStrikerCanonical.x;
    const sy = activeStrikerCanonical.y;
    const dx = sx - dragAim.x;
    const dy = sy - dragAim.y;
    const dist = Math.hypot(dx, dy);
    setDragAim(null);

    if (dist < 10) return;
    const clampedPull = Math.min(MAX_PULL_DIST, dist);
    const ratio = clampedPull / MAX_PULL_DIST;
    const maxPower = shotSpeedMode === 'turbo' ? 3350 : BASE_SHOT_POWER;
    const power = Math.pow(ratio, 0.88) * maxPower;
    const nx = dx / dist;
    const ny = dy / dist;

    executeShot(
      {
        moveId: Date.now(),
        seat: state.turnSeat,
        strikerX: sx,
        strikerY: sy,
        vx: nx * power,
        vy: ny * power,
      },
      state.coins,
      true
    );
  };

  const updateOffsetFromBottomRail = (clientX: number) => {
    if (!canShoot || !bottomSlideRef.current) return;
    const rect = bottomSlideRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const offset = Math.round((frac * 2 - 1) * SLIDER_MAX_OFFSET);
    setStrikerOffset(offset);
  };

  const handleRestart = (count = localPlayerCount) => {
    setLocalPlayerCount(count);
    setLocalState(createInitialCarromState(count));
    setStrikerOffset(0);
    setScoreSaved(false);
  };

  const seatAtVisualPos = (visualSide: number): number | null => {
    for (let s = 0; s < playerCount; s++) {
      const canonical = seatToSide(s, playerCount);
      const visual = (canonical - viewTurns + 4) % 4;
      if (visual === visualSide) return s;
    }
    return null;
  };

  const seatScoreFor = (seat: number) => {
    if (state.seatScores && typeof state.seatScores[seat] === 'number') {
      return state.seatScores[seat];
    }
    return state.scores[seat % 2] ?? 0;
  };

  const getBubbleForSeat = (seat: number) => {
    const isMe = seat === mySeat;
    const uidKey =
      mode === 'online' && room
        ? room.players.find((p) => p.seatIndex === seat)?.uid ?? ''
        : isMe
        ? currentUser?.uid || 'local'
        : '';
    return uidKey ? chatBubbles?.[uidKey] : undefined;
  };

  const renderHorizontalBezelSeat = (seat: number, side: 'top' | 'bottom') => {
    const isTurn = state.turnSeat === seat && state.winnerSeat === null;
    const hasQueen = state.queenOwnerSeat === seat;
    const isWhite = seat % 2 === 0;
    const isMe = seat === mySeat;
    return (
      <div
        className={`relative w-full px-3 py-1.5 rounded-lg border flex items-center justify-between gap-2 transition-colors ${
          isTurn
            ? 'bg-emerald-950/80 border-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.28)]'
            : 'bg-[#26160D] border-amber-500/25'
        }`}
      >
        <InGameSpeechBubble text={getBubbleForSeat(seat)} side={side} />
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              isTurn ? 'bg-emerald-400 shadow-[0_0_8px_#34D399]' : 'bg-white/20'
            }`}
          />
          <span
            className={`w-3 h-3 rounded-full border shrink-0 ${
              isWhite ? 'bg-[#FAF5E8] border-[#A89070]' : 'bg-[#1E1B18] border-[#78716C]'
            }`}
          />
          <span className="text-xs sm:text-sm font-semibold text-[#F5EFE6] truncate">
            {playerNames[seat]}
          </span>
          {hasQueen && <Crown className="w-3.5 h-3.5 text-rose-400 shrink-0" />}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {isTurn && <Target className="w-3.5 h-3.5 text-emerald-300" />}
          <span className="font-mono-tabular text-xs sm:text-sm font-bold text-amber-300">
            {seatScoreFor(seat)}
          </span>
          {isMe && onSendInGameChat && <InGameChatTrigger onSend={onSendInGameChat} allowTyping={mode === 'online' && room?.status === 'waiting'} />}
        </div>
      </div>
    );
  };

  const renderVerticalBezelSeat = (seat: number, side: 'left' | 'right') => {
    const isTurn = state.turnSeat === seat && state.winnerSeat === null;
    const hasQueen = state.queenOwnerSeat === seat;
    const isWhite = seat % 2 === 0;
    return (
      <div
        className={`relative w-7 sm:w-8 h-full rounded-lg border flex flex-col items-center justify-between py-2 px-0.5 transition-colors ${
          isTurn
            ? 'bg-emerald-950/80 border-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.28)]'
            : 'bg-[#26160D] border-amber-500/25'
        }`}
      >
        <InGameSpeechBubble text={getBubbleForSeat(seat)} side={side} />
        <span
          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
            isTurn ? 'bg-emerald-400 shadow-[0_0_8px_#34D399]' : 'bg-white/20'
          }`}
        />
        <div
          className="flex items-center gap-1.5 min-h-0 overflow-hidden"
          style={{
            writingMode: 'vertical-rl',
            transform: side === 'left' ? 'rotate(180deg)' : undefined,
          }}
        >
          <span
            className={`w-2.5 h-2.5 rounded-full border shrink-0 ${
              isWhite ? 'bg-[#FAF5E8] border-[#A89070]' : 'bg-[#1E1B18] border-[#78716C]'
            }`}
          />
          <span className="text-[11px] font-semibold text-[#F5EFE6] truncate max-h-28">
            {playerNames[seat]}
          </span>
          {hasQueen && <Crown className="w-3 h-3 text-rose-400 shrink-0" />}
        </div>
        <span className="font-mono-tabular text-xs font-bold text-amber-300 shrink-0">
          {seatScoreFor(seat)}
        </span>
      </div>
    );
  };

  const topSeat = seatAtVisualPos(2);
  const bottomSeat = seatAtVisualPos(0);
  const leftSeat = seatAtVisualPos(3);
  const rightSeat = seatAtVisualPos(1);

  return (
    <div className="h-full w-full flex flex-col items-center justify-between px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] max-w-2xl mx-auto select-none overflow-hidden">
      {/* Slim Single-Row Action Bar */}
      <div className="w-full flex items-center justify-between gap-2 shrink-0 h-10">
        <button
          type="button"
          onClick={onExit}
          className={`px-2.5 py-1.5 text-xs font-medium rounded-xl border whitespace-nowrap shrink-0 cursor-pointer ${
            mode === 'online'
              ? 'border-rose-400/40 bg-rose-950/40 hover:bg-rose-900/50 text-rose-200'
              : 'border-white/15 bg-[#1E1712] hover:bg-white/10 text-[#E6D9C7]'
          }`}
        >
          {mode === 'online' ? '← बाहिरिनुहोस्' : '← लबी'}
        </button>

        <div className="flex items-center gap-2 text-xs text-[#CBBBA6] font-mono-tabular truncate">
          <span>सेतो {state.scores[0]}</span>
          <span aria-hidden="true">·</span>
          <span>कालो {state.scores[1]}</span>
          {mode === 'online' && room?.roomCode && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-300/90">{room.roomCode}</span>
            </>
          )}
          {state.queenPendingSeat !== null && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-rose-300 font-sans font-bold animate-pulse">रानी कभर!</span>
            </>
          )}
        </div>

        <GameTopMenu
          gameType="carrom"
          onRestart={mode !== 'online' ? () => handleRestart(localPlayerCount) : undefined}
          restartLabel="नयाँ क्याराम बोर्ड"
          settingsContent={
            <div className="space-y-2.5">
              <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-3 py-2">
                <span className="text-xs font-bold text-white">स्ट्राइकर बल</span>
                <div className="flex items-center gap-1">
                  {([
                    ['normal', 'सामान्य'],
                    ['turbo', 'तीव्र गति'],
                  ] as const).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        setShotSpeedMode(val);
                        setGamePref('carrom_shot_speed', val);
                      }}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                        shotSpeedMode === val
                          ? 'bg-amber-400 text-slate-950'
                          : 'bg-white/10 text-slate-200 hover:bg-white/15'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {mode !== 'online' && (
                <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-3 py-2">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-white">
                    <Users className="h-3.5 w-3.5 text-amber-300" />
                    खेलाडी संख्या
                  </span>
                  <div className="flex items-center gap-1">
                    {[2, 4].map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => handleRestart(cnt)}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                          localPlayerCount === cnt
                            ? 'bg-emerald-500 text-slate-950'
                            : 'bg-white/10 text-slate-200 hover:bg-white/15'
                        }`}
                      >
                        {cnt}P
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          }
        />
      </div>

      {/* Board + 4-Side Bezel Plates */}
      <div className="flex-1 min-h-0 w-full flex flex-col items-center justify-center gap-1.5">
        {moveNotice && (
          <div className="w-full rounded-lg border border-rose-400/50 bg-rose-950/80 px-3 py-1 text-center text-xs font-medium text-rose-100">
            {moveNotice}
          </div>
        )}
        {(() => {
          const hasSides = leftSeat !== null || rightSeat !== null;
          const boardSideExpr = hasSides
            ? 'min(calc(96vw - 4.75rem), calc(100dvh - 11.2rem))'
            : 'min(95vw, calc(100dvh - 11.2rem))';
          return (
            <>
              {topSeat !== null && (
                <div className="w-full" style={{ maxWidth: boardSideExpr }}>
                  {renderHorizontalBezelSeat(topSeat, 'top')}
                </div>
              )}

              <div className="flex items-stretch justify-center gap-1.5 w-full relative">
                {leftSeat !== null && renderVerticalBezelSeat(leftSeat, 'left')}

                <div
                  className="aspect-square shrink-0 rounded-2xl overflow-hidden shadow-2xl border-2 border-amber-500/40 bg-[#3B1E10] relative"
                  style={{ width: boardSideExpr }}
                >
                  <canvas
                    ref={canvasRef}
                    width={BOARD_SIZE}
                    height={BOARD_SIZE}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                    className="w-full h-full touch-none cursor-crosshair block"
                  />

                  {state.winnerSeat !== null && (
                    <div className="absolute inset-0 bg-black/75 flex items-center justify-center p-4 z-20">
                      <div className="bg-[#1E1712] border border-emerald-400/60 rounded-2xl p-5 max-w-xs w-full text-center space-y-3 shadow-2xl">
                        <Trophy className="w-9 h-9 text-amber-300 mx-auto" />
                        <h3 className="font-display text-xl font-bold text-amber-100">
                          {playerNames[state.winnerSeat]} विजयी!
                        </h3>
                        <p className="text-xs text-[#CBBBA6]">
                          {currentUser ? 'स्कोर प्रोफाइलमा सेभ भयो।' : 'शानदार खेल!'}
                        </p>
                        <div className="flex items-center justify-center gap-2 pt-1">
                          {mode !== 'online' && (
                            <button
                              type="button"
                              onClick={() => handleRestart(localPlayerCount)}
                              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                            >
                              फेरि खेल्नुहोस्
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={onExit}
                            className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-[#F5EFE6] text-xs font-medium cursor-pointer"
                          >
                            {mode === 'online'
                              ? (room?.gameState as { _groupId?: string } | undefined)?._groupId
                                ? 'रुममा फर्कनुहोस्'
                                : 'बाहिर जानुहोस्'
                              : 'लबी'}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {rightSeat !== null && renderVerticalBezelSeat(rightSeat, 'right')}
              </div>

              {/* Clean bottom-edge slide track below the board frame — moves striker smoothly without touching it */}
              <div
                ref={bottomSlideRef}
                onPointerDown={(e) => {
                  if (!canShoot) return;
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {}
                  updateOffsetFromBottomRail(e.clientX);
                }}
                onPointerMove={(e) => {
                  if (e.buttons === 0 && e.pointerType === 'mouse') return;
                  if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
                    updateOffsetFromBottomRail(e.clientX);
                  }
                }}
                className="w-full h-7 rounded-xl bg-[#2A160B] border border-[#6E4427] shadow-inner touch-none cursor-ew-resize flex items-center justify-center px-3"
                style={{ maxWidth: boardSideExpr }}
                aria-label="स्ट्राइकर दायाँ वा बायाँ सार्ने क्षेत्र"
              >
                <div className="relative h-1.5 w-full rounded-full bg-[#190D06] border border-[#54321C]">
                  <div
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-4 w-7 rounded-full bg-gradient-to-b from-[#F5E0B5] to-[#B47D3E] border border-[#451A03] shadow"
                    style={{
                      left: `${((strikerOffset / SLIDER_MAX_OFFSET + 1) / 2) * 100}%`,
                      opacity: canShoot ? 1 : 0.45,
                    }}
                  />
                </div>
              </div>

              {bottomSeat !== null && (
                <div className="w-full" style={{ maxWidth: boardSideExpr }}>
                  {renderHorizontalBezelSeat(bottomSeat, 'bottom')}
                </div>
              )}
            </>
          );
        })()}
      </div>
    </div>
  );
};
