import React, { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { ArrowLeft, Crown, History, RotateCcw, Sparkles, Trophy } from 'lucide-react';
import type { GameRoom, PlayMode, UserProfile } from '../../types/game';
import {
  createInitialCallBreakState,
  dealCallBreakHands,
  type CallBreakCard,
  type CallBreakPlayedCard,
  type CardSuit,
  type InitialCallBreakState,
} from '../../lib/gameInitialStates';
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

const SUIT_SYMBOL: Record<CardSuit, string> = { S: '♠', H: '♥', C: '♣', D: '♦' };
const SUIT_NAME_NE: Record<CardSuit, string> = { S: 'हुकुम', H: 'पान', C: 'चिडी', D: 'इँट' };

function formatRank(rank: number): string {
  if (rank === 14) return 'A';
  if (rank === 13) return 'K';
  if (rank === 12) return 'Q';
  if (rank === 11) return 'J';
  return String(rank);
}

function sameCard(a: CallBreakCard, b: CallBreakCard): boolean {
  return a.suit === b.suit && a.rank === b.rank;
}

export function getLegalCallBreakCards(
  hand: CallBreakCard[],
  trick: CallBreakPlayedCard[]
): CallBreakCard[] {
  if (!hand.length) return [];
  if (!trick.length) return hand;

  const leadSuit = trick[0].card.suit;
  const leadCardsInHand = hand.filter((c) => c.suit === leadSuit);
  const spadesInTrick = trick.filter((t) => t.card.suit === 'S');
  const maxSpadeInTrick = spadesInTrick.length
    ? Math.max(...spadesInTrick.map((t) => t.card.rank))
    : 0;

  if (leadCardsInHand.length > 0) {
    if (leadSuit === 'S') {
      const higher = leadCardsInHand.filter((c) => c.rank > maxSpadeInTrick);
      return higher.length > 0 ? higher : leadCardsInHand;
    }
    if (spadesInTrick.length > 0) {
      return leadCardsInHand;
    }
    const maxLeadInTrick = Math.max(
      ...trick.filter((t) => t.card.suit === leadSuit).map((t) => t.card.rank)
    );
    const higher = leadCardsInHand.filter((c) => c.rank > maxLeadInTrick);
    return higher.length > 0 ? higher : leadCardsInHand;
  }

  const spadesInHand = hand.filter((c) => c.suit === 'S');
  if (spadesInHand.length > 0) {
    if (spadesInTrick.length === 0) {
      return spadesInHand;
    }
    const higherSpades = spadesInHand.filter((c) => c.rank > maxSpadeInTrick);
    if (higherSpades.length > 0) {
      return higherSpades;
    }
  }

  return hand;
}

export function determineCallBreakTrickWinner(trick: CallBreakPlayedCard[]): number {
  if (!trick.length) return 0;
  const spades = trick.filter((t) => t.card.suit === 'S');
  if (spades.length > 0) {
    let best = spades[0];
    for (const s of spades) {
      if (s.card.rank > best.card.rank) best = s;
    }
    return best.seat;
  }
  const leadSuit = trick[0].card.suit;
  const leadPlays = trick.filter((t) => t.card.suit === leadSuit);
  let best = leadPlays[0];
  for (const p of leadPlays) {
    if (p.card.rank > best.card.rank) best = p;
  }
  return best.seat;
}

function estimateAiBid(hand: CallBreakCard[]): number {
  let est = 0;
  const spades = hand.filter((c) => c.suit === 'S').sort((a, b) => b.rank - a.rank);
  for (const s of spades) {
    if (s.rank === 14) est += 1.0;
    else if (s.rank === 13) est += 0.9;
    else if (s.rank >= 11) est += 0.65;
    else if (s.rank >= 8) est += 0.35;
    else est += 0.15;
  }
  for (const suit of ['H', 'D', 'C'] as CardSuit[]) {
    const sc = hand.filter((c) => c.suit === suit);
    if (sc.some((c) => c.rank === 14)) est += 0.9;
    if (sc.some((c) => c.rank === 13) && sc.length >= 2) est += 0.6;
    if (sc.length <= 1 && spades.length >= 2) est += 0.55;
  }
  return Math.max(1, Math.min(8, Math.round(est)));
}

function chooseAiCard(
  hand: CallBreakCard[],
  trick: CallBreakPlayedCard[],
  seat: number,
  bids: Array<number | null>,
  tricksWon: number[]
): CallBreakCard {
  const legal = getLegalCallBreakCards(hand, trick);
  if (legal.length === 1) return legal[0];

  const needMore = (tricksWon[seat] || 0) < (bids[seat] ?? 1);
  if (trick.length === 0) {
    const highNonSpade = legal
      .filter((c) => c.suit !== 'S' && c.rank >= 13)
      .sort((a, b) => b.rank - a.rank);
    if (needMore && highNonSpade.length > 0) return highNonSpade[0];
    const aceSpade = legal.find((c) => c.suit === 'S' && c.rank === 14);
    if (needMore && aceSpade) return aceSpade;
    return [...legal].sort((a, b) => {
      if (a.suit === 'S' && b.suit !== 'S') return 1;
      if (b.suit === 'S' && a.suit !== 'S') return -1;
      return a.rank - b.rank;
    })[0];
  }

  // Filter winning legal cards
  const winning = legal.filter((c) => {
    const simulated = [...trick, { seat, card: c }];
    return determineCallBreakTrickWinner(simulated) === seat;
  });

  if (winning.length > 0) {
    // Win with the lowest winning card (save Aces/high Spades)
    return [...winning].sort((a, b) => {
      if (a.suit === 'S' && b.suit !== 'S') return 1;
      if (b.suit === 'S' && a.suit !== 'S') return -1;
      return a.rank - b.rank;
    })[0];
  }

  // Dump lowest non-spade card
  return [...legal].sort((a, b) => {
    if (a.suit === 'S' && b.suit !== 'S') return 1;
    if (b.suit === 'S' && a.suit !== 'S') return -1;
    return a.rank - b.rank;
  })[0];
}

function computeRoundScore(bid: number, won: number): number {
  if (won >= bid) {
    return Number((bid + (won - bid) * 0.1).toFixed(1));
  }
  return -bid;
}

const AI_SEAT_NAMES = ['तपाईं', 'रमेश AI', 'सीता AI', 'बिक्रम AI'];

export const CallBreakGame: React.FC<Props> = ({
  mode,
  room,
  currentUser,
  onExit,
  onScoreSaved,
  onSendInGameChat,
}) => {
  const [localState, setLocalState] = useState<InitialCallBreakState>(() => {
    const saved = loadAiGameState<InitialCallBreakState>('call_break');
    return saved && Array.isArray(saved.hands) && saved.hands.length === 4
      ? saved
      : createInitialCallBreakState(5);
  });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [showScoreboard, setShowScoreboard] = useState(false);
  const [showLastTrick, setShowLastTrick] = useState(false);
  const [trickRevealPause, setTrickRevealPause] = useState(false);
  const aiLock = useRef(false);
  const scoreLock = useRef(mode === 'ai' && localState.phase === 'finished');

  const state: InitialCallBreakState = useMemo(() => {
    if (
      mode === 'online' &&
      room?.gameState &&
      Array.isArray((room.gameState as unknown as InitialCallBreakState).hands)
    ) {
      return room.gameState as unknown as InitialCallBreakState;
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

  const seatNames = useMemo(() => {
    if (mode === 'ai') {
      return [currentUser?.displayName || AI_SEAT_NAMES[0], AI_SEAT_NAMES[1], AI_SEAT_NAMES[2], AI_SEAT_NAMES[3]];
    }
    return [0, 1, 2, 3].map(
      (idx) => room?.players.find((p) => p.seatIndex === idx)?.displayName || `खेलाडी ${idx + 1}`
    );
  }, [mode, room, currentUser?.displayName]);

  useEffect(() => {
    if (mode === 'ai') {
      saveAiGameState('call_break', localState);
    }
  }, [mode, localState]);

  const isMyTurn =
    !isSpectator &&
    !trickRevealPause &&
    mySeat >= 0 &&
    (state.phase === 'bid' || state.phase === 'play') &&
    state.turnSeat === mySeat;

  const myHand = state.hands[effectiveSeat] || [];
  const legalCards = useMemo(() => {
    if (state.phase !== 'play' || !isMyTurn) return [];
    return getLegalCallBreakCards(myHand, state.trick);
  }, [state.phase, isMyTurn, myHand, state.trick]);

  const commitState = async (
    nextState: InitialCallBreakState,
    winnerSeat: number | null = null
  ) => {
    if (mode === 'ai') {
      setLocalState(nextState);
      return;
    }
    if (!room || !currentUser || busy || isSpectator) return;
    setBusy(true);
    setNotice('');
    try {
      const winner =
        winnerSeat === null ? null : room.players.find((p) => p.seatIndex === winnerSeat) || null;
      await submitRoomMove({
        roomId: room.id,
        moveCount: room.moveCount + 1,
        currentTurnSeat: nextState.turnSeat,
        gameState: nextState as unknown as Record<string, unknown>,
        winnerUid: winner?.uid,
        winnerName: winner?.displayName,
      });
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'चाल सुरक्षित गर्न सकिएन।');
    } finally {
      setBusy(false);
    }
  };

  const applyBid = async (seat: number, bidVal: number, baseState: InitialCallBreakState) => {
    const nextBids = [...baseState.bids];
    nextBids[seat] = bidVal;
    const allBid = nextBids.every((b) => b !== null);
    const nextDealer = baseState.dealerSeat;
    const firstLeader = (nextDealer + 1) % 4;
    const nextTurn = allBid ? firstLeader : (seat + 1) % 4;

    soundFX.playStep();
    triggerHaptic('light');

    const nextState: InitialCallBreakState = {
      ...baseState,
      bids: nextBids,
      phase: allBid ? 'play' : 'bid',
      turnSeat: nextTurn,
      lastEvent: allBid
        ? `सबैले बोलिसके — ${seatNames[firstLeader]} ले तास फ्याँक्नुहुन्छ!`
        : `${seatNames[seat]} ले ${bidVal} हात बोल्नुभयो। अब ${seatNames[nextTurn]} को पालो।`,
    };
    await commitState(nextState, null);
  };

  const applyCardPlay = async (
    seat: number,
    card: CallBreakCard,
    baseState: InitialCallBreakState
  ) => {
    const hand = baseState.hands[seat] || [];
    const legal = getLegalCallBreakCards(hand, baseState.trick);
    if (!legal.some((c) => sameCard(c, card))) {
      setNotice('कॉल ब्रेक नियमअनुसार मिल्ने तास मात्र फ्याँक्नुहोस्!');
      return;
    }

    const nextHands = baseState.hands.map((h, idx) =>
      idx === seat ? h.filter((c) => !sameCard(c, card)) : h
    );
    const nextTrick: CallBreakPlayedCard[] = [...baseState.trick, { seat, card }];
    soundFX.playPlace();
    triggerHaptic('light');

    if (nextTrick.length < 4) {
      const nextTurn = (seat + 1) % 4;
      const nextState: InitialCallBreakState = {
        ...baseState,
        hands: nextHands,
        trick: nextTrick,
        turnSeat: nextTurn,
        lastEvent: `${seatNames[seat]} ले ${SUIT_SYMBOL[card.suit]}${formatRank(card.rank)} फ्याँक्नुभयो।`,
      };
      await commitState(nextState, null);
      return;
    }

    // Completed 4-card trick
    const winner = determineCallBreakTrickWinner(nextTrick);
    const nextTricksWon = [...baseState.tricksWon];
    nextTricksWon[winner] = (nextTricksWon[winner] || 0) + 1;
    const roundFinished = nextHands[0].length === 0;

    if (mode === 'ai') {
      // Briefly show all 4 cards in the center before resolving trick
      setLocalState({
        ...baseState,
        hands: nextHands,
        trick: nextTrick,
        tricksWon: nextTricksWon,
        lastTrick: nextTrick,
        lastTrickWinner: winner,
        lastEvent: `${seatNames[winner]} ले यो हात जित्नुभयो!`,
      });
      setTrickRevealPause(true);
      window.setTimeout(() => {
        setTrickRevealPause(false);
        if (!roundFinished) {
          setLocalState((curr) => ({
            ...curr,
            trick: [],
            turnSeat: winner,
            lastEvent: `${seatNames[winner]} ले नयाँ हात सुरु गर्नुहुन्छ।`,
          }));
        } else {
          finalizeRound(baseState, nextHands, nextTricksWon, nextTrick, winner);
        }
      }, 900);
      return;
    }

    // Online: commit atomically so everyone stays synced; show `lastTrick` banner cleanly
    if (!roundFinished) {
      const nextState: InitialCallBreakState = {
        ...baseState,
        hands: nextHands,
        tricksWon: nextTricksWon,
        trick: [],
        lastTrick: nextTrick,
        lastTrickWinner: winner,
        turnSeat: winner,
        lastEvent: `${seatNames[winner]} ले हात जित्नुभयो र अर्को तास फ्याँक्नुहुन्छ।`,
      };
      await commitState(nextState, null);
    } else {
      await finalizeRound(baseState, nextHands, nextTricksWon, nextTrick, winner);
    }
  };

  const finalizeRound = async (
    baseState: InitialCallBreakState,
    nextHands: CallBreakCard[][],
    nextTricksWon: number[],
    lastTrick: CallBreakPlayedCard[],
    lastTrickWinner: number
  ) => {
    const roundScoreRow = [0, 1, 2, 3].map((i) =>
      computeRoundScore(baseState.bids[i] ?? 1, nextTricksWon[i] || 0)
    );
    const totalScores = [0, 1, 2, 3].map((i) =>
      Number(((baseState.scores[i] || 0) + roundScoreRow[i]).toFixed(1))
    );
    const allRoundScores = [...baseState.roundScores, roundScoreRow];
    const matchFinished = baseState.round >= baseState.totalRounds;

    let winnerSeat: number | null = null;
    if (matchFinished) {
      let bestSeat = 0;
      for (let i = 1; i < 4; i++) {
        if (totalScores[i] > totalScores[bestSeat]) bestSeat = i;
      }
      winnerSeat = bestSeat;
    }

    const nextState: InitialCallBreakState = {
      ...baseState,
      hands: nextHands,
      tricksWon: nextTricksWon,
      trick: [],
      lastTrick,
      lastTrickWinner,
      scores: totalScores,
      roundScores: allRoundScores,
      phase: matchFinished ? 'finished' : 'round_summary',
      turnSeat: (baseState.dealerSeat + 1) % 4,
      winnerSeat,
      lastEvent: matchFinished
        ? `🏆 ${seatNames[winnerSeat!]} ले ${totalScores[winnerSeat!]} अङ्कसहित कॉल ब्रेक जित्नुभयो!`
        : `चरण ${baseState.round} सम्पन्न! अर्को चरणका लागि तयार हुनुहोस्।`,
    };
    await commitState(nextState, winnerSeat);
  };

  const handleStartNextRound = async () => {
    if (state.phase !== 'round_summary') return;
    if (mode === 'online' && effectiveSeat !== 0) return;
    const nextDealer = (state.dealerSeat + 1) % 4;
    const nextFirst = (nextDealer + 1) % 4;
    const now = Date.now();
    const nextState: InitialCallBreakState = {
      ...state,
      round: state.round + 1,
      phase: 'bid',
      dealerSeat: nextDealer,
      turnSeat: nextFirst,
      hands: dealCallBreakHands(now),
      bids: [null, null, null, null],
      tricksWon: [0, 0, 0, 0],
      trick: [],
      lastTrick: [],
      lastTrickWinner: null,
      lastEvent: `चरण ${state.round + 1} · ${seatNames[nextFirst]} बाट बोल सुरु भयो।`,
    };
    await commitState(nextState, null);
  };

  const handleResetAi = () => {
    scoreLock.current = false;
    setTrickRevealPause(false);
    setLocalState(createInitialCallBreakState(5, Date.now()));
    soundFX.playStep();
  };

  // AI Turn Driver (Seats 1, 2, 3 in Solo AI mode)
  useEffect(() => {
    if (mode !== 'ai') return;
    if (trickRevealPause) return;
    if (state.phase !== 'bid' && state.phase !== 'play') return;
    if (state.turnSeat === 0) return;
    if (aiLock.current) return;

    aiLock.current = true;
    const timer = window.setTimeout(() => {
      try {
        const seat = state.turnSeat;
        if (state.phase === 'bid') {
          const bidVal = estimateAiBid(state.hands[seat] || []);
          void applyBid(seat, bidVal, state);
        } else if (state.phase === 'play') {
          const card = chooseAiCard(
            state.hands[seat] || [],
            state.trick,
            seat,
            state.bids,
            state.tricksWon
          );
          if (card) {
            void applyCardPlay(seat, card, state);
          }
        }
      } finally {
        aiLock.current = false;
      }
    }, 680);

    return () => {
      window.clearTimeout(timer);
      aiLock.current = false;
    };
  }, [mode, trickRevealPause, state]);

  // Score saving & Victory confetti
  useEffect(() => {
    if (state.phase !== 'finished' || state.winnerSeat === null) return;
    const iWon = !isSpectator && mySeat >= 0 && state.winnerSeat === mySeat;
    if (iWon) {
      soundFX.playWin();
      triggerHaptic('heavy');
      void confetti({ particleCount: 95, spread: 75, origin: { y: 0.6 } });
    }
    if (!scoreLock.current && currentUser && !isSpectator && mySeat >= 0) {
      scoreLock.current = true;
      void recordMatchResult({
        uid: currentUser.uid,
        gameType: 'call_break',
        won: iWon,
        roomId: mode === 'online' ? room?.id : undefined,
      })
        .then(() => onScoreSaved?.())
        .catch(() => {});
    }
  }, [state.phase, state.winnerSeat, isSpectator, mySeat, currentUser, mode, room?.id, onScoreSaved]);

  // Relative seat ordering around table: Bottom = effectiveSeat, Left = +1, Top = +2, Right = +3
  const leftSeat = (effectiveSeat + 1) % 4;
  const topSeat = (effectiveSeat + 2) % 4;
  const rightSeat = (effectiveSeat + 3) % 4;

  const renderSeatPill = (seatIdx: number, compact = false) => {
    const active = (state.phase === 'bid' || state.phase === 'play') && state.turnSeat === seatIdx;
    const bid = state.bids[seatIdx];
    const won = state.tricksWon[seatIdx] || 0;
    const total = state.scores[seatIdx] || 0;
    return (
      <div
        className={`flex items-center gap-2 rounded-2xl border px-2.5 py-1.5 backdrop-blur transition ${
          active
            ? 'border-amber-400 bg-amber-500/20 shadow-[0_0_16px_rgba(251,191,36,0.28)]'
            : 'border-white/10 bg-black/40'
        }`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-1 text-[11px] font-bold text-white">
            <span className="max-w-[76px] truncate">{seatNames[seatIdx]}</span>
            {active && <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-amber-400" />}
          </div>
          <div className="flex items-center gap-1.5 text-[10px] font-mono text-emerald-200/85">
            <span>बोल: {bid ?? '-'}</span>
            <span>·</span>
            <span>जित: {won}</span>
            {!compact && (
              <>
                <span>·</span>
                <span className="text-amber-300">{total}</span>
              </>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderPlayedCard = (card: CallBreakCard, highlight = false, size: 'sm' | 'md' = 'md') => {
    const isRed = card.suit === 'H' || card.suit === 'D';
    return (
      <div
        className={`flex flex-col justify-between rounded-xl border bg-[#FAF8F2] shadow-lg select-none ${
          size === 'sm' ? 'h-16 w-11 p-1' : 'h-[76px] w-[54px] p-1.5'
        } ${highlight ? 'border-amber-400 ring-2 ring-amber-400/50' : 'border-slate-300'}`}
      >
        <div
          className={`flex items-center justify-between text-xs font-black leading-none ${
            isRed ? 'text-rose-600' : 'text-slate-900'
          }`}
        >
          <span>{formatRank(card.rank)}</span>
          <span>{SUIT_SYMBOL[card.suit]}</span>
        </div>
        <div
          className={`text-center text-xl leading-none ${
            isRed ? 'text-rose-600' : 'text-slate-900'
          }`}
        >
          {SUIT_SYMBOL[card.suit]}
        </div>
        <div
          className={`rotate-180 text-left text-[10px] font-black leading-none ${
            isRed ? 'text-rose-600' : 'text-slate-900'
          }`}
        >
          {formatRank(card.rank)}
        </div>
      </div>
    );
  };

  const trickBySeat = (seatIdx: number) =>
    state.trick.find((t) => t.seat === seatIdx)?.card || null;

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto bg-gradient-to-b from-[#071A13] via-[#08261B] to-[#05120D] text-white">
      {/* Compact Header */}
      <header className="flex items-center justify-between gap-2 border-b border-emerald-400/15 bg-black/30 px-3 py-2.5 pt-[max(0.6rem,env(safe-area-inset-top))] backdrop-blur">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onExit}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-white/10 text-white hover:bg-white/20"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <div className="flex items-center gap-1.5 text-sm font-black tracking-tight text-white">
              <span>♠ कॉल ब्रेक</span>
              <span className="rounded-md bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                राउन्ड {state.round}/{state.totalRounds}
              </span>
            </div>
            <div className="text-[10px] text-emerald-200/75">
              {isSpectator
                ? '👁️ दर्शक मोड'
                : mode === 'online'
                ? '४ खेलाडी अनलाइन टेबल'
                : 'एकल अभ्यास (३ AI सँग)'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {state.lastTrick.length === 4 && (
            <button
              type="button"
              onClick={() => setShowLastTrick((p) => !p)}
              className="flex h-9 items-center gap-1 rounded-xl border border-white/15 bg-white/10 px-2.5 text-[11px] font-semibold text-slate-200 hover:bg-white/20"
            >
              <History className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">अघिल्लो</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowScoreboard((p) => !p)}
            className="flex h-9 items-center gap-1 rounded-xl border border-amber-400/30 bg-amber-500/15 px-2.5 text-[11px] font-bold text-amber-200 hover:bg-amber-500/25"
          >
            <Trophy className="h-3.5 w-3.5" />
            <span>तालिका</span>
          </button>
          {mode === 'ai' && (
            <button
              type="button"
              onClick={handleResetAi}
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

      {/* Main Felt Arena */}
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-between gap-2 p-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {/* Top Banner Event */}
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-400/20 bg-black/35 px-3 py-1.5 text-xs">
          <span className="truncate text-emerald-100">{notice || state.lastEvent}</span>
          <span className="shrink-0 rounded-full bg-slate-900/90 px-2 py-0.5 text-[10px] font-bold text-amber-300 border border-amber-400/30">
            ♠ हुकुम Trump
          </span>
        </div>

        {/* Felt Table */}
        <div className="relative flex flex-1 min-h-[265px] flex-col justify-between rounded-[28px] border-2 border-amber-500/30 bg-[radial-gradient(circle_at_50%_48%,#115137_0%,#0B3826_58%,#062016_100%)] p-3 shadow-[inset_0_0_50px_rgba(0,0,0,0.45)]">
          {/* Top Seat */}
          <div className="flex justify-center">{renderSeatPill(topSeat)}</div>

          {/* Middle Row: Left Seat + Center Trick / Bid + Right Seat */}
          <div className="flex items-center justify-between gap-1.5 my-2">
            <div>{renderSeatPill(leftSeat, true)}</div>

            {/* Center Trick Cross or Bidding Box */}
            <div className="flex flex-1 flex-col items-center justify-center min-h-[155px]">
              {state.phase === 'bid' ? (
                isMyTurn ? (
                  <div className="w-full max-w-[260px] rounded-2xl border border-amber-400/40 bg-[#0A1E17]/95 p-3 text-center shadow-2xl">
                    <div className="mb-2 text-xs font-bold text-amber-200">
                      तपाईं कति हात जित्नुहुन्छ? (Call)
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                        <button
                          key={n}
                          type="button"
                          disabled={busy}
                          onClick={() => void applyBid(effectiveSeat, n, state)}
                          className="h-9 rounded-xl border border-amber-400/30 bg-amber-500/15 text-sm font-black text-amber-200 transition hover:bg-amber-400 hover:text-slate-950 active:scale-95"
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-white/15 bg-black/45 px-4 py-3 text-center text-xs text-emerald-100">
                    <Sparkles className="mx-auto mb-1 h-4 w-4 text-amber-300" />
                    <span>{seatNames[state.turnSeat]} ले बोल छान्दै हुनुहुन्छ...</span>
                  </div>
                )
              ) : state.phase === 'round_summary' ? (
                <div className="w-full max-w-[270px] rounded-2xl border border-amber-400/40 bg-[#091812]/95 p-3.5 text-center shadow-2xl">
                  <div className="text-sm font-black text-amber-300">
                    चरण {state.round} नतिजा
                  </div>
                  <div className="mt-2 space-y-1 text-xs">
                    {[0, 1, 2, 3].map((idx) => {
                      const rs = state.roundScores[state.roundScores.length - 1]?.[idx] ?? 0;
                      return (
                        <div
                          key={idx}
                          className="flex items-center justify-between rounded-lg bg-white/[0.05] px-2.5 py-1"
                        >
                          <span className="truncate font-semibold text-white">{seatNames[idx]}</span>
                          <span className="font-mono text-[11px] text-slate-300">
                            {state.tricksWon[idx]}/{state.bids[idx]}
                          </span>
                          <span
                            className={`font-mono font-bold ${
                              rs >= 0 ? 'text-emerald-300' : 'text-rose-300'
                            }`}
                          >
                            {rs >= 0 ? `+${rs}` : rs}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  {(mode === 'ai' || effectiveSeat === 0) && !isSpectator ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleStartNextRound()}
                      className="mt-3 h-10 w-full rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 text-xs font-black text-slate-950 shadow hover:brightness-110"
                    >
                      चरण {state.round + 1} सुरु गर्नुहोस् ▶
                    </button>
                  ) : (
                    <p className="mt-2.5 text-[11px] text-slate-300">
                      Host ले अर्को चरण सुरु गर्दै हुनुहुन्छ...
                    </p>
                  )}
                </div>
              ) : state.phase === 'finished' ? (
                <div className="w-full max-w-[270px] rounded-2xl border border-amber-400/50 bg-[#0A1912]/95 p-4 text-center shadow-2xl">
                  <Crown className="mx-auto mb-1.5 h-8 w-8 text-amber-400" />
                  <div className="text-base font-black text-amber-300">
                    {state.winnerSeat !== null ? `${seatNames[state.winnerSeat]} विजयी!` : 'खेल समाप्त'}
                  </div>
                  <div className="mt-2.5 space-y-1 text-xs">
                    {[0, 1, 2, 3]
                      .slice()
                      .sort((a, b) => (state.scores[b] || 0) - (state.scores[a] || 0))
                      .map((idx, rankIdx) => (
                        <div
                          key={idx}
                          className={`flex items-center justify-between rounded-lg px-2.5 py-1 ${
                            idx === state.winnerSeat
                              ? 'bg-amber-500/20 text-amber-200 font-bold'
                              : 'bg-white/[0.04] text-slate-200'
                          }`}
                        >
                          <span>
                            {rankIdx + 1}. {seatNames[idx]}
                          </span>
                          <span className="font-mono">{state.scores[idx]}</span>
                        </div>
                      ))}
                  </div>
                  <div className="mt-3 flex gap-2">
                    {mode === 'ai' && (
                      <button
                        type="button"
                        onClick={handleResetAi}
                        className="h-9 flex-1 rounded-xl bg-emerald-500 text-xs font-bold text-slate-950"
                      >
                        फेरि खेल्नुहोस्
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onExit}
                      className="h-9 flex-1 rounded-xl border border-white/20 bg-white/10 text-xs font-bold text-white"
                    >
                      बाहिरिनुहोस्
                    </button>
                  </div>
                </div>
              ) : (
                /* Active 4-card trick cross */
                <div className="grid grid-cols-3 grid-rows-3 items-center justify-items-center gap-1.5">
                  <div className="col-start-2 row-start-1">
                    {trickBySeat(topSeat) ? (
                      renderPlayedCard(
                        trickBySeat(topSeat)!,
                        state.trick.length === 4 && state.lastTrickWinner === topSeat,
                        'sm'
                      )
                    ) : (
                      <div className="h-16 w-11 rounded-xl border border-dashed border-white/15 bg-black/15" />
                    )}
                  </div>
                  <div className="col-start-1 row-start-2">
                    {trickBySeat(leftSeat) ? (
                      renderPlayedCard(
                        trickBySeat(leftSeat)!,
                        state.trick.length === 4 && state.lastTrickWinner === leftSeat,
                        'sm'
                      )
                    ) : (
                      <div className="h-16 w-11 rounded-xl border border-dashed border-white/15 bg-black/15" />
                    )}
                  </div>
                  <div className="col-start-2 row-start-2 flex flex-col items-center justify-center text-[10px] text-emerald-200/75">
                    {state.trick.length > 0 && (
                      <span className="rounded-full bg-black/45 px-2 py-0.5">
                        {SUIT_SYMBOL[state.trick[0].card.suit]} {SUIT_NAME_NE[state.trick[0].card.suit]}
                      </span>
                    )}
                  </div>
                  <div className="col-start-3 row-start-2">
                    {trickBySeat(rightSeat) ? (
                      renderPlayedCard(
                        trickBySeat(rightSeat)!,
                        state.trick.length === 4 && state.lastTrickWinner === rightSeat,
                        'sm'
                      )
                    ) : (
                      <div className="h-16 w-11 rounded-xl border border-dashed border-white/15 bg-black/15" />
                    )}
                  </div>
                  <div className="col-start-2 row-start-3">
                    {trickBySeat(effectiveSeat) ? (
                      renderPlayedCard(
                        trickBySeat(effectiveSeat)!,
                        state.trick.length === 4 && state.lastTrickWinner === effectiveSeat,
                        'sm'
                      )
                    ) : (
                      <div className="h-16 w-11 rounded-xl border border-dashed border-white/15 bg-black/15" />
                    )}
                  </div>
                </div>
              )}
            </div>

            <div>{renderSeatPill(rightSeat, true)}</div>
          </div>

          {/* Bottom My Info */}
          <div className="flex items-center justify-between gap-2">
            {renderSeatPill(effectiveSeat)}
            {isMyTurn && state.phase === 'play' && (
              <span className="rounded-full bg-amber-400 px-3 py-1 text-[11px] font-black text-slate-950 shadow">
                तपाईंको पालो — हरियो तास छान्नुहोस्
              </span>
            )}
          </div>
        </div>

        {/* Player's Hand */}
        {!isSpectator && (
          <div className="rounded-2xl border border-white/10 bg-black/45 px-2.5 py-2.5">
            <div className="mb-1.5 flex items-center justify-between px-1 text-[11px] text-emerald-200/80">
              <span>तपाईंको हात ({myHand.length} तास)</span>
              <span>बोलेको: {state.bids[effectiveSeat] ?? '-'} · जितेको: {state.tricksWon[effectiveSeat] || 0}</span>
            </div>
            <div className="flex items-end gap-1 overflow-x-auto pb-1 pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {myHand.map((card) => {
                const isRed = card.suit === 'H' || card.suit === 'D';
                const canPlay =
                  state.phase === 'play' &&
                  isMyTurn &&
                  !busy &&
                  legalCards.some((c) => sameCard(c, card));
                const dimCard = state.phase === 'play' && isMyTurn && !canPlay;
                return (
                  <button
                    key={`${card.suit}-${card.rank}`}
                    type="button"
                    disabled={!canPlay}
                    onClick={() => void applyCardPlay(effectiveSeat, card, state)}
                    className={`flex h-[84px] w-[54px] shrink-0 flex-col justify-between rounded-xl border bg-[#FAF8F2] p-1.5 shadow-md transition select-none ${
                      canPlay
                        ? '-translate-y-1.5 border-emerald-400 ring-2 ring-emerald-400/50 hover:-translate-y-2.5 active:scale-95 cursor-pointer'
                        : dimCard
                        ? 'border-slate-400/50 opacity-40 cursor-not-allowed'
                        : 'border-slate-300 opacity-95 cursor-default'
                    }`}
                  >
                    <div
                      className={`flex items-center justify-between text-xs font-black leading-none ${
                        isRed ? 'text-rose-600' : 'text-slate-900'
                      }`}
                    >
                      <span>{formatRank(card.rank)}</span>
                      <span>{SUIT_SYMBOL[card.suit]}</span>
                    </div>
                    <div
                      className={`text-center text-2xl leading-none ${
                        isRed ? 'text-rose-600' : 'text-slate-900'
                      }`}
                    >
                      {SUIT_SYMBOL[card.suit]}
                    </div>
                    <div
                      className={`rotate-180 text-left text-[10px] font-black leading-none ${
                        isRed ? 'text-rose-600' : 'text-slate-900'
                      }`}
                    >
                      {formatRank(card.rank)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </main>

      {/* Scoreboard Overlay */}
      {showScoreboard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl border border-amber-400/30 bg-[#0D1E17] p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-black text-amber-300">🏆 कॉल ब्रेक अङ्क तालिका</h3>
              <button
                type="button"
                onClick={() => setShowScoreboard(false)}
                className="rounded-lg bg-white/10 px-2.5 py-1 text-xs text-white"
              >
                बन्द ✕
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-emerald-200/80">
                    <th className="py-2 text-left">राउन्ड</th>
                    {seatNames.map((n, i) => (
                      <th key={i} className="py-2 text-right truncate max-w-[65px]">
                        {n.split(' ')[0]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {state.roundScores.map((row, rIdx) => (
                    <tr key={rIdx} className="border-b border-white/5">
                      <td className="py-1.5 text-slate-300">चरण {rIdx + 1}</td>
                      {row.map((val, i) => (
                        <td
                          key={i}
                          className={`py-1.5 text-right font-mono ${
                            val >= 0 ? 'text-emerald-300' : 'text-rose-300'
                          }`}
                        >
                          {val >= 0 ? `+${val}` : val}
                        </td>
                      ))}
                    </tr>
                  ))}
                  <tr className="font-black text-amber-300">
                    <td className="pt-2">जम्मा</td>
                    {state.scores.map((val, i) => (
                      <td key={i} className="pt-2 text-right font-mono">
                        {val}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Last Trick Overlay */}
      {showLastTrick && state.lastTrick.length === 4 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-3xl border border-emerald-400/30 bg-[#0D1E17] p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">
                पछिल्लो हात ({state.lastTrickWinner !== null ? `${seatNames[state.lastTrickWinner]} विजयी` : ''})
              </h3>
              <button
                type="button"
                onClick={() => setShowLastTrick(false)}
                className="rounded-lg bg-white/10 px-2.5 py-1 text-xs text-white"
              >
                बन्द ✕
              </button>
            </div>
            <div className="flex justify-around gap-2 py-2">
              {state.lastTrick.map((item) => (
                <div key={item.seat} className="flex flex-col items-center gap-1.5">
                  {renderPlayedCard(item.card, item.seat === state.lastTrickWinner, 'sm')}
                  <span className="max-w-[60px] truncate text-[10px] text-slate-300">
                    {seatNames[item.seat].split(' ')[0]}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
