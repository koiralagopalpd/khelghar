import React, { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { ArrowLeft, Compass, RotateCcw, Sparkles, Trophy } from 'lucide-react';
import type { GameRoom, PlayMode, UserProfile } from '../../types/game';
import { createInitialNepalKhojState, type NepalKhojState } from '../../lib/gameInitialStates';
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

const CARD_META: Record<string, { emoji: string; title: string; fact: string; bg: string }> = {
  danphe: { emoji: '🦚', title: 'डाँफे', fact: 'डाँफे नेपालको नौ रङ्गे राष्ट्रिय चरा हो!', bg: 'bg-sky-100 text-sky-900' },
  gurans: { emoji: '🌺', title: 'लालीगुराँस', fact: 'लालीगुराँस नेपालको राष्ट्रिय फूल हो!', bg: 'bg-rose-100 text-rose-900' },
  sagarmatha: { emoji: '🏔️', title: 'सगरमाथा', fact: 'सगरमाथा (८,८४८.८६ मी.) विश्वको सर्वोच्च शिखर हो!', bg: 'bg-indigo-100 text-indigo-900' },
  gainda: { emoji: '🦏', title: 'गैंडा', fact: 'एकसिंगे गैंडा चितवन राष्ट्रिय निकुञ्जको गौरव हो!', bg: 'bg-emerald-100 text-emerald-900' },
  lumbini: { emoji: '☸️', title: 'लुम्बिनी', fact: 'भगवान गौतम बुद्धको जन्मस्थल लुम्बिनी नेपालमा छ!', bg: 'bg-amber-100 text-amber-900' },
  sarangi: { emoji: '🎻', title: 'सारङ्गी', fact: 'सारङ्गी नेपालको सुमधुर मौलिक लोक बाजा हो!', bg: 'bg-orange-100 text-orange-900' },
  dhaka: { emoji: '👒', title: 'ढाका टोपी', fact: 'नेपाली ढाका टोपी हाम्रो सांस्कृतिक पहिचान हो!', bg: 'bg-purple-100 text-purple-900' },
  khukuri: { emoji: '⚔️', title: 'खुकुरी', fact: 'वीर गोर्खालीको चिनारी खुकुरी नेपालको प्रसिद्ध कला हो!', bg: 'bg-teal-100 text-teal-900' },
};

export const NepalKhojGame: React.FC<Props> = ({
  mode,
  room,
  currentUser,
  onExit,
  onScoreSaved,
  onSendInGameChat,
}) => {
  const [localState, setLocalState] = useState<NepalKhojState>(() => {
    const saved = loadAiGameState<NepalKhojState>('nepal_khoj');
    return saved && Array.isArray(saved.cards) ? saved : createInitialNepalKhojState();
  });
  const [busy, setBusy] = useState(false);
  const [resolving, setResolving] = useState(false);
  const scoreClaimedRef = useRef(false);

  const state: NepalKhojState = useMemo(() => {
    if (mode === 'online' && room?.gameState && Array.isArray((room.gameState as unknown as NepalKhojState).cards)) {
      return room.gameState as unknown as NepalKhojState;
    }
    return localState;
  }, [mode, room, localState]);

  const mySeat = mode === 'online' ? (room?.players.find((p) => p.uid === currentUser?.uid)?.seatIndex ?? 0) : 0;
  const isSpectator = Boolean(mode === 'online' && room && currentUser && !room.playerUids.includes(currentUser.uid));
  const isMyTurn = !isSpectator && state.winnerSeat === null && state.turn === mySeat;

  useEffect(() => {
    if (mode === 'ai') saveAiGameState('nepal_khoj', localState);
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
        gameType: 'nepal_khoj',
        won: state.winnerSeat === mySeat,
        roomId: mode === 'online' ? room?.id : undefined,
      }).then(() => onScoreSaved?.()).catch(() => {});
    }
  }, [state.winnerSeat, mySeat, currentUser, mode, room?.id, onScoreSaved]);

  const commitState = async (next: NepalKhojState) => {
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
      // ignore conflict
    } finally {
      setBusy(false);
    }
  };

  // Auto-hide mismatched 2nd flip
  useEffect(() => {
    if (state.flippedIndices.length !== 2) return;
    setResolving(true);
    const t = setTimeout(() => {
      const [i1, i2] = state.flippedIndices;
      const c1 = state.cards[i1];
      const c2 = state.cards[i2];
      const matched = c1 && c2 && c1.pairId === c2.pairId;
      if (matched) {
        setResolving(false);
        return;
      }
      const nextCards = state.cards.map((c, idx) =>
        idx === i1 || idx === i2 ? { ...c, flipped: false } : c
      );
      const nextTurn = state.turn === 0 ? 1 : 0;
      setResolving(false);
      if (isMyTurn || mode === 'ai') {
        void commitState({
          ...state,
          cards: nextCards,
          flippedIndices: [],
          turn: nextTurn,
          lastEvent: 'मिलेन — अर्कोको पालो!',
        });
      }
    }, 850);
    return () => clearTimeout(t);
  });

  // AI Bot turn in Solo/AI mode
  useEffect(() => {
    if (mode !== 'ai' || state.winnerSeat !== null || state.turn !== 1 || resolving) return;
    const t = setTimeout(() => {
      const hidden = state.cards.filter((c) => !c.flipped && c.matchedBy === null);
      if (hidden.length < 2) return;
      const c1 = hidden[Math.floor(Math.random() * hidden.length)];
      const rest = hidden.filter((c) => c.id !== c1.id);
      const c2 = rest[Math.floor(Math.random() * rest.length)];
      const matched = c1.pairId === c2.pairId;
      if (matched) {
        const nextCards = state.cards.map((c) =>
          c.id === c1.id || c.id === c2.id ? { ...c, flipped: true, matchedBy: 1 } : c
        );
        const nextScores: [number, number] = [state.scores[0], state.scores[1] + 1];
        const allDone = nextCards.every((c) => c.matchedBy !== null);
        soundFX.playPocket();
        setLocalState({
          ...state,
          cards: nextCards,
          flippedIndices: [],
          scores: nextScores,
          turn: allDone ? 1 : 1,
          winnerSeat: allDone ? (nextScores[0] >= nextScores[1] ? 0 : 1) : null,
          lastFact: CARD_META[c1.pairId].fact,
          lastEvent: `G ले "${CARD_META[c1.pairId].title}" जोडा मिलायो!`,
        });
      } else {
        soundFX.playStep();
        setLocalState({
          ...state,
          cards: state.cards.map((c) => (c.id === c1.id || c.id === c2.id ? { ...c, flipped: true } : c)),
          flippedIndices: [c1.id, c2.id],
          lastEvent: 'G ले कार्ड पल्टायो...',
        });
      }
    }, 650);
    return () => clearTimeout(t);
  }, [mode, state, resolving]);

  const handleCardTap = (idx: number) => {
    if (!isMyTurn || busy || resolving) return;
    if (state.flippedIndices.length >= 2) return;
    const card = state.cards[idx];
    if (!card || card.flipped || card.matchedBy !== null) return;

    soundFX.playStep();
    triggerHaptic('light');
    const nextFlipped = [...state.flippedIndices, idx];
    let nextCards = state.cards.map((c, i) => (i === idx ? { ...c, flipped: true } : c));

    if (nextFlipped.length === 2) {
      const first = nextCards[nextFlipped[0]];
      const second = nextCards[nextFlipped[1]];
      if (first.pairId === second.pairId) {
        soundFX.playPocket();
        triggerHaptic('success');
        nextCards = nextCards.map((c, i) =>
          i === nextFlipped[0] || i === nextFlipped[1] ? { ...c, matchedBy: mySeat } : c
        );
        const nextScores: [number, number] = [...state.scores] as [number, number];
        nextScores[mySeat] += 1;
        const allDone = nextCards.every((c) => c.matchedBy !== null);
        const winnerSeat = allDone ? (nextScores[0] >= nextScores[1] ? 0 : 1) : null;
        void commitState({
          ...state,
          cards: nextCards,
          flippedIndices: [],
          scores: nextScores,
          winnerSeat,
          lastFact: CARD_META[first.pairId].fact,
          lastEvent: `🎉 "${CARD_META[first.pairId].title}" मिल्यो! बोनस पालो!`,
        });
        return;
      }
    }

    void commitState({
      ...state,
      cards: nextCards,
      flippedIndices: nextFlipped,
      lastEvent: nextFlipped.length === 1 ? 'दोस्रो मिल्ने कार्ड खोज्नुहोस्...' : 'हेर्दै...',
    });
  };

  const p0Name = mode === 'online' ? (room?.players[0]?.displayName || 'खेलाडी १') : 'तपाईं';
  const p1Name = mode === 'online' ? (room?.players[1]?.displayName || 'खेलाडी २') : 'G (AI)';

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-gradient-to-b from-teal-700 via-emerald-800 to-slate-950 text-white">
      <header className="flex shrink-0 items-center justify-between gap-2 bg-black/30 px-3 py-2.5">
        <button type="button" onClick={onExit} className="flex h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 text-xs font-bold cursor-pointer">
          <ArrowLeft className="h-4 w-4" />
          <span>बाहिर</span>
        </button>
        <div className="text-center">
          <h1 className="text-sm font-black text-amber-200">नेपाल खोज · ज्ञान मेमोरी</h1>
          <p className="text-[11px] text-teal-100">{state.lastEvent}</p>
        </div>
        <div className="flex items-center gap-1.5">
          {mode === 'ai' && (
            <button
              type="button"
              onClick={() => {
                scoreClaimedRef.current = false;
                setLocalState(createInitialNepalKhojState());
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

      <div className="grid shrink-0 grid-cols-2 gap-2 px-3 py-2 text-xs">
        <div className={`rounded-2xl border px-3 py-2 ${state.turn === 0 && state.winnerSeat === null ? 'border-amber-300 bg-amber-500/25' : 'border-white/10 bg-white/5'}`}>
          <span className="font-bold">{p0Name}: </span>
          <span className="font-black text-amber-200">{state.scores[0]} जोडा</span>
        </div>
        <div className={`rounded-2xl border px-3 py-2 text-right ${state.turn === 1 && state.winnerSeat === null ? 'border-cyan-300 bg-cyan-500/25' : 'border-white/10 bg-white/5'}`}>
          <span className="font-bold">{p1Name}: </span>
          <span className="font-black text-cyan-200">{state.scores[1]} जोडा</span>
        </div>
      </div>

      {/* Fun Fact Banner */}
      <div className="mx-3 shrink-0 rounded-2xl border border-amber-300/35 bg-amber-500/15 px-3 py-2 text-center text-xs font-bold text-amber-100">
        <Compass className="mr-1 inline h-3.5 w-3.5 text-amber-300" />
        {state.lastFact}
      </div>

      {/* 4x4 Cards */}
      <div className="flex min-h-0 flex-1 items-center justify-center p-3">
        <div className="grid aspect-square w-full max-w-[min(92vw,420px)] grid-cols-4 gap-2.5">
          {state.cards.map((c, idx) => {
            const meta = CARD_META[c.pairId];
            const visible = c.flipped || c.matchedBy !== null;
            return (
              <button
                key={c.id}
                type="button"
                disabled={!isMyTurn || visible || busy}
                onClick={() => handleCardTap(idx)}
                className={`flex flex-col items-center justify-center rounded-2xl border-2 p-1 shadow-lg transition-transform duration-200 cursor-pointer ${
                  visible
                    ? `${meta.bg} border-amber-300 scale-100`
                    : 'border-teal-300/40 bg-gradient-to-br from-teal-600 to-emerald-800 hover:scale-[1.03]'
                } ${c.matchedBy !== null ? 'opacity-85 ring-2 ring-amber-300' : ''}`}
              >
                {visible ? (
                  <>
                    <span className="text-3xl sm:text-4xl">{meta.emoji}</span>
                    <span className="mt-0.5 text-[10px] font-black">{meta.title}</span>
                  </>
                ) : (
                  <span className="text-2xl opacity-75">🇳🇵</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {state.winnerSeat !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xs space-y-4 rounded-3xl border border-amber-300 bg-emerald-950 p-6 text-center shadow-2xl">
            <Trophy className="mx-auto h-12 w-12 text-amber-400" />
            <h2 className="text-xl font-black text-amber-200">
              {state.winnerSeat === mySeat ? 'बधाई छ! नेपाल ज्ञान च्याम्पियन!' : `${p1Name} विजयी!`}
            </h2>
            <p className="text-xs text-teal-100">
              {p0Name}: {state.scores[0]} जोडा · {p1Name}: {state.scores[1]} जोडा
            </p>
            <div className="flex gap-2">
              {mode === 'ai' && (
                <button
                  type="button"
                  onClick={() => {
                    scoreClaimedRef.current = false;
                    setLocalState(createInitialNepalKhojState());
                  }}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-500 py-3 text-xs font-black text-slate-950 cursor-pointer"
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
