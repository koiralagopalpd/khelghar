import React, { useEffect, useMemo, useState } from 'react';
import confetti from 'canvas-confetti';
import { RotateCcw, Shield, Swords, Trophy } from 'lucide-react';
import { GameRoom, PlayMode, UserProfile } from '../../types/game';
import { soundFX } from '../../lib/sound';
import { recordMatchResult, submitRoomMove } from '../../lib/firestoreService';
import { loadAiGameState, saveAiGameState } from '../../lib/sessionStorage';

export type Piece = 'T' | 'G' | null;

export interface BaghChalState {
  board: Piece[]; // 25 nodes
  turn: 'G' | 'T';
  goatsToPlace: number;
  goatsCaptured: number;
  winner: 'G' | 'T' | null;
  lastFrom: number | null;
  lastTo: number | null;
  lastEvent: string;
}

export function createInitialBaghChalState(): BaghChalState {
  const board: Piece[] = Array(25).fill(null);
  board[0] = 'T';
  board[4] = 'T';
  board[20] = 'T';
  board[24] = 'T';
  return {
    board,
    turn: 'G',
    goatsToPlace: 20,
    goatsCaptured: 0,
    winner: null,
    lastFrom: null,
    lastTo: null,
    lastEvent: 'बाख्राको पालो: खाली विन्दुमा बाख्रा राख्नुहोस्।',
  };
}

function getNeighbors(idx: number): number[] {
  const r = Math.floor(idx / 5);
  const c = idx % 5;
  const allowDiag = (r + c) % 2 === 0;
  const dirs: [number, number][] = [
    [-1, 0], [1, 0], [0, -1], [0, 1],
    ...(allowDiag ? [[-1, -1], [-1, 1], [1, -1], [1, 1]] as [number, number][] : []),
  ];
  const res: number[] = [];
  for (const [dr, dc] of dirs) {
    const nr = r + dr;
    const nc = c + dc;
    if (nr >= 0 && nr < 5 && nc >= 0 && nc < 5) {
      res.push(nr * 5 + nc);
    }
  }
  return res;
}

function getTigerMovesAndJumps(board: Piece[], idx: number): { to: number; capturedIdx: number | null }[] {
  const r = Math.floor(idx / 5);
  const c = idx % 5;
  const allowDiag = (r + c) % 2 === 0;
  const dirs: [number, number][] = [
    [-1, 0], [1, 0], [0, -1], [0, 1],
    ...(allowDiag ? [[-1, -1], [-1, 1], [1, -1], [1, 1]] as [number, number][] : []),
  ];

  const moves: { to: number; capturedIdx: number | null }[] = [];
  for (const [dr, dc] of dirs) {
    const nr = r + dr;
    const nc = c + dc;
    if (nr < 0 || nr >= 5 || nc < 0 || nc >= 5) continue;
    const mid = nr * 5 + nc;
    if (board[mid] === null) {
      moves.push({ to: mid, capturedIdx: null });
    } else if (board[mid] === 'G') {
      const jr = r + dr * 2;
      const jc = c + dc * 2;
      if (jr >= 0 && jr < 5 && jc >= 0 && jc < 5) {
        const jumpIdx = jr * 5 + jc;
        if (board[jumpIdx] === null) {
          moves.push({ to: jumpIdx, capturedIdx: mid });
        }
      }
    }
  }
  return moves;
}

function countAllTigerLegalMoves(board: Piece[]): number {
  let count = 0;
  for (let i = 0; i < 25; i++) {
    if (board[i] === 'T') {
      count += getTigerMovesAndJumps(board, i).length;
    }
  }
  return count;
}

