import React, { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { ArrowLeft, BookOpen, CheckCircle2, RotateCcw, Sparkles, Trophy, Volume2, XCircle } from 'lucide-react';
import type { GameRoom, PlayMode, UserProfile } from '../../types/game';
import { createInitialAksharKhelState, type AksharKhelState } from '../../lib/gameInitialStates';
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

interface AksharCard {
  id: number;
  emoji: string;
  prompt: string;
  word: string;
  options: string[];
  correctIdx: number;
  tip: string;
}

const AKSHAR_BANK: AksharCard[] = [
  { id: 0, emoji: '🥭', prompt: 'यो चित्र कुन अक्षरबाट सुरु हुन्छ?', word: 'अम्बा', options: ['अ', 'आ', 'इ', 'उ'], correctIdx: 0, tip: 'अ बाट अम्बा — रसिलो फल!' },
  { id: 1, emoji: '🥔', prompt: 'यो तरकारी कुन अक्षरबाट आउँछ?', word: 'आलु', options: ['अ', 'आ', 'ए', 'ओ'], correctIdx: 1, tip: 'आ बाट आलु — भान्साको प्यारो तरकारी!' },
  { id: 2, emoji: '🌸', prompt: 'यो फूलको सुरुको अक्षर के हो?', word: 'कमल', options: ['ख', 'ग', 'क', 'घ'], correctIdx: 2, tip: 'क बाट कमल — पोखरीमा फुल्ने सुन्दर फूल!' },
  { id: 3, emoji: '🐇', prompt: 'छिटो कुद्ने खरायो कुन अक्षरबाट?', word: 'खरायो', options: ['क', 'ख', 'च', 'प'], correctIdx: 1, tip: 'ख बाट खरायो — सानो प्यारो जनावर!' },
  { id: 4, emoji: '🐄', prompt: 'हामीलाई दूध दिने गाई कुन अक्षरबाट?', word: 'गाई', options: ['घ', 'क', 'ग', 'ङ'], correctIdx: 2, tip: 'ग बाट गाई — नेपालको राष्ट्रिय जनावर!' },
  { id: 5, emoji: '🏠', prompt: 'हामी बस्ने घर कुन अक्षरबाट सुरु हुन्छ?', word: 'घर', options: ['ग', 'ख', 'घ', 'ज'], correctIdx: 2, tip: 'घ बाट घर — हाम्रो न्यानो बासस्थान!' },
  { id: 6, emoji: '🐦', prompt: 'आकाशमा उड्ने चरा कुन अक्षरबाट?', word: 'चरा', options: ['च', 'छ', 'ज', 'झ'], correctIdx: 0, tip: 'च बाट चरा — बिहान मीठो गीत गाउँछ!' },
  { id: 7, emoji: '☂️', prompt: 'पानी पर्दा ओढ्ने छाता कुन अक्षरबाट?', word: 'छाता', options: ['च', 'छ', 'ट', 'त'], correctIdx: 1, tip: 'छ बाट छाता — घाम-पानीबाट जोगाउँछ!' },
  { id: 8, emoji: '🚢', prompt: 'समुद्रमा चल्ने जहाज कुन अक्षरबाट?', word: 'जहाज', options: ['झ', 'च', 'ज', 'द'], correctIdx: 2, tip: 'ज बाट जहाज — पानीमा चल्ने सवारी!' },
  { id: 9, emoji: '🇳🇵', prompt: 'हाम्रो देशको झण्डा कुन अक्षरबाट?', word: 'झण्डा', options: ['ज', 'झ', 'ध', 'फ'], correctIdx: 1, tip: 'झ बाट झण्डा — चन्द्र-सूर्य अंकित त्रिकोणीय झण्डा!' },
  { id: 10, emoji: '🍅', prompt: 'रातो टमाटर कुन अक्षरबाट सुरु हुन्छ?', word: 'टमाटर', options: ['त', 'थ', 'ट', 'ठ'], correctIdx: 2, tip: 'ट बाट टमाटर — भिटामिनले भरिपूर्ण!' },
  { id: 11, emoji: '🥁', prompt: 'तालमा बज्ने डमरु कुन अक्षरबाट?', word: 'डमरु', options: ['द', 'ध', 'ड', 'ढ'], correctIdx: 2, tip: 'ड बाट डमरु — डुम-डुम आवाज आउँछ!' },
  { id: 12, emoji: '⭐', prompt: 'राति चम्किने तारा कुन अक्षरबाट?', word: 'तारा', options: ['ट', 'त', 'थ', 'द'], correctIdx: 1, tip: 'त बाट तारा — आकाशमा झिलिमिली चम्किन्छ!' },
  { id: 13, emoji: '🥛', prompt: 'तागत दिने दूध कुन अक्षरबाट सुरु हुन्छ?', word: 'दूध', options: ['ड', 'त', 'ध', 'द'], correctIdx: 3, tip: 'द बाट दूध — हड्डी बलियो बनाउँछ!' },
  { id: 14, emoji: '🍚', prompt: 'धानबाट बन्ने भात कुन अक्षरबाट?', word: 'धान', options: ['द', 'ध', 'न', 'ब'], correctIdx: 1, tip: 'ध बाट धान — किसानको सुनौलो बाली!' },
  { id: 15, emoji: '🥥', prompt: 'गुलियो पानी हुने नरिवल कुन अक्षरबाट?', word: 'नरिवल', options: ['म', 'ल', 'न', 'र'], correctIdx: 2, tip: 'न बाट नरिवल — बलियो र मीठो फल!' },
  { id: 16, emoji: '🕊️', prompt: 'शान्तिको प्रतीक परेवा कुन अक्षरबाट?', word: 'परेवा', options: ['फ', 'ब', 'भ', 'प'], correctIdx: 3, tip: 'प बाट परेवा — सेतो शान्ति दूत!' },
  { id: 17, emoji: '🍎', prompt: 'ताजा फलफूल शब्द कुन अक्षरबाट?', word: 'फलफूल', options: ['प', 'फ', 'ब', 'म'], correctIdx: 1, tip: 'फ बाट फलफूल — स्वास्थ्यका लागि उत्तम!' },
  { id: 18, emoji: '🐒', prompt: 'रुखमा उफ्रिने बाँदर कुन अक्षरबाट?', word: 'बाँदर', options: ['प', 'भ', 'ब', 'म'], correctIdx: 2, tip: 'ब बाट बाँदर — चञ्चल र फुर्तिलो!' },
  { id: 19, emoji: '🐻', prompt: 'जङ्गलको भालु कुन अक्षरबाट सुरु हुन्छ?', word: 'भालु', options: ['ब', 'भ', 'म', 'ल'], correctIdx: 1, tip: 'भ बाट भालु — मह धेरै मन पराउँछ!' },
  { id: 20, emoji: '🐟', prompt: 'पानीमा पौडिने माछा कुन अक्षरबाट?', word: 'माछा', options: ['म', 'न', 'स', 'ह'], correctIdx: 0, tip: 'म बाट माछा — पानीबिना बाँच्न सक्दैन!' },
  { id: 21, emoji: '🚂', prompt: 'लिकमा गुड्ने रेल कुन अक्षरबाट?', word: 'रेल', options: ['ल', 'र', 'व', 'स'], correctIdx: 1, tip: 'र बाट रेल — छुकछुक गर्दै कुद्छ!' },
  { id: 22, emoji: '☀️', prompt: 'बिहान उज्यालो दिने सूर्य कुन अक्षरबाट?', word: 'सूर्य', options: ['श', 'ष', 'स', 'ह'], correctIdx: 2, tip: 'स बाट सूर्य — संसारलाई प्रकाश र ताप दिन्छ!' },
  { id: 23, emoji: '🐘', prompt: 'लामो सुँड भएको हात्ती कुन अक्षरबाट?', word: 'हात्ती', options: ['अ', 'ख', 'ग', 'ह'], correctIdx: 3, tip: 'ह बाट हात्ती — जमिनको सबैभन्दा ठूलो जनावर!' },
];

const BARNAMALA_SWAR = ['अ', 'आ', 'इ', 'ई', 'उ', 'ऊ', 'ए', 'ऐ', 'ओ', 'औ', 'अं', 'अः'];
const BARNAMALA_BYANJAN = ['क', 'ख', 'ग', 'घ', 'ङ', 'च', 'छ', 'ज', 'झ', 'ञ', 'ट', 'ठ', 'ड', 'ढ', 'ण', 'त', 'थ', 'द', 'ध', 'न', 'प', 'फ', 'ब', 'भ', 'म', 'य', 'र', 'ल', 'व', 'श', 'ष', 'स', 'ह', 'क्ष', 'त्र', 'ज्ञ'];

function speakNepali(text: string) {
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ne-NP';
      u.rate = 0.85;
      window.speechSynthesis.speak(u);
    }
  } catch {}
}

