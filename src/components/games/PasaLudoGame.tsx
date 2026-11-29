import React, { useEffect, useMemo, useState } from 'react';
import confetti from 'canvas-confetti';
import { Crown, Dices, RotateCcw, Star, Trophy, Users } from 'lucide-react';
import { GameRoom, PlayMode, UserProfile } from '../../types/game';
import { soundFX } from '../../lib/sound';
import { recordMatchResult, submitRoomMove } from '../../lib/firestoreService';
import { loadAiGameState, saveAiGameState } from '../../lib/sessionStorage';

export interface PasaLudoState {
  playerCount: number;
  colorIndices: number[]; // e.g., [0, 2] for 2P or [0, 1, 2, 3] for 4P
  tokens: number[][]; // tokens[seat][0..3], -1 = yard, 0..50 = track, 51..55 = stretch, 56 = home
  turnSeat: number;
  dice: number | null;
  phase: 'roll' | 'move' | 'finished';
  consecutiveSixes: number;
  winnerSeat: number | null;
  lastEvent: string;
}

const COLOR_THEMES = [
  { nameNe: 'लाल', nameEn: 'Red', hex: '#DC2626', light: '#FCA5A5', dark: '#7F1D1D', startIdx: 0 },
  { nameNe: 'हरियो', nameEn: 'Green', hex: '#16A34A', light: '#86EFAC', dark: '#14532D', startIdx: 13 },
  { nameNe: 'पहेँलो', nameEn: 'Yellow', hex: '#EAB308', light: '#FDE047', dark: '#713F12', startIdx: 26 },
  { nameNe: 'नीलो', nameEn: 'Blue', hex: '#2563EB', light: '#93C5FD', dark: '#1E3A8A', startIdx: 39 },
];

// 52 outer track coordinates [row, col] in 15x15 grid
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
  [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]], // Red
  [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]], // Green
  [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]], // Yellow
  [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]], // Blue
];

const YARD_SLOTS: [number, number][][] = [
  [[2, 2], [2, 3], [3, 2], [3, 3]],       // Red TL
  [[2, 11], [2, 12], [3, 11], [3, 12]],   // Green TR
  [[11, 11], [11, 12], [12, 11], [12, 12]], // Yellow BR
  [[11, 2], [11, 3], [12, 2], [12, 3]],   // Blue BL
];

const SAFE_TRACK_INDICES = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

export function createInitialPasaLudoState(playerCount = 2): PasaLudoState {
  const colorIndices = playerCount === 2 ? [0, 2] : [0, 1, 2, 3].slice(0, playerCount);
  return {
    playerCount,
    colorIndices,
    tokens: Array.from({ length: playerCount }, () => [-1, -1, -1, -1]),
    turnSeat: 0,
    dice: null,
    phase: 'roll',
    consecutiveSixes: 0,
    winnerSeat: null,
    lastEvent: 'पासा घुमाएर खेल सुरु गर्नुहोस्!',
  };
}

function getGlobalTrackIndex(colorIdx: number, relPos: number): number {
  return (COLOR_THEMES[colorIdx].startIdx + relPos) % 52;
}

function getValidTokenMoves(state: PasaLudoState, seat: number, roll: number): number[] {
  const tokens = state.tokens[seat];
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

function applyTokenMove(
  state: PasaLudoState,
  seat: number,
  tokenIdx: number,
  roll: number,
  playerNames: string[]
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
      lastEvent: `${playerNames[seat]} ले पासा लुडो जित्नुभयो!`,
    };
  }

  const reachedHome = nextPos === 56;
  const bonusRoll = roll === 6 || captured || reachedHome;
  const nextTurn = bonusRoll ? seat : (seat + 1) % state.playerCount;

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

interface Props {
  mode: PlayMode;
  room: GameRoom | null;
  currentUser: UserProfile | null;
  onExit: () => void;
  onScoreSaved?: () => void;
}