function applyBaghChalAction(
  state: BaghChalState,
  action: { type: 'place'; to: number } | { type: 'move'; from: number; to: number }
): BaghChalState {
  const board = [...state.board];
  let goatsToPlace = state.goatsToPlace;
  let goatsCaptured = state.goatsCaptured;
  let lastFrom: number | null = null;
  let lastTo = action.to;
  let msg = '';

  if (action.type === 'place') {
    board[action.to] = 'G';
    goatsToPlace -= 1;
    msg = `बाख्रा राखियो (बाँकी: ${goatsToPlace})। अब बाघको पालो।`;
  } else {
    const piece = board[action.from];
    board[action.from] = null;
    board[action.to] = piece;
    lastFrom = action.from;

    if (piece === 'T') {
      const r1 = Math.floor(action.from / 5);
      const c1 = action.from % 5;
      const r2 = Math.floor(action.to / 5);
      const c2 = action.to % 5;
      if (Math.abs(r2 - r1) === 2 || Math.abs(c2 - c1) === 2) {
        const mid = ((r1 + r2) / 2) * 5 + (c1 + c2) / 2;
        board[mid] = null;
        goatsCaptured += 1;
        msg = `बाघले बाख्रा खायो! (${goatsCaptured}/5)`;
      } else {
        msg = goatsToPlace > 0 ? `बाघ चालियो। बाख्रा राख्नुहोस् (${goatsToPlace} बाँकी)।` : 'बाघ चालियो। बाख्रा चाल्ने पालो।';
      }
    } else {
      msg = 'बाख्रा चालियो। अब बाघको पालो।';
    }
  }

  let winner: 'G' | 'T' | null = null;
  if (goatsCaptured >= 5) {
    winner = 'T';
    msg = 'बाघले ५ बाख्रा सिकार गरेर जित्यो!';
  } else if (countAllTigerLegalMoves(board) === 0) {
    winner = 'G';
    msg = 'चारै बाघ थुनिए! बाख्रा विजयी!';
  }

  return {
    board,
    turn: state.turn === 'G' ? 'T' : 'G',
    goatsToPlace,
    goatsCaptured,
    winner,
    lastFrom,
    lastTo,
    lastEvent: msg,
  };
}

function chooseBaghChalAIMove(state: BaghChalState): BaghChalState {
  if (state.turn === 'T') {
    const allMoves: { from: number; to: number; score: number }[] = [];
    for (let i = 0; i < 25; i++) {
      if (state.board[i] === 'T') {
        for (const m of getTigerMovesAndJumps(state.board, i)) {
          let score = m.capturedIdx !== null ? 200 : 10;
          const next = applyBaghChalAction(state, { type: 'move', from: i, to: m.to });
          const mobility = countAllTigerLegalMoves(next.board);
          score += mobility * 3;
          // Prefer central positions
          const r = Math.floor(m.to / 5);
          const c = m.to % 5;
          if (r >= 1 && r <= 3 && c >= 1 && c <= 3) score += 8;
          allMoves.push({ from: i, to: m.to, score: score + Math.random() * 4 });
        }
      }
    }
    allMoves.sort((a, b) => b.score - a.score);
    const chosen = allMoves[0];
    if (!chosen) return state;
    return applyBaghChalAction(state, { type: 'move', from: chosen.from, to: chosen.to });
  } else {
    // Goat AI
    if (state.goatsToPlace > 0) {
      let bestPos = -1;
      let bestScore = -9999;
      for (let i = 0; i < 25; i++) {
        if (state.board[i] !== null) continue;
        const sim = applyBaghChalAction(state, { type: 'place', to: i });
        // Check if Tiger can immediately capture after this placement
        let canBeCaptured = false;
        let capturesAvailable = 0;
        for (let t = 0; t < 25; t++) {
          if (sim.board[t] === 'T') {
            for (const tm of getTigerMovesAndJumps(sim.board, t)) {
              if (tm.capturedIdx !== null) {
                capturesAvailable++;
                if (tm.capturedIdx === i) canBeCaptured = true;
              }
            }
          }
        }
        const tigerMobility = countAllTigerLegalMoves(sim.board);
        let score = -tigerMobility * 6 - capturesAvailable * 45;
        if (canBeCaptured) score -= 90;
        // Favor blocking tiger corners / edges safely
        const r = Math.floor(i / 5);
        const c = i % 5;
        if ((r === 0 || r === 4) && (c === 0 || c === 4)) score += 6;
        score += Math.random() * 3;
        if (score > bestScore) {
          bestScore = score;
          bestPos = i;
        }
      }
      if (bestPos !== -1) {
        return applyBaghChalAction(state, { type: 'place', to: bestPos });
      }
    } else {
      const moves: { from: number; to: number; score: number }[] = [];
      for (let i = 0; i < 25; i++) {
        if (state.board[i] === 'G') {
          for (const nb of getNeighbors(i)) {
            if (state.board[nb] === null) {
              const sim = applyBaghChalAction(state, { type: 'move', from: i, to: nb });
              let capRisk = 0;
              for (let t = 0; t < 25; t++) {
                if (sim.board[t] === 'T') {
                  capRisk += getTigerMovesAndJumps(sim.board, t).filter((m) => m.capturedIdx !== null).length;
                }
              }
              const mob = countAllTigerLegalMoves(sim.board);
              moves.push({ from: i, to: nb, score: -mob * 5 - capRisk * 50 + Math.random() * 3 });
            }
          }
        }
      }
      moves.sort((a, b) => b.score - a.score);
      if (moves[0]) {
        return applyBaghChalAction(state, { type: 'move', from: moves[0].from, to: moves[0].to });
      }
    }
    return state;
  }
}

