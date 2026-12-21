import React, { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { ArrowLeft, RotateCcw, Sparkles, Target, Trophy } from 'lucide-react';
import type { GameRoom, PlayMode, UserProfile } from '../../types/game';
import { createInitialDandiBiyoState, type DandiBiyoState } from '../../lib/gameInitialStates';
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

export const DandiBiyoGame: React.FC<Props> = ({
  mode,
  room,
  currentUser,
  onExit,
  onScoreSaved,
  onSendInGameChat,
}) => {
  const [localState, setLocalState] = useState<DandiBiyoState>(() => {
    const saved = loadAiGameState<DandiBiyoState>('dandi_biyo');
    return saved && Array.isArray(saved.scores) ? saved : createInitialDandiBiyoState();
  });
  const [meterPos, setMeterPos] = useState(50);
  const [stepPhase, setStepPhase] = useState<'ready' | 'aiming' | 'flying'>('ready');
  const [flipScore, setFlipScore] = useState(0);
  const [busy, setBusy] = useState(false);
  const dirRef = useRef(1);
  const scoreClaimedRef = useRef(false);

  const state: DandiBiyoState = useMemo(() => {
    if (mode === 'online' && room?.gameState && Array.isArray((room.gameState as unknown as DandiBiyoState).scores)) {
      return room.gameState as unknown as DandiBiyoState;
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
    if (mode === 'ai') saveAiGameState('dandi_biyo', localState);
  }, [mode, localState]);

  useEffect(() => {
    if (stepPhase === 'ready') return;
    let raf = 0;
    const speed = stepPhase === 'aiming' ? 2.1 : 2.9;
    const tick = () => {
      setMeterPos((prev) => {
        let next = prev + dirRef.current * speed;
        if (next >= 100) { next = 100; dirRef.current = -1; }
        if (next <= 0) { next = 0; dirRef.current = 1; }
        return next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [stepPhase]);

  useEffect(() => {
    if (state.winnerSeat === null) {
      scoreClaimedRef.current = false;
      return;
    }
    if (state.winnerSeat === mySeat) {
      soundFX.playWin();
      confetti({ particleCount: 75, spread: 70, origin: { y: 0.6 } });
    }
    if (!scoreClaimedRef.current && currentUser) {
      scoreClaimedRef.current = true;
      void recordMatchResult({
        uid: currentUser.uid,
        gameType: 'dandi_biyo',
        won: state.winnerSeat === mySeat,
        roomId: mode === 'online' ? room?.id : undefined,
      }).then(() => onScoreSaved?.()).catch(() => {});
    }
  }, [state.winnerSeat, mySeat, currentUser, mode, room?.id, onScoreSaved]);

  const commitShot = async (seat: number, flipQ: number, strikeQ: number, actorName: string) => {
    const distance = Math.max(5, Math.round((flipQ * 0.4 + strikeQ * 0.6) * 1.15));
    const scores: [number, number] = [...state.scores] as [number, number];
    scores[seat] += distance;
    const nextRound = seat === 1 ? state.round + 1 : state.round;
    const finished = nextRound > state.maxRounds;
    const winnerSeat = finished ? (scores[0] >= scores[1] ? 0 : 1) : null;
    const nextTurn = finished ? seat : seat === 0 ? 1 : 0;

    const next: DandiBiyoState = {
      ...state,
      round: finished ? state.maxRounds : nextRound,
      scores,
      turn: nextTurn,
      lastShot: { seat, flipQuality: flipQ, strikeQuality: strikeQ, distance },
      winnerSeat,
      lastEvent:
        winnerSeat !== null
          ? `🏆 ${scores[0] >= scores[1] ? p0Name : p1Name} विजयी (${Math.max(...scores)} मिटर)!`
          : `${actorName} ले बियो ${distance} मिटर टाढा हान्नुभयो!`,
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

  // AI turn
  useEffect(() => {
    if (mode !== 'ai' || state.winnerSeat !== null || state.turn !== 1) return;
    const t = setTimeout(() => {
      const f = 55 + Math.floor(Math.random() * 40);
      const s = 50 + Math.floor(Math.random() * 45);
      soundFX.playClack(1.2);
      void commitShot(1, f, s, 'G');
    }, 750);
    return () => clearTimeout(t);
  });

  const handlePrimaryTap = () => {
    if (!isMyTurn || busy) return;
    if (stepPhase === 'ready') {
      setMeterPos(10);
      dirRef.current = 1;
      setStepPhase('aiming');
      soundFX.playStep();
      return;
    }
    const accuracy = Math.max(15, Math.round(100 - Math.abs(meterPos - 50) * 1.9));
    if (stepPhase === 'aiming') {
      setFlipScore(accuracy);
      setStepPhase('flying');
      soundFX.playPlace();
      triggerHaptic('light');
      return;
    }
    // flying -> whack!
    setStepPhase('ready');
    soundFX.playClack(accuracy > 75 ? 1.4 : 0.9);
    triggerHaptic(accuracy > 75 ? 'heavy' : 'medium');
    void commitShot(mySeat, flipScore, accuracy, currentUser?.displayName || 'तपाईं');
  };

  const p0Name = mode === 'online' ? (room?.players[0]?.displayName || 'खेलाडी १') : 'तपाईं';
  const p1Name = mode === 'online' ? (room?.players[1]?.displayName || 'खेलाडी २') : 'G (AI)';

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-gradient-to-b from-[#451a03] via-[#2b1407] to-[#120904] text-amber-50">
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-amber-500/20 bg-black/35 px-3 py-2.5">
        <button type="button" onClick={onExit} className="flex h-10 items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-bold cursor-pointer">
          <ArrowLeft className="h-4 w-4" />
          <span>बाहिर</span>
        </button>
        <div className="text-center">
          <h1 className="text-sm font-black text-amber-200">डन्डी बियो · पारि {state.round}/{state.maxRounds}</h1>
          <p className="text-[11px] text-amber-300/80">{state.lastEvent}</p>
        </div>
        <div className="flex items-center gap-1.5">
          {mode === 'ai' && (
            <button
              type="button"
              onClick={() => {
                scoreClaimedRef.current = false;
                setStepPhase('ready');
                setLocalState(createInitialDandiBiyoState());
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

      <div className="grid shrink-0 grid-cols-2 gap-2.5 px-3 py-2.5">
        <div className={`rounded-2xl border p-2.5 ${state.turn === 0 && state.winnerSeat === null ? 'border-amber-400 bg-amber-500/20' : 'border-white/10 bg-white/5'}`}>
          <div className="truncate text-xs font-bold text-amber-100">{p0Name}</div>
          <div className="text-lg font-black text-amber-300">{state.scores[0]} मि.</div>
        </div>
        <div className={`rounded-2xl border p-2.5 text-right ${state.turn === 1 && state.winnerSeat === null ? 'border-emerald-400 bg-emerald-500/20' : 'border-white/10 bg-white/5'}`}>
          <div className="truncate text-xs font-bold text-emerald-100">{p1Name}</div>
          <div className="text-lg font-black text-emerald-300">{state.scores[1]} मि.</div>
        </div>
      </div>

      {/* Courtyard Field SVG */}
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-3">
        <svg viewBox="0 0 600 280" className="w-full max-w-xl rounded-3xl border border-amber-400/25 bg-gradient-to-b from-amber-900/40 via-[#5c2c0e] to-[#2e1607] shadow-2xl">
          <ellipse cx="105" cy="220" rx="45" ry="12" fill="#1c0d04" stroke="#92400e" strokeWidth="2" />
          {[180, 290, 400, 510].map((x, idx) => (
            <g key={x}>
              <line x1={x} y1="205" x2={x} y2="235" stroke="#fde68a" strokeOpacity="0.3" strokeWidth="2" />
              <text x={x} y="255" fontSize="14" textAnchor="middle" fill="#fde68a" opacity="0.7">{(idx + 1) * 30}m</text>
            </g>
          ))}
          <path d={`M105 205 L210 135`} stroke="#fef3c7" strokeWidth="14" strokeLinecap="round" opacity={stepPhase === 'flying' ? 1 : 0.75} />
          <g transform={`translate(${stepPhase === 'ready' ? 105 : stepPhase === 'aiming' ? 160 : Math.min(540, 140 + (state.lastShot?.distance || 60) * 3)}, ${stepPhase === 'aiming' ? 130 : stepPhase === 'flying' ? 85 : 212}) rotate(${stepPhase === 'flying' ? -25 : 0})`}>
            <polygon points="-28,0 -18,-8 18,-8 28,0 18,8 -18,8" fill="#fde047" stroke="#78350f" strokeWidth="3" />
          </g>
        </svg>

        {/* Precision Timing Meter */}
        <div className="w-full max-w-md space-y-2 rounded-2xl border border-amber-400/25 bg-black/40 p-4">
          <div className="flex items-center justify-between text-xs font-bold text-amber-200">
            <span className="flex items-center gap-1.5">
              <Target className="h-4 w-4 text-amber-400" />
              {stepPhase === 'ready'
                ? 'चरण १: बियो उछाल्न तयार हुनुहोस्'
                : stepPhase === 'aiming'
                  ? 'बीच (हरियो) मा पुग्दा ट्याप गरी उछाल्नुहोस्!'
                  : 'हावामै हुँदा हरियो भागमा ट्याप गरी प्रहार गर्नुहोस्!'}
            </span>
          </div>
          <div className="relative h-7 overflow-hidden rounded-full border border-white/15 bg-slate-900">
            <div className="absolute inset-y-0 left-[38%] w-[24%] bg-emerald-500/45" />
            <div className="absolute inset-y-0 left-[46%] w-[8%] bg-emerald-400/80" />
            <div className="absolute inset-y-0 w-2 -translate-x-1/2 rounded-full bg-amber-300 shadow-[0_0_12px_#fde047]" style={{ left: `${meterPos}%` }} />
          </div>
          <button
            type="button"
            disabled={!isMyTurn || busy}
            onClick={handlePrimaryTap}
            className="w-full rounded-2xl bg-gradient-to-r from-amber-500 to-orange-600 py-3.5 text-sm font-black text-white shadow-xl active:scale-[0.98] disabled:opacity-40 cursor-pointer"
          >
            {!isMyTurn
              ? `⏳ ${state.turn === 0 ? p0Name : p1Name} को पालो...`
              : stepPhase === 'ready'
                ? '🎯 बियो उछाल्न सुरु गर्नुहोस्'
                : stepPhase === 'aiming'
                  ? '⬆️ उछाल्नुहोस्!'
                  : '💥 डन्डीले हान्नुहोस्!'}
          </button>
        </div>
      </div>

      {state.winnerSeat !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xs space-y-4 rounded-3xl border border-amber-400/40 bg-[#1f1006] p-6 text-center shadow-2xl">
            <Trophy className="mx-auto h-12 w-12 text-amber-400" />
            <h2 className="text-xl font-black text-amber-100">
              {state.winnerSeat === mySeat ? 'बधाई छ! तपाईं जित्नुभयो!' : `${state.winnerSeat === 0 ? p0Name : p1Name} विजयी!`}
            </h2>
            <p className="text-xs text-amber-200/80">
              जम्मा दूरी: {p0Name} {state.scores[0]} मि. · {p1Name} {state.scores[1]} मि.
            </p>
            <div className="flex gap-2">
              {mode === 'ai' && (
                <button
                  type="button"
                  onClick={() => {
                    scoreClaimedRef.current = false;
                    setStepPhase('ready');
                    setLocalState(createInitialDandiBiyoState());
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
