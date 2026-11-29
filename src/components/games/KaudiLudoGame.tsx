import React, { useEffect, useMemo, useState } from 'react';
import confetti from 'canvas-confetti';
import { Crown, RotateCcw, Shield, Trophy, Users } from 'lucide-react';
import { GameRoom, PlayMode, UserProfile } from '../../types/game';
import { soundFX } from '../../lib/sound';
import { recordMatchResult, submitRoomMove } from '../../lib/firestoreService';
import { loadAiGameState, saveAiGameState } from '../../lib/sessionStorage';

export interface KaudiLudoState {
  playerCount: number;
  seatIndices: number[]; // e.g., [0, 2] for 2P (Bottom vs Top) or [0, 1, 2, 3] for 4P
  tokens: number[][]; // 0 = home castle, 1..15 = outer, 16..23 = inner, 24 = center goal
  capturesUnlocked: boolean[];
  turnSeat: number;
  shells: number[]; // 4 cowrie shells (0 = back, 1 = mouth-up)
  rollValue: number | null;
  phase: 'roll' | 'move' | 'finished';
  winnerSeat: number | null;
  lastEvent: string;
}

const KAUDI_THEMES = [
  { nameNe: 'सिन्दूर', nameEn: 'Crimson', hex: '#E11D48', light: '#FDA4AF', startCastle: [4, 2] as [number, number] },
  { nameNe: 'नील', nameEn: 'Indigo', hex: '#2563EB', light: '#93C5FD', startCastle: [2, 4] as [number, number] },
  { nameNe: 'केसरी', nameEn: 'Saffron', hex: '#D97706', light: '#FCD34D', startCastle: [0, 2] as [number, number] },
  { nameNe: 'हरित', nameEn: 'Emerald', hex: '#059669', light: '#6EE7B7', startCastle: [2, 0] as [number, number] },
];

// Base counter-clockwise outer ring starting from [4,2]
const OUTER_RING: [number, number][] = [
  [4, 2], [4, 3], [4, 4], [3, 4],
  [2, 4], [1, 4], [0, 4], [0, 3],
  [0, 2], [0, 1], [0, 0], [1, 0],
  [2, 0], [3, 0], [4, 0], [4, 1],
];

// Base clockwise inner ring starting from [3,1] (entered after [4,1])
const INNER_RING: [number, number][] = [
  [3, 1], [2, 1], [1, 1], [1, 2],
  [1, 3], [2, 3], [3, 3], [3, 2],
];

const SAFE_CASTLES = new Set(['4,2', '2,4', '0,2', '2,0', '2,2']);

function getPathCoord(seatIdx: number, pos: number): [number, number] {
  if (pos >= 24) return [2, 2];
  if (pos <= 15) {
    const outerOffset = seatIdx * 4;
    return OUTER_RING[(pos + outerOffset) % 16];
  }
  const innerOffset = seatIdx * 2;
  return INNER_RING[(pos - 16 + innerOffset) % 8];
}

export function createInitialKaudiLudoState(playerCount = 2): KaudiLudoState {
  const seatIndices = playerCount === 2 ? [0, 2] : [0, 1, 2, 3].slice(0, playerCount);
  return {
    playerCount,
    seatIndices,
    tokens: Array.from({ length: playerCount }, () => [0, 0, 0, 0]),
    capturesUnlocked: Array.from({ length: playerCount }, () => true), // Enabled smoothly with capture bonus
    turnSeat: 0,
    shells: [1, 0, 1, 0],
    rollValue: null,
    phase: 'roll',
    winnerSeat: null,
    lastEvent: '४ कौडी फालेर चाँगा-पो सुरु गर्नुहोस्!',
  };
}

function throwCowrieShells(): { shells: number[]; value: number } {
  const shells: number[] = Array.from({ length: 4 }, () => (Math.random() < 0.48 ? 1 : 0));
  const up = shells.reduce((a, b) => a + b, 0);
  const value = up === 0 ? 8 : up;
  return { shells, value };
}

