import React, { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { ArrowLeft, RotateCcw, Sparkles, Trophy, Wind } from 'lucide-react';
import type { GameRoom, PlayMode, UserProfile } from '../../types/game';
import { createInitialChangaChetState, type ChangaChetState } from '../../lib/gameInitialStates';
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

type KiteAction = 'pull' | 'loose' | 'cut' | 'dodge';

const ACTIONS: { id: KiteAction; label: string; desc: string; icon: string; color: string }[] = [
  { id: 'pull', label: 'झट्का (तान्ने)', desc: 'कडा प्रहार + धागो तन्काउ', icon: '⚡', color: 'from-rose-500 to-orange-600' },
  { id: 'cut', label: 'काट्ने दाउ', desc: 'धागो नजिक ल्याएर पेच लगाउ', icon: '✂️', color: 'from-amber-500 to-red-600' },
  { id: 'loose', label: 'ढिल छोड्ने', desc: 'आफ्नो धागो बचाउ र हावा लेऊ', icon: '🧵', color: 'from-emerald-500 to-teal-600' },
  { id: 'dodge', label: 'छड्के उडान', desc: 'चङ्गा घुमाएर वेग बनाऊ', icon: '🌀', color: 'from-sky-500 to-indigo-600' },
];

function computeKiteStep(state: ChangaChetState, seat: number, action: KiteAction, actorName: string): ChangaChetState {
  const opp = seat === 0 ? 1 : 0;
  const strings: [number, number] = [...state.strings] as [number, number];
  const positions: [number, number] = [...state.positions] as [number, number];
  const windBonus = Math.abs(state.wind) * 3;
  let dmg = 0;
  let text = '';

  if (action === 'pull') {
    dmg = 18 + windBonus + Math.floor(Math.random() * 10);
    strings[opp] = Math.max(0, strings[opp] - dmg);
    strings[seat] = Math.max(8, strings[seat] - 5);
    positions[seat] = Math.min(82, positions[seat] + (seat === 0 ? 10 : -10));
    text = `${actorName} ले जोडदार झट्का दिनुभयो (-${dmg}%)!`;
  } else if (action === 'cut') {
    const close = Math.abs(positions[0] - positions[1]) < 32;
    dmg = close ? 28 + windBonus : 14 + Math.floor(Math.random() * 8);
    strings[opp] = Math.max(0, strings[opp] - dmg);
    strings[seat] = Math.max(6, strings[seat] - 7);
    text = close
      ? `नजिकको पेच! ${actorName} ले चङ्गा रेट्नुभयो (-${dmg}%)!`
      : `${actorName} को पेच चाल (-${dmg}%)!`;
  } else if (action === 'loose') {
    const heal = 14 + Math.abs(state.wind) * 2;
    strings[seat] = Math.min(100, strings[seat] + heal);
    strings[opp] = Math.max(0, strings[opp] - 8);
    text = `${actorName} ले ढिल छोडेर लट्टाइ सम्हाल्नुभयो (+${heal}%)!`;
  } else {
    dmg = 12 + Math.floor(Math.random() * 8);
    strings[seat] = Math.min(100, strings[seat] + 6);
    strings[opp] = Math.max(0, strings[opp] - dmg);
    positions[seat] = seat === 0 ? 34 : 66;
    text = `${actorName} ले छड्के उडान हान्नुभयो (-${dmg}%)!`;
  }

  const nextWind = [-3, -2, -1, 1, 2, 3][(state.round + state.turn + Math.floor(Math.random() * 6)) % 6];
  const winnerSeat = strings[opp] <= 0 ? seat : null;
  const nextTurn = winnerSeat !== null ? seat : opp;

  return {
    strings,
    positions,
    wind: nextWind,
    round: state.round + (seat === 1 ? 1 : 0),
    turn: nextTurn,
    lastMove: { seat, action, dmg, text },
    winnerSeat,
    lastEvent: winnerSeat !== null ? `🎉 चङ्गा चेट! ${actorName} ले विपक्षीको धागो काट्नुभयो!` : text,
  };
}

export const ChangaChetGame: React.FC<Props> = ({
  mode,
  room,
  currentUser,
  onExit,
  onScoreSaved,
  onSendInGameChat,
}) => {
  const [localState, setLocalState] = useState<ChangaChetState>(() => {
    const saved = loadAiGameState<ChangaChetState>('changa_chet');
    return saved && Array.isArray(saved.strings) ? saved : createInitialChangaChetState();
  });
  const [busy, setBusy] = useState(false);
  const [cutFlash, setCutFlash] = useState(false);
  const scoreClaimedRef = useRef(false);

  const state: ChangaChetState = useMemo(() => {
    if (mode === 'online' && room?.gameState && Array.isArray((room.gameState as unknown as ChangaChetState).strings)) {
      return room.gameState as unknown as ChangaChetState;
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
    if (mode === 'ai') saveAiGameState('changa_chet', localState);
  }, [mode, localState]);

  useEffect(() => {
    if (state.winnerSeat === null) {
      scoreClaimedRef.current = false;
      return;
    }
    if (state.winnerSeat === mySeat) {
      soundFX.playWin();
      confetti({ particleCount: 80, spread: 75, origin: { y: 0.55 } });
    }
    if (!scoreClaimedRef.current && currentUser) {
      scoreClaimedRef.current = true;
      void recordMatchResult({
        uid: currentUser.uid,
        gameType: 'changa_chet',
        won: state.winnerSeat === mySeat,
        roomId: mode === 'online' ? room?.id : undefined,
      }).then(() => onScoreSaved?.()).catch(() => {});
    }
  }, [state.winnerSeat, mySeat, currentUser, mode, room?.id, onScoreSaved]);

  // AI turn
  useEffect(() => {
    if (mode !== 'ai' || state.winnerSeat !== null || state.turn !== 1) return;
    const t = setTimeout(() => {
      const action: KiteAction =
        state.strings[1] < 35 ? 'loose' : Math.abs(state.positions[0] - state.positions[1]) < 34 ? 'cut' : Math.random() > 0.45 ? 'pull' : 'dodge';
      const next = computeKiteStep(state, 1, action, 'G');
      soundFX.playCapture();
      setLocalState(next);
    }, 650);
    return () => clearTimeout(t);
  }, [mode, state]);

  const handleAction = async (action: KiteAction) => {
    if (!isMyTurn || busy) return;
    const actorName = mode === 'online' ? (currentUser?.displayName || 'खेलाडी') : 'तपाईं';
    const next = computeKiteStep(state, mySeat, action, actorName);
    setCutFlash(true);
    setTimeout(() => setCutFlash(false), 320);
    soundFX.playCapture();
    triggerHaptic(action === 'cut' || action === 'pull' ? 'heavy' : 'medium');

    if (mode === 'ai') {
      setLocalState(next);
      return;
    }
    if (!room) return;
    setBusy(true);
    try {
      const winner = next.winnerSeat !== null ? room.players.find((p) => p.seatIndex === next.winnerSeat) : undefined;
      await submitRoomMove({
        roomId: room.id,
        moveCount: room.moveCount + 1,
        currentTurnSeat: next.turn,
        gameState: next as unknown as Record<string, unknown>,
        winnerUid: winner?.uid,
        winnerName: winner?.displayName,
      });
    } catch {
      // room sync will recover
    } finally {
      setBusy(false);
    }
  };

  const p0Name = mode === 'online' ? (room?.players[0]?.displayName || 'खेलाडी १') : 'तपाईं';
  const p1Name = mode === 'online' ? (room?.players[1]?.displayName || 'खेलाडी २') : 'G (AI)';

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-gradient-to-b from-sky-600 via-sky-400 to-amber-100 text-slate-900">
      <header className="flex shrink-0 items-center justify-between gap-2 bg-slate-950/65 px-3 py-2.5 text-white backdrop-blur-md">
        <button
          type="button"
          onClick={onExit}
          className="flex h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 text-xs font-bold cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>बाहिर</span>
        </button>
        <div className="text-center">
          <h1 className="text-sm font-black text-amber-200">चङ्गा चेट · दशैँ भिडन्त</h1>
          <div className="flex items-center justify-center gap-1 text-[11px] text-sky-200">
            <Wind className="h-3.5 w-3.5" />
            <span>हावाको वेग: {state.wind > 0 ? `पूर्व +${state.wind}` : `पश्चिम ${state.wind}`} · चरण {state.round}</span>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {mode === 'ai' && (
            <button
              type="button"
              onClick={() => {
                scoreClaimedRef.current = false;
                setLocalState(createInitialChangaChetState());
              }}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-white/10 cursor-pointer"
              aria-label="पुनः सुरु"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          )}
          {onSendInGameChat && <InGameChatTrigger onSend={onSendInGameChat} />}
        </div>
      </header>

      {/* Dual String Strength Bars */}
      <div className="grid shrink-0 grid-cols-2 gap-2.5 bg-slate-950/45 px-3 py-2 text-white backdrop-blur-sm">
        <div>
          <div className="mb-1 flex justify-between text-xs font-bold">
            <span className="truncate text-rose-200">🪁 {p0Name}</span>
            <span>{state.strings[0]}%</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-white/15">
            <div className="h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-400 transition-all duration-300" style={{ width: `${state.strings[0]}%` }} />
          </div>
        </div>
        <div>
          <div className="mb-1 flex justify-between text-xs font-bold">
            <span className="truncate text-emerald-200">🪁 {p1Name}</span>
            <span>{state.strings[1]}%</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-white/15">
            <div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-cyan-400 transition-all duration-300" style={{ width: `${state.strings[1]}%` }} />
          </div>
        </div>
      </div>

      {/* Sky Battle Arena */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3">
        <svg viewBox="0 0 600 420" className={`h-full max-h-[42dvh] w-full max-w-xl rounded-3xl border-2 border-white/40 bg-gradient-to-b from-sky-500/40 via-sky-200/35 to-amber-100/50 shadow-2xl transition-transform ${cutFlash ? 'scale-[1.01]' : ''}`}>
          {/* Himalayan Peaks & Rooftops */}
          <path d="M0 310 L110 210 L210 275 L330 185 L460 280 L600 205 V420 H0Z" fill="#e2e8f0" opacity="0.65" />
          <path d="M0 365 L120 325 L260 355 L420 315 L600 355 V420 H0Z" fill="#1e293b" opacity="0.82" />
          <circle cx="515" cy="70" r="34" fill="#fde047" />
          {/* Kite Strings */}
          <path d={`M150 390 Q200 280 ${state.positions[0] * 5.2} ${135 - (state.strings[0] * 0.35)}`} fill="none" stroke="#fffbeb" strokeWidth="2.5" strokeDasharray="6 4" />
          <path d={`M450 390 Q390 270 ${state.positions[1] * 5.2} ${135 - (state.strings[1] * 0.35)}`} fill="none" stroke="#fecdd3" strokeWidth="2.5" strokeDasharray="6 4" />
          {/* P0 Kite */}
          {state.strings[0] > 0 && (
            <g transform={`translate(${state.positions[0] * 5.2}, ${135 - state.strings[0] * 0.35}) rotate(${state.turn === 0 ? -12 : -22})`}>
              <polygon points="0,-42 36,0 0,42 -36,0" fill="#e11d48" stroke="#fff" strokeWidth="3" />
              <polygon points="0,-42 36,0 0,0" fill="#fbbf24" />
              <polygon points="-10,42 10,42 0,58" fill="#fbbf24" />
            </g>
          )}
          {/* P1 Kite */}
          {state.strings[1] > 0 && (
            <g transform={`translate(${state.positions[1] * 5.2}, ${135 - state.strings[1] * 0.35}) rotate(${state.turn === 1 ? 12 : 22})`}>
              <polygon points="0,-42 36,0 0,42 -36,0" fill="#059669" stroke="#fff" strokeWidth="3" />
              <polygon points="0,-42 -36,0 0,0" fill="#38bdf8" />
              <polygon points="-10,42 10,42 0,58" fill="#fde047" />
            </g>
          )}
        </svg>

        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-2xl border border-white/30 bg-slate-950/75 px-4 py-1.5 text-center text-xs font-bold text-amber-100 shadow-lg backdrop-blur-md">
          {state.lastEvent}
        </div>
      </div>

      {/* Controls */}
      <div className="shrink-0 space-y-2 rounded-t-3xl border-t border-white/25 bg-slate-950/90 p-3 pb-[max(1rem,env(safe-area-inset-bottom))] text-white">
        <div className="text-center text-xs font-bold text-amber-300">
          {state.winnerSeat !== null
            ? 'खेल समाप्त'
            : isMyTurn
              ? '🎯 तपाईंको पालो — लट्टाइ चाल छान्नुहोस्:'
              : `⏳ ${state.turn === 0 ? p0Name : p1Name} को चालको प्रतीक्षा...`}
        </div>
        <div className="grid grid-cols-2 gap-2">
          {ACTIONS.map((a) => (
            <button
              key={a.id}
              type="button"
              disabled={!isMyTurn || busy}
              onClick={() => void handleAction(a.id)}
              className={`flex items-center gap-2.5 rounded-2xl bg-gradient-to-br ${a.color} p-3 text-left shadow-lg transition active:scale-[0.97] disabled:opacity-40 cursor-pointer`}
            >
              <span className="text-2xl">{a.icon}</span>
              <div className="min-w-0">
                <div className="truncate text-xs font-black text-white">{a.label}</div>
                <div className="truncate text-[10px] text-white/85">{a.desc}</div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {state.winnerSeat !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xs space-y-4 rounded-3xl border border-amber-400/40 bg-[#0f172a] p-6 text-center text-white shadow-2xl">
            <Trophy className="mx-auto h-12 w-12 text-amber-400" />
            <h2 className="text-xl font-black text-amber-200">
              {state.winnerSeat === mySeat ? 'चङ्गा चेट! तपाईंले जित्नुभयो!' : `${state.winnerSeat === 0 ? p0Name : p1Name} विजयी!`}
            </h2>
            <p className="text-xs text-slate-300">
              धागो बाँकी: {p0Name} {state.strings[0]}% · {p1Name} {state.strings[1]}%
            </p>
            <div className="flex gap-2">
              {mode === 'ai' && (
                <button
                  type="button"
                  onClick={() => {
                    scoreClaimedRef.current = false;
                    setLocalState(createInitialChangaChetState());
                  }}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-sky-600 py-3 text-xs font-bold text-white cursor-pointer"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>फेरि उडाउनुहोस्</span>
                </button>
              )}
              <button
                type="button"
                onClick={onExit}
                className="flex-1 rounded-xl border border-white/15 bg-white/10 py-3 text-xs font-bold text-white cursor-pointer"
              >
                बाहिर निस्कनुहोस्
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
