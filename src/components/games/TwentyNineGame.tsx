import React, { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { ArrowLeft, Eye, RotateCcw, Sparkles, Trophy } from 'lucide-react';
import type { GameRoom, PlayMode, UserProfile } from '../../types/game';
import {
  createInitialTwentyNineState,
  createTwentyNineHands,
  type Card29,
  type Suit29,
  type TwentyNineState,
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

const SUIT_SYMBOL: Record<Suit29, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
const SUIT_LABEL: Record<Suit29, string> = { S: 'हुकुम', H: 'पान', D: 'इँट', C: 'चिडिया' };
const RANK_ORDER: Record<number, number> = { 11: 8, 9: 7, 14: 6, 10: 5, 13: 4, 12: 3, 8: 2, 7: 1 };
const RANK_POINTS: Record<number, number> = { 11: 3, 9: 2, 14: 1, 10: 1, 13: 0, 12: 0, 8: 0, 7: 0 };

function rankLabel(rank: number): string {
  if (rank === 11) return 'J';
  if (rank === 12) return 'Q';
  if (rank === 13) return 'K';
  if (rank === 14) return 'A';
  return String(rank);
}

function getPlayable29Cards(hand: Card29[], trick: { seat: number; card: Card29 }[]): Card29[] {
  if (trick.length === 0) return hand;
  const led = trick[0].card.suit;
  const follow = hand.filter((c) => c.suit === led);
  return follow.length > 0 ? follow : hand;
}

function evaluateTrickWinner(
  trick: { seat: number; card: Card29 }[],
  trump: Suit29 | null,
  trumpRevealed: boolean
): number {
  const ledSuit = trick[0].card.suit;
  let win = trick[0];
  for (const entry of trick.slice(1)) {
    const winIsTrump = trumpRevealed && trump && win.card.suit === trump;
    const curIsTrump = trumpRevealed && trump && entry.card.suit === trump;
    if (curIsTrump && !winIsTrump) {
      win = entry;
    } else if (curIsTrump === winIsTrump && entry.card.suit === win.card.suit) {
      if (RANK_ORDER[entry.card.rank] > RANK_ORDER[win.card.rank]) win = entry;
    } else if (!winIsTrump && entry.card.suit === ledSuit && win.card.suit !== ledSuit) {
      win = entry;
    }
  }
  return win.seat;
}

export const TwentyNineGame: React.FC<Props> = ({
  mode,
  room,
  currentUser,
  onExit,
  onScoreSaved,
  onSendInGameChat,
}) => {
  const [localState, setLocalState] = useState<TwentyNineState>(() => {
    const saved = loadAiGameState<TwentyNineState>('twenty_nine');
    return saved && Array.isArray(saved.hands) ? saved : createInitialTwentyNineState();
  });
  const [busy, setBusy] = useState(false);
  const scoreClaimedRef = useRef(false);

  const state: TwentyNineState = useMemo(() => {
    if (mode === 'online' && room?.gameState && Array.isArray((room.gameState as unknown as TwentyNineState).hands)) {
      return room.gameState as unknown as TwentyNineState;
    }
    return localState;
  }, [mode, room, localState]);

  const mySeat = mode === 'online' ? (room?.players.find((p) => p.uid === currentUser?.uid)?.seatIndex ?? 0) : 0;
  const isSpectator = Boolean(mode === 'online' && room && currentUser && !room.playerUids.includes(currentUser.uid));
  const isWaiting = mode === 'online' && room?.status === 'waiting';
  const myTeam = mySeat % 2;

  useEffect(() => {
    if (mode === 'ai') saveAiGameState('twenty_nine', localState);
  }, [mode, localState]);

  useEffect(() => {
    if (state.phase !== 'finished' || state.winnerSeat === null) {
      scoreClaimedRef.current = false;
      return;
    }
    const won = state.winnerSeat % 2 === myTeam;
    if (won) {
      soundFX.playWin();
      confetti({ particleCount: 80, spread: 70, origin: { y: 0.55 } });
    }
    if (!scoreClaimedRef.current && currentUser) {
      scoreClaimedRef.current = true;
      void recordMatchResult({
        uid: currentUser.uid,
        gameType: 'twenty_nine',
        won,
        roomId: mode === 'online' ? room?.id : undefined,
      }).then(() => onScoreSaved?.()).catch(() => {});
    }
  }, [state.phase, state.winnerSeat, myTeam, currentUser, mode, room?.id, onScoreSaved]);

  const commitState = async (next: TwentyNineState) => {
    if (mode === 'ai') {
      setLocalState(next);
      return;
    }
    if (!room) return;
    setBusy(true);
    try {
      const winnerPlayer =
        next.winnerSeat !== null ? room.players.find((p) => p.seatIndex === next.winnerSeat) : undefined;
      await submitRoomMove({
        roomId: room.id,
        moveCount: room.moveCount + 1,
        currentTurnSeat: next.turn,
        gameState: next as unknown as Record<string, unknown>,
        winnerUid: winnerPlayer?.uid,
        winnerName: winnerPlayer?.displayName,
      });
    } catch {
      // ignore conflict
    } finally {
      setBusy(false);
    }
  };

  const applyBid = (seat: number, bidVal: number | 'pass') => {
    const bids = [...state.bids];
    bids[seat] = bidVal;
    const highBid = bidVal === 'pass' ? state.highBid : Math.max(state.highBid, bidVal);
    const bidderSeat = bidVal === 'pass' ? state.bidderSeat : seat;
    const allActed = bids.every((b) => b !== null);

    if (allActed) {
      const finalBidder = bidderSeat ?? 1;
      const finalBid = Math.max(16, highBid);
      const next: TwentyNineState = {
        ...state,
        bids,
        highBid: finalBid,
        bidderSeat: finalBidder,
        phase: 'trump_pick',
        turn: finalBidder,
        lastEvent: `${seatName(finalBidder)} ले ${finalBid} बोल जित्नुभयो — अब लुकेको ट्रम्प छान्नुहोस्!`,
      };
      void commitState(next);
      return;
    }
    let nextTurn = (seat + 1) % 4;
    while (bids[nextTurn] !== null) nextTurn = (nextTurn + 1) % 4;
    void commitState({
      ...state,
      bids,
      highBid,
      bidderSeat,
      turn: nextTurn,
      lastEvent: `${seatName(seat)}: ${bidVal === 'pass' ? 'पास' : `बोल ${bidVal}`}`,
    });
  };

  const applyPickTrump = (suit: Suit29) => {
    const starter = (state.dealerSeat + 1) % 4;
    void commitState({
      ...state,
      trumpSuit: suit,
      trumpRevealed: false,
      phase: 'play',
      turn: starter,
      lastEvent: `ट्रम्प गोप्य राखियो! अब ${seatName(starter)} बाट खेल सुरु।`,
    });
  };

  const applyRevealTrump = () => {
    if (state.trumpRevealed || state.phase !== 'play') return;
    soundFX.playCowrieClatter();
    void commitState({
      ...state,
      trumpRevealed: true,
      lastEvent: `🔓 ट्रम्प खुल्यो: ${SUIT_SYMBOL[state.trumpSuit || 'S']} (${SUIT_LABEL[state.trumpSuit || 'S']})!`,
    });
  };

  const applyPlayCard = (seat: number, card: Card29) => {
    const hand = state.hands[seat];
    const nextHands = state.hands.map((h, idx) =>
      idx === seat ? h.filter((c) => !(c.suit === card.suit && c.rank === card.rank)) : h
    );
    const nextTrick = [...state.trick, { seat, card }];
    soundFX.playPlace();

    if (nextTrick.length < 4) {
      void commitState({
        ...state,
        hands: nextHands,
        trick: nextTrick,
        turn: (seat + 1) % 4,
        lastEvent: `${seatName(seat)} ले ${rankLabel(card.rank)}${SUIT_SYMBOL[card.suit]} चाल्नुभयो`,
      });
      return;
    }

    const winSeat = evaluateTrickWinner(nextTrick, state.trumpSuit, state.trumpRevealed);
    const winTeam = winSeat % 2;
    const trickPts = nextTrick.reduce((s, e) => s + RANK_POINTS[e.card.rank], 0);
    const isLastTrick = nextHands.every((h) => h.length === 0);
    const cardPoints: [number, number] = [...state.cardPoints] as [number, number];
    cardPoints[winTeam] += trickPts + (isLastTrick ? 1 : 0);

    if (!isLastTrick) {
      void commitState({
        ...state,
        hands: nextHands,
        trick: [],
        lastTrick: nextTrick,
        lastTrickWinner: winSeat,
        cardPoints,
        turn: winSeat,
        lastEvent: `${seatName(winSeat)} ले हात जित्नुभयो (+${trickPts} अङ्क)`,
      });
      return;
    }

    const bidderTeam = (state.bidderSeat ?? 0) % 2;
    const madeBid = cardPoints[bidderTeam] >= state.highBid;
    const teamScores: [number, number] = [...state.teamScores] as [number, number];
    teamScores[bidderTeam] += madeBid ? 1 : -1;
    const finished = Math.abs(teamScores[0]) >= 6 || Math.abs(teamScores[1]) >= 6 || state.round >= 4;
    const winnerSeat = finished ? (teamScores[0] >= teamScores[1] ? 0 : 1) : null;

    void commitState({
      ...state,
      hands: nextHands,
      trick: [],
      lastTrick: nextTrick,
      lastTrickWinner: winSeat,
      cardPoints,
      teamScores,
      phase: finished ? 'finished' : 'round_summary',
      turn: (state.dealerSeat + 1) % 4,
      winnerSeat,
      lastEvent: madeBid
        ? `बोल पूरा (${cardPoints[bidderTeam]}/${state.highBid})! टोली ${bidderTeam === 0 ? 'क' : 'ख'} +1`
        : `बोल फेल (${cardPoints[bidderTeam]}/${state.highBid})! टोली ${bidderTeam === 0 ? 'क' : 'ख'} -1`,
    });
  };

  // AI turn automation in Solo/AI mode
  useEffect(() => {
    if (mode !== 'ai' || state.phase === 'finished' || state.phase === 'round_summary') return;
    if (state.turn === 0) return;
    const t = setTimeout(() => {
      const seat = state.turn;
      if (state.phase === 'bid') {
        const pts = state.hands[seat].slice(0, 4).reduce((s, c) => s + RANK_POINTS[c.rank], 0);
        if (pts >= 4 && state.highBid < 19) applyBid(seat, state.highBid + 1);
        else applyBid(seat, 'pass');
      } else if (state.phase === 'trump_pick') {
        const counts: Record<Suit29, number> = { S: 0, H: 0, D: 0, C: 0 };
        state.hands[seat].slice(0, 4).forEach((c) => { counts[c.suit] += 1 + RANK_POINTS[c.rank]; });
        const best = (['S', 'H', 'D', 'C'] as Suit29[]).sort((a, b) => counts[b] - counts[a])[0];
        applyPickTrump(best);
      } else if (state.phase === 'play') {
        const playable = getPlayable29Cards(state.hands[seat], state.trick);
        const sorted = [...playable].sort((a, b) => RANK_ORDER[b.rank] - RANK_ORDER[a.rank]);
        applyPlayCard(seat, sorted[0]);
      }
    }, 600);
    return () => clearTimeout(t);
  });

  const seatName = (s: number) =>
    mode === 'online'
      ? (room?.players.find((p) => p.seatIndex === s)?.displayName || `सिट ${s + 1}`)
      : s === 0
        ? 'तपाईं'
        : s === 2
          ? 'साथी G'
          : `विपक्षी ${s}`;

  const myHand = state.hands[mySeat] || [];
  const visibleHand = state.phase === 'bid' ? myHand.slice(0, 4) : myHand;
  const playable = state.phase === 'play' && state.turn === mySeat ? getPlayable29Cards(myHand, state.trick) : [];
  const canRevealTrump =
    state.phase === 'play' &&
    state.turn === mySeat &&
    !state.trumpRevealed &&
    state.trick.length > 0 &&
    !myHand.some((c) => c.suit === state.trick[0].card.suit);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-gradient-to-b from-[#0f2942] via-[#0b1f33] to-[#06111c] text-white">
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-black/35 px-3 py-2.5">
        <button type="button" onClick={onExit} className="flex h-10 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-bold cursor-pointer">
          <ArrowLeft className="h-4 w-4" />
          <span>बाहिर</span>
        </button>
        <div className="text-center">
          <h1 className="text-sm font-black text-amber-200">२९ तास · चरण {state.round}/4</h1>
          <p className="text-[11px] text-sky-200/80 max-w-[210px] truncate">{state.lastEvent}</p>
        </div>
        <div className="flex items-center gap-1.5">
          {mode === 'ai' && (
            <button
              type="button"
              onClick={() => {
                scoreClaimedRef.current = false;
                setLocalState(createInitialTwentyNineState());
              }}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-white/5 cursor-pointer"
              aria-label="पुनः सुरु"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          )}
          {onSendInGameChat && <InGameChatTrigger onSend={onSendInGameChat} />}
        </div>
      </header>

      {/* Score & Trump Strip */}
      <div className="grid shrink-0 grid-cols-3 gap-2 bg-black/25 px-3 py-2 text-center text-xs">
        <div className="rounded-xl bg-emerald-500/15 px-2 py-1.5">
          <div className="text-[10px] text-emerald-200">हाम्रो जोडी</div>
          <div className="font-black">{state.cardPoints[myTeam]} अङ्क · सेट {state.teamScores[myTeam]}</div>
        </div>
        <div className="rounded-xl bg-amber-500/15 px-2 py-1.5">
          <div className="text-[10px] text-amber-200">बोल / ट्रम्प</div>
          <div className="font-black">
            {state.bidderSeat !== null ? `${state.highBid}` : '—'} ·{' '}
            {state.trumpRevealed && state.trumpSuit ? SUIT_SYMBOL[state.trumpSuit] : state.trumpSuit ? '🔒' : '?'}
          </div>
        </div>
        <div className="rounded-xl bg-rose-500/15 px-2 py-1.5">
          <div className="text-[10px] text-rose-200">विपक्षी जोडी</div>
          <div className="font-black">{state.cardPoints[1 - myTeam]} अङ्क · सेट {state.teamScores[1 - myTeam]}</div>
        </div>
      </div>

      {/* Table Center */}
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-3">
        <div className="relative flex h-52 w-full max-w-md items-center justify-center rounded-full border-4 border-amber-400/25 bg-emerald-950/50 shadow-inner">
          {state.phase === 'bid' && state.turn === mySeat && !isSpectator && !isWaiting ? (
            <div className="space-y-2 p-3 text-center">
              <div className="text-xs font-bold text-amber-200">बोल लगाउनुहोस् (न्यूनतम {Math.max(16, state.highBid + 1)})</div>
              <div className="flex flex-wrap justify-center gap-1.5">
                {[16, 17, 18, 19, 20, 22].filter((v) => v > state.highBid).map((v) => (
                  <button key={v} type="button" disabled={busy} onClick={() => applyBid(mySeat, v)} className="rounded-xl bg-amber-600 px-3 py-2 text-xs font-black text-white cursor-pointer">
                    {v}
                  </button>
                ))}
                <button type="button" disabled={busy} onClick={() => applyBid(mySeat, 'pass')} className="rounded-xl bg-slate-700 px-3 py-2 text-xs font-bold cursor-pointer">
                  पास
                </button>
              </div>
            </div>
          ) : state.phase === 'trump_pick' && state.turn === mySeat && !isSpectator ? (
            <div className="space-y-2 p-3 text-center">
              <div className="text-xs font-bold text-amber-200">लुकेको ट्रम्प (Trump) छान्नुहोस्</div>
              <div className="flex justify-center gap-2">
                {(['S', 'H', 'D', 'C'] as Suit29[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    disabled={busy}
                    onClick={() => applyPickTrump(s)}
                    className={`rounded-2xl bg-white px-4 py-2.5 text-2xl font-black shadow-lg cursor-pointer ${s === 'H' || s === 'D' ? 'text-rose-600' : 'text-slate-900'}`}
                  >
                    {SUIT_SYMBOL[s]}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-2 px-4">
              {state.trick.length === 0 ? (
                <div className="col-span-4 text-center text-xs text-emerald-200/75">
                  {state.phase === 'round_summary' ? 'राउन्ड समाप्त!' : `${seatName(state.turn)} को चाल...`}
                </div>
              ) : (
                state.trick.map((e) => (
                  <div key={e.seat} className="flex flex-col items-center gap-1">
                    <div className={`flex h-16 w-12 flex-col items-center justify-center rounded-xl bg-white font-black shadow-md ${e.card.suit === 'H' || e.card.suit === 'D' ? 'text-rose-600' : 'text-slate-900'}`}>
                      <span className="text-sm">{rankLabel(e.card.rank)}</span>
                      <span className="text-lg">{SUIT_SYMBOL[e.card.suit]}</span>
                    </div>
                    <span className="text-[9px] text-amber-200 truncate max-w-[54px]">{seatName(e.seat)}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {canRevealTrump && (
          <button
            type="button"
            disabled={busy}
            onClick={applyRevealTrump}
            className="flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-black text-slate-950 shadow-lg cursor-pointer"
          >
            <Eye className="h-4 w-4" />
            <span>लुकेको ट्रम्प खोल्नुहोस्</span>
          </button>
        )}

        {state.phase === 'round_summary' && !isSpectator && (
          <button
            type="button"
            onClick={() => {
              const nextDealer = (state.dealerSeat + 1) % 4;
              void commitState({
                ...state,
                round: state.round + 1,
                dealerSeat: nextDealer,
                hands: createTwentyNineHands(Date.now()),
                phase: 'bid',
                turn: (nextDealer + 1) % 4,
                bids: [null, null, null, null],
                highBid: 15,
                bidderSeat: null,
                trumpSuit: null,
                trumpRevealed: false,
                trick: [],
                cardPoints: [0, 0],
                lastEvent: `चरण ${state.round + 1} · नयाँ तास बाँडियो!`,
              });
            }}
            className="rounded-2xl bg-emerald-600 px-5 py-3 text-xs font-black text-white shadow-xl cursor-pointer"
          >
            अर्को राउन्ड सुरु गर्नुहोस् →
          </button>
        )}
      </div>

      {/* Player Hand */}
      {!isSpectator && (
        <div className="shrink-0 border-t border-white/15 bg-black/50 px-2.5 py-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div className="flex justify-center gap-1.5 overflow-x-auto py-1">
            {visibleHand.map((card) => {
              const ok =
                state.phase === 'play' &&
                state.turn === mySeat &&
                playable.some((c) => c.suit === card.suit && c.rank === card.rank);
              const isRed = card.suit === 'H' || card.suit === 'D';
              return (
                <button
                  key={`${card.suit}-${card.rank}`}
                  type="button"
                  disabled={!ok || busy}
                  onClick={() => {
                    triggerHaptic('light');
                    applyPlayCard(mySeat, card);
                  }}
                  className={`flex h-20 w-12 shrink-0 flex-col items-center justify-between rounded-xl border-2 bg-white p-1.5 font-black shadow-lg transition ${
                    ok ? 'border-amber-400 -translate-y-1.5 hover:-translate-y-2.5 cursor-pointer' : 'border-slate-300 opacity-55'
                  } ${isRed ? 'text-rose-600' : 'text-slate-900'}`}
                >
                  <span className="text-xs leading-none">{rankLabel(card.rank)}</span>
                  <span className="text-2xl leading-none">{SUIT_SYMBOL[card.suit]}</span>
                  <span className="text-[9px] font-bold text-slate-400">{RANK_POINTS[card.rank] > 0 ? `+${RANK_POINTS[card.rank]}` : ''}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {state.phase === 'finished' && state.winnerSeat !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xs space-y-4 rounded-3xl border border-amber-400/40 bg-[#0b1f33] p-6 text-center shadow-2xl">
            <Trophy className="mx-auto h-12 w-12 text-amber-400" />
            <h2 className="text-xl font-black text-amber-100">
              {state.winnerSeat % 2 === myTeam ? 'तपाईंको जोडी विजयी!' : 'विपक्षी जोडी विजयी!'}
            </h2>
            <p className="text-xs text-sky-200">
              अन्तिम सेट स्कोर: {state.teamScores[0]} — {state.teamScores[1]}
            </p>
            <div className="flex gap-2">
              {mode === 'ai' && (
                <button
                  type="button"
                  onClick={() => {
                    scoreClaimedRef.current = false;
                    setLocalState(createInitialTwentyNineState());
                  }}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-blue-600 py-3 text-xs font-bold text-white cursor-pointer"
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