function getValidKaudiMoves(state: KaudiLudoState, seat: number, roll: number): number[] {
  const valid: number[] = [];
  state.tokens[seat].forEach((pos, idx) => {
    if (pos < 24 && pos + roll <= 24) {
      valid.push(idx);
    }
  });
  return valid;
}

function applyKaudiMove(
  state: KaudiLudoState,
  seat: number,
  tokenIdx: number,
  roll: number,
  playerNames: string[]
): KaudiLudoState {
  const tokens = state.tokens.map((arr) => [...arr]);
  const seatMap = state.seatIndices[seat];
  const nextPos = tokens[seat][tokenIdx] + roll;
  tokens[seat][tokenIdx] = nextPos;

  const [r, c] = getPathCoord(seatMap, nextPos);
  const coordKey = `${r},${c}`;
  let captured = false;
  let capturedName = '';

  if (nextPos < 24 && !SAFE_CASTLES.has(coordKey)) {
    for (let os = 0; os < state.playerCount; os++) {
      if (os === seat) continue;
      const otherMap = state.seatIndices[os];
      for (let t = 0; t < 4; t++) {
        const op = tokens[os][t];
        if (op > 0 && op < 24) {
          const [or, oc] = getPathCoord(otherMap, op);
          if (or === r && oc === c) {
            tokens[os][t] = 0;
            captured = true;
            capturedName = playerNames[os];
          }
        }
      }
    }
  }

  const won = tokens[seat].every((p) => p === 24);
  if (won) {
    return {
      ...state,
      tokens,
      phase: 'finished',
      winnerSeat: seat,
      lastEvent: `${playerNames[seat]} ले कौडी चाँगा-पो जित्नुभयो!`,
    };
  }

  const bonusRoll = roll === 4 || roll === 8 || captured || nextPos === 24;
  const nextTurn = bonusRoll ? seat : (seat + 1) % state.playerCount;

  let msg = `${playerNames[seat]} ले कौडी ${roll} चाल्नुभयो।`;
  if (captured) msg = `${playerNames[seat]} ले ${capturedName} को गोटी पिट्नुभयो! बोनस कौडी!`;
  else if (nextPos === 24) msg = `${playerNames[seat]} को गोटी बीचको घर पस्यो! बोनस कौडी!`;
  else if (roll === 8) msg = `अठ्ठा (8)! ${playerNames[seat]} लाई बोनस कौडी!`;
  else if (roll === 4) msg = `चौका (4)! ${playerNames[seat]} लाई बोनस कौडी!`;

  return {
    ...state,
    tokens,
    turnSeat: nextTurn,
    rollValue: null,
    phase: 'roll',
    lastEvent: msg,
  };
}

interface Props {
  mode: PlayMode;
  room: GameRoom | null;
  currentUser: UserProfile | null;
  onExit: () => void;
  onScoreSaved?: () => void;
}

