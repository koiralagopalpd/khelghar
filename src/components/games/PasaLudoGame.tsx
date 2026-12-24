import React, { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { Crown, Trophy, Users } from 'lucide-react';
import { GameRoom, PlayMode, UserProfile } from '../../types/game';
import { soundFX } from '../../lib/sound';
import { getGamePref, setGamePref } from '../../lib/gameSettings';
import { recordMatchResult, submitRoomMove } from '../../lib/cloudflareService';
import { loadAiGameState, saveAiGameState } from '../../lib/sessionStorage';
import { InGameChatTrigger, InGameSpeechBubble } from '../InGameChatCorner';
import { GameTopMenu } from './GameTopMenu';

export interface PasaLudoState {
  playerCount: number;
  colorIndices: number[]; // e.g., [0, 2] for 2P, [0, 1, 2] for 3P, [0, 1, 2, 3] for 4P
  tokens: number[][]; // -1 = yard, 0..50 = track, 51..55 = stretch, 56 = home
  turnSeat: number;
  dice: number | null;
  phase: 'roll' | 'move' | 'finished';
  consecutiveSixes: number;
  winnerSeat: number | null;
  lastEvent: string;
}

const COLOR_THEMES = [
  { nameNe: 'लाल', nameEn: 'Red', hex: '#DC2626', mid: '#EF4444', light: '#FECACA', dark: '#7F1D1D', pad: '#FEE2E2', rim: '#450A0A', startIdx: 0 },
  { nameNe: 'हरियो', nameEn: 'Green', hex: '#16A34A', mid: '#22C55E', light: '#BBF7D0', dark: '#14532D', pad: '#DCFCE7', rim: '#052E16', startIdx: 13 },
  { nameNe: 'पहेँलो', nameEn: 'Yellow', hex: '#F59E0B', mid: '#FBBF24', light: '#FEF08A', dark: '#92400E', pad: '#FEF3C7', rim: '#451A03', startIdx: 26 },
  { nameNe: 'नीलो', nameEn: 'Blue', hex: '#2563EB', mid: '#3B82F6', light: '#BFDBFE', dark: '#1E3A8A', pad: '#DBEAFE', rim: '#172554', startIdx: 39 },
];

const MAIN_TRACK: [number, number][] = [
  [6, 1], [6, 2], [6, 3], [6, 4], [6, 5],
  [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
  [0, 7],
  [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
  [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14],
  [7, 14],
  [8, 14], [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
  [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8],
  [14, 7],
  [14, 6], [13, 6], [12, 6], [11, 6], [10, 6], [9, 6],
  [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  [7, 0], [6, 0],
];

const HOME_STRETCH: [number, number][][] = [
  [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
  [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
  [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
  [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]],
];

const YARD_SLOTS: [number, number][][] = [
  [[2, 2], [2, 3], [3, 2], [3, 3]],
  [[2, 11], [2, 12], [3, 11], [3, 12]],
  [[11, 11], [11, 12], [12, 11], [12, 12]],
  [[11, 2], [11, 3], [12, 2], [12, 3]],
];

const SAFE_TRACK_INDICES = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

function rotateCoord15(r: number, c: number, turns: number): [number, number] {
  const t = ((turns % 4) + 4) % 4;
  if (t === 0) return [r, c];
  if (t === 1) return [c, 14 - r];
  if (t === 2) return [14 - r, 14 - c];
  return [14 - c, r];
}

export function createInitialPasaLudoState(playerCount = 2): PasaLudoState {
  const clamped = Math.max(2, Math.min(4, playerCount));
  const colorIndices = clamped === 2 ? [0, 2] : [0, 1, 2, 3].slice(0, clamped);
  return {
    playerCount: clamped,
    colorIndices,
    tokens: Array.from({ length: clamped }, () => [-1, -1, -1, -1]),
    turnSeat: 0,
    dice: null,
    phase: 'roll',
    consecutiveSixes: 0,
    winnerSeat: null,
    lastEvent: 'पासा घुमाएर खेल सुरु गर्नुहोस्!',
  };
}

export function getGlobalTrackIndex(colorIdx: number, relPos: number): number {
  return (COLOR_THEMES[colorIdx].startIdx + relPos) % 52;
}

export function getValidTokenMoves(state: PasaLudoState, seat: number, roll: number): number[] {
  const tokens = state.tokens[seat] || [];
  const valid: number[] = [];
  tokens.forEach((pos, idx) => {
    if (pos === -1) {
      if (roll === 6) valid.push(idx);
    } else if (pos < 56) {
      if (pos + roll <= 56) valid.push(idx);
    }
  });
  return valid;
}

function nextActiveSeat(currentSeat: number, playerCount: number, forfeitedSeats: number[]): number {
  for (let i = 1; i <= playerCount; i++) {
    const candidate = (currentSeat + i) % playerCount;
    if (!forfeitedSeats.includes(candidate)) return candidate;
  }
  return (currentSeat + 1) % playerCount;
}

export function applyTokenMove(
  state: PasaLudoState,
  seat: number,
  tokenIdx: number,
  roll: number,
  playerNames: string[],
  forfeitedSeats: number[] = []
): PasaLudoState {
  const tokens = state.tokens.map((arr) => [...arr]);
  const currentPos = tokens[seat][tokenIdx];
  const colorIdx = state.colorIndices[seat];
  const nextPos = currentPos === -1 ? 0 : currentPos + roll;
  tokens[seat][tokenIdx] = nextPos;

  let captured = false;
  let capturedLabel = '';

  if (nextPos >= 0 && nextPos <= 50) {
    const myGlobal = getGlobalTrackIndex(colorIdx, nextPos);
    if (!SAFE_TRACK_INDICES.has(myGlobal)) {
      for (let otherSeat = 0; otherSeat < state.playerCount; otherSeat++) {
        if (otherSeat === seat) continue;
        const otherColor = state.colorIndices[otherSeat];
        for (let t = 0; t < 4; t++) {
          const otherPos = tokens[otherSeat][t];
          if (otherPos >= 0 && otherPos <= 50) {
            if (getGlobalTrackIndex(otherColor, otherPos) === myGlobal) {
              tokens[otherSeat][t] = -1;
              captured = true;
              capturedLabel = playerNames[otherSeat] || `Player ${otherSeat + 1}`;
            }
          }
        }
      }
    }
  }

  const finishedAll = tokens[seat].every((p) => p === 56);
  if (finishedAll) {
    return {
      ...state,
      tokens,
      phase: 'finished',
      winnerSeat: seat,
      lastEvent: `${playerNames[seat]} ले लुडो जित्नुभयो!`,
    };
  }

  const reachedHome = nextPos === 56;
  const bonusRoll = roll === 6 || captured || reachedHome;
  const nextTurn = bonusRoll ? seat : nextActiveSeat(seat, state.playerCount, forfeitedSeats);

  let eventMsg = `${playerNames[seat]} ले ${roll} चाल्नुभयो।`;
  if (captured) eventMsg = `${playerNames[seat]} ले ${capturedLabel} को गोटी पिट्नुभयो! बोनस पासा!`;
  else if (reachedHome) eventMsg = `${playerNames[seat]} को गोटी घर पस्यो! बोनस पासा!`;
  else if (roll === 6) eventMsg = `${playerNames[seat]} लाई छक्का (6)! फेरि पासा घुमाउनुहोस्।`;

  return {
    ...state,
    tokens,
    turnSeat: nextTurn,
    dice: null,
    phase: 'roll',
    consecutiveSixes: bonusRoll && roll === 6 ? state.consecutiveSixes : 0,
    lastEvent: eventMsg,
  };
}

const PIP_LAYOUTS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[28, 28], [50, 50], [72, 72]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
  6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]],
};

const PipDie: React.FC<{
  value: number | null;
  rolling: boolean;
  canRoll?: boolean;
  onClick?: () => void;
  disabled?: boolean;
}> = ({ value, rolling, canRoll = false, onClick, disabled = false }) => {
  const face = value ?? 5;
  const pips = PIP_LAYOUTS[face] || PIP_LAYOUTS[1];
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label="पासा"
      className={`group relative flex flex-col items-center justify-center shrink-0 focus:outline-none ${
        canRoll && !disabled ? 'cursor-pointer' : 'cursor-default'
      }`}
    >
      {/* Dynamic ground shadow reacting to bounce */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute -bottom-1.5 h-2.5 w-11 rounded-full bg-black/55 blur-[2px] transition-all ${
          rolling ? 'ludo-dice-shadow' : canRoll ? 'opacity-85 scale-100' : 'opacity-50 scale-90'
        }`}
      />
      {/* Active turn halo glow */}
      {canRoll && !rolling && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -inset-1.5 rounded-[20px] bg-amber-400/35 blur-[3px] animate-pulse"
        />
      )}
      <div
        className={`relative w-13 h-13 rounded-2xl border-2 flex items-center justify-center transition-transform ${
          rolling
            ? 'ludo-dice-jump border-amber-300 bg-gradient-to-br from-[#FFFFFF] via-[#FFF4D6] to-[#E6C78A] shadow-[0_6px_0_#926323,0_12px_22px_rgba(0,0,0,0.55)]'
            : canRoll
            ? 'border-amber-300 bg-gradient-to-br from-[#FFFFFF] via-[#FFF7E2] to-[#EED39B] shadow-[0_4px_0_#926323,0_8px_18px_rgba(251,191,36,0.42)] group-hover:-translate-y-0.5 group-active:translate-y-0.5 group-active:scale-95'
            : 'border-[#7C6342] bg-gradient-to-br from-[#F3EBDC] via-[#E5D6BC] to-[#C8B28E] shadow-[0_3px_0_#5E492E,0_5px_12px_rgba(0,0,0,0.45)] opacity-75'
        }`}
      >
        {/* Top glossy bevel highlight */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-1.5 top-1 h-2 rounded-full bg-white/75 blur-[0.5px]"
        />
        <svg viewBox="0 0 100 100" className="w-10 h-10 drop-shadow-[0_1px_0_rgba(255,255,255,0.65)]">
          {pips.map(([cx, cy], idx) => (
            <g key={idx}>
              <circle
                cx={cx}
                cy={cy}
                r={face === 1 ? 16 : 10.8}
                fill={face === 1 ? '#DC2626' : face === 6 ? '#0F766E' : '#1E1610'}
              />
              <circle
                cx={cx - (face === 1 ? 3.5 : 2)}
                cy={cy - (face === 1 ? 3.5 : 2)}
                r={face === 1 ? 3.5 : 2.1}
                fill="rgba(255,255,255,0.35)"
              />
            </g>
          ))}
        </svg>
      </div>
    </button>
  );
};

interface Props {
  mode: PlayMode;
  room: GameRoom | null;
  currentUser: UserProfile | null;
  onExit: () => void;
  onScoreSaved?: () => void;
  chatBubbles?: Record<string, string>;
  onSendInGameChat?: (text: string) => void;
}

export const PasaLudoGame: React.FC<Props> = ({
  mode,
  room,
  currentUser,
  onExit,
  onScoreSaved,
  chatBubbles,
  onSendInGameChat,
}) => {
  const [localState, setLocalState] = useState<PasaLudoState>(() => {
    const saved = loadAiGameState<PasaLudoState>('pasa_ludo');
    if (saved && Array.isArray(saved.tokens) && saved.tokens.length >= 2) {
      return saved;
    }
    return createInitialPasaLudoState(2);
  });
  const [localPlayerCount, setLocalPlayerCount] = useState<number>(() => localState.playerCount);
  const [tokenScale, setTokenScale] = useState<'normal' | 'large'>(() =>
    getGamePref<'normal' | 'large'>('ludo_token_scale', 'large')
  );
  const [isRolling, setIsRolling] = useState(false);
  const [rollingPreview, setRollingPreview] = useState<number>(6);
  const [scoreSavedForMatch, setScoreSavedForMatch] = useState(
    () => mode === 'ai' && localState.phase === 'finished' && localState.winnerSeat !== null
  );
  const [moveNotice, setMoveNotice] = useState('');
  const localStateRef = useRef(localState);
  localStateRef.current = localState;
  const rollTimerRef = useRef<number | null>(null);
  const rollTickRef = useRef<number | null>(null);

  useEffect(() => {
    if (mode === 'ai') {
      saveAiGameState('pasa_ludo', localState);
    }
  }, [mode, localState]);

  useEffect(() => {
    const persist = () => {
      if (mode === 'ai') saveAiGameState('pasa_ludo', localStateRef.current);
    };
    window.addEventListener('pagehide', persist);
    document.addEventListener('visibilitychange', persist);
    return () => {
      window.removeEventListener('pagehide', persist);
      document.removeEventListener('visibilitychange', persist);
      if (rollTimerRef.current !== null) window.clearTimeout(rollTimerRef.current);
      if (rollTickRef.current !== null) window.clearInterval(rollTickRef.current);
    };
  }, [mode]);

  const state: PasaLudoState = useMemo(() => {
    if (mode === 'online' && room?.gameState && Array.isArray((room.gameState as unknown as PasaLudoState).tokens)) {
      return room.gameState as unknown as PasaLudoState;
    }
    return localState;
  }, [mode, room, localState]);

  const latestStateRef = useRef(state);
  latestStateRef.current = state;

  const playerNames = useMemo(() => {
    if (mode === 'online' && room) {
      return Array.from({ length: state.playerCount }, (_, idx) => {
        const found = room.players.find((p) => p.seatIndex === idx);
        return found ? found.displayName : `खेलाडी ${idx + 1}`;
      });
    }
    if (state.playerCount === 2) {
      return [currentUser?.displayName || 'तपाईं', 'चौतारी AI'];
    }
    return [currentUser?.displayName || 'तपाईं', 'AI पहाड', 'AI हिमाल', 'AI तराई'].slice(0, state.playerCount);
  }, [mode, room, state.playerCount, currentUser]);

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

  const isSpectator = Boolean(
    mode === 'online' &&
      room &&
      currentUser &&
      (!room.playerUids.includes(currentUser.uid) || forfeitedUids.includes(currentUser.uid))
  );

  const mySeat = useMemo(() => {
    if (mode !== 'online' || !room || !currentUser) return 0;
    const found = room.players.find((p) => p.uid === currentUser.uid);
    return found ? found.seatIndex : -1;
  }, [mode, room, currentUser]);

  // Rotate board so my home yard is ALWAYS at Bottom-Left (color slot 3)
  const myColorIdx = state.colorIndices[Math.max(0, mySeat)] ?? 0;
  const viewTurns = (3 - myColorIdx + 4) % 4;

  const roomControlPhase = (
    room?.gameState as { _roomControl?: { phase?: string } } | undefined
  )?._roomControl?.phase;

  const canActNow = useMemo(() => {
    if (isSpectator || state.phase === 'finished') return false;
    if (mode === 'online') {
      if (roomControlPhase && roomControlPhase !== 'active') return false;
      return room?.status === 'playing' && mySeat >= 0 && mySeat === state.turnSeat;
    }
    return state.turnSeat === 0;
  }, [isSpectator, state.phase, state.turnSeat, mode, room, mySeat, roomControlPhase]);

  useEffect(() => {
    if (state.phase === 'finished' && state.winnerSeat !== null) {
      soundFX.playWin();
      confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });

      if (currentUser && !isSpectator && !scoreSavedForMatch) {
        setScoreSavedForMatch(true);
        const didWin = mode === 'online' ? state.winnerSeat === mySeat : state.winnerSeat === 0;
        recordMatchResult({
          uid: currentUser.uid,
          gameType: 'pasa_ludo',
          won: didWin,
          roomId: room?.id,
        })
          .then(() => onScoreSaved?.())
          .catch(() => {});
      }
    }
  }, [state.phase, state.winnerSeat, currentUser, isSpectator, scoreSavedForMatch, mode, mySeat, room?.id, onScoreSaved]);

  const commitNextState = async (next: PasaLudoState) => {
    setMoveNotice('');
    if (mode === 'online' && room) {
      if (roomControlPhase && roomControlPhase !== 'active') return;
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
        setMoveNotice(err instanceof Error ? err.message : 'चाल सुरक्षित गर्न सकिएन।');
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('khelghar:force-resync'));
        }
      }
    } else {
      setLocalState(next);
    }
  };

  const processDiceResult = async (curState: PasaLudoState, roll: number) => {
    const seat = curState.turnSeat;
    const nextSixCount = roll === 6 ? curState.consecutiveSixes + 1 : 0;

    if (nextSixCount >= 3) {
      soundFX.playFoul();
      const nextTurn = nextActiveSeat(seat, curState.playerCount, forfeitedSeats);
      await commitNextState({
        ...curState,
        dice: roll,
        phase: 'roll',
        consecutiveSixes: 0,
        turnSeat: nextTurn,
        lastEvent: `${playerNames[seat]} लाई लगातार ३ छक्का — पालो अर्कोमा!`,
      });
      return;
    }

    const validMoves = getValidTokenMoves(curState, seat, roll);
    if (validMoves.length === 0) {
      const nextTurn = nextActiveSeat(seat, curState.playerCount, forfeitedSeats);
      await commitNextState({
        ...curState,
        dice: null,
        phase: 'roll',
        consecutiveSixes: 0,
        turnSeat: nextTurn,
        lastEvent: `${playerNames[seat]} लाई ${roll} आयो — चाल्ने गोटी छैन।`,
      });
      return;
    }

    const uniquePositions = new Set(validMoves.map((idx) => curState.tokens[seat][idx]));
    if (validMoves.length === 1 || uniquePositions.size === 1) {
      soundFX.playStep();
      const afterMove = applyTokenMove(
        { ...curState, dice: roll, consecutiveSixes: nextSixCount },
        seat,
        validMoves[0],
        roll,
        playerNames,
        forfeitedSeats
      );
      if (afterMove.lastEvent.includes('पिट्नुभयो')) soundFX.playCapture();
      await commitNextState(afterMove);
      return;
    }

    await commitNextState({
      ...curState,
      dice: roll,
      phase: 'move',
      consecutiveSixes: nextSixCount,
      lastEvent: `${playerNames[seat]} लाई ${roll} आयो — गोटी छान्नुहोस्।`,
    });
  };

  const handleRollDice = async () => {
    if (!canActNow || state.phase !== 'roll' || isRolling) return;
    setIsRolling(true);
    soundFX.playDiceRoll();
    if (rollTickRef.current !== null) window.clearInterval(rollTickRef.current);
    rollTickRef.current = window.setInterval(() => {
      setRollingPreview(Math.floor(Math.random() * 6) + 1);
    }, 65);
    rollTimerRef.current = window.setTimeout(async () => {
      if (rollTickRef.current !== null) {
        window.clearInterval(rollTickRef.current);
        rollTickRef.current = null;
      }
      rollTimerRef.current = null;
      const roll = Math.floor(Math.random() * 6) + 1;
      setRollingPreview(roll);
      setIsRolling(false);
      await processDiceResult(latestStateRef.current, roll);
    }, 340);
  };

  const handleSelectToken = async (seat: number, tokenIdx: number) => {
    if (!canActNow || state.phase !== 'move' || seat !== state.turnSeat || state.dice === null) return;
    const valid = getValidTokenMoves(state, seat, state.dice);
    if (!valid.includes(tokenIdx)) return;

    soundFX.playStep();
    const next = applyTokenMove(state, seat, tokenIdx, state.dice, playerNames, forfeitedSeats);
    if (next.lastEvent.includes('पिट्नुभयो')) soundFX.playCapture();
    await commitNextState(next);
  };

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
    if ((!isLocalAiTurn && !isGroupKhelgharTurn) || state.phase === 'finished') return;

    const timer = setTimeout(() => {
      if (state.phase === 'roll') {
        soundFX.playDiceRoll();
        const roll = Math.floor(Math.random() * 6) + 1;
        void processDiceResult(state, roll);
      } else if (state.phase === 'move' && state.dice !== null) {
        const valid = getValidTokenMoves(state, state.turnSeat, state.dice);
        if (valid.length > 0) {
          let bestIdx = valid[0];
          let bestScore = -999;
          const colorIdx = state.colorIndices[state.turnSeat];
          for (const idx of valid) {
            const cur = state.tokens[state.turnSeat][idx];
            const nxt = cur === -1 ? 0 : cur + state.dice;
            let score = nxt;
            if (cur === -1) score += 45;
            if (nxt === 56) score += 90;
            if (nxt <= 50) {
              const gIdx = getGlobalTrackIndex(colorIdx, nxt);
              if (SAFE_TRACK_INDICES.has(gIdx)) score += 20;
              for (let os = 0; os < state.playerCount; os++) {
                if (os === state.turnSeat) continue;
                const oCol = state.colorIndices[os];
                for (let t = 0; t < 4; t++) {
                  const op = state.tokens[os][t];
                  if (op >= 0 && op <= 50 && getGlobalTrackIndex(oCol, op) === gIdx && !SAFE_TRACK_INDICES.has(gIdx)) {
                    score += 80;
                  }
                }
              }
            }
            if (score > bestScore) {
              bestScore = score;
              bestIdx = idx;
            }
          }
          soundFX.playStep();
          const next = applyTokenMove(state, state.turnSeat, bestIdx, state.dice, playerNames, forfeitedSeats);
          if (next.lastEvent.includes('पिट्नुभयो')) soundFX.playCapture();
          if (mode === 'online') void commitNextState(next);
          else setLocalState(next);
        }
      }
    }, 620);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, state, room?.status, room?.moveCount, room?.hostUid, currentUser?.uid]);

  const handleRestartLocal = (count = localPlayerCount) => {
    setLocalPlayerCount(count);
    setLocalState(createInitialPasaLudoState(count));
    setScoreSavedForMatch(false);
  };

  // Map every token to canonical [row, col], keyed by canonical coord
  const tokensByCanonicalCell = useMemo(() => {
    const map = new Map<string, { seat: number; tokenIdx: number; colorIdx: number; selectable: boolean }[]>();
    const validMoves =
      canActNow && state.phase === 'move' && state.dice !== null
        ? getValidTokenMoves(state, state.turnSeat, state.dice)
        : [];

    for (let seat = 0; seat < state.playerCount; seat++) {
      const colorIdx = state.colorIndices[seat];
      for (let t = 0; t < 4; t++) {
        const pos = state.tokens[seat][t];
        let rc: [number, number];
        if (pos === -1) {
          rc = YARD_SLOTS[colorIdx][t];
        } else if (pos <= 50) {
          rc = MAIN_TRACK[getGlobalTrackIndex(colorIdx, pos)];
        } else if (pos <= 55) {
          rc = HOME_STRETCH[colorIdx][pos - 51];
        } else {
          const offsets: [number, number][] = [
            [7, 6.28],
            [6.28, 7],
            [7, 7.72],
            [7.72, 7],
          ];
          rc = offsets[colorIdx];
        }
        const key = `${rc[0]},${rc[1]}`;
        const list = map.get(key) || [];
        list.push({
          seat,
          tokenIdx: t,
          colorIdx,
          selectable: seat === state.turnSeat && validMoves.includes(t),
        });
        map.set(key, list);
      }
    }
    return map;
  }, [state, canActNow]);

  // Visual quadrant -> seat index (0=TL, 1=TR, 2=BR, 3=BL)
  const seatAtVisualCorner = (visualCorner: number): number | null => {
    for (let seat = 0; seat < state.playerCount; seat++) {
      const canonicalCorner = state.colorIndices[seat];
      const visual = (canonicalCorner + viewTurns) % 4;
      if (visual === visualCorner) return seat;
    }
    return null;
  };

  const renderCornerBadge = (
    seat: number | null,
    verticalSide: 'top' | 'bottom',
    horizSide: 'left' | 'right'
  ) => {
    if (seat === null) return <div />;
    const theme = COLOR_THEMES[state.colorIndices[seat]];
    const homeCount = state.tokens[seat].filter((p) => p === 56).length;
    const isTurn = state.turnSeat === seat && state.phase !== 'finished';
    const isMe = seat === mySeat;
    const seatUid =
      mode === 'online' && room
        ? room.players.find((p) => p.seatIndex === seat)?.uid ?? ''
        : isMe
        ? currentUser?.uid || 'local'
        : '';
    const bubbleText = seatUid ? chatBubbles?.[seatUid] : undefined;
    const isForfeited = forfeitedSeats.includes(seat);

    return (
      <div
        className={`relative px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-1.5 transition-colors ${
          isForfeited
            ? 'bg-[#161210] border-white/10 opacity-55'
            : isTurn
              ? 'bg-emerald-950/80 border-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.3)]'
              : 'bg-[#1E1712] border-amber-500/20'
        }`}
      >
        <InGameSpeechBubble text={bubbleText} side={verticalSide} align={horizSide} />
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              isTurn ? 'bg-emerald-400 shadow-[0_0_8px_#34D399]' : 'bg-white/20'
            }`}
          />
          <span
            className="w-3 h-3 rounded-full shrink-0 border border-white/85 shadow-sm"
            style={{ background: `radial-gradient(circle at 35% 30%, ${theme.light}, ${theme.hex})` }}
          />
          <span className="text-xs font-semibold text-[#F5EFE6] truncate">
            {playerNames[seat]}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="font-mono-tabular text-xs font-bold text-amber-300">
            {isForfeited ? 'छोड्नुभयो' : `${homeCount}/4`}
          </span>
          {isMe && onSendInGameChat && (
            <InGameChatTrigger onSend={onSendInGameChat} align={horizSide} allowTyping={mode === 'online' && room?.status === 'waiting'} />
          )}
        </div>
      </div>
    );
  };

  // Canonical triangle polygons inside 100x100 center square: Red (left), Green (top), Yellow (right), Blue (bottom)
  const centerTriangles = [
    { colorIdx: 0, points: '0,0 50,50 0,100', fill: '#DC2626' },
    { colorIdx: 1, points: '0,0 100,0 50,50', fill: '#16A34A' },
    { colorIdx: 2, points: '100,0 100,100 50,50', fill: '#EAB308' },
    { colorIdx: 3, points: '0,100 100,100 50,50', fill: '#2563EB' },
  ];

  const activeTheme = COLOR_THEMES[state.colorIndices[state.turnSeat] ?? 0];
  const tlSeat = seatAtVisualCorner(0);
  const trSeat = seatAtVisualCorner(1);
  const brSeat = seatAtVisualCorner(2);
  const blSeat = seatAtVisualCorner(3);

  return (
    <div className="h-full w-full flex flex-col items-center justify-between px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] max-w-2xl mx-auto select-none overflow-hidden">
      {/* Slim Top Bar */}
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

        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs sm:text-sm font-display font-bold text-amber-200 truncate">
            लुडो (Ludo)
          </span>
          {mode === 'online' && room?.roomCode && (
            <span className="text-[11px] font-mono text-amber-300/90 shrink-0">
              · {room.roomCode}
            </span>
          )}
        </div>

        <GameTopMenu
          gameType="pasa_ludo"
          onRestart={mode !== 'online' ? () => handleRestartLocal(localPlayerCount) : undefined}
          restartLabel="नयाँ लुडो खेल"
          settingsContent={
            <div className="space-y-2.5">
              <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-3 py-2">
                <span className="text-xs font-bold text-white">गोटीको आकार</span>
                <div className="flex items-center gap-1">
                  {([
                    ['normal', 'सामान्य'],
                    ['large', 'ठूलो (स्पष्ट)'],
                  ] as const).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => {
                        setTokenScale(val);
                        setGamePref('ludo_token_scale', val);
                      }}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                        tokenScale === val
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
                    {[2, 3, 4].map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => handleRestartLocal(cnt)}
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

      {/* Board + Top/Bottom Edge Player Badges */}
      <div className="flex-1 min-h-0 w-full flex flex-col items-center justify-center gap-1.5">
        {moveNotice && (
          <div className="w-full rounded-lg border border-rose-400/50 bg-rose-950/80 px-3 py-1 text-center text-xs font-medium text-rose-100" style={{ maxWidth: 'min(97vw, calc(100dvh - 12.2rem))' }}>
            {moveNotice}
          </div>
        )}
        <div
          className="w-full grid grid-cols-2 gap-1.5"
          style={{ maxWidth: 'min(97vw, calc(100dvh - 12.2rem))' }}
        >
          {renderCornerBadge(tlSeat, 'top', 'left')}
          {renderCornerBadge(trSeat, 'top', 'right')}
        </div>

        {/* Square 15x15 Rotated Board */}
        <div
          className="w-full aspect-square bg-gradient-to-br from-[#3D2818] via-[#2A1B10] to-[#1C1109] border-2 border-[#7C5330] rounded-2xl p-1 shadow-[0_18px_40px_rgba(0,0,0,0.65)] relative"
          style={{ maxWidth: 'min(97vw, calc(100dvh - 12.2rem))' }}
        >
          <div className="w-full h-full grid grid-cols-15 grid-rows-15 bg-[#FFF6E5] rounded-xl overflow-hidden border-2 border-[#6B4423] relative shadow-inner">
            <style>{`
              @keyframes ludoDiceJump {
                0% { transform: translateY(0) rotate(0deg) scale(1, 1); }
                18% { transform: translateY(-20px) rotate(-145deg) scale(1.16, 1.16); }
                38% { transform: translateY(-26px) rotate(-320deg) scale(1.08, 1.22); }
                58% { transform: translateY(-8px) rotate(-510deg) scale(1.14, 0.92); }
                76% { transform: translateY(-14px) rotate(-655deg) scale(1.06, 1.08); }
                90% { transform: translateY(2px) rotate(-715deg) scale(1.12, 0.88); }
                100% { transform: translateY(0) rotate(-720deg) scale(1, 1); }
              }
              @keyframes ludoDiceShadow {
                0%, 100% { transform: scale(1); opacity: 0.7; }
                35% { transform: scale(0.52); opacity: 0.25; }
                60% { transform: scale(0.88); opacity: 0.6; }
                78% { transform: scale(0.66); opacity: 0.35; }
              }
              .ludo-dice-jump { animation: ludoDiceJump 0.56s cubic-bezier(0.28, 0.84, 0.42, 1) infinite; }
              .ludo-dice-shadow { animation: ludoDiceShadow 0.56s ease-in-out infinite; }
            `}</style>
            {/* 4-Triangle SVG Center Home Pocket (aligned to visual rotation) */}
            <div
              className="pointer-events-none absolute z-[5]"
              style={{
                left: '40%',
                top: '40%',
                width: '20%',
                height: '20%',
              }}
            >
              <svg viewBox="0 0 100 100" className="w-full h-full">
                <g transform={`rotate(${viewTurns * 90} 50 50)`}>
                  {centerTriangles.map((tri) => (
                    <polygon
                      key={tri.colorIdx}
                      points={tri.points}
                      fill={tri.fill}
                      stroke="#FFFBF2"
                      strokeWidth="2.8"
                    />
                  ))}
                </g>
                <circle cx="50" cy="50" r="18" fill="#1B120B" stroke="#FBBF24" strokeWidth="2.8" />
              </svg>
              <Crown className="w-3.5 h-3.5 text-amber-300 absolute inset-0 m-auto drop-shadow" />
            </div>

            {Array.from({ length: 15 * 15 }, (_, idx) => {
              const vr = Math.floor(idx / 15);
              const vc = idx % 15;
              const [r, c] = rotateCoord15(vr, vc, (4 - viewTurns) % 4);

              const isRedYard = r < 6 && c < 6;
              const isGreenYard = r < 6 && c > 8;
              const isYellowYard = r > 8 && c > 8;
              const isBlueYard = r > 8 && c < 6;
              const isCenter = r >= 6 && r <= 8 && c >= 6 && c <= 8;

              const isCheckerAlt = (r + c) % 2 === 1;
              let bgClass = isCheckerAlt ? 'bg-[#F5E6CD]' : 'bg-[#FFF9ED]';
              let isStar = false;
              let entryColorHex: string | null = null;
              let entryArrowRot = 0;

              if (isRedYard) bgClass = 'bg-gradient-to-br from-[#EF4444] to-[#B91C1C]';
              else if (isGreenYard) bgClass = 'bg-gradient-to-br from-[#22C55E] to-[#15803D]';
              else if (isYellowYard) bgClass = 'bg-gradient-to-br from-[#FBBF24] to-[#D97706]';
              else if (isBlueYard) bgClass = 'bg-gradient-to-br from-[#3B82F6] to-[#1D4ED8]';
              else if (isCenter) bgClass = 'bg-transparent';
              else {
                // Rich saturated home stretch lanes
                if (r === 7 && c >= 1 && c <= 5) bgClass = 'bg-[#F87171]';
                if (c === 7 && r >= 1 && r <= 5) bgClass = 'bg-[#4ADE80]';
                if (r === 7 && c >= 9 && c <= 13) bgClass = 'bg-[#FACC15]';
                if (c === 7 && r >= 9 && r <= 13) bgClass = 'bg-[#60A5FA]';

                // Bold colored start tiles
                if (r === 6 && c === 1) bgClass = 'bg-[#DC2626]';
                if (r === 1 && c === 8) bgClass = 'bg-[#16A34A]';
                if (r === 8 && c === 13) bgClass = 'bg-[#D97706]';
                if (r === 13 && c === 6) bgClass = 'bg-[#2563EB]';

                // Home-stretch entry arrow indicators
                if (r === 7 && c === 0) {
                  entryColorHex = '#B91C1C';
                  entryArrowRot = (0 + viewTurns * 90) % 360;
                } else if (r === 0 && c === 7) {
                  entryColorHex = '#15803D';
                  entryArrowRot = (90 + viewTurns * 90) % 360;
                } else if (r === 7 && c === 14) {
                  entryColorHex = '#B45309';
                  entryArrowRot = (180 + viewTurns * 90) % 360;
                } else if (r === 14 && c === 7) {
                  entryColorHex = '#1D4ED8';
                  entryArrowRot = (270 + viewTurns * 90) % 360;
                }

                const trackIdx = MAIN_TRACK.findIndex(([tr, tc]) => tr === r && tc === c);
                if (trackIdx !== -1 && SAFE_TRACK_INDICES.has(trackIdx)) {
                  isStar = true;
                }
              }

              const yardColorIdx = isRedYard ? 0 : isGreenYard ? 1 : isYellowYard ? 2 : isBlueYard ? 3 : -1;
              const isYardInner =
                (r >= 1 && r <= 4 && c >= 1 && c <= 4) ||
                (r >= 1 && r <= 4 && c >= 10 && c <= 13) ||
                (r >= 10 && r <= 13 && c >= 10 && c <= 13) ||
                (r >= 10 && r <= 13 && c >= 1 && c <= 4);

              const rawCellTokens = tokensByCanonicalCell.get(`${r},${c}`) || [];
              // Put selectable tokens on top so they are effortless to tap when stacked
              const cellTokens = rawCellTokens.length > 1
                ? [...rawCellTokens].sort((a, b) => Number(a.selectable) - Number(b.selectable))
                : rawCellTokens;
              const selectableInCell = cellTokens.filter((tk) => tk.selectable);

              const isPlainTrack =
                !isRedYard &&
                !isGreenYard &&
                !isYellowYard &&
                !isBlueYard &&
                !isCenter &&
                !bgClass.includes('#DC2626') &&
                !bgClass.includes('#16A34A') &&
                !bgClass.includes('#D97706') &&
                !bgClass.includes('#2563EB') &&
                !bgClass.includes('#F87171') &&
                !bgClass.includes('#4ADE80') &&
                !bgClass.includes('#FACC15') &&
                !bgClass.includes('#60A5FA');

              return (
                <div
                  key={`${vr}-${vc}`}
                  onClick={() => {
                    if (selectableInCell.length === 1 && cellTokens.length > 1) {
                      void handleSelectToken(selectableInCell[0].seat, selectableInCell[0].tokenIdx);
                    }
                  }}
                  className={`relative flex items-center justify-center ${
                    isRedYard || isGreenYard || isYellowYard || isBlueYard || isCenter
                      ? bgClass
                      : `${bgClass} border-[0.75px] border-[#A78259]`
                  }`}
                >
                  {isYardInner && yardColorIdx >= 0 && (
                    <div
                      className="w-full h-full flex items-center justify-center"
                      style={{
                        backgroundColor: '#FFFDF7',
                        boxShadow: `inset 0 0 0 0.5px ${COLOR_THEMES[yardColorIdx].hex}22`,
                      }}
                    >
                      {(r === 2 || r === 3 || r === 11 || r === 12) &&
                        (c === 2 || c === 3 || c === 11 || c === 12) && (
                          <div
                            className="w-[78%] h-[78%] rounded-full border-2 shadow-[inset_0_2px_4px_rgba(0,0,0,0.18)]"
                            style={{
                              backgroundColor: COLOR_THEMES[yardColorIdx].pad,
                              borderColor: COLOR_THEMES[yardColorIdx].hex,
                            }}
                          />
                        )}
                    </div>
                  )}

                  {isStar && (
                    <svg viewBox="0 0 24 24" className="w-[64%] h-[64%] pointer-events-none">
                      <polygon
                        points="12,2 14.9,8.6 22,9.3 16.6,14 18.2,21 12,17.3 5.8,21 7.4,14 2,9.3 9.1,8.6"
                        fill={isPlainTrack ? '#D97706' : '#FFFFFF'}
                        fillOpacity={isPlainTrack ? '0.28' : '0.42'}
                        stroke={isPlainTrack ? '#92400E' : '#FFFFFF'}
                        strokeWidth="1.8"
                      />
                    </svg>
                  )}

                  {entryColorHex && (
                    <svg
                      viewBox="0 0 24 24"
                      className="w-[62%] h-[62%] pointer-events-none opacity-90"
                      style={{ transform: `rotate(${entryArrowRot}deg)` }}
                    >
                      <path
                        d="M5 12h12m0 0-4-4m4 4-4 4"
                        fill="none"
                        stroke={entryColorHex}
                        strokeWidth="3.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  )}

                  {cellTokens.length > 0 && (
                    <div className="absolute inset-0 flex items-center justify-center z-20 overflow-visible pointer-events-none">
                      {cellTokens.map((tk, stackIdx) => {
                        const theme = COLOR_THEMES[tk.colorIdx];
                        const isStacked = cellTokens.length > 1;
                        const isLarge = tokenScale === 'large';
                        const sizeClass = !isStacked
                          ? isLarge
                            ? 'w-[122%] h-[122%]'
                            : 'w-[100%] h-[100%]'
                          : tk.selectable
                          ? isLarge
                            ? 'w-[94%] h-[94%] z-30'
                            : 'w-[78%] h-[78%] z-30'
                          : isLarge
                          ? 'w-[74%] h-[74%]'
                          : 'w-[62%] h-[62%]';
                        const stackOffsets: [number, number][] = [
                          [-3.5, -3.5],
                          [3.5, 3.5],
                          [3.5, -3.5],
                          [-3.5, 3.5],
                        ];
                        const [ox, oy] = isStacked ? stackOffsets[stackIdx % 4] : [0, 0];
                        return (
                          <button
                            key={`${tk.seat}-${tk.tokenIdx}`}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleSelectToken(tk.seat, tk.tokenIdx);
                            }}
                            disabled={!tk.selectable}
                            aria-label={`${theme.nameEn} token ${tk.tokenIdx + 1}`}
                            className={`${isStacked ? 'absolute' : 'relative'} pointer-events-auto ${sizeClass} rounded-full transition-transform duration-150 flex items-center justify-center shrink-0 ${
                              tk.selectable
                                ? 'scale-110 ring-[2.5px] ring-amber-300 shadow-[0_0_14px_rgba(251,191,36,0.95)] animate-bounce cursor-pointer z-30'
                                : 'cursor-default'
                            }`}
                            style={{
                              backgroundColor: '#FFFFFF',
                              border: `2.5px solid ${theme.rim}`,
                              boxShadow: tk.selectable
                                ? '0 4px 8px rgba(0,0,0,0.72), 0 0 12px rgba(251,191,36,0.95)'
                                : '0 3px 6px rgba(0,0,0,0.68)',
                              transform: isStacked ? `translate(${ox}px, ${oy}px)` : undefined,
                            }}
                          >
                            {/* Glossy 3D Pin Dome inside White Contrast Collar */}
                            <span
                              className="w-[82%] h-[82%] rounded-full flex items-center justify-center shadow-inner"
                              style={{
                                background: `radial-gradient(circle at 30% 26%, ${theme.light} 0%, ${theme.hex} 52%, ${theme.dark} 100%)`,
                                border: '1.2px solid rgba(255,255,255,0.68)',
                              }}
                            >
                              <span className="w-[42%] h-[42%] rounded-full bg-white/95 border border-black/25 shadow-sm" />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Center finished tokens inside matching triangle */}
            {Array.from(tokensByCanonicalCell.entries())
              .filter(([key]) => key.includes('.'))
              .map(([key, list]) => {
                const [rr, cc] = key.split(',').map(Number);
                const [vrr, vcc] = rotateCoord15(rr, cc, viewTurns);
                return (
                  <div
                    key={key}
                    style={{
                      top: `${(vrr / 15) * 100}%`,
                      left: `${(vcc / 15) * 100}%`,
                      width: `${(1 / 15) * 100}%`,
                      height: `${(1 / 15) * 100}%`,
                    }}
                    className="absolute flex items-center justify-center flex-wrap gap-0.5 z-20 pointer-events-none overflow-visible"
                  >
                    {list.map((tk) => (
                      <span
                        key={`${tk.seat}-${tk.tokenIdx}`}
                        className="w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full border-2 border-white shadow-md"
                        style={{ backgroundColor: COLOR_THEMES[tk.colorIdx].hex }}
                      />
                    ))}
                  </div>
                );
              })}
          </div>

          {state.phase === 'finished' && state.winnerSeat !== null && (
            <div className="absolute inset-0 bg-black/75 rounded-2xl flex items-center justify-center p-4 z-30">
              <div className="bg-[#1E1712] border border-amber-400/60 rounded-2xl p-5 max-w-xs w-full text-center space-y-3 shadow-2xl">
                <Trophy className="w-9 h-9 text-amber-300 mx-auto" />
                <h3 className="font-display text-xl font-bold text-amber-100">
                  {playerNames[state.winnerSeat]} विजयी!
                </h3>
                <p className="text-xs text-[#CBBBA6]">
                  {currentUser ? 'स्कोर प्रोफाइलमा सेभ भयो।' : 'बधाई छ!'}
                </p>
                <div className="flex items-center justify-center gap-2 pt-1">
                  {mode !== 'online' && (
                    <button
                      type="button"
                      onClick={() => handleRestartLocal(localPlayerCount)}
                      className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold cursor-pointer"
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

        <div
          className="w-full grid grid-cols-2 gap-1.5"
          style={{ maxWidth: 'min(97vw, calc(100dvh - 12.2rem))' }}
        >
          {renderCornerBadge(blSeat, 'bottom', 'left')}
          {renderCornerBadge(brSeat, 'bottom', 'right')}
        </div>
      </div>

      {/* Compact Bottom Tactile Dice Bar (no text button clutter) */}
      <div
        className="w-full bg-[#1E1712]/95 border border-amber-500/25 rounded-2xl px-3.5 py-2 flex items-center justify-between gap-3 shrink-0"
        style={{ maxWidth: 'min(97vw, calc(100dvh - 12.2rem))' }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="w-3 h-3 rounded-full shrink-0 ring-2 ring-white/40 shadow"
            style={{ backgroundColor: activeTheme.hex }}
          />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#F5EDE0] truncate">{state.lastEvent}</p>
            {state.phase === 'move' && canActNow && (
              <p className="text-[11px] font-bold text-amber-300">गोटी छान्नुहोस्</p>
            )}
          </div>
        </div>

        <PipDie
          value={isRolling ? rollingPreview : state.dice}
          rolling={isRolling}
          canRoll={canActNow && state.phase === 'roll' && !isRolling}
          disabled={!canActNow || state.phase !== 'roll' || isRolling}
          onClick={handleRollDice}
        />
      </div>
    </div>
  );
};
