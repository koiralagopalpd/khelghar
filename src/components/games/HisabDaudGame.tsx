import React, { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { ArrowLeft, CheckCircle2, RotateCcw, Sparkles, Trophy, XCircle } from 'lucide-react';
import type { GameRoom, PlayMode, UserProfile } from '../../types/game';
import { createInitialHisabDaudState, type HisabDaudState } from '../../lib/gameInitialStates';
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

function toNepaliDigits(val: number): string {
  const map = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'];
  return String(val)
    .split('')
    .map((ch) => (ch >= '0' && ch <= '9' ? map[Number(ch)] : ch))
    .join('');
}

export const HisabDaudGame: React.FC<Props> = ({
  mode,
  room,
  currentUser,
  onExit,
  onScoreSaved,
  onSendInGameChat,
}) => {
  const [localState, setLocalState] = useState<HisabDaudState>(() => {
    const saved = loadAiGameState<HisabDaudState>('hisab_daud');
    return saved && Array.isArray(saved.problems) ? saved : createInitialHisabDaudState(mode === 'online' ? 2 : 2);
  });
  const [busy, setBusy] = useState(false);
  const scoreClaimedRef = useRef(false);

  const state: HisabDaudState = useMemo(() => {
    if (mode === 'online' && room?.gameState && Array.isArray((room.gameState as unknown as HisabDaudState).problems)) {
      return room.gameState as unknown as HisabDaudState;
    }
    return localState;
  }, [mode, room, localState]);

  const mySeat = mode === 'online' ? (room?.players.find((p) => p.uid === currentUser?.uid)?.seatIndex ?? 0) : 0;
  const isSpectator = Boolean(mode === 'online' && room && currentUser && !room.playerUids.includes(currentUser.uid));
  const curQ = state.problems[state.currentQ] || state.problems[0];
  const curMap = state.answers[state.currentQ] || {};
  const myAnswer = curMap[String(mySeat)] || null;

  useEffect(() => {
    if (mode === 'ai') saveAiGameState('hisab_daud', localState);
  }, [mode, localState]);

  useEffect(() => {
    if (state.phase !== 'finished') {
      scoreClaimedRef.current = false;
      return;
    }
    const won = state.winnerSeat === mySeat;
    if (won) {
      soundFX.playWin();
      confetti({ particleCount: 75, spread: 70, origin: { y: 0.55 } });
    }
    if (!scoreClaimedRef.current && currentUser) {
      scoreClaimedRef.current = true;
      void recordMatchResult({
        uid: currentUser.uid,
        gameType: 'hisab_daud',
        won,
        roomId: mode === 'online' ? room?.id : undefined,
      }).then(() => onScoreSaved?.()).catch(() => {});
    }
  }, [state.phase, state.winnerSeat, mySeat, currentUser, mode, room?.id, onScoreSaved]);

  const commitState = async (next: HisabDaudState) => {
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
        currentTurnSeat: mySeat,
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

  const handlePick = (choiceIdx: number) => {
    if (busy || myAnswer || state.phase !== 'question' || isSpectator) return;
    const chosenVal = curQ.options[choiceIdx];
    const isCorrect = chosenVal === curQ.ans;
    const pts = isCorrect ? 10 : 0;
    if (isCorrect) {
      soundFX.playPocket();
      triggerHaptic('success');
    } else {
      soundFX.playFoul();
      triggerHaptic('medium');
    }

    const updatedMap: Record<string, { choiceIdx: number; correct: boolean; points: number }> = {
      ...curMap,
      [String(mySeat)]: { choiceIdx, correct: isCorrect, points: pts },
    };
    const nextPositions = [...state.positions];
    const nextScores = [...state.scores];
    if (isCorrect) {
      nextPositions[mySeat] = Math.min(100, (nextPositions[mySeat] || 0) + 10);
      nextScores[mySeat] = (nextScores[mySeat] || 0) + pts;
    }

    // In Solo/AI mode, friendly Snow Leopard bot G answers too!
    if (mode === 'ai' && nextPositions.length > 1) {
      const aiCorrect = Math.random() > 0.3;
      const aiChoiceIdx = aiCorrect ? curQ.options.indexOf(curQ.ans) : (curQ.options.indexOf(curQ.ans) + 1) % 4;
      updatedMap['1'] = { choiceIdx: aiChoiceIdx, correct: aiCorrect, points: aiCorrect ? 10 : 0 };
      if (aiCorrect) {
        nextPositions[1] = Math.min(100, (nextPositions[1] || 0) + 10);
        nextScores[1] = (nextScores[1] || 0) + 10;
      }
    }

    const expectedPlayers = mode === 'online' ? (room?.players.length || 2) : 2;
    const allDone = Object.keys(updatedMap).length >= expectedPlayers;
    const nextAnswers = state.answers.map((m, idx) => (idx === state.currentQ ? updatedMap : m));

    void commitState({
      ...state,
      answers: nextAnswers,
      positions: nextPositions,
      scores: nextScores,
      phase: allDone ? 'reveal' : 'question',
      lastEvent: isCorrect ? `🚀 छिटो उत्तर! रातो पाण्डा अगाडि दौडियो!` : `सही उत्तर ${toNepaliDigits(curQ.ans)} हो!`,
    });
  };

  const handleNext = () => {
    const nextIdx = state.currentQ + 1;
    if (nextIdx >= state.problems.length) {
      const winnerSeat = state.scores[0] >= (state.scores[1] ?? 0) ? 0 : 1;
      void commitState({ ...state, phase: 'finished', winnerSeat, lastEvent: '🏔️ सगरमाथा दौड समाप्त!' });
    } else {
      void commitState({ ...state, currentQ: nextIdx, phase: 'question', lastEvent: `हिसाब ${nextIdx + 1}` });
    }
  };

  const p0Name = mode === 'online' ? (room?.players[0]?.displayName || 'तपाईं') : 'तपाईं 🐼';
  const p1Name = mode === 'online' ? (room?.players[1]?.displayName || 'साथी') : 'G 🐯';

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-gradient-to-b from-sky-600 via-blue-700 to-indigo-950 text-white">
      <header className="flex shrink-0 items-center justify-between gap-2 bg-black/30 px-3 py-2.5">
        <button type="button" onClick={onExit} className="flex h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 text-xs font-bold cursor-pointer">
          <ArrowLeft className="h-4 w-4" />
          <span>बाहिर</span>
        </button>
        <div className="text-center">
          <h1 className="text-sm font-black text-amber-200">हिसाब दौड · {state.currentQ + 1}/{state.problems.length}</h1>
          <p className="text-[11px] text-sky-200">{state.lastEvent}</p>
        </div>
        <div className="flex items-center gap-1.5">
          {mode === 'ai' && (
            <button
              type="button"
              onClick={() => {
                scoreClaimedRef.current = false;
                setLocalState(createInitialHisabDaudState(2));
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

      {/* Mountain Race Track */}
      <div className="shrink-0 space-y-2.5 bg-black/25 px-4 py-3">
        {[
          { name: p0Name, pos: state.positions[0] || 0, icon: '🐼', color: 'from-rose-400 to-amber-400' },
          { name: p1Name, pos: state.positions[1] || 0, icon: '🐯', color: 'from-emerald-400 to-cyan-400' },
        ].map((r, idx) => (
          <div key={idx} className="space-y-1">
            <div className="flex justify-between text-[11px] font-bold">
              <span>{r.name}</span>
              <span>{r.pos}% 🏔️</span>
            </div>
            <div className="relative h-5 rounded-full bg-white/15 p-0.5">
              <div className={`h-full rounded-full bg-gradient-to-r ${r.color} transition-all duration-300`} style={{ width: `${Math.max(8, r.pos)}%` }} />
              <span className="absolute top-1/2 -translate-y-1/2 text-base transition-all duration-300" style={{ left: `calc(${Math.min(92, Math.max(4, r.pos))}% - 10px)` }}>
                {r.icon}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Problem Card */}
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-4">
        <div className="w-full max-w-md rounded-3xl border-4 border-sky-300/60 bg-white p-5 text-center text-slate-900 shadow-2xl">
          {curQ.op !== '×' && curQ.a <= 9 && curQ.b <= 9 && (
            <div className="mb-2 flex flex-wrap items-center justify-center gap-2 text-xl">
              <span>{curQ.emoji.repeat(curQ.a)}</span>
              <span className="font-black text-blue-600">{curQ.op}</span>
              <span>{curQ.emoji.repeat(curQ.b)}</span>
            </div>
          )}
          <div className="text-4xl font-black tracking-wide text-indigo-900">
            {toNepaliDigits(curQ.a)} {curQ.op} {toNepaliDigits(curQ.b)} = ?
          </div>
          <div className="mt-1 text-xs font-semibold text-slate-500">
            ({curQ.a} {curQ.op} {curQ.b})
          </div>
        </div>

        <div className="grid w-full max-w-md grid-cols-2 gap-3">
          {curQ.options.map((opt, idx) => {
            const chosen = myAnswer?.choiceIdx === idx;
            const isCorrect = opt === curQ.ans;
            const showRes = Boolean(myAnswer) || state.phase === 'reveal';
            return (
              <button
                key={`${opt}-${idx}`}
                type="button"
                disabled={Boolean(myAnswer) || busy}
                onClick={() => handlePick(idx)}
                className={`flex h-20 flex-col items-center justify-center rounded-3xl border-4 shadow-lg transition active:scale-95 cursor-pointer ${
                  showRes && isCorrect
                    ? 'border-emerald-400 bg-emerald-500 text-white'
                    : showRes && chosen && !isCorrect
                      ? 'border-rose-400 bg-rose-500 text-white'
                      : 'border-white/30 bg-white text-indigo-950 hover:border-amber-300'
                }`}
              >
                <span className="flex items-center gap-1.5 text-3xl font-black">
                  {toNepaliDigits(opt)}
                  {showRes && isCorrect && <CheckCircle2 className="h-5 w-5" />}
                  {showRes && chosen && !isCorrect && <XCircle className="h-5 w-5" />}
                </span>
                <span className="text-[11px] font-bold opacity-75">({opt})</span>
              </button>
            );
          })}
        </div>

        {state.phase === 'reveal' && (
          <button
            type="button"
            onClick={handleNext}
            className="w-full max-w-md rounded-2xl bg-gradient-to-r from-amber-400 to-orange-500 py-3.5 text-sm font-black text-slate-950 shadow-xl cursor-pointer"
          >
            {state.currentQ + 1 >= state.problems.length ? 'शिखर नतिजा हेर्नुहोस् 🏆' : 'अर्को हिसाब →'}
          </button>
        )}
      </div>

      {state.phase === 'finished' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xs space-y-4 rounded-3xl border border-amber-300 bg-[#1e1b4b] p-6 text-center shadow-2xl">
            <Trophy className="mx-auto h-12 w-12 text-amber-400" />
            <h2 className="text-xl font-black text-amber-200">
              {state.winnerSeat === mySeat ? 'सगरमाथा जित! अद्भुत हिसाब!' : `${p1Name} अगाडि पुग्यो!`}
            </h2>
            <p className="text-xs text-sky-200">
              अङ्क: {p0Name} ({state.scores[0]}) · {p1Name} ({state.scores[1] ?? 0})
            </p>
            <div className="flex gap-2">
              {mode === 'ai' && (
                <button
                  type="button"
                  onClick={() => {
                    scoreClaimedRef.current = false;
                    setLocalState(createInitialHisabDaudState(2));
                  }}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-500 py-3 text-xs font-black text-slate-950 cursor-pointer"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>फेरि दौडिनुहोस्</span>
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
