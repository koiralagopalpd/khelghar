import React, { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { ArrowLeft, Hand, RotateCcw, Sparkles, Trophy } from 'lucide-react';
import type { GameRoom, PlayMode, UserProfile } from '../../types/game';
import { createInitialGattiState, type GattiState } from '../../lib/gameInitialStates';
import { recordMatchResult, submitRoomMove } from '../../lib/cloudflareService';
import { loadAiGameState, saveAiGameState } from '../../lib/sessionStorage';
import { soundFX } from '../../lib/sound';
import { triggerHaptic } from '../../lib/haptics';
import { InGameChatTrigger } from '../InGameChatCorner';

interface Props {
  mode: PlayMode;
  room: GameRoom | null;
  currentUser: UserProfile | null;
  onExit: () => void;
  onScoreSaved?: () => void;
  onSendInGameChat?: (text: string) => void;
}

const STONE_COLORS = ['bg-sky-400', 'bg-emerald-400', 'bg-purple-400', 'bg-orange-400'];

export const GattiGame: React.FC<Props> = ({
  mode,
  room,
  currentUser,
  onExit,
  onScoreSaved,
  onSendInGameChat,
}) => {
  const [localState, setLocalState] = useState<GattiState>(() => {
    const saved = loadAiGameState<GattiState>('gatti');
    return saved && Array.isArray(saved.levels) ? saved : createInitialGattiState();
  });
  const [tossing, setTossing] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [airProgress, setAirProgress] = useState(0); // 0->100->0
  const [busy, setBusy] = useState(false);
  const scoreClaimedRef = useRef(false);

  const state: GattiState = useMemo(() => {
    if (mode === 'online' && room?.gameState && Array.isArray((room.gameState as unknown as GattiState).levels)) {
      return room.gameState as unknown as GattiState;
    }
    return localState;
  }, [mode, room, localState]);

  const forfeitedUids = Array.isArray((room?.gameState as { _forfeitedUids?: string[] } | undefined)?._forfeitedUids)
    ? ((room?.gameState as { _forfeitedUids?: string[] })._forfeitedUids as string[])
    : [];
  const isSpectator = Boolean(
    mode === 'online' && room && currentUser && (!room.playerUids.includes(currentUser.uid) || forfeitedUids.includes(currentUser.uid))
  );
  const mySeat = mode === 'online' ? (room?.players.find((p) => p.uid === currentUser?.uid)?.seatIndex ?? -1) : 0;
  const isWaiting = mode === 'online' && room?.status === 'waiting';
  const isMyTurn = !isSpectator && !isWaiting && state.winnerSeat === null && state.turn === mySeat;

  useEffect(() => {
    if (mode === 'ai') saveAiGameState('gatti', localState);
  }, [mode, localState]);

  useEffect(() => {
    if (state.winnerSeat === null) {
      scoreClaimedRef.current = false;
      return;
    }
    if (state.winnerSeat === mySeat) {
      soundFX.playWin();
      confetti({ particleCount: 70, spread: 70, origin: { y: 0.6 } });
    }
    if (!scoreClaimedRef.current && currentUser) {
      scoreClaimedRef.current = true;
      void recordMatchResult({
        uid: currentUser.uid,
        gameType: 'gatti',
        won: state.winnerSeat === mySeat,
        roomId: mode === 'online' ? room?.id : undefined,
      }).then(() => onScoreSaved?.()).catch(() => {});
    }
  }, [state.winnerSeat, mySeat, currentUser, mode, room?.id, onScoreSaved]);

  const commitTurnResult = async (seat: number, cleared: boolean, actorName: string) => {
    const curLevel = state.levels[seat];
    const nextLevels: [number, number] = [...state.levels] as [number, number];
    const nextScores: [number, number] = [...state.scores] as [number, number];
    const gain = cleared ? curLevel * 10 : 0;
    nextScores[seat] += gain;
    if (cleared) nextLevels[seat] = Math.min(6, curLevel + 1);
    const won = cleared && curLevel >= 5;
    const nextRound = seat === 1 ? state.round + 1 : state.round;
    const nextTurn = won ? seat : seat === 0 ? 1 : 0;
    const winnerSeat = won ? seat : null;

    const next: GattiState = {
      levels: nextLevels,
      scores: nextScores,
      round: nextRound,
      turn: nextTurn,
      lastAttempt: { seat, level: curLevel, cleared, scoreGain: gain },
      winnerSeat,
      lastEvent: won
        ? `🏆 ${actorName} ले पञ्जा ५ सम्म सबै गट्टी समेटेर जित्नुभयो!`
        : cleared
          ? `अहा! ${actorName} ले चरण ${curLevel} पूरा गर्नुभयो (+${gain})!`
          : `${actorName} को माउ ढुङ्गा खस्यो — अर्कोको पालो!`,
    };

    if (mode === 'ai') {
      setLocalState(next);
      return;
    }
    if (!room) return;
    setBusy(true);
    try {
      const winner = winnerSeat !== null ? room.players.find((p) => p.seatIndex === winnerSeat) : undefined;
      await submitRoomMove({
        roomId: room.id,
        moveCount: room.moveCount + 1,
        currentTurnSeat: nextTurn,
        gameState: next as unknown as Record<string, unknown>,
        winnerUid: winner?.uid,
        winnerName: winner?.displayName,
      });
    } catch {
      // ignore conflict
    } finally {
      setBusy(false);
    }
  };

  // Toss animation timer
  useEffect(() => {
    if (!tossing) return;
    const curLevel = state.levels[mySeat];
    const needed = curLevel >= 5 ? 4 : Math.min(4, curLevel);
    const durationMs = 2400;
    const start = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const elapsed = now - start;
      const ratio = Math.min(1, elapsed / durationMs);
      setAirProgress(Math.sin(ratio * Math.PI) * 100);
      if (ratio >= 1) {
        setTossing(false);
        setAirProgress(0);
        const cleared = picked.length >= needed;
        if (cleared) {
          soundFX.playPocket();
          triggerHaptic('success');
        } else {
          soundFX.playFoul();
          triggerHaptic('medium');
        }
        setPicked([]);
        void commitTurnResult(mySeat, cleared, currentUser?.displayName || 'तपाईं');
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  });

  // AI turn
  useEffect(() => {
    if (mode !== 'ai' || state.winnerSeat !== null || state.turn !== 1) return;
    const t = setTimeout(() => {
      const cleared = Math.random() > 0.25;
      if (cleared) soundFX.playPocket();
      else soundFX.playFoul();
      void commitTurnResult(1, cleared, 'G');
    }, 850);
    return () => clearTimeout(t);
  });

  const curTarget = state.levels[mySeat];
  const neededPebbles = curTarget >= 5 ? 4 : Math.min(4, curTarget);
  const p0Name = mode === 'online' ? (room?.players[0]?.displayName || 'खेलाडी १') : 'तपाईं';
  const p1Name = mode === 'online' ? (room?.players[1]?.displayName || 'खेलाडी २') : 'G (AI)';

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-gradient-to-b from-[#78350f] via-[#451a03] to-[#1c0d04] text-amber-50">
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-amber-400/20 bg-black/35 px-3 py-2.5">
        <button type="button" onClick={onExit} className="flex h-10 items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-bold cursor-pointer">
          <ArrowLeft className="h-4 w-4" />
          <span>बाहिर</span>
        </button>
        <div className="text-center">
          <h1 className="text-sm font-black text-amber-200">गट्टी (५ ढुङ्गा)</h1>
          <p className="text-[11px] text-amber-300/80">{state.lastEvent}</p>
        </div>
        <div className="flex items-center gap-1.5">
          {mode === 'ai' && (
            <button
              type="button"
              onClick={() => {
                scoreClaimedRef.current = false;
                setTossing(false);
                setPicked([]);
                setLocalState(createInitialGattiState());
              }}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/5 cursor-pointer"
              aria-label="पुनः सुरु"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          )}
          {onSendInGameChat && <InGameChatTrigger onSend={onSendInGameChat} />}
        </div>
      </header>

      <div className="grid shrink-0 grid-cols-2 gap-2.5 px-3 py-2">
        <div className={`rounded-2xl border p-2.5 ${state.turn === 0 && state.winnerSeat === null ? 'border-amber-400 bg-amber-500/20' : 'border-white/10 bg-white/5'}`}>
          <div className="truncate text-xs font-bold">{p0Name}</div>
          <div className="text-[11px] text-amber-200">चरण {Math.min(5, state.levels[0])}/5 · {state.scores[0]} अङ्क</div>
        </div>
        <div className={`rounded-2xl border p-2.5 text-right ${state.turn === 1 && state.winnerSeat === null ? 'border-emerald-400 bg-emerald-500/20' : 'border-white/10 bg-white/5'}`}>
          <div className="truncate text-xs font-bold">{p1Name}</div>
          <div className="text-[11px] text-emerald-200">चरण {Math.min(5, state.levels[1])}/5 · {state.scores[1]} अङ्क</div>
        </div>
      </div>

      {/* Play Mat */}
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-3">
        <div className="relative flex h-64 w-full max-w-md flex-col items-center justify-between overflow-hidden rounded-3xl border-4 border-amber-500/35 bg-gradient-to-b from-amber-100/15 to-amber-900/50 p-5 shadow-2xl">
          {/* Airborne Mother Stone */}
          <div className="flex h-24 w-full items-end justify-center">
            <div
              className="h-11 w-11 rounded-full border-2 border-rose-200 bg-gradient-to-br from-rose-400 to-rose-700 shadow-lg transition-transform"
              style={{ transform: `translateY(${-airProgress * 0.72}px) scale(${1 + airProgress * 0.0025})` }}
            />
          </div>

          {/* 4 Ground Pebbles */}
          <div className="grid grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((idx) => {
              const isPicked = picked.includes(idx);
              return (
                <button
                  key={idx}
                  type="button"
                  disabled={!tossing || isPicked}
                  onClick={() => {
                    if (!tossing || isPicked) return;
                    soundFX.playStep();
                    triggerHaptic('light');
                    setPicked((p) => [...p, idx]);
                  }}
                  className={`flex h-14 w-14 items-center justify-center rounded-2xl border-2 border-white/40 ${STONE_COLORS[idx]} shadow-lg transition-all cursor-pointer ${
                    isPicked ? 'scale-0 opacity-0' : tossing ? 'animate-bounce hover:scale-110' : 'opacity-85'
                  }`}
                >
                  <span className="h-3 w-3 rounded-full bg-white/60" />
                </button>
              );
            })}
          </div>
        </div>

        <div className="w-full max-w-md space-y-2 text-center">
          <p className="text-xs font-bold text-amber-200">
            {tossing
              ? `चाँडै ${neededPebbles} वटा गट्टी ट्याप गरी समेट्नुहोस्! (${picked.length}/${neededPebbles})`
              : `तपाईंको लक्ष्य: माउ ढुङ्गा उछालेर ${neededPebbles} गट्टी समेट्ने`}
          </p>
          <button
            type="button"
            disabled={!isMyTurn || tossing || busy}
            onClick={() => {
              setPicked([]);
              setTossing(true);
              soundFX.playDiceRoll();
            }}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-orange-500 to-amber-600 py-3.5 text-sm font-black text-white shadow-xl active:scale-[0.98] disabled:opacity-40 cursor-pointer"
          >
            <Hand className="h-4 w-4" />
            <span>{!isMyTurn ? `⏳ ${state.turn === 0 ? p0Name : p1Name} को पालो` : tossing ? 'समेट्दै...' : 'माउ गट्टी उछाल्नुहोस्!'}</span>
          </button>
        </div>
      </div>

      {state.winnerSeat !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xs space-y-4 rounded-3xl border border-amber-400/40 bg-[#1f1006] p-6 text-center shadow-2xl">
            <Trophy className="mx-auto h-12 w-12 text-amber-400" />
            <h2 className="text-xl font-black text-amber-100">
              {state.winnerSeat === mySeat ? 'गज्जब! गट्टी च्याम्पियन!' : `${state.winnerSeat === 0 ? p0Name : p1Name} विजयी!`}
            </h2>
            <div className="flex gap-2">
              {mode === 'ai' && (
                <button
                  type="button"
                  onClick={() => {
                    scoreClaimedRef.current = false;
                    setLocalState(createInitialGattiState());
                  }}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-600 py-3 text-xs font-bold text-white cursor-pointer"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>फेरि खेल्नुहोस्</span>
                </button>
              )}
              <button type="button" onClick={onExit} className="flex-1 rounded-xl border border-white/15 bg-white/10 py-3 text-xs font-bold text-white cursor-pointer">
                बाहिर निस्कनुहोस्
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