export const AksharKhelGame: React.FC<Props> = ({
  mode,
  room,
  currentUser,
  onExit,
  onScoreSaved,
  onSendInGameChat,
}) => {
  const [tab, setTab] = useState<'play' | 'learn'>('play');
  const [localState, setLocalState] = useState<AksharKhelState>(() => {
    const saved = loadAiGameState<AksharKhelState>('akshar_khel');
    return saved && Array.isArray(saved.questionIds) ? saved : createInitialAksharKhelState(mode === 'online' ? 2 : 1);
  });
  const [busy, setBusy] = useState(false);
  const scoreClaimedRef = useRef(false);

  const state: AksharKhelState = useMemo(() => {
    if (mode === 'online' && room?.gameState && Array.isArray((room.gameState as unknown as AksharKhelState).questionIds)) {
      return room.gameState as unknown as AksharKhelState;
    }
    return localState;
  }, [mode, room, localState]);

  const mySeat = mode === 'online' ? (room?.players.find((p) => p.uid === currentUser?.uid)?.seatIndex ?? 0) : 0;
  const isSpectator = Boolean(mode === 'online' && room && currentUser && !room.playerUids.includes(currentUser.uid));
  const curCard = AKSHAR_BANK[state.questionIds[state.currentQ] ?? 0] || AKSHAR_BANK[0];
  const curAnswers = state.answers[state.currentQ] || {};
  const myAnswer = curAnswers[String(mySeat)] || null;

  useEffect(() => {
    if (mode === 'ai') saveAiGameState('akshar_khel', localState);
  }, [mode, localState]);

  useEffect(() => {
    if (state.phase !== 'finished') {
      scoreClaimedRef.current = false;
      return;
    }
    const won = mode === 'ai' ? state.scores[0] >= 50 : state.winnerSeat === mySeat;
    if (won) {
      soundFX.playWin();
      confetti({ particleCount: 70, spread: 70, origin: { y: 0.6 } });
    }
    if (!scoreClaimedRef.current && currentUser) {
      scoreClaimedRef.current = true;
      void recordMatchResult({
        uid: currentUser.uid,
        gameType: 'akshar_khel',
        won,
        roomId: mode === 'online' ? room?.id : undefined,
      }).then(() => onScoreSaved?.()).catch(() => {});
    }
  }, [state.phase, state.scores, state.winnerSeat, mySeat, currentUser, mode, room?.id, onScoreSaved]);

  const commitState = async (next: AksharKhelState) => {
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

  const handleAnswer = (choiceIdx: number) => {
    if (busy || myAnswer || state.phase !== 'question' || isSpectator) return;
    const isCorrect = choiceIdx === curCard.correctIdx;
    const pts = isCorrect ? 10 : 0;
    if (isCorrect) {
      soundFX.playPocket();
      triggerHaptic('success');
      speakNepali(curCard.word);
    } else {
      soundFX.playFoul();
      triggerHaptic('medium');
    }
    const updatedMap = { ...curAnswers, [String(mySeat)]: { choiceIdx, correct: isCorrect, points: pts } };
    const nextAnswers = state.answers.map((m, idx) => (idx === state.currentQ ? updatedMap : m));
    const nextScores = state.scores.map((sc, idx) => (idx === mySeat ? sc + pts : sc));
    const expectedCount = mode === 'online' ? (room?.players.length || 2) : 1;
    const allDone = Object.keys(updatedMap).length >= expectedCount;

    void commitState({
      ...state,
      answers: nextAnswers,
      scores: nextScores,
      phase: allDone ? 'reveal' : 'question',
      lastEvent: isCorrect ? `🌟 सही! ${curCard.tip}` : `सही उत्तर "${curCard.options[curCard.correctIdx]}" (${curCard.word}) हो!`,
    });
  };

  const handleNext = () => {
    const nextIdx = state.currentQ + 1;
    if (nextIdx >= state.questionIds.length) {
      const winnerSeat = state.scores.length > 1 ? (state.scores[0] >= state.scores[1] ? 0 : 1) : 0;
      void commitState({ ...state, phase: 'finished', winnerSeat, lastEvent: '🎉 अक्षर खेल पूरा भयो!' });
    } else {
      void commitState({ ...state, currentQ: nextIdx, phase: 'question', lastEvent: `प्रश्न ${nextIdx + 1}` });
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-gradient-to-b from-[#fff1f2] via-[#fff7ed] to-[#fef3c7] text-slate-900">
      <header className="flex shrink-0 items-center justify-between gap-2 bg-gradient-to-r from-rose-600 to-orange-500 px-3 py-2.5 text-white shadow-md">
        <button type="button" onClick={onExit} className="flex h-10 items-center gap-1.5 rounded-xl bg-white/15 px-3 text-xs font-bold cursor-pointer">
          <ArrowLeft className="h-4 w-4" />
          <span>बाहिर</span>
        </button>
        <div className="text-center">
          <h1 className="text-sm font-black">अक्षर खेल · क–ज्ञ सिक्ने</h1>
          <p className="text-[11px] text-amber-100">अङ्क: {state.scores[mySeat] ?? 0} ⭐</p>
        </div>
        <div className="flex items-center gap-1.5">
          {mode === 'ai' && (
            <button
              type="button"
              onClick={() => setTab((t) => (t === 'play' ? 'learn' : 'play'))}
              className="flex h-10 items-center gap-1 rounded-xl bg-white/20 px-2.5 text-[11px] font-black cursor-pointer"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>{tab === 'play' ? 'वर्णमाला' : 'खेल'}</span>
            </button>
          )}
          {mode === 'ai' && (
            <button
              type="button"
              onClick={() => {
                scoreClaimedRef.current = false;
                setLocalState(createInitialAksharKhelState(1));
              }}
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 cursor-pointer"
              aria-label="पुनः सुरु"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          )}
          {onSendInGameChat && <InGameChatTrigger onSend={onSendInGameChat} />}
        </div>
      </header>

      {tab === 'learn' ? (
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          <div>
            <h2 className="mb-2 text-sm font-black text-rose-700">स्वर वर्ण (ट्याप गरी सुन्नुहोस्)</h2>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
              {BARNAMALA_SWAR.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => { soundFX.playPlace(); speakNepali(ch); }}
                  className="flex h-14 items-center justify-center rounded-2xl border-2 border-rose-300 bg-white text-2xl font-black text-rose-600 shadow-sm active:scale-95 cursor-pointer"
                >
                  {ch}
                </button>
              ))}
            </div>
          </div>
          <div>
            <h2 className="mb-2 text-sm font-black text-orange-700">व्यञ्जन वर्ण (क – ज्ञ)</h2>
            <div className="grid grid-cols-5 gap-2 sm:grid-cols-8">
              {BARNAMALA_BYANJAN.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => { soundFX.playStep(); speakNepali(ch); }}
                  className="flex h-14 items-center justify-center rounded-2xl border-2 border-amber-300 bg-white text-xl font-black text-orange-700 shadow-sm active:scale-95 cursor-pointer"
                >
                  {ch}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-4">
          <div className="w-full max-w-md rounded-3xl border-4 border-rose-300 bg-white p-5 text-center shadow-xl">
            <div className="mb-2 flex items-center justify-between text-xs font-bold text-rose-500">
              <span>प्रश्न {state.currentQ + 1}/{state.questionIds.length}</span>
              <button type="button" onClick={() => speakNepali(curCard.word)} className="flex items-center gap-1 rounded-xl bg-rose-100 px-2.5 py-1 text-rose-700 cursor-pointer">
                <Volume2 className="h-3.5 w-3.5" />
                <span>सुन्नुहोस्</span>
              </button>
            </div>
            <div className="my-2 text-7xl">{curCard.emoji}</div>
            <p className="text-sm font-bold text-slate-700">{curCard.prompt}</p>
            {(state.phase === 'reveal' || myAnswer) && (
              <div className="mt-2 text-lg font-black text-emerald-700">{curCard.word}</div>
            )}
          </div>

          <div className="grid w-full max-w-md grid-cols-2 gap-3">
            {curCard.options.map((opt, idx) => {
              const chosen = myAnswer?.choiceIdx === idx;
              const isCorrect = idx === curCard.correctIdx;
              const showRes = Boolean(myAnswer) || state.phase === 'reveal';
              return (
                <button
                  key={opt}
                  type="button"
                  disabled={Boolean(myAnswer) || busy}
                  onClick={() => handleAnswer(idx)}
                  className={`flex h-20 items-center justify-center gap-2 rounded-3xl border-4 text-4xl font-black shadow-md transition active:scale-95 cursor-pointer ${
                    showRes && isCorrect
                      ? 'border-emerald-500 bg-emerald-100 text-emerald-700'
                      : showRes && chosen && !isCorrect
                        ? 'border-rose-500 bg-rose-100 text-rose-700'
                        : 'border-amber-300 bg-white text-slate-900 hover:border-rose-400'
                  }`}
                >
                  <span>{opt}</span>
                  {showRes && isCorrect && <CheckCircle2 className="h-6 w-6 text-emerald-600" />}
                  {showRes && chosen && !isCorrect && <XCircle className="h-6 w-6 text-rose-600" />}
                </button>
              );
            })}
          </div>

          {state.phase === 'reveal' && (
            <div className="w-full max-w-md space-y-2 text-center">
              <p className="rounded-2xl bg-amber-100 px-4 py-2 text-xs font-bold text-amber-900">{curCard.tip}</p>
              <button
                type="button"
                onClick={handleNext}
                className="w-full rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 py-3.5 text-sm font-black text-white shadow-lg cursor-pointer"
              >
                {state.currentQ + 1 >= state.questionIds.length ? 'नतिजा हेर्नुहोस् 🏆' : 'अर्को अक्षर →'}
              </button>
            </div>
          )}
        </div>
      )}

      {state.phase === 'finished' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xs space-y-4 rounded-3xl border-4 border-amber-300 bg-white p-6 text-center text-slate-900 shadow-2xl">
            <Trophy className="mx-auto h-12 w-12 text-amber-500" />
            <h2 className="text-xl font-black text-rose-600">स्याबास! अक्षर च्याम्पियन! 🌟</h2>
            <p className="text-sm font-bold text-slate-700">तपाईंको अङ्क: {state.scores[mySeat] ?? 0} / 100</p>
            <div className="flex gap-2">
              {mode === 'ai' && (
                <button
                  type="button"
                  onClick={() => {
                    scoreClaimedRef.current = false;
                    setLocalState(createInitialAksharKhelState(1));
                  }}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-600 py-3 text-xs font-bold text-white cursor-pointer"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>फेरि खेल्नुहोस्</span>
                </button>
              )}
              <button type="button" onClick={onExit} className="flex-1 rounded-xl border border-slate-300 bg-slate-100 py-3 text-xs font-bold text-slate-800 cursor-pointer">
                बाहिर निस्कनुहोस्
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