interface Props {
  mode: PlayMode;
  room: GameRoom | null;
  currentUser: UserProfile | null;
  onExit: () => void;
  onScoreSaved?: () => void;
}

export const BaghChalGame: React.FC<Props> = ({
  mode,
  room,
  currentUser,
  onExit,
  onScoreSaved,
}) => {
  const [aiPlayerSide, setAiPlayerSide] = useState<'G' | 'T'>('G');
  const [localState, setLocalState] = useState<BaghChalState>(() => {
    const saved = loadAiGameState<BaghChalState>('bagh_chal');
    if (saved && Array.isArray(saved.board) && saved.board.length === 25) {
      return saved;
    }
    return createInitialBaghChalState();
  });
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [scoreSaved, setScoreSaved] = useState(false);

  useEffect(() => {
    if (mode === 'ai') {
      saveAiGameState('bagh_chal', localState);
    }
  }, [mode, localState]);

  useEffect(() => {
    const persist = () => {
      if (mode === 'ai') saveAiGameState('bagh_chal', localState);
    };
    window.addEventListener('pagehide', persist);
    document.addEventListener('visibilitychange', persist);
    return () => {
      window.removeEventListener('pagehide', persist);
      document.removeEventListener('visibilitychange', persist);
    };
  }, [mode, localState]);

  const state: BaghChalState = useMemo(() => {
    if (mode === 'online' && room?.gameState && Array.isArray((room.gameState as unknown as BaghChalState).board)) {
      return room.gameState as unknown as BaghChalState;
    }
    return localState;
  }, [mode, room, localState]);

  const mySeat = useMemo(() => {
    if (mode !== 'online' || !room || !currentUser) return 0;
    const found = room.players.find((p) => p.uid === currentUser.uid);
    return found ? found.seatIndex : -1;
  }, [mode, room, currentUser]);

  const myOnlineSide: 'G' | 'T' = mySeat === 0 ? 'G' : 'T';

  const canActNow = useMemo(() => {
    if (state.winner) return false;
    if (mode === 'online') return room?.status === 'playing' && state.turn === myOnlineSide;
    if (mode === 'ai') return state.turn === aiPlayerSide;
    return true;
  }, [state.winner, state.turn, mode, room, myOnlineSide, aiPlayerSide]);

  const goatPlayerName = useMemo(() => {
    if (mode === 'online' && room) return room.players.find((p) => p.seatIndex === 0)?.displayName || 'बाख्रा';
    if (mode === 'ai') return aiPlayerSide === 'G' ? (currentUser?.displayName || 'तपाईं') : 'चौतारी AI';
    return 'खेलाडी १ (बाख्रा)';
  }, [mode, room, aiPlayerSide, currentUser]);

  const tigerPlayerName = useMemo(() => {
    if (mode === 'online' && room) return room.players.find((p) => p.seatIndex === 1)?.displayName || 'बाघ';
    if (mode === 'ai') return aiPlayerSide === 'T' ? (currentUser?.displayName || 'तपाईं') : 'चौतारी AI';
    return 'खेलाडी २ (बाघ)';
  }, [mode, room, aiPlayerSide, currentUser]);

  useEffect(() => {
    if (state.winner) {
      soundFX.playWin();
      confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
      if (currentUser && !scoreSaved) {
        setScoreSaved(true);
        const didWin = mode === 'online' ? state.winner === myOnlineSide : state.winner === aiPlayerSide;
        recordMatchResult({
          uid: currentUser.uid,
          gameType: 'bagh_chal',
          won: didWin,
          roomId: room?.id,
        })
          .then(() => onScoreSaved?.())
          .catch(() => {});
      }
    }
  }, [state.winner, currentUser, scoreSaved, mode, myOnlineSide, aiPlayerSide, room?.id, onScoreSaved]);

  const commitState = async (next: BaghChalState) => {
    setSelectedIdx(null);
    if (mode === 'online' && room) {
      const winnerSeat = next.winner === 'G' ? 0 : next.winner === 'T' ? 1 : -1;
      const winnerPlayer = winnerSeat >= 0 ? room.players.find((p) => p.seatIndex === winnerSeat) : undefined;
      await submitRoomMove({
        roomId: room.id,
        moveCount: room.moveCount + 1,
        currentTurnSeat: next.turn === 'G' ? 0 : 1,
        gameState: next as unknown as Record<string, unknown>,
        winnerUid: winnerPlayer?.uid || '',
        winnerName: winnerPlayer?.displayName || '',
      });
    } else {
      setLocalState(next);
    }
  };

  // Valid destinations for selected piece
  const validTargets = useMemo(() => {
    if (!canActNow || selectedIdx === null) return new Set<number>();
    if (state.turn === 'T' && state.board[selectedIdx] === 'T') {
      return new Set(getTigerMovesAndJumps(state.board, selectedIdx).map((m) => m.to));
    }
    if (state.turn === 'G' && state.goatsToPlace === 0 && state.board[selectedIdx] === 'G') {
      return new Set(getNeighbors(selectedIdx).filter((n) => state.board[n] === null));
    }
    return new Set<number>();
  }, [canActNow, selectedIdx, state]);

  const handleNodeClick = async (idx: number) => {
    if (!canActNow) return;

    if (state.turn === 'G' && state.goatsToPlace > 0) {
      if (state.board[idx] === null) {
        soundFX.playPlace();
        await commitState(applyBaghChalAction(state, { type: 'place', to: idx }));
      }
      return;
    }

    if (state.board[idx] === state.turn) {
      setSelectedIdx(selectedIdx === idx ? null : idx);
      return;
    }

    if (selectedIdx !== null && validTargets.has(idx)) {
      const next = applyBaghChalAction(state, { type: 'move', from: selectedIdx, to: idx });
      if (next.goatsCaptured > state.goatsCaptured) soundFX.playCapture();
      else soundFX.playStep();
      await commitState(next);
    }
  };

  // AI Turn
  useEffect(() => {
    if (mode !== 'ai' || state.winner || state.turn === aiPlayerSide) return;
    const timer = setTimeout(() => {
      const next = chooseBaghChalAIMove(state);
      if (next.goatsCaptured > state.goatsCaptured) soundFX.playCapture();
      else soundFX.playPlace();
      setLocalState(next);
    }, 550);
    return () => clearTimeout(timer);
  }, [mode, state, aiPlayerSide]);

  const handleRestart = (side: 'G' | 'T' = aiPlayerSide) => {
    setAiPlayerSide(side);
    setLocalState(createInitialBaghChalState());
    setSelectedIdx(null);
    setScoreSaved(false);
  };

  // SVG coordinates for 5x5 grid in 500x500 viewBox (margin 55, spacing 97.5)
  const coord = (idx: number) => {
    const r = Math.floor(idx / 5);
    const c = idx % 5;
    return { x: 55 + c * 97.5, y: 55 + r * 97.5 };
  };

  return (
    <div className="min-h-[calc(100vh-4.5rem)] w-full flex flex-col lg:flex-row items-center justify-center gap-8 px-4 py-4 max-w-6xl mx-auto">
      {/* Carved Rosewood & Brass Alquerque Board */}
      <div className="w-full max-w-[540px] aspect-square bg-[#2C1B12] border-4 border-[#926239] rounded-2xl p-4 shadow-2xl select-none relative">
        <svg viewBox="0 0 500 500" className="w-full h-full">
          {/* Wood texture backdrop */}
          <rect x="8" y="8" width="484" height="484" rx="16" fill="#3A2317" stroke="#B48352" strokeWidth="2" opacity="0.9" />

          {/* Grid orthogonal lines */}
          {[0, 1, 2, 3, 4].map((i) => {
            const p = 55 + i * 97.5;
            return (
              <g key={i}>
                <line x1={55} y1={p} x2={445} y2={p} stroke="#D4A36A" strokeWidth="3" strokeLinecap="round" opacity="0.75" />
                <line x1={p} y1={55} x2={p} y2={445} stroke="#D4A36A" strokeWidth="3" strokeLinecap="round" opacity="0.75" />
              </g>
            );
          })}

          {/* Traditional Bagh-Chal Diagonals */}
          <g stroke="#D4A36A" strokeWidth="2.8" strokeLinecap="round" opacity="0.72">
            <line x1={55} y1={55} x2={445} y2={445} />
            <line x1={445} y1={55} x2={55} y2={445} />
            <line x1={250} y1={55} x2={55} y2={250} />
            <line x1={250} y1={55} x2={445} y2={250} />
            <line x1={55} y1={250} x2={250} y2={445} />
            <line x1={445} y1={250} x2={250} y2={445} />
          </g>

          {/* Nodes & Pieces */}
          {Array.from({ length: 25 }, (_, idx) => {
            const { x, y } = coord(idx);
            const piece = state.board[idx];
            const isSelected = selectedIdx === idx;
            const isTarget = validTargets.has(idx);
            const isPlaceHint = canActNow && state.turn === 'G' && state.goatsToPlace > 0 && piece === null;
            const isLast = state.lastFrom === idx || state.lastTo === idx;

            return (
              <g
                key={idx}
                onClick={() => handleNodeClick(idx)}
                className="cursor-pointer"
              >
                {/* Invisible >= 44px touch target */}
                <circle cx={x} cy={y} r={26} fill="transparent" />

                {/* Intersection brass dot */}
                <circle
                  cx={x}
                  cy={y}
                  r={isTarget ? 11 : 7}
                  fill={isTarget ? '#10B981' : isLast ? '#F59E0B' : '#C89B62'}
                  opacity={isTarget ? 0.95 : isPlaceHint ? 0.85 : 0.7}
                />

                {isTarget && (
                  <circle
                    cx={x}
                    cy={y}
                    r={18}
                    fill="none"
                    stroke="#34D399"
                    strokeWidth="2.5"
                    strokeDasharray="4 3"
                  />
                )}

                {piece === 'T' && (
                  <g transform={`translate(${x}, ${y})`}>
                    <circle
                      r={20}
                      fill="#C2410C"
                      stroke={isSelected ? '#FDE047' : '#FDBA74'}
                      strokeWidth={isSelected ? 4 : 2.5}
                    />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize="20"
                      fontWeight="bold"
                      fill="#FFF7ED"
                      className="pointer-events-none"
                    >
                      बाघ
                    </text>
                  </g>
                )}

                {piece === 'G' && (
                  <g transform={`translate(${x}, ${y})`}>
                    <circle
                      r={16}
                      fill="#F5EFE6"
                      stroke={isSelected ? '#FDE047' : '#A89682'}
                      strokeWidth={isSelected ? 4 : 2}
                    />
                    <circle r={9} fill="#D6C7B2" opacity="0.45" />
                  </g>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* Right Control Panel */}
      <div className="w-full max-w-[420px] flex flex-col gap-4">
        <div className="bg-[#1E1712] border border-amber-500/20 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-semibold text-amber-100">
                बाघचाल (Bagh-Chal)
              </h2>
              <p className="text-xs text-[#A89682]">
                ४ बाघ विरुद्ध २० बाख्रा · रणनीतिक द्वन्द्व
              </p>
            </div>
            <button
              onClick={onExit}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-white/15 hover:bg-white/10 text-[#E6D9C7] whitespace-nowrap shrink-0 cursor-pointer"
            >
              लबीमा फर्कनुहोस्
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div
              className={`p-3.5 rounded-xl border ${
                state.turn === 'G' && !state.winner
                  ? 'bg-amber-500/15 border-amber-400/60'
                  : 'bg-black/25 border-white/10'
              }`}
            >
              <div className="flex items-center gap-2 text-xs text-[#A89682]">
                <Shield className="w-4 h-4 text-[#F5EFE6]" />
                <span>बाख्रा पक्ष</span>
              </div>
              <div className="mt-1 text-sm font-semibold text-[#F5EFE6] truncate">{goatPlayerName}</div>
              <div className="mt-1 font-mono-tabular text-xs text-amber-300">
                राख्न बाँकी: {state.goatsToPlace}
              </div>
            </div>

            <div
              className={`p-3.5 rounded-xl border ${
                state.turn === 'T' && !state.winner
                  ? 'bg-orange-500/15 border-orange-400/60'
                  : 'bg-black/25 border-white/10'
              }`}
            >
              <div className="flex items-center gap-2 text-xs text-[#A89682]">
                <Swords className="w-4 h-4 text-orange-400" />
                <span>बाघ पक्ष</span>
              </div>
              <div className="mt-1 text-sm font-semibold text-[#F5EFE6] truncate">{tigerPlayerName}</div>
              <div className="mt-1 font-mono-tabular text-xs text-orange-300">
                सिकार: {state.goatsCaptured}/5
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-black/30 border border-white/10 space-y-1.5">
            <div className="text-xs font-medium text-amber-300">
              {state.winner
                ? 'खेल समाप्त'
                : state.turn === 'G'
                ? 'बाख्राको पालो'
                : 'बाघको पालो'}
            </div>
            <p className="text-sm text-[#E6D9C7]">{state.lastEvent}</p>
          </div>

          {mode !== 'online' && (
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
              {mode === 'ai' ? (
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="text-[#A89682]">तपाईंको पक्ष:</span>
                  <button
                    type="button"
                    onClick={() => handleRestart('G')}
                    className={`px-2.5 py-1 rounded-md cursor-pointer ${
                      aiPlayerSide === 'G' ? 'bg-amber-600 text-white' : 'bg-white/5 text-[#CBBBA6]'
                    }`}
                  >
                    बाख्रा
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRestart('T')}
                    className={`px-2.5 py-1 rounded-md cursor-pointer ${
                      aiPlayerSide === 'T' ? 'bg-orange-600 text-white' : 'bg-white/5 text-[#CBBBA6]'
                    }`}
                  >
                    बाघ
                  </button>
                </div>
              ) : (
                <span className="text-xs text-[#A89682]">बाख्रा ५ सिकार = बाघ जीत · ४ बाघ थुन्ने = बाख्रा जीत</span>
              )}
              <button
                type="button"
                onClick={() => handleRestart(aiPlayerSide)}
                className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-[#CBBBA6] cursor-pointer"
                title="नयाँ खेल"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {state.winner && (
          <div className="bg-gradient-to-br from-amber-900/50 to-[#1E1712] border border-amber-400/50 rounded-2xl p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Trophy className="w-7 h-7 text-amber-300 shrink-0" />
              <div>
                <h3 className="font-display text-lg font-semibold text-amber-100">
                  {state.winner === 'G' ? `${goatPlayerName} विजयी!` : `${tigerPlayerName} विजयी!`}
                </h3>
                <p className="text-xs text-amber-200/80">
                  {currentUser ? 'स्कोर प्रोफाइलमा सेभ भयो।' : 'अर्को बाजी खेल्नुहोस्!'}
                </p>
              </div>
            </div>
            {mode !== 'online' && (
              <button
                type="button"
                onClick={() => handleRestart(aiPlayerSide)}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold cursor-pointer"
              >
                फेरि खेल्नुहोस्
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
