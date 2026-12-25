import React, { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { ArrowLeft, Crown, Sparkles, Trophy } from 'lucide-react';
import type { GameRoom, PlayMode, UserProfile } from '../../types/game';
import { createInitialCheckersState, type CheckersState } from '../../lib/gameInitialStates';
import { recordMatchResult, submitRoomMove } from '../../lib/cloudflareService';
import { loadAiGameState, saveAiGameState } from '../../lib/sessionStorage';
import { soundFX } from '../../lib/sound';
import { triggerHaptic } from '../../lib/haptics';
import { InGameChatTrigger } from '../InGameChatCorner';
import { GameTopMenu } from './GameTopMenu';

interface Props {
  mode: PlayMode;
  room: GameRoom | null;
  currentUser: UserProfile | null;
  onExit: () => void;
  onScoreSaved?: () => void;
  onSendInGameChat?: (text: string) => void;
}

interface MoveOption {
  from: number;
  to: number;
  jumpedIdx: number | null;
}

function getPieceMoves(board: number[], idx: number, seat: number): MoveOption[] {
  const piece = board[idx];
  if (seat === 0 && piece <= 0) return [];
  if (seat === 1 && piece >= 0) return [];
  const isKing = Math.abs(piece) === 2;
  const dirs = isKing
    ? [[-1, -1], [-1, 1], [1, -1], [1, 1]]
    : seat === 0
      ? [[-1, -1], [-1, 1]]
      : [[1, -1], [1, 1]];
  const r = Math.floor(idx / 8);
  const c = idx % 8;
  const jumps: MoveOption[] = [];
  const steps: MoveOption[] = [];

  for (const [dr, dc] of dirs) {
    const nr = r + dr;
    const nc = c + dc;
    if (nr < 0 || nr >= 8 || nc < 0 || nc >= 8) continue;
    const mid = nr * 8 + nc;
    if (board[mid] === 0) {
      steps.push({ from: idx, to: mid, jumpedIdx: null });
    } else if ((seat === 0 && board[mid] < 0) || (seat === 1 && board[mid] > 0)) {
      const jr = r + dr * 2;
      const jc = c + dc * 2;
      if (jr >= 0 && jr < 8 && jc >= 0 && jc < 8 && board[jr * 8 + jc] === 0) {
        jumps.push({ from: idx, to: jr * 8 + jc, jumpedIdx: mid });
      }
    }
  }
  return jumps.length > 0 ? jumps : steps;
}

function getAllLegalMoves(board: number[], seat: number, mustFrom: number | null): MoveOption[] {
  if (mustFrom !== null) {
    return getPieceMoves(board, mustFrom, seat).filter((m) => m.jumpedIdx !== null);
  }
  const all: MoveOption[] = [];
  for (let i = 0; i < 64; i++) {
    all.push(...getPieceMoves(board, i, seat));
  }
  const hasJump = all.some((m) => m.jumpedIdx !== null);
  return hasJump ? all.filter((m) => m.jumpedIdx !== null) : all;
}

function applyCheckersMove(
  state: CheckersState,
  move: MoveOption,
  actorName: string
): CheckersState {
  const nextBoard = [...state.board];
  const seat = state.turn;
  let piece = nextBoard[move.from];
  nextBoard[move.from] = 0;
  const toRow = Math.floor(move.to / 8);
  let crowned = false;
  if (seat === 0 && toRow === 0 && piece === 1) {
    piece = 2;
    crowned = true;
  } else if (seat === 1 && toRow === 7 && piece === -1) {
    piece = -2;
    crowned = true;
  }
  nextBoard[move.to] = piece;
  const nextCaptures: [number, number] = [...state.captures] as [number, number];
  const jumpedList = [...(state.lastMove?.jumped || [])];

  if (move.jumpedIdx !== null) {
    nextBoard[move.jumpedIdx] = 0;
    nextCaptures[seat] += 1;
    jumpedList.push(move.jumpedIdx);
    // Multi-jump check (only if not just newly crowned or allow continuation)
    if (!crowned) {
      const followUps = getPieceMoves(nextBoard, move.to, seat).filter((m) => m.jumpedIdx !== null);
      if (followUps.length > 0) {
        return {
          ...state,
          board: nextBoard,
          captures: nextCaptures,
          mustContinueFrom: move.to,
          lastMove: { from: move.from, to: move.to, jumped: [move.jumpedIdx] },
          lastEvent: `${actorName} ले फड्को मार्नुभयो — दोहोरो शिकार जारी छ!`,
        };
      }
    }
  }

  const nextSeat = seat === 0 ? 1 : 0;
  const oppMoves = getAllLegalMoves(nextBoard, nextSeat, null);
  const winnerSeat = oppMoves.length === 0 ? seat : null;

  return {
    board: nextBoard,
    turn: winnerSeat !== null ? seat : nextSeat,
    mustContinueFrom: null,
    captures: nextCaptures,
    lastMove: { from: move.from, to: move.to, jumped: move.jumpedIdx !== null ? [move.jumpedIdx] : [] },
    winnerSeat,
    lastEvent:
      winnerSeat !== null
        ? `🏆 ${actorName} विजयी हुनुभयो!`
        : crowned
          ? `👑 ${actorName} को गोटी राजा (King) बन्यो!`
          : move.jumpedIdx !== null
            ? `${actorName} ले गोटी पिट्नुभयो!`
            : `${nextSeat === 0 ? 'रातो' : 'गाढा नीलो'} गोटीको पालो।`,
  };
}

export const CheckersGame: React.FC<Props> = ({
  mode,
  room,
  currentUser,
  onExit,
  onScoreSaved,
  onSendInGameChat,
}) => {
  const [localState, setLocalState] = useState<CheckersState>(() => {
    const saved = loadAiGameState<CheckersState>('checkers');
    return saved && Array.isArray(saved.board) && saved.board.length === 64
      ? saved
      : createInitialCheckersState();
  });
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [difficulty, setDifficulty] = useState<'easy' | 'smart'>('smart');
  const scoreClaimedRef = useRef(false);

  const state: CheckersState = useMemo(() => {
    if (mode === 'online' && room?.gameState && Array.isArray((room.gameState as unknown as CheckersState).board)) {
      return room.gameState as unknown as CheckersState;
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
    if (mode === 'ai') saveAiGameState('checkers', localState);
  }, [mode, localState]);

  useEffect(() => {
    if (state.mustContinueFrom !== null && isMyTurn) {
      setSelectedIdx(state.mustContinueFrom);
    } else if (!isMyTurn) {
      setSelectedIdx(null);
    }
  }, [state.mustContinueFrom, state.turn, isMyTurn]);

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
        gameType: 'checkers',
        won: state.winnerSeat === mySeat,
        roomId: mode === 'online' ? room?.id : undefined,
      }).then(() => onScoreSaved?.()).catch(() => {});
    }
  }, [state.winnerSeat, mySeat, currentUser, mode, room?.id, onScoreSaved]);

  // Smart AI Bot for Seat 1
  useEffect(() => {
    if (mode !== 'ai' || state.winnerSeat !== null || state.turn !== 1) return;
    const t = setTimeout(() => {
      const legal = getAllLegalMoves(state.board, 1, state.mustContinueFrom);
      if (legal.length === 0) return;
      let best = legal[0];
      if (difficulty === 'smart') {
        let bestScore = -9999;
        for (const mv of legal) {
          let sc = mv.jumpedIdx !== null ? 50 : 0;
          const r = Math.floor(mv.to / 8);
          const c = mv.to % 8;
          if (r === 7 && Math.abs(state.board[mv.from]) === 1) sc += 30;
          if (c === 0 || c === 7) sc += 8;
          // Check danger after move
          const sim = applyCheckersMove(state, mv, 'G');
          if (sim.winnerSeat === 1) sc += 500;
          else if (sim.turn === 0) {
            const pMoves = getAllLegalMoves(sim.board, 0, null);
            if (pMoves.some((pm) => pm.jumpedIdx !== null)) sc -= 35;
          }
          sc += Math.random() * 6;
          if (sc > bestScore) {
            bestScore = sc;
            best = mv;
          }
        }
      } else {
        best = legal[Math.floor(Math.random() * legal.length)];
      }
      const next = applyCheckersMove(state, best, 'G');
      if (best.jumpedIdx !== null) soundFX.playCapture();
      else soundFX.playPlace();
      setLocalState(next);
    }, 550);
    return () => clearTimeout(t);
  }, [mode, state, difficulty]);

  const legalMoves = useMemo(() => {
    if (!isMyTurn) return [];
    return getAllLegalMoves(state.board, state.turn, state.mustContinueFrom);
  }, [isMyTurn, state.board, state.turn, state.mustContinueFrom]);

  const movableFromSet = useMemo(() => new Set(legalMoves.map((m) => m.from)), [legalMoves]);
  const targetMovesForSelected = useMemo(
    () => (selectedIdx === null ? [] : legalMoves.filter((m) => m.from === selectedIdx)),
    [legalMoves, selectedIdx]
  );

  const commitMove = async (move: MoveOption) => {
    if (busy) return;
    const actorName = mode === 'online' ? (currentUser?.displayName || 'खेलाडी') : 'तपाईं';
    const next = applyCheckersMove(state, move, actorName);
    if (move.jumpedIdx !== null) {
      soundFX.playCapture();
      triggerHaptic('medium');
    } else {
      soundFX.playPlace();
      triggerHaptic('light');
    }
    setSelectedIdx(next.mustContinueFrom);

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
      // ignore conflict; room sync recovers
    } finally {
      setBusy(false);
    }
  };

  const handleCellTap = (idx: number) => {
    if (!isMyTurn || busy) return;
    const targetMove = targetMovesForSelected.find((m) => m.to === idx);
    if (targetMove) {
      void commitMove(targetMove);
      return;
    }
    if (movableFromSet.has(idx)) {
      soundFX.playStep();
      setSelectedIdx(idx);
    }
  };

  const handleRestart = () => {
    if (mode !== 'ai') return;
    triggerHaptic('medium');
    setSelectedIdx(null);
    scoreClaimedRef.current = false;
    setLocalState(createInitialCheckersState());
  };

  const p0Name = mode === 'online' ? (room?.players[0]?.displayName || 'खेलाडी १') : 'तपाईं';
  const p1Name = mode === 'online' ? (room?.players[1]?.displayName || 'खेलाडी २') : 'G (AI)';
  const flipBoard = mode === 'online' && mySeat === 1;
  const rows = flipBoard ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const cols = flipBoard ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-gradient-to-b from-[#1e120a] via-[#170e08] to-[#0d0805] text-amber-50">
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-amber-500/20 bg-black/35 px-3 py-2.5">
        <button
          type="button"
          onClick={onExit}
          className="flex h-10 items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-bold text-amber-100 hover:bg-white/10 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>बाहिर</span>
        </button>
        <div className="text-center">
          <h1 className="text-sm font-black tracking-wide text-amber-200">चेकर्स (Checkers)</h1>
          <p className="text-[11px] text-amber-300/75 truncate max-w-[180px]">{state.lastEvent}</p>
        </div>
        <div className="flex items-center gap-1.5">
          {onSendInGameChat && <InGameChatTrigger onSend={onSendInGameChat} placement="down" />}
          <GameTopMenu
            gameType="checkers"
            compact
            onRestart={mode === 'ai' ? handleRestart : undefined}
            settingsContent={
              mode === 'ai' ? (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-slate-300">कम्प्युटर (G) को स्तर</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDifficulty('easy')}
                      className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                        difficulty === 'easy'
                          ? 'border-amber-400 bg-amber-400 text-slate-950'
                          : 'border-white/10 bg-white/5 text-slate-200'
                      }`}
                    >
                      सजिलो
                    </button>
                    <button
                      type="button"
                      onClick={() => setDifficulty('smart')}
                      className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
                        difficulty === 'smart'
                          ? 'border-amber-400 bg-amber-400 text-slate-950'
                          : 'border-white/10 bg-white/5 text-slate-200'
                      }`}
                    >
                      कठिन (Smart AI)
                    </button>
                  </div>
                </div>
              ) : undefined
            }
          />
        </div>
      </header>

      <div className="flex shrink-0 items-center justify-between gap-2 px-3 py-2">
        <div className={`flex flex-1 items-center gap-2 rounded-xl border px-3 py-2 ${state.turn === 0 && state.winnerSeat === null ? 'border-rose-400 bg-rose-500/20 shadow-lg' : 'border-white/10 bg-white/5'}`}>
          <span className="h-4 w-4 rounded-full bg-gradient-to-br from-rose-400 to-rose-700 ring-2 ring-white/40" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-bold">{p0Name}</div>
            <div className="text-[10px] text-amber-200/75">पिटेको: {state.captures[0]}</div>
          </div>
        </div>
        <div className={`flex flex-1 items-center gap-2 rounded-xl border px-3 py-2 ${state.turn === 1 && state.winnerSeat === null ? 'border-sky-400 bg-sky-500/20 shadow-lg' : 'border-white/10 bg-white/5'}`}>
          <span className="h-4 w-4 rounded-full bg-gradient-to-br from-sky-400 to-indigo-800 ring-2 ring-amber-300/60" />
          <div className="min-w-0 flex-1 text-right">
            <div className="truncate text-xs font-bold">{p1Name}</div>
            <div className="text-[10px] text-amber-200/75">पिटेको: {state.captures[1]}</div>
          </div>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center p-2.5 sm:p-4">
        <div className="relative aspect-square w-full max-w-[min(92vw,58dvh,470px)] rounded-2xl border-[6px] border-[#6d3b1a] bg-[#3b1f0d] p-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.65)]">
          <div className="grid h-full w-full grid-cols-8 grid-rows-8 overflow-hidden rounded-lg touch-none">
            {rows.map((r) =>
              cols.map((c) => {
                const idx = r * 8 + c;
                const dark = (r + c) % 2 === 1;
                const val = state.board[idx];
                const isSelected = selectedIdx === idx;
                const isTarget = targetMovesForSelected.some((m) => m.to === idx);
                const canPick = dark && movableFromSet.has(idx);
                const isLast = state.lastMove && (state.lastMove.from === idx || state.lastMove.to === idx);
                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={!dark}
                    onClick={() => handleCellTap(idx)}
                    className={`relative flex items-center justify-center transition-colors ${
                      dark
                        ? isLast
                          ? 'bg-[#6b3c1c]'
                          : 'bg-[#4f2b13]'
                        : 'bg-[#f4deb3]'
                    }`}
                  >
                    {isTarget && (
                      <span className="h-4 w-4 rounded-full bg-emerald-400/90 ring-4 ring-emerald-300/35 animate-pulse" />
                    )}
                    {val !== 0 && (
                      <div
                        className={`flex h-[78%] w-[78%] items-center justify-center rounded-full border-2 shadow-md transition-transform ${
                          val > 0
                            ? 'border-rose-200 bg-gradient-to-br from-rose-500 to-rose-800'
                            : 'border-amber-200 bg-gradient-to-br from-sky-500 to-slate-900'
                        } ${isSelected ? 'scale-110 ring-4 ring-amber-300' : canPick ? 'ring-2 ring-emerald-300/80' : ''}`}
                      >
                        {Math.abs(val) === 2 && (
                          <Crown className="h-[55%] w-[55%] text-amber-300 drop-shadow" />
                        )}
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>

      {state.winnerSeat !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xs space-y-4 rounded-3xl border border-amber-400/40 bg-[#1c1109] p-6 text-center shadow-2xl">
            <Trophy className="mx-auto h-12 w-12 text-amber-400" />
            <h2 className="text-xl font-black text-amber-100">
              {state.winnerSeat === mySeat ? 'बधाई छ! तपाईं जित्नुभयो!' : `${state.winnerSeat === 0 ? p0Name : p1Name} विजयी!`}
            </h2>
            <p className="text-xs text-amber-200/80">
              पिटिएका गोटी: {p0Name} ({state.captures[0]}) · {p1Name} ({state.captures[1]})
            </p>
            <div className="flex gap-2">
              {mode === 'ai' && (
                <button
                  type="button"
                  onClick={handleRestart}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-600 py-3 text-xs font-bold text-white hover:bg-amber-500 cursor-pointer"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>फेरि खेल्नुहोस्</span>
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
