import React, { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  HelpCircle,
  RotateCcw,
  Sparkles,
  Trophy,
  XCircle,
} from 'lucide-react';
import type { GameRoom, PlayMode, UserProfile } from '../../types/game';
import {
  createInitialQuizState,
  type InitialQuizState,
  type QuizSeatAnswer,
} from '../../lib/gameInitialStates';
import {
  getQuizQuestionById,
  QUIZ_CATEGORIES,
  type QuizCategory,
} from '../../lib/quizQuestions';
import {
  getRoomById,
  getServerNowMs,
  recordMatchResult,
  submitRoomMove,
} from '../../lib/cloudflareService';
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

const QUESTION_MS = 15_000;
const REVEAL_MS = 3_400;
const OPTION_LABELS = ['क', 'ख', 'ग', 'घ'];

function computePoints(correct: boolean, remainingMs: number): number {
  if (!correct) return 0;
  const speedBonus = Math.max(0, Math.min(10, Math.round((remainingMs / QUESTION_MS) * 10)));
  return 10 + speedBonus;
}

export const QuizGame: React.FC<Props> = ({
  mode,
  room,
  currentUser,
  onExit,
  onScoreSaved,
  onSendInGameChat,
}) => {
  const [localState, setLocalState] = useState<InitialQuizState>(() => {
    const saved = loadAiGameState<InitialQuizState>('quiz');
    return saved && Array.isArray(saved.questionIds) && saved.questionIds.length > 0
      ? saved
      : createInitialQuizState(2, 'mixed');
  });
  const [nowTick, setNowTick] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [fiftyUsed, setFiftyUsed] = useState(false);
  const [hiddenOptions, setHiddenOptions] = useState<number[]>([]);
  const aiAnsweredQRef = useRef<number>(-1);
  const phaseLockRef = useRef<string>('');
  const scoreLockRef = useRef(mode === 'ai' && localState.phase === 'finished');

  const state: InitialQuizState = useMemo(() => {
    if (
      mode === 'online' &&
      room?.gameState &&
      Array.isArray((room.gameState as unknown as InitialQuizState).questionIds)
    ) {
      return room.gameState as unknown as InitialQuizState;
    }
    return localState;
  }, [mode, room, localState]);

  const forfeitedUids = Array.isArray(
    (room?.gameState as { _forfeitedUids?: string[] } | undefined)?._forfeitedUids
  )
    ? ((room?.gameState as { _forfeitedUids?: string[] })._forfeitedUids as string[])
    : [];

  const isSpectator = Boolean(
    mode === 'online' &&
      room &&
      currentUser &&
      (!room.playerUids.includes(currentUser.uid) || forfeitedUids.includes(currentUser.uid))
  );

  const mySeat =
    mode === 'online'
      ? (room?.players.find((p) => p.uid === currentUser?.uid)?.seatIndex ?? -1)
      : 0;
  const effectiveSeat = mySeat >= 0 ? mySeat : 0;

  const activeSeats = useMemo(() => {
    if (mode === 'ai') return [0, 1];
    if (!room) return [0];
    return room.players
      .filter((p) => !forfeitedUids.includes(p.uid))
      .map((p) => p.seatIndex)
      .sort((a, b) => a - b);
  }, [mode, room, forfeitedUids]);

  const controllerSeat = activeSeats[0] ?? 0;

  const seatNames = useMemo(() => {
    if (mode === 'ai') {
      return [currentUser?.displayName || 'तपाईं', 'G AI'];
    }
    const count = Math.max(2, room?.players.length || state.playerCount || 2);
    return Array.from({ length: count }, (_, idx) => {
      return room?.players.find((p) => p.seatIndex === idx)?.displayName || `खेलाडी ${idx + 1}`;
    });
  }, [mode, room, state.playerCount, currentUser?.displayName]);

  const question = getQuizQuestionById(state.questionIds[state.currentQ] ?? 1);
  const currentAnswers = state.answers[state.currentQ] || {};
  const myAnswer: QuizSeatAnswer | undefined = currentAnswers[String(effectiveSeat)];

  useEffect(() => {
    const t = window.setInterval(() => setNowTick(Date.now()), 120);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    if (mode === 'ai') {
      saveAiGameState('quiz', localState);
    }
  }, [mode, localState]);

  useEffect(() => {
    setHiddenOptions([]);
  }, [state.currentQ]);

  const currentNow = mode === 'online' ? getServerNowMs() : nowTick;
  const elapsedMs = Math.max(0, currentNow - (state.questionStartedAtMs || currentNow));
  const remainingMs = Math.max(0, QUESTION_MS - elapsedMs);
  const remainingPct = Math.max(0, Math.min(100, (remainingMs / QUESTION_MS) * 100));

  const getWinnerSeat = (scores: number[]): number => {
    let bestSeat = activeSeats[0] ?? 0;
    for (const s of activeSeats) {
      if ((scores[s] || 0) > (scores[bestSeat] || 0)) bestSeat = s;
    }
    return bestSeat;
  };

  const commitOnlineState = async (
    targetRoom: GameRoom,
    nextState: InitialQuizState,
    winnerSeat: number | null = null
  ) => {
    const winner =
      winnerSeat === null
        ? null
        : targetRoom.players.find((p) => p.seatIndex === winnerSeat) || null;
    await submitRoomMove({
      roomId: targetRoom.id,
      moveCount: targetRoom.moveCount + 1,
      currentTurnSeat: 0,
      gameState: nextState as unknown as Record<string, unknown>,
      winnerUid: winner?.uid,
      winnerName: winner?.displayName,
    });
  };

  const submitAnswer = async (seat: number, choiceIdx: number) => {
    if (!question || state.phase !== 'question') return;
    if (seat < 0) return;

    const now = mode === 'online' ? getServerNowMs() : Date.now();
    const isCorrect = choiceIdx === question.correctIndex;
    const leftMs = Math.max(0, QUESTION_MS - Math.max(0, now - state.questionStartedAtMs));
    const pts = computePoints(isCorrect, leftMs);

    if (seat === effectiveSeat) {
      if (isCorrect) {
        soundFX.playWin();
        triggerHaptic('light');
      } else {
        soundFX.playFoul();
        triggerHaptic('medium');
      }
    }

    if (mode === 'ai') {
      setLocalState((prev) => {
        if (prev.phase !== 'question') return prev;
        const prevMap = prev.answers[prev.currentQ] || {};
        if (prevMap[String(seat)]) return prev;
        const nextAns: QuizSeatAnswer = {
          choiceIdx,
          answeredAtMs: now,
          correct: isCorrect,
          points: pts,
        };
        const updatedMap = { ...prevMap, [String(seat)]: nextAns };
        const nextAnswers = prev.answers.map((m, idx) => (idx === prev.currentQ ? updatedMap : m));
        const nextScores = prev.scores.map((sc, idx) => (idx === seat ? sc + pts : sc));
        const bothDone = Boolean(updatedMap['0'] && updatedMap['1']);
        return {
          ...prev,
          answers: nextAnswers,
          scores: nextScores,
          phase: bothDone ? 'reveal' : 'question',
          questionStartedAtMs: bothDone ? now : prev.questionStartedAtMs,
          lastEvent: bothDone
            ? question.factNe
            : seat === 0
            ? isCorrect
              ? `सही उत्तर! +${pts} अङ्क`
              : 'ओहो! उत्तर मिलेन।'
            : prev.lastEvent,
        };
      });
      return;
    }

    if (!room || !currentUser || isSpectator || busy) return;
    setBusy(true);
    setNotice('');
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const latestRoom = attempt === 0 ? room : await getRoomById(room.id);
        if (!latestRoom) break;
        const gs = latestRoom.gameState as unknown as InitialQuizState;
        if (!gs || gs.phase !== 'question' || gs.currentQ !== state.currentQ) break;
        const qMap = gs.answers[gs.currentQ] || {};
        if (qMap[String(seat)]) break;

        const freshLeftMs = Math.max(
          0,
          QUESTION_MS - Math.max(0, getServerNowMs() - gs.questionStartedAtMs)
        );
        const freshPts = computePoints(isCorrect, freshLeftMs);
        const updatedMap: Record<string, QuizSeatAnswer> = {
          ...qMap,
          [String(seat)]: {
            choiceIdx,
            answeredAtMs: getServerNowMs(),
            correct: isCorrect,
            points: freshPts,
          },
        };
        const nextAnswers = gs.answers.map((m, idx) => (idx === gs.currentQ ? updatedMap : m));
        const nextScores = gs.scores.map((sc, idx) => (idx === seat ? sc + freshPts : sc));
        const activeList = latestRoom.players
          .filter((p) => !forfeitedUids.includes(p.uid))
          .map((p) => p.seatIndex);
        const everyoneAnswered = activeList.every((s) => Boolean(updatedMap[String(s)]));

        const nextState: InitialQuizState = {
          ...gs,
          answers: nextAnswers,
          scores: nextScores,
          phase: everyoneAnswered ? 'reveal' : 'question',
          questionStartedAtMs: everyoneAnswered ? getServerNowMs() : gs.questionStartedAtMs,
          lastEvent: everyoneAnswered
            ? question.factNe
            : `${seatNames[seat]} ले उत्तर दिनुभयो!`,
        };
        try {
          await commitOnlineState(latestRoom, nextState, null);
          break;
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (attempt < 2 && /पहिले नै चाल|409|अपडेट/.test(msg)) {
            continue;
          }
          throw err;
        }
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'उत्तर पठाउन सकिएन।');
    } finally {
      setBusy(false);
    }
  };

  // AI companion answer simulation
  useEffect(() => {
    if (mode !== 'ai' || !question || state.phase !== 'question') return;
    if (currentAnswers['1']) return;
    if (aiAnsweredQRef.current === state.currentQ) return;

    const delay = 3200 + ((question.id * 977) % 4500);
    const timer = window.setTimeout(() => {
      aiAnsweredQRef.current = state.currentQ;
      const aiCorrect = (question.id + state.currentQ) % 4 !== 0; // ~75% accuracy
      let pick = question.correctIndex;
      if (!aiCorrect) {
        pick = (((question.correctIndex + 1 + (state.currentQ % 3)) % 4) as 0 | 1 | 2 | 3);
      }
      void submitAnswer(1, pick);
    }, delay);

    return () => window.clearTimeout(timer);
  }, [mode, state.phase, state.currentQ, question?.id]);

  const advanceToRevealOrNext = async () => {
    if (mode === 'online' && (isSpectator || effectiveSeat !== controllerSeat || !room)) return;
    if (state.phase === 'question' && remainingMs <= 0) {
      const lockKey = `rev-${state.currentQ}-${state.questionStartedAtMs}`;
      if (phaseLockRef.current === lockKey) return;
      phaseLockRef.current = lockKey;

      const nextState: InitialQuizState = {
        ...state,
        phase: 'reveal',
        questionStartedAtMs: mode === 'online' ? getServerNowMs() : Date.now(),
        lastEvent: question ? question.factNe : 'समय सकियो!',
      };
      if (mode === 'ai') setLocalState(nextState);
      else if (room) {
        await commitOnlineState(room, nextState, null).catch((err) => {
          setNotice(err instanceof Error ? err.message : 'अर्को चरण अपडेट गर्न सकिएन।');
          if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('khelghar:force-resync'));
        });
      }
      return;
    }

    if (state.phase === 'reveal') {
      const revealElapsed = currentNow - (state.questionStartedAtMs || currentNow);
      if (revealElapsed < REVEAL_MS) return;
      const lockKey = `nxt-${state.currentQ}-${state.questionStartedAtMs}`;
      if (phaseLockRef.current === lockKey) return;
      phaseLockRef.current = lockKey;
      await handleNextQuestion();
    }
  };

  const handleNextQuestion = async () => {
    if (state.phase !== 'reveal') return;
    const isLast = state.currentQ + 1 >= state.questionIds.length;
    const now = mode === 'online' ? getServerNowMs() : Date.now();
    if (isLast) {
      const winnerSeat = getWinnerSeat(state.scores);
      const nextState: InitialQuizState = {
        ...state,
        phase: 'finished',
        winnerSeat,
        lastEvent: `🏆 ${seatNames[winnerSeat]} ले ${state.scores[winnerSeat]} अङ्कसहित हाजिरी जवाफ जित्नुभयो!`,
      };
      if (mode === 'ai') setLocalState(nextState);
      else if (room) {
        await commitOnlineState(room, nextState, winnerSeat).catch((err) => {
          setNotice(err instanceof Error ? err.message : 'नतिजा सुरक्षित गर्न सकिएन।');
          if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('khelghar:force-resync'));
        });
      }
    } else {
      const nextState: InitialQuizState = {
        ...state,
        currentQ: state.currentQ + 1,
        phase: 'question',
        questionStartedAtMs: now,
        lastEvent: `प्रश्न ${state.currentQ + 2} — छिटो सही उत्तर छान्नुहोस्!`,
      };
      if (mode === 'ai') setLocalState(nextState);
      else if (room) {
        await commitOnlineState(room, nextState, null).catch((err) => {
          setNotice(err instanceof Error ? err.message : 'अर्को प्रश्न लोड गर्न सकिएन।');
          if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('khelghar:force-resync'));
        });
      }
    }
  };

  // Auto-advance timer for timeout & reveal
  useEffect(() => {
    if (state.phase === 'finished') return;
    void advanceToRevealOrNext();
  }, [nowTick, state.phase, state.currentQ]);

  // Victory confetti & score saving
  useEffect(() => {
    if (state.phase !== 'finished' || state.winnerSeat === null) return;
    const iWon = !isSpectator && mySeat >= 0 && state.winnerSeat === mySeat;
    if (iWon) {
      soundFX.playWin();
      triggerHaptic('heavy');
      void confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
    }
    if (!scoreLockRef.current && currentUser && !isSpectator && mySeat >= 0) {
      scoreLockRef.current = true;
      void recordMatchResult({
        uid: currentUser.uid,
        gameType: 'quiz',
        won: iWon,
        roomId: mode === 'online' ? room?.id : undefined,
      })
        .then(() => onScoreSaved?.())
        .catch(() => {});
    }
  }, [state.phase, state.winnerSeat, isSpectator, mySeat, currentUser, mode, room?.id, onScoreSaved]);

  const handleRestartAi = (category: QuizCategory = state.category) => {
    scoreLockRef.current = false;
    phaseLockRef.current = '';
    aiAnsweredQRef.current = -1;
    setFiftyUsed(false);
    setHiddenOptions([]);
    setLocalState(createInitialQuizState(2, category, Date.now()));
    soundFX.playStep();
  };

  const handleUseFiftyFifty = () => {
    if (mode !== 'ai' || fiftyUsed || state.phase !== 'question' || myAnswer || !question) return;
    const wrongIndices = [0, 1, 2, 3].filter((idx) => idx !== question.correctIndex);
    setHiddenOptions(wrongIndices.slice(0, 2));
    setFiftyUsed(true);
    soundFX.playStep();
  };

  const myCorrectCount = useMemo(() => {
    return state.answers.filter((a) => a[String(effectiveSeat)]?.correct).length;
  }, [state.answers, effectiveSeat]);

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto bg-gradient-to-b from-[#0E1330] via-[#121B42] to-[#090D22] text-white">
      {/* Header */}
      <header className="flex items-center justify-between gap-2 border-b border-indigo-400/20 bg-black/30 px-3 py-2.5 pt-[max(0.6rem,env(safe-area-inset-top))] backdrop-blur">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onExit}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-white/10 text-white hover:bg-white/20"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <div className="flex items-center gap-1.5 text-sm font-black">
              <span>🧠 हाजिरी जवाफ</span>
              <span className="rounded-md bg-indigo-500/25 px-1.5 py-0.5 text-[10px] font-bold text-indigo-200">
                {state.currentQ + 1}/{state.questionIds.length}
              </span>
            </div>
            <div className="text-[10px] text-indigo-200/75">
              {isSpectator
                ? '👁️ दर्शक मोड'
                : mode === 'online'
                ? `${seatNames.length} खेलाडी लाइभ`
                : 'नेपाली सामान्य ज्ञान · G AI सँग'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {mode === 'ai' && (
            <button
              type="button"
              onClick={() => handleRestartAi(state.category)}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-white/10 text-slate-200 hover:bg-white/20"
              title="नयाँ खेल"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          )}
          {mode === 'online' && onSendInGameChat && (
            <InGameChatTrigger onSend={onSendInGameChat} />
          )}
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-3 p-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {/* Category Switcher in Solo AI Mode */}
        {mode === 'ai' && state.phase !== 'finished' && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {QUIZ_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => handleRestartAi(cat.id)}
                className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-bold transition ${
                  state.category === cat.id
                    ? 'border-amber-400 bg-amber-400 text-slate-950'
                    : 'border-white/15 bg-white/[0.06] text-indigo-100 hover:bg-white/10'
                }`}
              >
                {cat.labelNe}
              </button>
            ))}
          </div>
        )}

        {/* Live Scoreboard Strip */}
        <div
          className="grid gap-2"
          style={{ gridTemplateColumns: `repeat(${Math.min(4, seatNames.length)}, minmax(0, 1fr))` }}
        >
          {seatNames.map((name, idx) => {
            const answered = Boolean(currentAnswers[String(idx)]);
            const isMe = idx === effectiveSeat && !isSpectator;
            return (
              <div
                key={idx}
                className={`rounded-2xl border px-2.5 py-2 transition ${
                  isMe
                    ? 'border-indigo-400/50 bg-indigo-500/20'
                    : 'border-white/10 bg-white/[0.05]'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[11px] font-bold">
                  <span className="truncate">{name.split(' ')[0]}</span>
                  {answered && state.phase === 'question' && (
                    <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                  )}
                </div>
                <div className="mt-0.5 font-mono text-base font-black text-amber-300">
                  {state.scores[idx] || 0}
                </div>
              </div>
            );
          })}
        </div>

        {notice && (
          <div className="rounded-xl bg-rose-500/20 px-3 py-2 text-xs text-rose-200">{notice}</div>
        )}

        {/* Finished Screen */}
        {state.phase === 'finished' ? (
          <div className="my-auto rounded-3xl border border-amber-400/40 bg-[#141E46]/90 p-5 text-center shadow-2xl">
            <Trophy className="mx-auto mb-2 h-12 w-12 text-amber-400" />
            <h2 className="text-xl font-black text-amber-300">
              {state.winnerSeat !== null ? `${seatNames[state.winnerSeat]} विजयी!` : 'खेल समाप्त'}
            </h2>
            <p className="mt-1 text-xs text-indigo-200">
              तपाईंले {state.questionIds.length} मध्ये {myCorrectCount} प्रश्नको सही उत्तर दिनुभयो।
            </p>

            <div className="mt-4 space-y-2 text-left">
              {seatNames
                .map((n, i) => ({ name: n, score: state.scores[i] || 0, seat: i }))
                .sort((a, b) => b.score - a.score)
                .map((row, rIdx) => (
                  <div
                    key={row.seat}
                    className={`flex items-center justify-between rounded-2xl border px-3.5 py-2.5 ${
                      row.seat === state.winnerSeat
                        ? 'border-amber-400/50 bg-amber-500/15 text-amber-200 font-bold'
                        : 'border-white/10 bg-white/[0.04] text-slate-200'
                    }`}
                  >
                    <span className="text-sm">
                      {rIdx === 0 ? '🥇' : rIdx === 1 ? '🥈' : '🥉'} {row.name}
                    </span>
                    <span className="font-mono text-base font-black">{row.score} अङ्क</span>
                  </div>
                ))}
            </div>

            <div className="mt-5 flex gap-2.5">
              {mode === 'ai' && (
                <button
                  type="button"
                  onClick={() => handleRestartAi(state.category)}
                  className="h-11 flex-1 rounded-2xl bg-gradient-to-r from-amber-400 to-orange-500 text-sm font-black text-slate-950 shadow-lg"
                >
                  फेरि खेल्नुहोस्
                </button>
              )}
              <button
                type="button"
                onClick={onExit}
                className="h-11 flex-1 rounded-2xl border border-white/20 bg-white/10 text-sm font-bold text-white"
              >
                बाहिरिनुहोस्
              </button>
            </div>
          </div>
        ) : question ? (
          <div className="flex flex-1 flex-col justify-between gap-3">
            {/* Timer & Question Card */}
            <div className="rounded-3xl border border-indigo-400/30 bg-[#141E46]/90 p-4 shadow-xl">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-200">
                  <Clock className="h-3.5 w-3.5 text-amber-300" />
                  <span>
                    {state.phase === 'reveal'
                      ? 'सही उत्तर'
                      : `${Math.ceil(remainingMs / 1000)} सेकेन्ड बाँकी`}
                  </span>
                </div>
                {mode === 'ai' && state.phase === 'question' && !myAnswer && (
                  <button
                    type="button"
                    disabled={fiftyUsed}
                    onClick={handleUseFiftyFifty}
                    className="inline-flex items-center gap-1 rounded-full border border-cyan-400/40 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-bold text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-40"
                  >
                    <HelpCircle className="h-3 w-3" />
                    <span>५०-५०</span>
                  </button>
                )}
              </div>

              {/* Countdown Bar */}
              <div className="mb-4 h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full rounded-full transition-[width] duration-100 ${
                    state.phase === 'reveal'
                      ? 'bg-emerald-400'
                      : remainingPct < 30
                      ? 'bg-rose-500'
                      : 'bg-gradient-to-r from-amber-400 to-emerald-400'
                  }`}
                  style={{ width: state.phase === 'reveal' ? '100%' : `${remainingPct}%` }}
                />
              </div>

              <h3 className="text-base font-bold leading-snug text-white sm:text-lg">
                {question.question}
              </h3>

              {/* Options */}
              <div className="mt-4 grid gap-2.5">
                {question.options.map((opt, idx) => {
                  const isHidden = hiddenOptions.includes(idx);
                  const isPickedByMe = myAnswer?.choiceIdx === idx;
                  const isCorrectOpt = idx === question.correctIndex;
                  const showReveal = state.phase === 'reveal';

                  let cardClass =
                    'border-white/15 bg-white/[0.06] text-white hover:border-indigo-400/60 hover:bg-indigo-500/15';
                  if (showReveal) {
                    if (isCorrectOpt) {
                      cardClass =
                        'border-emerald-400 bg-emerald-500/25 text-emerald-100 shadow-[0_0_20px_rgba(16,185,129,0.22)]';
                    } else if (isPickedByMe) {
                      cardClass = 'border-rose-400 bg-rose-500/25 text-rose-100';
                    } else {
                      cardClass = 'border-white/10 bg-white/[0.03] text-slate-400 opacity-65';
                    }
                  } else if (isPickedByMe) {
                    cardClass = 'border-amber-400 bg-amber-500/20 text-amber-100';
                  }

                  return (
                    <button
                      key={idx}
                      type="button"
                      disabled={
                        isHidden ||
                        isSpectator ||
                        state.phase !== 'question' ||
                        Boolean(myAnswer) ||
                        busy
                      }
                      onClick={() => void submitAnswer(effectiveSeat, idx)}
                      className={`flex min-h-[48px] items-center justify-between gap-2.5 rounded-2xl border px-3.5 py-2.5 text-left text-sm font-semibold transition active:scale-[0.99] ${
                        isHidden ? 'pointer-events-none opacity-20' : cardClass
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-black/35 text-xs font-black text-amber-300">
                          {OPTION_LABELS[idx]}
                        </span>
                        <span>{opt}</span>
                      </div>
                      {showReveal && isCorrectOpt && (
                        <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
                      )}
                      {showReveal && isPickedByMe && !isCorrectOpt && (
                        <XCircle className="h-5 w-5 shrink-0 text-rose-400" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Educational Fact Banner / Waiting Indicator */}
            {state.phase === 'reveal' ? (
              <div className="rounded-2xl border border-emerald-400/30 bg-emerald-950/45 p-3.5 text-xs leading-relaxed text-emerald-100">
                <div className="mb-1 flex items-center justify-between font-bold text-emerald-300">
                  <span className="inline-flex items-center gap-1">
                    <Sparkles className="h-3.5 w-3.5" />
                    जानकारी
                  </span>
                  {!isSpectator && (mode === 'ai' || effectiveSeat === controllerSeat) && (
                    <button
                      type="button"
                      onClick={() => void handleNextQuestion()}
                      className="rounded-full bg-emerald-400 px-3 py-1 text-[11px] font-black text-slate-950"
                    >
                      {state.currentQ + 1 >= state.questionIds.length
                        ? 'नतिजा हेर्नुहोस् ▶'
                        : 'अर्को प्रश्न ▶'}
                    </button>
                  )}
                </div>
                <p>{question.factNe}</p>
              </div>
            ) : (
              <div className="rounded-xl bg-black/30 px-3 py-2 text-center text-xs text-indigo-200/80">
                {myAnswer
                  ? myAnswer.correct
                    ? `✅ सही उत्तर! (+${myAnswer.points} अङ्क) — अरूको उत्तर पर्खिँदै...`
                    : '❌ यसपालि मिलेन — अरूको उत्तर पर्खिँदै...'
                  : 'छिटो सही उत्तर छान्दा थप गति-बोनस (+१० सम्म) मिल्छ!'}
              </div>
            )}
          </div>
        ) : null}
      </main>
    </div>
  );
};
