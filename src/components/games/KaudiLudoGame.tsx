import React, { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { Crown, RotateCcw, Trophy, Users } from 'lucide-react';
import { GameRoom, PlayMode, UserProfile } from '../../types/game';
import { soundFX } from '../../lib/sound';
import { recordMatchResult, submitRoomMove } from '../../lib/cloudflareService';
import { loadAiGameState, saveAiGameState } from '../../lib/sessionStorage';
import { InGameChatTrigger, InGameSpeechBubble } from '../InGameChatCorner';

export interface KaudiLudoState {
  playerCount: number;
  seatIndices: number[]; // e.g., [0, 2] for 2P (Bottom vs Top) or [0, 1, 2, 3] for 4P
  tokens: number[][]; // 0 = home castle, 1..15 = outer, 16..23 = inner, 24 = center goal
  capturesUnlocked: boolean[];
  turnSeat: number;
  shells: number[];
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

const OUTER_RING: [number, number][] = [
  [4, 2], [4, 3], [4, 4], [3, 4],
  [2, 4], [1, 4], [0, 4], [0, 3],
  [0, 2], [0, 1], [0, 0], [1, 0],
  [2, 0], [3, 0], [4, 0], [4, 1],
];

const INNER_RING: [number, number][] = [
  [3, 1], [2, 1], [1, 1], [1, 2],
  [1, 3], [2, 3], [3, 3], [3, 2],
];

const SAFE_CASTLES = new Set(['4,2', '2,4', '0,2', '2,0', '2,2']);

function rotateCoord5(r: number, c: number, turns: number): [number, number] {
  const t = ((turns % 4) + 4) % 4;
  if (t === 0) return [r, c];
  if (t === 1) return [c, 4 - r];
  if (t === 2) return [4 - r, 4 - c];
  return [4 - c, r];
}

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
    capturesUnlocked: Array.from({ length: playerCount }, () => true),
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

function nextActiveSeat(currentSeat: number, playerCount: number, forfeitedSeats: number[]): number {
  for (let i = 1; i <= playerCount; i++) {
    const candidate = (currentSeat + i) % playerCount;
    if (!forfeitedSeats.includes(candidate)) return candidate;
  }
  return (currentSeat + 1) % playerCount;
}

function applyKaudiMove(
  state: KaudiLudoState,
  seat: number,
  tokenIdx: number,
  roll: number,
  playerNames: string[],
  forfeitedSeats: number[] = []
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
  const nextTurn = bonusRoll ? seat : nextActiveSeat(seat, state.playerCount, forfeitedSeats);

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
  chatBubbles?: Record<string, string>;
  onSendInGameChat?: (text: string) => void;
}

export const KaudiLudoGame: React.FC<Props> = ({
  mode,
  room,
  currentUser,
  onExit,
  onScoreSaved,
  chatBubbles,
  onSendInGameChat,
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
  const [scoreSaved, setScoreSaved] = useState(
    () => mode === 'ai' && localState.phase === 'finished' && localState.winnerSeat !== null
  );
  const localStateRef = useRef(localState);
  localStateRef.current = localState;

  useEffect(() => {
    if (mode === 'ai') {
      saveAiGameState('kaudi_ludo', localState);
    }
  }, [mode, localState]);

  useEffect(() => {
    const persist = () => {
      if (mode === 'ai') saveAiGameState('kaudi_ludo', localStateRef.current);
    };
    window.addEventListener('pagehide', persist);
    document.addEventListener('visibilitychange', persist);
    return () => {
      window.removeEventListener('pagehide', persist);
      document.removeEventListener('visibilitychange', persist);
    };
  }, [mode]);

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
    return state.playerCount === 2
      ? [currentUser?.displayName || 'तपाईं', 'चौतारी AI']
      : [currentUser?.displayName || 'तपाईं', 'AI काशी', 'AI पाटन', 'AI भक्तपुर'];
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

  // Rotate so my home castle is ALWAYS at Bottom [4, 2]
  const mySeatMap = mySeat >= 0 ? (state.seatIndices[mySeat] ?? 0) : (state.seatIndices[0] ?? 0);
  const viewTurns = mySeatMap;

  const roomControlPhase = (
    room?.gameState as { _roomControl?: { phase?: string } } | undefined
  )?._roomControl?.phase;

  const canActNow = useMemo(() => {
    if (isSpectator || state.phase === 'finished') return false;
    if (mode === 'online') {
      if (roomControlPhase && roomControlPhase !== 'active') return false;
      return mySeat >= 0 && room?.status === 'playing' && mySeat === state.turnSeat;
    }
    return state.turnSeat === 0;
  }, [isSpectator, state.phase, state.turnSeat, mode, room, mySeat, roomControlPhase]);

  useEffect(() => {
    if (state.phase === 'finished' && state.winnerSeat !== null) {
      soundFX.playWin();
      confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
      if (currentUser && !scoreSaved && !isSpectator) {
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
  }, [state.phase, state.winnerSeat, currentUser, scoreSaved, isSpectator, mode, mySeat, room?.id, onScoreSaved]);

  const commitState = async (next: KaudiLudoState) => {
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
      } catch {
        // Room snapshot reconciles state
      }
    } else {
      setLocalState(next);
    }
  };

  const processThrow = async (cur: KaudiLudoState, shells: number[], value: number) => {
    const valid = getValidKaudiMoves(cur, cur.turnSeat, value);
    if (valid.length === 0) {
      const nextTurn = nextActiveSeat(cur.turnSeat, cur.playerCount, forfeitedSeats);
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
      const next = applyKaudiMove({ ...cur, shells, rollValue: value }, cur.turnSeat, valid[0], value, playerNames, forfeitedSeats);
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
    const next = applyKaudiMove(state, seat, tokenIdx, state.rollValue, playerNames, forfeitedSeats);
    if (next.lastEvent.includes('पिट्नुभयो')) soundFX.playCapture();
    await commitState(next);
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
          const next = applyKaudiMove(state, state.turnSeat, bestIdx, state.rollValue, playerNames, forfeitedSeats);
          if (mode === 'online') void commitState(next);
          else setLocalState(next);
        }
      }
    }, 650);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, state, room?.status, room?.moveCount, room?.hostUid, currentUser?.uid]);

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

  // Visual side -> seat index (0=Bottom, 1=Right, 2=Top, 3=Left)
  const seatAtVisualSide = (visualSide: number): number | null => {
    for (let seat = 0; seat < state.playerCount; seat++) {
      const canonical = state.seatIndices[seat];
      const visual = (canonical - viewTurns + 4) % 4;
      if (visual === visualSide) return seat;
    }
    return null;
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

  const renderHorizontalSeat = (seat: number, side: 'top' | 'bottom') => {
    const th = KAUDI_THEMES[state.seatIndices[seat]];
    const homeCount = state.tokens[seat].filter((p) => p === 24).length;
    const isTurn = state.turnSeat === seat && state.phase !== 'finished';
    const isMe = seat === mySeat;
    const isForfeited = forfeitedSeats.includes(seat);
    return (
      <div
        className={`relative w-full px-3 py-1.5 rounded-lg border flex items-center justify-between gap-2 transition-colors ${
          isForfeited
            ? 'bg-[#161210] border-white/10 opacity-55'
            : isTurn
              ? 'bg-emerald-950/75 border-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.28)]'
              : 'bg-[#1E1712] border-amber-500/20'
        }`}
      >
        <InGameSpeechBubble text={getBubbleForSeat(seat)} side={side} />
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              isTurn ? 'bg-emerald-400 shadow-[0_0_8px_#34D399]' : 'bg-white/20'
            }`}
          />
          <span className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/80" style={{ backgroundColor: th.hex }} />
          <span className="text-xs sm:text-sm font-semibold text-[#F5EFE6] truncate">{playerNames[seat]}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono-tabular text-xs font-bold text-amber-300">{isForfeited ? 'छोड्नुभयो' : `${homeCount}/4`}</span>
          {isMe && onSendInGameChat && <InGameChatTrigger onSend={onSendInGameChat} allowTyping={mode === 'online' && room?.status === 'waiting'} />}
        </div>
      </div>
    );
  };

  const renderVerticalSeat = (seat: number, side: 'left' | 'right') => {
    const th = KAUDI_THEMES[state.seatIndices[seat]];
    const homeCount = state.tokens[seat].filter((p) => p === 24).length;
    const isTurn = state.turnSeat === seat && state.phase !== 'finished';
    const isForfeited = forfeitedSeats.includes(seat);
    return (
      <div
        className={`relative w-7 sm:w-8 h-full rounded-lg border flex flex-col items-center justify-between py-2 px-0.5 transition-colors ${
          isForfeited
            ? 'bg-[#161210] border-white/10 opacity-55'
            : isTurn
              ? 'bg-emerald-950/75 border-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.28)]'
              : 'bg-[#1E1712] border-amber-500/20'
        }`}
      >
        <InGameSpeechBubble text={getBubbleForSeat(seat)} side={side} />
        <span
          className={`w-2 h-2 rounded-full shrink-0 ${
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
          <span className="w-2 h-2 rounded-full shrink-0 border border-white/80" style={{ backgroundColor: th.hex }} />
          <span className="text-[11px] font-semibold text-[#F5EFE6] truncate max-h-24">{playerNames[seat]}</span>
        </div>
        <span className="font-mono-tabular text-[11px] font-bold text-amber-300 shrink-0">{isForfeited ? '×' : `${homeCount}/4`}</span>
      </div>
    );
  };

  const topSeat = seatAtVisualSide(2);
  const bottomSeat = seatAtVisualSide(0);
  const leftSeat = seatAtVisualSide(3);
  const rightSeat = seatAtVisualSide(1);
  const currentScoreValue =
    state.rollValue ??
    (state.shells.reduce((a, b) => a + b, 0) === 0 ? 8 : state.shells.reduce((a, b) => a + b, 0));

  return (
    <div className="h-full w-full flex flex-col items-center justify-between px-2 py-2 max-w-2xl mx-auto select-none overflow-hidden">
      {/* Slim Top Bar */}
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

        <span className="text-xs font-display font-semibold text-amber-200 truncate">
          कौडी लुडो (चाँगा-पो)
        </span>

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
              title="नयाँ खेल"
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

      {/* Board + 4-Side Bezel Indicators */}
      <div className="flex-1 min-h-0 w-full flex flex-col items-center justify-center gap-1.5">
        {(() => {
          const hasSides = leftSeat !== null || rightSeat !== null;
          const boardSideExpr = hasSides
            ? 'min(calc(96vw - 4.75rem), calc(100dvh - 15rem))'
            : 'min(94vw, calc(100dvh - 15rem))';
          return (
            <>
              {topSeat !== null && (
                <div className="w-full" style={{ maxWidth: boardSideExpr }}>
                  {renderHorizontalSeat(topSeat, 'top')}
                </div>
              )}

              <div className="flex items-stretch justify-center gap-1.5 w-full relative">
                {leftSeat !== null && renderVerticalSeat(leftSeat, 'left')}

                <div
                  className="aspect-square shrink-0 bg-[#1E2A4A] border-2 border-[#D97706]/60 rounded-2xl p-2 shadow-2xl relative"
                  style={{ width: boardSideExpr }}
                >
                  <div className="w-full h-full grid grid-cols-5 grid-rows-5 gap-1 bg-[#0F172A] p-1 rounded-xl">
                    {Array.from({ length: 25 }, (_, i) => {
                      const vr = Math.floor(i / 5);
                      const vc = i % 5;
                      const [r, c] = rotateCoord5(vr, vc, (4 - viewTurns) % 4);
                      const key = `${r},${c}`;
                      const isSafe = SAFE_CASTLES.has(key);
                      const isCenter = r === 2 && c === 2;
                      const castleTheme = KAUDI_THEMES.find((t) => t.startCastle[0] === r && t.startCastle[1] === c);
                      const cellTokens = tokensBySquare.get(key) || [];

                      return (
                        <div
                          key={`${vr}-${vc}`}
                          className={`relative rounded-lg border flex items-center justify-center p-0.5 transition-colors ${
                            isCenter
                              ? 'bg-gradient-to-br from-amber-700/60 to-amber-900/80 border-amber-400/70'
                              : castleTheme
                              ? 'bg-[#2A2018] border-amber-500/40'
                              : 'bg-[#F3E5CE]/10 border-amber-200/15'
                          }`}
                        >
                          {isSafe && !isCenter && (
                            <svg
                              viewBox="0 0 40 40"
                              className="absolute inset-1.5 w-[calc(100%-12px)] h-[calc(100%-12px)] opacity-35 pointer-events-none"
                            >
                              <line x1="2" y1="2" x2="38" y2="38" stroke={castleTheme?.hex || '#FCD34D'} strokeWidth="2.5" />
                              <line x1="38" y1="2" x2="2" y2="38" stroke={castleTheme?.hex || '#FCD34D'} strokeWidth="2.5" />
                            </svg>
                          )}

                          {isCenter && <Crown className="w-6 h-6 text-amber-300/75 pointer-events-none" />}

                          {castleTheme && (
                            <span
                              className="absolute top-0.5 left-1 text-[9px] font-semibold opacity-75 pointer-events-none"
                              style={{ color: castleTheme.light }}
                            >
                              {castleTheme.nameNe}
                            </span>
                          )}

                          {cellTokens.length > 0 && (
                            <div className="relative z-10 flex flex-wrap items-center justify-center gap-0.5">
                              {cellTokens.map((tk) => {
                                const th = KAUDI_THEMES[tk.themeIdx];
                                const sz = cellTokens.length > 2 ? 'w-4 h-4' : 'w-6 h-6';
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
                                    <span className="w-1 h-1 rounded-full bg-white/80" />
                                  </button>
                                );
                              })}
                            </div>
                          )}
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
                          {currentUser ? 'स्कोर प्रोफाइलमा सेभ भयो।' : 'शुभकामना!'}
                        </p>
                        <div className="flex items-center justify-center gap-2 pt-1">
                          {mode !== 'online' && (
                            <button
                              type="button"
                              onClick={() => handleRestart(localPlayerCount)}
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

                {rightSeat !== null && renderVerticalSeat(rightSeat, 'right')}
              </div>

              {bottomSeat !== null && (
                <div className="w-full" style={{ maxWidth: boardSideExpr }}>
                  {renderHorizontalSeat(bottomSeat, 'bottom')}
                </div>
              )}
            </>
          );
        })()}
      </div>

      {/* Compact Bottom 4 Cowrie Shells + Throw Action Bar */}
      <div
        className="w-full bg-[#1E1712] border border-amber-500/25 rounded-xl px-3 py-1.5 flex items-center justify-between gap-2 shrink-0"
        style={{
          maxWidth:
            leftSeat !== null || rightSeat !== null
              ? 'min(calc(96vw - 4.75rem), calc(100dvh - 15rem))'
              : 'min(94vw, calc(100dvh - 15rem))',
        }}
      >
        <div className="flex items-center gap-1.5 shrink-0">
          {state.shells.map((mouthUp, i) => (
            <div
              key={i}
              className={`w-6 h-8 rounded-full border flex items-center justify-center transition-transform duration-200 ${
                rolling ? 'animate-spin' : ''
              } ${
                mouthUp === 1 ? 'bg-[#FAF5EB] border-amber-200' : 'bg-[#A68B6B] border-[#6E563C]'
              }`}
            >
              {mouthUp === 1 ? (
                <div className="w-1.5 h-5 rounded-full bg-[#3D2817]" />
              ) : (
                <div className="w-3 h-5 rounded-full bg-[#C2A988]/50" />
              )}
            </div>
          ))}
          <span className="font-mono-tabular text-lg font-bold text-amber-300 ml-1">
            {currentScoreValue}
          </span>
        </div>

        <p className="text-[11px] text-[#CBBBA6] truncate hidden sm:block flex-1 text-center">
          {state.lastEvent}
        </p>

        <button
          type="button"
          onClick={handleThrowShells}
          disabled={!canActNow || state.phase !== 'roll' || rolling}
          className={`px-3.5 py-2 rounded-xl font-semibold text-xs whitespace-nowrap shrink-0 transition-all ${
            canActNow && state.phase === 'roll'
              ? 'bg-amber-600 hover:bg-amber-500 text-white shadow cursor-pointer active:scale-95'
              : 'bg-[#2A2018] text-[#A89682] cursor-not-allowed'
          }`}
        >
          {rolling ? 'खस्दै...' : state.phase === 'move' ? 'गोटी छान्नुहोस्' : 'कौडी फाल्नुहोस्'}
        </button>
      </div>
    </div>
  );
};
