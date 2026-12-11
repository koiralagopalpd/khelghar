import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { Crown, RotateCcw, Target, Trophy, Users } from 'lucide-react';
import { GameRoom, PlayMode, UserProfile } from '../../types/game';
import { soundFX } from '../../lib/sound';
import { recordMatchResult, submitRoomMove } from '../../lib/cloudflareService';
import { loadAiGameState, saveAiGameState } from '../../lib/sessionStorage';
import { InGameChatTrigger, InGameSpeechBubble } from '../InGameChatCorner';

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
const STRIKER_R = 17.5;
const POCKET_R = 22;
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
function getCanonicalStrikerPos(side: number, offset: number): { x: number; y: number } {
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

function stepCarromPhysics(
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
  const subSteps = 4;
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

function resolveShotOutcome(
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
      target.pocketed = false;
      target.x = CENTER + (Math.random() - 0.5) * 18;
      target.y = CENTER + (Math.random() - 0.5) * 18;
    }
  };

  if (strikerFoul) {
    soundFX.playFoul();
    returnCoinToCenter(myType);
    if (seatScores[seat] > 0) seatScores[seat] -= 1;
    if (queenPendingSeat === seat) {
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

  let winnerSeat: number | null = null;
  if (wPocketed === 9 && queenPendingSeat === null) {
    winnerSeat = myTeam === 0 ? seat : 0;
  } else if (bPocketed === 9 && queenPendingSeat === null) {
    winnerSeat = myTeam === 1 ? seat : 1;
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
  const [strikerOffset, setStrikerOffset] = useState(0);
  const [isSimulating, setIsSimulating] = useState(false);
  const [dragAim, setDragAim] = useState<{ x: number; y: number } | null>(null);
  const [scoreSaved, setScoreSaved] = useState(() => mode === 'ai' && localState.winnerSeat !== null);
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

  // Victory recording (for 4P, winning team counts as win)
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
        } catch {
          // Room snapshot will reconcile state if concurrent update occurred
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
          mass: 2.1,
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
      const targets = state.coins.filter((c) => !c.pocketed && (c.type === aiType || c.type === 'Q'));
      const chosen = targets[Math.floor(Math.random() * targets.length)] || state.coins.find((c) => !c.pocketed);
      if (!chosen) return;

      let bestPocket = POCKETS[0];
      let bestDist = Infinity;
      for (const p of POCKETS) {
        const d = Math.hypot(p[0] - chosen.x, p[1] - chosen.y);
        if (d < bestDist) {
          bestDist = d;
          bestPocket = p;
        }
      }

      const pDx = chosen.x - bestPocket[0];
      const pDy = chosen.y - bestPocket[1];
      const pLen = Math.hypot(pDx, pDy) || 1;
      const aimX = chosen.x + (pDx / pLen) * (COIN_R + STRIKER_R * 0.7);
      const aimY = chosen.y + (pDy / pLen) * (COIN_R + STRIKER_R * 0.7);

      let strikerPos = getCanonicalStrikerPos(aiSide, (Math.random() - 0.5) * 260);
      for (let attempt = 0; attempt < 12; attempt++) {
        const candidate = getCanonicalStrikerPos(aiSide, (Math.random() - 0.5) * 340);
        const blocked = state.coins.some(
          (c) => !c.pocketed && Math.hypot(c.x - candidate.x, c.y - candidate.y) < COIN_R + STRIKER_R + 2
        );
        if (!blocked) {
          strikerPos = candidate;
          break;
        }
      }

      const dx = aimX - strikerPos.x;
      const dy = aimY - strikerPos.y;
      const len = Math.hypot(dx, dy) || 1;
      const power = 980 + Math.random() * 240;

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
    }, 700);
    return () => clearTimeout(timer);
  }, [mode, isSimulating, state, executeShot, playerCount]);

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
      ctx.arc(CENTER, CENTER, 74, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#2B2118';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(CENTER, CENTER, 18, 0, Math.PI * 2);
      ctx.stroke();

      // 4 Side Baselines (Horizontal Bottom/Top & Vertical Left/Right)
      const hMin = CENTER - SLIDER_MAX_OFFSET;
      const hMax = CENTER + SLIDER_MAX_OFFSET;
      for (const by of [CENTER + BASELINE_DIST, CENTER - BASELINE_DIST]) {
        ctx.strokeStyle = '#2B2118';
        ctx.lineWidth = 1.8;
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
          ctx.stroke();
        }
      }

      for (const bx of [CENTER + BASELINE_DIST, CENTER - BASELINE_DIST]) {
        ctx.strokeStyle = '#2B2118';
        ctx.lineWidth = 1.8;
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

      // Coins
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

        ctx.beginPath();
        ctx.arc(c.x, c.y, COIN_R * 0.56, 0, Math.PI * 2);
        ctx.strokeStyle = c.type === 'W' ? '#D6C3A5' : c.type === 'B' ? '#44403C' : '#FDE047';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.restore();
      }

      // Striker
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
        const sx = activeStrikerCanonical.x;
        const sy = activeStrikerCanonical.y;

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
        ctx.fillStyle = canShoot && isStrikerBlocked ? '#EF4444' : '#FFFBEB';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = canShoot && isStrikerBlocked ? '#991B1B' : '#B45309';
        ctx.stroke();
      }

      ctx.restore();
      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, [state, activeStrikerCanonical, isSimulating, dragAim, canShoot, isStrikerBlocked, viewTurns]);

  const toCanonicalBoardCoord = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const vx = ((e.clientX - rect.left) / rect.width) * BOARD_SIZE;
    const vy = ((e.clientY - rect.top) / rect.height) * BOARD_SIZE;
    return unrotatePoint(vx, vy, viewTurns);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canShoot || isStrikerBlocked) return;
    const pt = toCanonicalBoardCoord(e);
    if (Math.hypot(pt.x - activeStrikerCanonical.x, pt.y - activeStrikerCanonical.y) <= STRIKER_R + 44) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragAim(pt);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragAim) return;
    setDragAim(toCanonicalBoardCoord(e));
  };

  const handlePointerUp = () => {
    if (!dragAim || !canShoot || isStrikerBlocked) {
      setDragAim(null);
      return;
    }
    const sx = activeStrikerCanonical.x;
    const sy = activeStrikerCanonical.y;
    const dx = sx - dragAim.x;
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
        strikerX: sx,
        strikerY: sy,
        vx: nx * power,
        vy: ny * power,
      },
      state.coins,
      true
    );
  };

  const handleRestart = (count = localPlayerCount) => {
    setLocalPlayerCount(count);
    setLocalState(createInitialCarromState(count));
    setStrikerOffset(0);
    setScoreSaved(false);
  };

  // Map visual positions (0=Bottom, 1=Right, 2=Top, 3=Left) relative to mySide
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
            ? 'bg-emerald-950/75 border-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.28)]'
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
            ? 'bg-emerald-950/75 border-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.28)]'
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
    <div className="h-full w-full flex flex-col items-center justify-between px-2 py-2 max-w-2xl mx-auto select-none overflow-hidden">
      {/* Slim Single-Row Action Bar */}
      <div className="w-full flex items-center justify-between gap-2 shrink-0 h-9">
        <button
          type="button"
          onClick={onExit}
          className={`px-2.5 py-1 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 cursor-pointer ${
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
          {state.queenPendingSeat !== null && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-rose-300 font-sans">रानी कभर!</span>
            </>
          )}
        </div>

        {mode !== 'online' ? (
          <div className="flex items-center gap-1 shrink-0">
            <Users className="w-3.5 h-3.5 text-[#A89682] hidden sm:block" />
            {[2, 4].map((cnt) => (
              <button
                key={cnt}
                type="button"
                onClick={() => handleRestart(cnt)}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                  localPlayerCount === cnt
                    ? 'bg-amber-600 text-white'
                    : 'bg-white/5 text-[#CBBBA6] hover:bg-white/10'
                }`}
              >
                {cnt}P
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleRestart(localPlayerCount)}
              className="p-1.5 rounded-md bg-white/5 hover:bg-white/10 text-[#CBBBA6] cursor-pointer"
              title="नयाँ बोर्ड"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <span className="text-[11px] font-mono text-amber-300/90 shrink-0">
            {room?.roomCode}
          </span>
        )}
      </div>

      {/* Board + 4-Side Bezel Plates */}
      <div className="flex-1 min-h-0 w-full flex flex-col items-center justify-center gap-1.5">
        {(() => {
          const hasSides = leftSeat !== null || rightSeat !== null;
          const boardSideExpr = hasSides
            ? 'min(calc(96vw - 4.75rem), calc(100dvh - 13.5rem))'
            : 'min(94vw, calc(100dvh - 13.5rem))';
          return (
            <>
              {/* Top Bezel */}
              {topSeat !== null && (
                <div className="w-full" style={{ maxWidth: boardSideExpr }}>
                  {renderHorizontalBezelSeat(topSeat, 'top')}
                </div>
              )}

              {/* Middle Row: Optional Left Bezel + Square Canvas + Optional Right Bezel */}
              <div className="flex items-stretch justify-center gap-1.5 w-full relative">
                {leftSeat !== null && renderVerticalBezelSeat(leftSeat, 'left')}

                <div
                  className="aspect-square shrink-0 rounded-2xl overflow-hidden shadow-2xl border-2 border-amber-500/35 bg-[#3B1E10] relative"
                  style={{ width: boardSideExpr }}
                >
                  <canvas
                    ref={canvasRef}
                    width={BOARD_SIZE}
                    height={BOARD_SIZE}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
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

              {/* Bottom Bezel (Always Player's Own Side) */}
              {bottomSeat !== null && (
                <div className="w-full" style={{ maxWidth: boardSideExpr }}>
                  {renderHorizontalBezelSeat(bottomSeat, 'bottom')}
                </div>
              )}
            </>
          );
        })()}
      </div>

      {/* Slim Bottom Striker Slider */}
      <div
        className="w-full bg-[#1E1712] border border-amber-500/25 rounded-xl px-3.5 py-2 flex items-center gap-3 shrink-0"
        style={{
          maxWidth:
            leftSeat !== null || rightSeat !== null
              ? 'min(calc(96vw - 4.75rem), calc(100dvh - 13.5rem))'
              : 'min(94vw, calc(100dvh - 13.5rem))',
        }}
      >
        <input
          type="range"
          min={-SLIDER_MAX_OFFSET}
          max={SLIDER_MAX_OFFSET}
          value={strikerOffset}
          disabled={!canShoot}
          aria-label="स्ट्राइकर सार्नुहोस्"
          onChange={(e) => setStrikerOffset(Number(e.target.value))}
          className="w-full accent-amber-500 cursor-pointer disabled:opacity-40"
        />
        <span className="text-[11px] font-medium text-amber-200 whitespace-nowrap shrink-0">
          {!canShoot
            ? 'प्रतीक्षा'
            : isStrikerBlocked
            ? 'अवरोध!'
            : 'तानेर हान्नुहोस्'}
        </span>
      </div>
    </div>
  );
};