export const PasaLudoGame: React.FC<Props> = ({
  mode,
  room,
  currentUser,
  onExit,
  onScoreSaved,
}) => {
  const [localState, setLocalState] = useState<PasaLudoState>(() => {
    const saved = loadAiGameState<PasaLudoState>('pasa_ludo');
    if (saved && Array.isArray(saved.tokens) && saved.tokens.length >= 2) {
      return saved;
    }
    return createInitialPasaLudoState(2);
  });
  const [localPlayerCount, setLocalPlayerCount] = useState<number>(() => localState.playerCount);
  const [isRolling, setIsRolling] = useState(false);
  const [scoreSavedForMatch, setScoreSavedForMatch] = useState(false);

  useEffect(() => {
    if (mode === 'ai') {
      saveAiGameState('pasa_ludo', localState);
    }
  }, [mode, localState]);

  useEffect(() => {
    const persist = () => {
      if (mode === 'ai') saveAiGameState('pasa_ludo', localState);
    };
    window.addEventListener('pagehide', persist);
    document.addEventListener('visibilitychange', persist);
    return () => {
      window.removeEventListener('pagehide', persist);
      document.removeEventListener('visibilitychange', persist);
    };
  }, [mode, localState]);

  const state: PasaLudoState = useMemo(() => {
    if (mode === 'online' && room?.gameState && Array.isArray((room.gameState as unknown as PasaLudoState).tokens)) {
      return room.gameState as unknown as PasaLudoState;
    }
    return localState;
  }, [mode, room, localState]);

  const playerNames = useMemo(() => {
    if (mode === 'online' && room) {
      return Array.from({ length: state.playerCount }, (_, idx) => {
        const found = room.players.find((p) => p.seatIndex === idx);
        return found ? found.displayName : `खेलाडी ${idx + 1}`;
      });
    }
    if (mode === 'ai') {
      return state.playerCount === 2
        ? [currentUser?.displayName || 'तपाईं', 'चौतारी AI']
        : [currentUser?.displayName || 'तपाईं', 'AI पहाड', 'AI हिमाल', 'AI तराई'];
    }
    return Array.from({ length: state.playerCount }, (_, i) => `खेलाडी ${i + 1}`);
  }, [mode, room, state.playerCount, currentUser]);

  const mySeat = useMemo(() => {
    if (mode !== 'online' || !room || !currentUser) return 0;
    const found = room.players.find((p) => p.uid === currentUser.uid);
    return found ? found.seatIndex : -1;
  }, [mode, room, currentUser]);

  const canActNow = useMemo(() => {
    if (state.phase === 'finished') return false;
    if (mode === 'online') {
      return room?.status === 'playing' && mySeat === state.turnSeat;
    }
    if (mode === 'ai') {
      return state.turnSeat === 0;
    }
    return true;
  }, [state.phase, state.turnSeat, mode, room, mySeat]);

  // Victory celebration & score recording
  useEffect(() => {
    if (state.phase === 'finished' && state.winnerSeat !== null) {
      soundFX.playWin();
      confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });

      if (currentUser && !scoreSavedForMatch) {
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
  }, [state.phase, state.winnerSeat, currentUser, scoreSavedForMatch, mode, mySeat, room?.id, onScoreSaved]);

  const commitNextState = async (next: PasaLudoState) => {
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
  };

  const handleRollDice = async () => {
    if (!canActNow || state.phase !== 'roll' || isRolling) return;
    setIsRolling(true);
    soundFX.playDiceRoll();
    setTimeout(async () => {
      const roll = Math.floor(Math.random() * 6) + 1;
      setIsRolling(false);
      await processDiceResult(state, roll);
    }, 320);
  };

  const processDiceResult = async (curState: PasaLudoState, roll: number) => {
    const seat = curState.turnSeat;
    const nextSixCount = roll === 6 ? curState.consecutiveSixes + 1 : 0;

    if (nextSixCount >= 3) {
      const nextTurn = (seat + 1) % curState.playerCount;
      await commitNextState({
        ...curState,
        dice: roll,
        phase: 'roll',
        consecutiveSixes: 0,
        turnSeat: nextTurn,
        lastEvent: `${playerNames[seat]} लाई लगातार ३ छक्का आयो — पालो अर्कोमा गयो!`,
      });
      return;
    }

    const validMoves = getValidTokenMoves(curState, seat, roll);
    if (validMoves.length === 0) {
      const nextTurn = (seat + 1) % curState.playerCount;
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

    // Auto-move if only 1 distinct position can move (makes gameplay snappy!)
    const uniquePositions = new Set(validMoves.map((idx) => curState.tokens[seat][idx]));
    if (validMoves.length === 1 || uniquePositions.size === 1) {
      soundFX.playStep();
      const afterMove = applyTokenMove(
        { ...curState, dice: roll, consecutiveSixes: nextSixCount },
        seat,
        validMoves[0],
        roll,
        playerNames
      );
      await commitNextState(afterMove);
      return;
    }

    await commitNextState({
      ...curState,
      dice: roll,
      phase: 'move',
      consecutiveSixes: nextSixCount,
      lastEvent: `${playerNames[seat]} लाई ${roll} आयो — कुन गोटी चाल्ने छान्नुहोस्।`,
    });
  };

  const handleSelectToken = async (seat: number, tokenIdx: number) => {
    if (!canActNow || state.phase !== 'move' || seat !== state.turnSeat || state.dice === null) return;
    const valid = getValidTokenMoves(state, seat, state.dice);
    if (!valid.includes(tokenIdx)) return;

    soundFX.playStep();
    const next = applyTokenMove(state, seat, tokenIdx, state.dice, playerNames);
    if (next.lastEvent.includes('पिट्नुभयो')) soundFX.playCapture();
    await commitNextState(next);
  };

  // AI Turn Loop
  useEffect(() => {
    if (mode !== 'ai' || state.phase === 'finished' || state.turnSeat === 0) return;

    const timer = setTimeout(() => {
      if (state.phase === 'roll') {
        soundFX.playDiceRoll();
        const roll = Math.floor(Math.random() * 6) + 1;
        processDiceResult(state, roll);
      } else if (state.phase === 'move' && state.dice !== null) {
        const valid = getValidTokenMoves(state, state.turnSeat, state.dice);
        if (valid.length > 0) {
          // Pick smartest move: capture > leave yard > enter home > advance furthest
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
          const next = applyTokenMove(state, state.turnSeat, bestIdx, state.dice, playerNames);
          setLocalState(next);
        }
      }
    }, 620);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, state.phase, state.turnSeat, state.dice]);

  const handleRestartLocal = (count = localPlayerCount) => {
    setLocalPlayerCount(count);
    setLocalState(createInitialPasaLudoState(count));
    setScoreSavedForMatch(false);
  };

  // Map every token to [row, col] on the 15x15 board
  const tokensByCell = useMemo(() => {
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
          // Home center offsets
          const offsets: [number, number][] = [
            [7, 6.35],
            [6.35, 7],
            [7, 7.65],
            [7.65, 7],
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

  const activeTheme = COLOR_THEMES[state.colorIndices[state.turnSeat] ?? 0];

  return (
    <div className="min-h-[calc(100vh-4.5rem)] w-full flex flex-col lg:flex-row items-center justify-center gap-6 px-4 py-4 max-w-6xl mx-auto">
      {/* Board Area */}
      <div className="relative w-full max-w-[560px] aspect-square bg-[#241B14] border-4 border-[#5C3D24] rounded-2xl p-2 shadow-2xl select-none">
        <div className="w-full h-full grid grid-cols-15 grid-rows-15 bg-[#F5EAD6] rounded-xl overflow-hidden border border-[#4A321F] relative">
          {Array.from({ length: 15 * 15 }, (_, idx) => {
            const r = Math.floor(idx / 15);
            const c = idx % 15;

            // Identify quadrant yards
            const isRedYard = r < 6 && c < 6;
            const isGreenYard = r < 6 && c > 8;
            const isYellowYard = r > 8 && c > 8;
            const isBlueYard = r > 8 && c < 6;
            const isCenter = r >= 6 && r <= 8 && c >= 6 && c <= 8;

            let bgClass = 'bg-[#FAF3E6]';
            let isStar = false;

            if (isRedYard) bgClass = 'bg-[#B91C1C]';
            else if (isGreenYard) bgClass = 'bg-[#15803D]';
            else if (isYellowYard) bgClass = 'bg-[#CA8A04]';
            else if (isBlueYard) bgClass = 'bg-[#1D4ED8]';
            else if (isCenter) bgClass = 'bg-[#2B1F16]';
            else {
              // Colored home stretches & start cells
              if (r === 7 && c >= 1 && c <= 5) bgClass = 'bg-[#FCA5A5]';
              if (c === 7 && r >= 1 && r <= 5) bgClass = 'bg-[#86EFAC]';
              if (r === 7 && c >= 9 && c <= 13) bgClass = 'bg-[#FDE047]';
              if (c === 7 && r >= 9 && r <= 13) bgClass = 'bg-[#93C5FD]';

              if (r === 6 && c === 1) bgClass = 'bg-[#DC2626]';
              if (r === 1 && c === 8) bgClass = 'bg-[#16A34A]';
              if (r === 8 && c === 13) bgClass = 'bg-[#EAB308]';
              if (r === 13 && c === 6) bgClass = 'bg-[#2563EB]';

              const trackIdx = MAIN_TRACK.findIndex(([tr, tc]) => tr === r && tc === c);
              if (trackIdx !== -1 && SAFE_TRACK_INDICES.has(trackIdx)) {
                isStar = true;
              }
            }

            const isYardInner =
              (r >= 1 && r <= 4 && c >= 1 && c <= 4) ||
              (r >= 1 && r <= 4 && c >= 10 && c <= 13) ||
              (r >= 10 && r <= 13 && c >= 10 && c <= 13) ||
              (r >= 10 && r <= 13 && c >= 1 && c <= 4);

            const cellTokens = tokensByCell.get(`${r},${c}`) || [];

            return (
              <div
                key={`${r}-${c}`}
                className={`relative flex items-center justify-center ${
                  isRedYard || isGreenYard || isYellowYard || isBlueYard || isCenter
                    ? bgClass
                    : `${bgClass} border-[0.5px] border-[#C9B79C]`
                }`}
              >
                {isYardInner && (
                  <div className="w-full h-full bg-[#FAF3E6]/95 flex items-center justify-center">
                    {((r === 2 || r === 3 || r === 11 || r === 12) &&
                      (c === 2 || c === 3 || c === 11 || c === 12)) && (
                      <div className="w-3/4 h-3/4 rounded-full border border-[#D4C3A8] bg-white/80" />
                    )}
                  </div>
                )}

                {isStar && (
                  <Star className="w-3.5 h-3.5 text-[#7C5A38]/70 fill-[#7C5A38]/20 pointer-events-none" />
                )}

                {r === 7 && c === 7 && (
                  <Crown className="w-5 h-5 text-amber-400 pointer-events-none" />
                )}

                {/* Render tokens stacked in this cell */}
                {cellTokens.length > 0 && (
                  <div className="absolute inset-0 flex items-center justify-center flex-wrap gap-0.5 z-10 p-0.5">
                    {cellTokens.map((tk) => {
                      const theme = COLOR_THEMES[tk.colorIdx];
                      const sizeClass = cellTokens.length > 1 ? 'w-3.5 h-3.5' : 'w-[76%] h-[76%]';
                      return (
                        <button
                          key={`${tk.seat}-${tk.tokenIdx}`}
                          type="button"
                          onClick={() => handleSelectToken(tk.seat, tk.tokenIdx)}
                          disabled={!tk.selectable}
                          aria-label={`${theme.nameEn} token ${tk.tokenIdx + 1}`}
                          className={`${sizeClass} rounded-full border-2 border-white shadow-md transition-transform duration-150 flex items-center justify-center ${
                            tk.selectable
                              ? 'scale-110 ring-2 ring-amber-300 animate-bounce cursor-pointer z-20'
                              : 'cursor-default'
                          }`}
                          style={{
                            background: `radial-gradient(circle at 35% 30%, ${theme.light}, ${theme.hex} 65%, ${theme.dark})`,
                          }}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-white/80" />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

          {/* Center finished tokens overlay */}
          {Array.from(tokensByCell.entries())
            .filter(([key]) => key.includes('.'))
            .map(([key, list]) => {
              const [rr, cc] = key.split(',').map(Number);
              return (
                <div
                  key={key}
                  style={{
                    top: `${(rr / 15) * 100}%`,
                    left: `${(cc / 15) * 100}%`,
                    width: `${(1 / 15) * 100}%`,
                    height: `${(1 / 15) * 100}%`,
                  }}
                  className="absolute flex items-center justify-center z-20 pointer-events-none"
                >
                  {list.map((tk) => (
                    <span
                      key={`${tk.seat}-${tk.tokenIdx}`}
                      className="w-3 h-3 rounded-full border border-white shadow"
                      style={{ backgroundColor: COLOR_THEMES[tk.colorIdx].hex }}
                    />
                  ))}
                </div>
              );
            })}
        </div>
      </div>

      {/* Right Control & Score HUD */}
      <div className="w-full max-w-[420px] flex flex-col gap-4">
        <div className="bg-[#1E1712] border border-amber-500/20 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-semibold text-amber-100">
                नेपाली पासा लुडो
              </h2>
              <p className="text-xs text-[#A89682]">
                {mode === 'online'
                  ? `Room: ${room?.roomCode} · अनलाइन मल्टिप्लेयर`
                  : 'चौतारी AI विरुद्ध'}
              </p>
            </div>
            <button
              onClick={onExit}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-white/15 hover:bg-white/10 text-[#E6D9C7] whitespace-nowrap shrink-0 cursor-pointer"
            >
              लबीमा फर्कनुहोस्
            </button>
          </div>

          {/* Player Roster */}
          <div className="grid grid-cols-2 gap-2.5">
            {Array.from({ length: state.playerCount }, (_, seat) => {
              const theme = COLOR_THEMES[state.colorIndices[seat]];
              const homeCount = state.tokens[seat].filter((p) => p === 56).length;
              const isTurn = state.turnSeat === seat && state.phase !== 'finished';
              return (
                <div
                  key={seat}
                  className={`p-3 rounded-xl border transition-colors ${
                    isTurn
                      ? 'bg-amber-500/15 border-amber-400/60'
                      : 'bg-black/25 border-white/10'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/70"
                        style={{ backgroundColor: theme.hex }}
                      />
                      <span className="text-sm font-medium truncate text-[#F5EFE6]">
                        {playerNames[seat]}
                      </span>
                    </div>
                    <span className="font-mono-tabular text-xs text-amber-300 shrink-0">
                      {homeCount}/4
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-[#A89682]">
                    {isTurn ? 'पालो चलिरहेको छ' : theme.nameNe}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Dice & Action Zone */}
          <div className="p-4 rounded-xl bg-black/30 border border-white/10 flex items-center justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 text-xs text-amber-300/90">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: activeTheme.hex }}
                />
                <span className="truncate font-medium">
                  {playerNames[state.turnSeat]} को पालो
                </span>
              </div>
              <p className="text-sm text-[#E6D9C7] leading-snug">{state.lastEvent}</p>
            </div>

            <button
              type="button"
              onClick={handleRollDice}
              disabled={!canActNow || state.phase !== 'roll' || isRolling}
              className={`w-20 h-20 rounded-2xl border-2 flex flex-col items-center justify-center gap-1 shrink-0 transition-all ${
                canActNow && state.phase === 'roll'
                  ? 'bg-amber-600 hover:bg-amber-500 border-amber-300 text-white shadow-lg cursor-pointer active:scale-95'
                  : 'bg-[#2A2018] border-white/15 text-[#A89682] cursor-not-allowed'
              }`}
            >
              {state.dice ? (
                <span className="font-mono-tabular text-3xl font-bold text-white">
                  {state.dice}
                </span>
              ) : (
                <Dices className={`w-7 h-7 ${isRolling ? 'animate-spin' : ''}`} />
              )}
              <span className="text-[11px] font-medium whitespace-nowrap">
                {isRolling ? 'घुम्दै...' : state.phase === 'move' ? 'गोटी छान्नुहोस्' : 'पासा'}
              </span>
            </button>
          </div>

          {/* Local Mode Player Count Switcher */}
          {mode !== 'online' && (
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10">
              <div className="flex items-center gap-1.5 text-xs text-[#A89682]">
                <Users className="w-4 h-4" />
                <span>खेलाडी संख्या:</span>
              </div>
              <div className="flex items-center gap-1.5">
                {[2, 4].map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => handleRestartLocal(cnt)}
                    className={`px-3 py-1 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                      localPlayerCount === cnt
                        ? 'bg-amber-600 text-white'
                        : 'bg-white/5 hover:bg-white/10 text-[#CBBBA6]'
                    }`}
                  >
                    {cnt}P
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => handleRestartLocal(localPlayerCount)}
                  className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-[#CBBBA6] cursor-pointer"
                  title="नयाँ खेल"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Victory Card */}
        {state.phase === 'finished' && state.winnerSeat !== null && (
          <div className="bg-gradient-to-br from-amber-900/50 to-[#1E1712] border border-amber-400/50 rounded-2xl p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-amber-500/20 flex items-center justify-center text-amber-300 shrink-0">
                <Trophy className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-display text-lg font-semibold text-amber-100">
                  {playerNames[state.winnerSeat]} विजयी!
                </h3>
                <p className="text-xs text-amber-200/80">
                  {currentUser
                    ? 'तपाईंको प्रोफाइलमा स्कोर सेभ भयो।'
                    : 'बधाई छ! फेरि अर्को खेल खेल्नुहोस्।'}
                </p>
              </div>
            </div>
            {mode !== 'online' && (
              <button
                type="button"
                onClick={() => handleRestartLocal(localPlayerCount)}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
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