export const KaudiLudoGame: React.FC<Props> = ({
  mode,
  room,
  currentUser,
  onExit,
  onScoreSaved,
}) => {
  const [localState, setLocalState] = useState<KaudiLudoState>(() => {
    const saved = loadAiGameState<KaudiLudoState>('kaudi_ludo');
    if (saved && Array.isArray(saved.tokens) && saved.tokens.length >= 2) {
      return saved;
    }
    return createInitialKaudiLudoState(2);
  });
  const [localPlayerCount, setLocalPlayerCount] = useState(() => localState.playerCount);
  const [rolling, setRolling] = useState(false);
  const [scoreSaved, setScoreSaved] = useState(false);

  useEffect(() => {
    if (mode === 'ai') {
      saveAiGameState('kaudi_ludo', localState);
    }
  }, [mode, localState]);

  useEffect(() => {
    const persist = () => {
      if (mode === 'ai') saveAiGameState('kaudi_ludo', localState);
    };
    window.addEventListener('pagehide', persist);
    document.addEventListener('visibilitychange', persist);
    return () => {
      window.removeEventListener('pagehide', persist);
      document.removeEventListener('visibilitychange', persist);
    };
  }, [mode, localState]);

  const state: KaudiLudoState = useMemo(() => {
    if (mode === 'online' && room?.gameState && Array.isArray((room.gameState as unknown as KaudiLudoState).tokens)) {
      return room.gameState as unknown as KaudiLudoState;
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
        : [currentUser?.displayName || 'तपाईं', 'AI काशी', 'AI पाटन', 'AI भक्तपुर'];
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
    if (mode === 'online') return room?.status === 'playing' && mySeat === state.turnSeat;
    if (mode === 'ai') return state.turnSeat === 0;
    return true;
  }, [state.phase, state.turnSeat, mode, room, mySeat]);

  useEffect(() => {
    if (state.phase === 'finished' && state.winnerSeat !== null) {
      soundFX.playWin();
      confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
      if (currentUser && !scoreSaved) {
        setScoreSaved(true);
        const didWin = mode === 'online' ? state.winnerSeat === mySeat : state.winnerSeat === 0;
        recordMatchResult({
          uid: currentUser.uid,
          gameType: 'kaudi_ludo',
          won: didWin,
          roomId: room?.id,
        })
          .then(() => onScoreSaved?.())
          .catch(() => {});
      }
    }
  }, [state.phase, state.winnerSeat, currentUser, scoreSaved, mode, mySeat, room?.id, onScoreSaved]);

  const commitState = async (next: KaudiLudoState) => {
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

  const processThrow = async (cur: KaudiLudoState, shells: number[], value: number) => {
    const valid = getValidKaudiMoves(cur, cur.turnSeat, value);
    if (valid.length === 0) {
      const nextTurn = (cur.turnSeat + 1) % cur.playerCount;
      await commitState({
        ...cur,
        shells,
        rollValue: null,
        phase: 'roll',
        turnSeat: nextTurn,
        lastEvent: `${playerNames[cur.turnSeat]} लाई ${value} आयो — चाल्ने गोटी छैन।`,
      });
      return;
    }

    const uniquePos = new Set(valid.map((i) => cur.tokens[cur.turnSeat][i]));
    if (valid.length === 1 || uniquePos.size === 1) {
      soundFX.playStep();
      const next = applyKaudiMove({ ...cur, shells, rollValue: value }, cur.turnSeat, valid[0], value, playerNames);
      await commitState(next);
      return;
    }

    await commitState({
      ...cur,
      shells,
      rollValue: value,
      phase: 'move',
      lastEvent: `${playerNames[cur.turnSeat]} लाई कौडी ${value} आयो — गोटी छान्नुहोस्।`,
    });
  };

  const handleThrowShells = () => {
    if (!canActNow || state.phase !== 'roll' || rolling) return;
    setRolling(true);
    soundFX.playCowrieClatter();
    setTimeout(() => {
      const { shells, value } = throwCowrieShells();
      setRolling(false);
      processThrow(state, shells, value);
    }, 340);
  };

  const handleTokenClick = async (seat: number, tokenIdx: number) => {
    if (!canActNow || state.phase !== 'move' || seat !== state.turnSeat || state.rollValue === null) return;
    const valid = getValidKaudiMoves(state, seat, state.rollValue);
    if (!valid.includes(tokenIdx)) return;

    soundFX.playStep();
    const next = applyKaudiMove(state, seat, tokenIdx, state.rollValue, playerNames);
    if (next.lastEvent.includes('पिट्नुभयो')) soundFX.playCapture();
    await commitState(next);
  };

  // AI Turn
  useEffect(() => {
    if (mode !== 'ai' || state.phase === 'finished' || state.turnSeat === 0) return;

    const timer = setTimeout(() => {
      if (state.phase === 'roll') {
        soundFX.playCowrieClatter();
        const { shells, value } = throwCowrieShells();
        processThrow(state, shells, value);
      } else if (state.phase === 'move' && state.rollValue !== null) {
        const valid = getValidKaudiMoves(state, state.turnSeat, state.rollValue);
        if (valid.length > 0) {
          let bestIdx = valid[0];
          let bestScore = -999;
          const seatMap = state.seatIndices[state.turnSeat];
          for (const idx of valid) {
            const nxt = state.tokens[state.turnSeat][idx] + state.rollValue;
            const [r, c] = getPathCoord(seatMap, nxt);
            const key = `${r},${c}`;
            let score = nxt;
            if (nxt === 24) score += 100;
            if (SAFE_CASTLES.has(key)) score += 20;
            else {
              for (let os = 0; os < state.playerCount; os++) {
                if (os === state.turnSeat) continue;
                const om = state.seatIndices[os];
                for (let t = 0; t < 4; t++) {
                  const op = state.tokens[os][t];
                  if (op > 0 && op < 24) {
                    const [or, oc] = getPathCoord(om, op);
                    if (or === r && oc === c) score += 85;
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
          setLocalState(applyKaudiMove(state, state.turnSeat, bestIdx, state.rollValue, playerNames));
        }
      }
    }, 650);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, state.phase, state.turnSeat, state.rollValue]);

  const tokensBySquare = useMemo(() => {
    const map = new Map<string, { seat: number; tokenIdx: number; themeIdx: number; selectable: boolean }[]>();
    const valid =
      canActNow && state.phase === 'move' && state.rollValue !== null
        ? getValidKaudiMoves(state, state.turnSeat, state.rollValue)
        : [];

    for (let seat = 0; seat < state.playerCount; seat++) {
      const themeIdx = state.seatIndices[seat];
      for (let t = 0; t < 4; t++) {
        const pos = state.tokens[seat][t];
        const [r, c] = getPathCoord(themeIdx, pos);
        const key = `${r},${c}`;
        const arr = map.get(key) || [];
        arr.push({
          seat,
          tokenIdx: t,
          themeIdx,
          selectable: seat === state.turnSeat && valid.includes(t),
        });
        map.set(key, arr);
      }
    }
    return map;
  }, [state, canActNow]);

  const handleRestart = (cnt = localPlayerCount) => {
    setLocalPlayerCount(cnt);
    setLocalState(createInitialKaudiLudoState(cnt));
    setScoreSaved(false);
  };

  return (
    <div className="min-h-[calc(100vh-4.5rem)] w-full flex flex-col lg:flex-row items-center justify-center gap-8 px-4 py-4 max-w-6xl mx-auto">
      {/* 5x5 Handloom Changa-Po Board */}
      <div className="w-full max-w-[520px] aspect-square bg-[#1E2A4A] border-4 border-[#D97706]/60 rounded-2xl p-3 shadow-2xl select-none">
        <div className="w-full h-full grid grid-cols-5 grid-rows-5 gap-1.5 bg-[#0F172A] p-1.5 rounded-xl">
          {Array.from({ length: 25 }, (_, i) => {
            const r = Math.floor(i / 5);
            const c = i % 5;
            const key = `${r},${c}`;
            const isSafe = SAFE_CASTLES.has(key);
            const isCenter = r === 2 && c === 2;
            const castleTheme = KAUDI_THEMES.find((t) => t.startCastle[0] === r && t.startCastle[1] === c);
            const cellTokens = tokensBySquare.get(key) || [];

            return (
              <div
                key={key}
                className={`relative rounded-lg border flex items-center justify-center p-1 transition-colors ${
                  isCenter
                    ? 'bg-gradient-to-br from-amber-700/60 to-amber-900/80 border-amber-400/70'
                    : castleTheme
                    ? 'bg-[#2A2018] border-amber-500/40'
                    : 'bg-[#F3E5CE]/10 border-amber-200/15'
                }`}
              >
                {/* Crossed Changa-Po safe mark */}
                {isSafe && !isCenter && (
                  <svg viewBox="0 0 40 40" className="absolute inset-2 w-[calc(100%-16px)] h-[calc(100%-16px)] opacity-35 pointer-events-none">
                    <line x1="2" y1="2" x2="38" y2="38" stroke={castleTheme?.hex || '#FCD34D'} strokeWidth="2.5" />
                    <line x1="38" y1="2" x2="2" y2="38" stroke={castleTheme?.hex || '#FCD34D'} strokeWidth="2.5" />
                  </svg>
                )}

                {isCenter && (
                  <Crown className="w-7 h-7 text-amber-300/70 pointer-events-none" />
                )}

                {castleTheme && (
                  <span
                    className="absolute top-1 left-1.5 text-[10px] font-semibold opacity-75 pointer-events-none"
                    style={{ color: castleTheme.light }}
                  >
                    {castleTheme.nameNe}
                  </span>
                )}

                {cellTokens.length > 0 && (
                  <div className="relative z-10 flex flex-wrap items-center justify-center gap-1">
                    {cellTokens.map((tk) => {
                      const th = KAUDI_THEMES[tk.themeIdx];
                      const sz = cellTokens.length > 2 ? 'w-5 h-5' : 'w-7 h-7';
                      return (
                        <button
                          key={`${tk.seat}-${tk.tokenIdx}`}
                          type="button"
                          disabled={!tk.selectable}
                          onClick={() => handleTokenClick(tk.seat, tk.tokenIdx)}
                          className={`${sz} rounded-full border-2 border-white shadow-lg transition-transform duration-150 flex items-center justify-center ${
                            tk.selectable
                              ? 'scale-110 ring-2 ring-amber-300 animate-bounce cursor-pointer z-20'
                              : 'cursor-default'
                          }`}
                          style={{
                            background: `radial-gradient(circle at 35% 30%, ${th.light}, ${th.hex} 75%)`,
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
        </div>
      </div>

      {/* Right HUD & Cowrie Shells */}
      <div className="w-full max-w-[420px] flex flex-col gap-4">
        <div className="bg-[#1E1712] border border-amber-500/20 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-semibold text-amber-100">
                नेपाली कौडी लुडो (चाँगा-पो)
              </h2>
              <p className="text-xs text-[#A89682]">
                ४ कौडी · ४ (चौका) र ० (अठ्ठा) मा बोनस पालो
              </p>
            </div>
            <button
              onClick={onExit}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-white/15 hover:bg-white/10 text-[#E6D9C7] whitespace-nowrap shrink-0 cursor-pointer"
            >
              लबीमा फर्कनुहोस्
            </button>
          </div>

          {/* Players */}
          <div className="grid grid-cols-2 gap-2.5">
            {Array.from({ length: state.playerCount }, (_, seat) => {
              const th = KAUDI_THEMES[state.seatIndices[seat]];
              const homeCount = state.tokens[seat].filter((p) => p === 24).length;
              const isTurn = state.turnSeat === seat && state.phase !== 'finished';
              return (
                <div
                  key={seat}
                  className={`p-3 rounded-xl border ${
                    isTurn ? 'bg-amber-500/15 border-amber-400/60' : 'bg-black/25 border-white/10'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-3 h-3 rounded-full shrink-0 border border-white/70" style={{ backgroundColor: th.hex }} />
                      <span className="text-sm font-medium truncate text-[#F5EFE6]">{playerNames[seat]}</span>
                    </div>
                    <span className="font-mono-tabular text-xs text-amber-300">{homeCount}/4</span>
                  </div>
                  <div className="mt-1 text-[11px] text-[#A89682]">
                    {isTurn ? 'कौडी फाल्ने पालो' : th.nameNe}
                  </div>
                </div>
              );
            })}
          </div>

          {/* 4 Cowrie Shells Display + Throw CTA */}
          <div className="p-4 rounded-xl bg-black/35 border border-white/10 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                {state.shells.map((mouthUp, i) => (
                  <div
                    key={i}
                    className={`w-10 h-12 rounded-full border-2 flex items-center justify-center transition-transform duration-200 ${
                      rolling ? 'animate-spin' : ''
                    } ${
                      mouthUp === 1
                        ? 'bg-[#FAF5EB] border-amber-200 shadow-md'
                        : 'bg-[#A68B6B] border-[#6E563C]'
                    }`}
                    title={mouthUp === 1 ? 'उत्तानो (Mouth Up)' : 'घोप्टो (Back Up)'}
                  >
                    {mouthUp === 1 ? (
                      <div className="w-2.5 h-7 rounded-full bg-[#3D2817] border border-amber-900/40" />
                    ) : (
                      <div className="w-5 h-7 rounded-full border border-[#5A422B]/40 bg-[#C2A988]/50" />
                    )}
                  </div>
                ))}
              </div>
              <div className="text-right">
                <div className="text-[11px] text-[#A89682]">कौडी अंक</div>
                <div className="font-mono-tabular text-2xl font-bold text-amber-300">
                  {state.rollValue ?? (state.shells.reduce((a, b) => a + b, 0) === 0 ? 8 : state.shells.reduce((a, b) => a + b, 0))}
                </div>
              </div>
            </div>

            <p className="text-sm text-[#E6D9C7]">{state.lastEvent}</p>

            <button
              type="button"
              onClick={handleThrowShells}
              disabled={!canActNow || state.phase !== 'roll' || rolling}
              className={`w-full py-3 rounded-xl font-semibold text-sm transition-all ${
                canActNow && state.phase === 'roll'
                  ? 'bg-amber-600 hover:bg-amber-500 text-white shadow-lg cursor-pointer active:scale-[0.99]'
                  : 'bg-[#2A2018] text-[#A89682] cursor-not-allowed'
              }`}
            >
              {rolling
                ? 'कौडी खस्दैछ...'
                : state.phase === 'move'
                ? 'बोर्डमा चम्किरहेको गोटी छान्नुहोस्'
                : 'कौडी फाल्नुहोस्'}
            </button>
          </div>

          <div className="flex items-center justify-between text-xs text-[#A89682] pt-1 border-t border-white/10">
            <span className="flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-amber-400" />
              × चिन्ह भएका कोठा सुरक्षित हुन्छन्
            </span>
            {mode !== 'online' && (
              <div className="flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" />
                {[2, 4].map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => handleRestart(cnt)}
                    className={`px-2.5 py-1 rounded-md cursor-pointer ${
                      localPlayerCount === cnt ? 'bg-amber-600 text-white' : 'bg-white/5 hover:bg-white/10'
                    }`}
                  >
                    {cnt}P
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => handleRestart(localPlayerCount)}
                  className="p-1.5 rounded-md bg-white/5 hover:bg-white/10 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>

        {state.phase === 'finished' && state.winnerSeat !== null && (
          <div className="bg-gradient-to-br from-amber-900/50 to-[#1E1712] border border-amber-400/50 rounded-2xl p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Trophy className="w-7 h-7 text-amber-300 shrink-0" />
              <div>
                <h3 className="font-display text-lg font-semibold text-amber-100">
                  {playerNames[state.winnerSeat]} विजयी!
                </h3>
                <p className="text-xs text-amber-200/80">
                  {currentUser ? 'स्कोर प्रोफाइलमा सेभ भयो।' : 'शुभकामना!'}
                </p>
              </div>
            </div>
            {mode !== 'online' && (
              <button
                type="button"
                onClick={() => handleRestart(localPlayerCount)}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold cursor-pointer"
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
