import React, { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { Shield, Swords, Trophy } from 'lucide-react';
import { GameRoom, PlayMode, UserProfile } from '../../types/game';
import { soundFX } from '../../lib/sound';
import { recordMatchResult, submitRoomMove } from '../../lib/cloudflareService';
import { loadAiGameState, saveAiGameState } from '../../lib/sessionStorage';
import { InGameChatTrigger, InGameSpeechBubble } from '../InGameChatCorner';
import { GameTopMenu } from './GameTopMenu';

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
  aiSide?: 'G' | 'T';
}

export function createInitialBaghChalState(aiSide: 'G' | 'T' = 'G'): BaghChalState {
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
    lastEvent: 'खाली विन्दुमा बाख्रा राख्नुहोस्',
    aiSide,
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

export function getTigerMovesAndJumps(board: Piece[], idx: number): { to: number; capturedIdx: number | null }[] {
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

export function countAllTigerLegalMoves(board: Piece[]): number {
  let count = 0;
  for (let i = 0; i < 25; i++) {
    if (board[i] === 'T') {
      count += getTigerMovesAndJumps(board, i).length;
    }
  }
  return count;
}

export function countAllGoatLegalMoves(board: Piece[]): number {
  let count = 0;
  for (let i = 0; i < 25; i++) {
    if (board[i] === 'G') {
      count += getNeighbors(i).filter((n) => board[n] === null).length;
    }
  }
  return count;
}

export function applyBaghChalAction(
  state: BaghChalState,
  action: { type: 'place'; to: number } | { type: 'move'; from: number; to: number }
): BaghChalState {
  const board = [...state.board];
  let goatsToPlace = state.goatsToPlace;
  let goatsCaptured = state.goatsCaptured;
  let lastFrom: number | null = null;
  const lastTo = action.to;
  let msg = '';

  if (action.type === 'place') {
    board[action.to] = 'G';
    goatsToPlace -= 1;
    msg = `बाख्रा राखियो (बाँकी: ${goatsToPlace})`;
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
        msg = goatsToPlace > 0 ? `बाख्रा राख्नुहोस् (${goatsToPlace} बाँकी)` : 'बाख्रा चाल्ने पालो';
      }
    } else {
      msg = 'बाघको पालो';
    }
  }

  const nextTurn: 'G' | 'T' = state.turn === 'G' ? 'T' : 'G';
  let winner: 'G' | 'T' | null = null;
  if (goatsCaptured >= 5) {
    winner = 'T';
    msg = 'बाघले ५ बाख्रा सिकार गरेर जित्यो!';
  } else if (countAllTigerLegalMoves(board) === 0) {
    winner = 'G';
    msg = 'चारै बाघ थुनिए! बाख्रा विजयी!';
  } else if (nextTurn === 'G' && goatsToPlace === 0 && countAllGoatLegalMoves(board) === 0) {
    winner = 'T';
    msg = 'बाख्राको चाल बाँकी रहेन — बाघ विजयी!';
  }

  return {
    board,
    turn: nextTurn,
    goatsToPlace,
    goatsCaptured,
    winner,
    lastFrom,
    lastTo,
    lastEvent: msg,
    ...(state.aiSide ? { aiSide: state.aiSide } : {}),
  };
}

function chooseBaghChalAIMove(state: BaghChalState): BaghChalState {
  if (state.turn === 'T') {
    const allMoves: { from: number; to: number; score: number }[] = [];
    for (let i = 0; i < 25; i++) {
      if (state.board[i] === 'T') {
        for (const m of getTigerMovesAndJumps(state.board, i)) {
          let score = m.capturedIdx !== null ? 210 : 12;
          const next = applyBaghChalAction(state, { type: 'move', from: i, to: m.to });
          if (next.winner === 'T') score += 500;
          const mobility = countAllTigerLegalMoves(next.board);
          score += mobility * 3;
          const r = Math.floor(m.to / 5);
          const c = m.to % 5;
          if (r >= 1 && r <= 3 && c >= 1 && c <= 3) score += 8;
          if (state.lastFrom !== null && state.lastTo !== null && i === state.lastTo && m.to === state.lastFrom) {
            score -= 18;
          }
          allMoves.push({ from: i, to: m.to, score: score + Math.random() * 4 });
        }
      }
    }
    allMoves.sort((a, b) => b.score - a.score);
    const chosen = allMoves[0];
    if (!chosen) return state;
    return applyBaghChalAction(state, { type: 'move', from: chosen.from, to: chosen.to });
  } else {
    if (state.goatsToPlace > 0) {
      let bestPos = -1;
      let bestScore = -9999;
      for (let i = 0; i < 25; i++) {
        if (state.board[i] !== null) continue;
        const sim = applyBaghChalAction(state, { type: 'place', to: i });
        if (sim.winner === 'G') return sim;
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
        let score = -tigerMobility * 6 - capturesAvailable * 48;
        if (canBeCaptured) score -= 95;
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
              let score = (sim.winner === 'G' ? 500 : 0) - mob * 5 - capRisk * 50 + Math.random() * 3;
              if (state.lastFrom !== null && state.lastTo !== null && i === state.lastTo && nb === state.lastFrom) {
                score -= 18;
              }
              moves.push({ from: i, to: nb, score });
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
  chatBubbles?: Record<string, string>;
  onSendInGameChat?: (text: string) => void;
}

export const BaghChalGame: React.FC<Props> = ({
  mode,
  room,
  currentUser,
  onExit,
  onScoreSaved,
  chatBubbles,
  onSendInGameChat,
}) => {
  const [localState, setLocalState] = useState<BaghChalState>(() => {
    const saved = loadAiGameState<BaghChalState>('bagh_chal');
    if (saved && Array.isArray(saved.board) && saved.board.length === 25) {
      return { ...saved, aiSide: saved.aiSide ?? 'G' };
    }
    return createInitialBaghChalState('G');
  });
  const [aiPlayerSide, setAiPlayerSide] = useState<'G' | 'T'>(() => localState.aiSide ?? 'G');
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [scoreSaved, setScoreSaved] = useState(() => mode === 'ai' && localState.winner !== null);
  const [moveNotice, setMoveNotice] = useState('');
  const localStateRef = useRef(localState);
  localStateRef.current = localState;

  useEffect(() => {
    if (mode === 'ai') {
      saveAiGameState('bagh_chal', { ...localState, aiSide: aiPlayerSide });
    }
  }, [mode, localState, aiPlayerSide]);

  useEffect(() => {
    const persist = () => {
      if (mode === 'ai') saveAiGameState('bagh_chal', { ...localStateRef.current, aiSide: aiPlayerSide });
    };
    window.addEventListener('pagehide', persist);
    document.addEventListener('visibilitychange', persist);
    return () => {
      window.removeEventListener('pagehide', persist);
      document.removeEventListener('visibilitychange', persist);
    };
  }, [mode, aiPlayerSide]);

  const state: BaghChalState = useMemo(() => {
    if (mode === 'online' && room?.gameState && Array.isArray((room.gameState as unknown as BaghChalState).board)) {
      return room.gameState as unknown as BaghChalState;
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

  const mySeat = useMemo(() => {
    if (mode !== 'online' || !room || !currentUser) return 0;
    const found = room.players.find((p) => p.uid === currentUser.uid);
    return found ? found.seatIndex : -1;
  }, [mode, room, currentUser]);

  const myOnlineSide: 'G' | 'T' = mySeat === 1 ? 'T' : 'G';
  const mySide: 'G' | 'T' = mode === 'online' ? myOnlineSide : aiPlayerSide;

  const roomControlPhase = (
    room?.gameState as { _roomControl?: { phase?: string } } | undefined
  )?._roomControl?.phase;

  const canActNow = useMemo(() => {
    if (isSpectator || state.winner) return false;
    if (mode === 'online') {
      if (roomControlPhase && roomControlPhase !== 'active') return false;
      return mySeat >= 0 && room?.status === 'playing' && state.turn === myOnlineSide;
    }
    return state.turn === aiPlayerSide;
  }, [isSpectator, state.winner, state.turn, mode, room, mySeat, myOnlineSide, aiPlayerSide, roomControlPhase]);

  const goatPlayerName = useMemo(() => {
    if (mode === 'online' && room) return room.players.find((p) => p.seatIndex === 0)?.displayName || 'बाख्रा';
    return aiPlayerSide === 'G' ? (currentUser?.displayName || 'तपाईं') : 'चौतारी AI';
  }, [mode, room, aiPlayerSide, currentUser]);

  const tigerPlayerName = useMemo(() => {
    if (mode === 'online' && room) return room.players.find((p) => p.seatIndex === 1)?.displayName || 'बाघ';
    return aiPlayerSide === 'T' ? (currentUser?.displayName || 'तपाईं') : 'चौतारी AI';
  }, [mode, room, aiPlayerSide, currentUser]);

  useEffect(() => {
    if (state.winner) {
      soundFX.playWin();
      confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
      if (currentUser && !scoreSaved && !isSpectator) {
        setScoreSaved(true);
        const didWin = state.winner === mySide;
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
  }, [state.winner, currentUser, scoreSaved, isSpectator, mySide, room?.id, onScoreSaved]);

  const commitState = async (next: BaghChalState) => {
    setSelectedIdx(null);
    setMoveNotice('');
    if (mode === 'online' && room) {
      if (roomControlPhase && roomControlPhase !== 'active') return;
      const winnerSeat = next.winner === 'G' ? 0 : next.winner === 'T' ? 1 : -1;
      const winnerPlayer = winnerSeat >= 0 ? room.players.find((p) => p.seatIndex === winnerSeat) : undefined;
      const existingCtrl = (room.gameState as Record<string, unknown> | undefined)?._roomControl;
      const payloadState: Record<string, unknown> = {
        ...(next as unknown as Record<string, unknown>),
        ...(existingCtrl ? { _roomControl: existingCtrl } : {}),
      };
      try {
        await submitRoomMove({
          roomId: room.id,
          moveCount: room.moveCount + 1,
          currentTurnSeat: next.turn === 'G' ? 0 : 1,
          gameState: payloadState,
          winnerUid: winnerPlayer?.uid || '',
          winnerName: winnerPlayer?.displayName || '',
        });
      } catch (err) {
        setMoveNotice(err instanceof Error ? err.message : 'चाल सुरक्षित गर्न सकिएन।');
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('khelghar:force-resync'));
        }
      }
    } else {
      setLocalState({ ...next, aiSide: aiPlayerSide });
    }
  };

  const validTargetMap = useMemo(() => {
    const map = new Map<number, { isCapture: boolean }>();
    if (!canActNow || selectedIdx === null) return map;
    if (state.turn === 'T' && state.board[selectedIdx] === 'T') {
      for (const m of getTigerMovesAndJumps(state.board, selectedIdx)) {
        map.set(m.to, { isCapture: m.capturedIdx !== null });
      }
    } else if (state.turn === 'G' && state.goatsToPlace === 0 && state.board[selectedIdx] === 'G') {
      for (const n of getNeighbors(selectedIdx)) {
        if (state.board[n] === null) map.set(n, { isCapture: false });
      }
    }
    return map;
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

    if (selectedIdx !== null && validTargetMap.has(idx)) {
      const next = applyBaghChalAction(state, { type: 'move', from: selectedIdx, to: idx });
      if (next.goatsCaptured > state.goatsCaptured) soundFX.playCapture();
      else soundFX.playStep();
      await commitState(next);
    }
  };

  useEffect(() => {
    if (mode !== 'ai' || state.winner || state.turn === aiPlayerSide) return;
    const timer = setTimeout(() => {
      const next = chooseBaghChalAIMove(state);
      if (next.goatsCaptured > state.goatsCaptured) soundFX.playCapture();
      else if (next.goatsToPlace < state.goatsToPlace) soundFX.playPlace();
      else soundFX.playStep();
      setLocalState({ ...next, aiSide: aiPlayerSide });
    }, 550);
    return () => clearTimeout(timer);
  }, [mode, state, aiPlayerSide]);

  const handleRestart = (side: 'G' | 'T' = aiPlayerSide) => {
    setAiPlayerSide(side);
    setLocalState(createInitialBaghChalState(side));
    setSelectedIdx(null);
    setScoreSaved(false);
  };

  const coord = (idx: number) => {
    const r = Math.floor(idx / 5);
    const c = idx % 5;
    return { x: 55 + c * 97.5, y: 62 + r * 124 };
  };

  const renderSidePlate = (side: 'G' | 'T', edge: 'top' | 'bottom') => {
    const isTurn = state.turn === side && !state.winner;
    const isGoat = side === 'G';
    const isMe = side === mySide;
    const seatIdx = side === 'G' ? 0 : 1;
    const uidKey =
      mode === 'online' && room
        ? room.players.find((p) => p.seatIndex === seatIdx)?.uid ?? ''
        : isMe
        ? currentUser?.uid || 'local'
        : '';
    const bubbleText = uidKey ? chatBubbles?.[uidKey] : undefined;

    return (
      <div
        className={`relative w-full px-3 py-1.5 rounded-lg border flex items-center justify-between gap-2 transition-colors ${
          isTurn
            ? 'bg-emerald-950/80 border-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.28)]'
            : 'bg-[#1E1712] border-amber-500/20'
        }`}
      >
        <InGameSpeechBubble text={bubbleText} side={edge} />
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              isTurn ? 'bg-emerald-400 shadow-[0_0_8px_#34D399]' : 'bg-white/20'
            }`}
          />
          {isGoat ? (
            <Shield className="w-3.5 h-3.5 text-[#F5EFE6] shrink-0" />
          ) : (
            <Swords className="w-3.5 h-3.5 text-orange-400 shrink-0" />
          )}
          <span className="text-xs sm:text-sm font-semibold text-[#F5EFE6] truncate">
            {isGoat ? goatPlayerName : tigerPlayerName}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono-tabular text-xs font-bold text-amber-300">
            {isGoat ? `बाँकी: ${state.goatsToPlace}` : `सिकार: ${state.goatsCaptured}/5`}
          </span>
          {isMe && onSendInGameChat && <InGameChatTrigger onSend={onSendInGameChat} allowTyping={mode === 'online' && room?.status === 'waiting'} />}
        </div>
      </div>
    );
  };

  const topSide: 'G' | 'T' = mySide === 'G' ? 'T' : 'G';
  const bottomSide: 'G' | 'T' = mySide;
  const lastMoveLine =
    state.lastFrom !== null && state.lastTo !== null
      ? { from: coord(state.lastFrom), to: coord(state.lastTo) }
      : null;

  return (
    <div className="h-full w-full flex flex-col items-center justify-between px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] max-w-2xl mx-auto select-none overflow-hidden">
      {/* Slim Top Bar */}
      <div className="w-full flex items-center justify-between gap-2 shrink-0 h-10">
        <button
          type="button"
          onClick={onExit}
          className={`px-2.5 py-1.5 text-xs font-medium rounded-xl border whitespace-nowrap shrink-0 cursor-pointer ${
            mode === 'online'
              ? 'border-rose-400/40 bg-rose-950/40 hover:bg-rose-900/50 text-rose-200'
              : 'border-white/15 bg-[#1E1712] hover:bg-white/10 text-[#E6D9C7]'
          }`}
        >
          {mode === 'online' ? '← बाहिरिनुहोस्' : '← लबी'}
        </button>

        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs sm:text-sm font-display font-bold text-amber-200 truncate">
            बाघचाल
          </span>
          <span className="text-[11px] px-2 py-0.5 rounded bg-amber-950/80 border border-amber-500/30 text-amber-200/90 whitespace-nowrap">
            {state.goatsToPlace > 0 ? `चरण १ (${20 - state.goatsToPlace}/20)` : 'चरण २: चाल'}
          </span>
          {mode === 'online' && room?.roomCode && (
            <span className="text-[11px] font-mono text-amber-300/90 shrink-0">
              {room.roomCode}
            </span>
          )}
        </div>

        <GameTopMenu
          gameType="bagh_chal"
          onRestart={mode !== 'online' ? () => handleRestart(aiPlayerSide) : undefined}
          restartLabel="नयाँ बाघचाल खेल"
          settingsContent={
            mode !== 'online' ? (
              <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-3 py-2">
                <span className="text-xs font-bold text-white">तपाईंको पक्ष</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleRestart('G')}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                      aiPlayerSide === 'G'
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-white/10 text-slate-200 hover:bg-white/15'
                    }`}
                  >
                    बाख्रा (२०)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRestart('T')}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                      aiPlayerSide === 'T'
                        ? 'bg-orange-500 text-white'
                        : 'bg-white/10 text-slate-200 hover:bg-white/15'
                    }`}
                  >
                    बाघ (४)
                  </button>
                </div>
              </div>
            ) : null
          }
        />
      </div>

      {/* Board + Top/Bottom Side Plates */}
      <div className="flex-1 min-h-0 w-full flex flex-col items-center justify-center gap-1.5">
        {moveNotice && (
          <div className="w-full rounded-lg border border-rose-400/50 bg-rose-950/80 px-3 py-1 text-center text-xs font-medium text-rose-100" style={{ maxWidth: 'min(96vw, calc((100dvh - 10.6rem) * 25 / 31))' }}>
            {moveNotice}
          </div>
        )}
        <div
          className="w-full"
          style={{ maxWidth: 'min(96vw, calc((100dvh - 10.6rem) * 25 / 31))' }}
        >
          {renderSidePlate(topSide, 'top')}
        </div>

        <div
          className="w-full aspect-[25/31] bg-gradient-to-br from-[#3D2516] via-[#2C1B11] to-[#1C1009] border-2 border-[#A47141] rounded-2xl p-1.5 shadow-[0_18px_40px_rgba(0,0,0,0.65)] relative"
          style={{ maxWidth: 'min(96vw, calc((100dvh - 10.6rem) * 25 / 31))' }}
        >
          <svg viewBox="0 0 500 620" className="w-full h-full">
            <defs>
              <radialGradient id="teakBoard" cx="50%" cy="45%" r="65%">
                <stop offset="0%" stopColor="#563421" />
                <stop offset="100%" stopColor="#2B190F" />
              </radialGradient>
              <radialGradient id="tigerDisc" cx="35%" cy="30%" r="70%">
                <stop offset="0%" stopColor="#FB923C" />
                <stop offset="55%" stopColor="#C2410C" />
                <stop offset="100%" stopColor="#7C2D12" />
              </radialGradient>
              <radialGradient id="goatDisc" cx="35%" cy="30%" r="70%">
                <stop offset="0%" stopColor="#FFFDF9" />
                <stop offset="65%" stopColor="#EDE0CB" />
                <stop offset="100%" stopColor="#B8A387" />
              </radialGradient>
            </defs>

            <rect x="6" y="6" width="488" height="608" rx="18" fill="url(#teakBoard)" stroke="#C69259" strokeWidth="2.5" />
            <rect x="16" y="16" width="468" height="588" rx="12" fill="none" stroke="#D4A36A" strokeWidth="1" opacity="0.25" />

            {/* Brass corner studs */}
            {[
              [24, 24], [476, 24], [24, 596], [476, 596],
            ].map(([bx, by], idx) => (
              <circle key={idx} cx={bx} cy={by} r="4" fill="#EAB308" stroke="#78350F" strokeWidth="1" opacity="0.82" />
            ))}

            {[0, 1, 2, 3, 4].map((i) => {
              const py = 62 + i * 124;
              const px = 55 + i * 97.5;
              return (
                <g key={i}>
                  <line x1={55} y1={py} x2={445} y2={py} stroke="#D9A76A" strokeWidth="3.2" strokeLinecap="round" opacity="0.75" />
                  <line x1={px} y1={62} x2={px} y2={558} stroke="#D9A76A" strokeWidth="3.2" strokeLinecap="round" opacity="0.75" />
                </g>
              );
            })}

            <g stroke="#D9A76A" strokeWidth="2.9" strokeLinecap="round" opacity="0.7">
              <line x1={55} y1={62} x2={445} y2={558} />
              <line x1={445} y1={62} x2={55} y2={558} />
              <line x1={250} y1={62} x2={55} y2={310} />
              <line x1={250} y1={62} x2={445} y2={310} />
              <line x1={55} y1={310} x2={250} y2={558} />
              <line x1={445} y1={310} x2={250} y2={558} />
            </g>

            {/* Last-move trail */}
            {lastMoveLine && (
              <line
                x1={lastMoveLine.from.x}
                y1={lastMoveLine.from.y}
                x2={lastMoveLine.to.x}
                y2={lastMoveLine.to.y}
                stroke="#FBBF24"
                strokeWidth="5"
                strokeDasharray="7 5"
                strokeLinecap="round"
                opacity="0.7"
              />
            )}

            {Array.from({ length: 25 }, (_, idx) => {
              const { x, y } = coord(idx);
              const piece = state.board[idx];
              const isSelected = selectedIdx === idx;
              const targetInfo = validTargetMap.get(idx);
              const isTarget = Boolean(targetInfo);
              const isCaptureTarget = Boolean(targetInfo?.isCapture);
              const isPlaceHint = canActNow && state.turn === 'G' && state.goatsToPlace > 0 && piece === null;
              const isLast = state.lastFrom === idx || state.lastTo === idx;
              const isCanSelect = canActNow && (
                (state.turn === 'T' && piece === 'T') ||
                (state.turn === 'G' && state.goatsToPlace === 0 && piece === 'G')
              );

              return (
                <g
                  key={idx}
                  onClick={() => void handleNodeClick(idx)}
                  className="cursor-pointer"
                >
                  {/* Generous invisible hit area for mobile touch */}
                  <circle cx={x} cy={y} r={36} fill="transparent" />

                  <circle
                    cx={x}
                    cy={y}
                    r={isTarget ? 13 : 8}
                    fill={isCaptureTarget ? '#F43F5E' : isTarget ? '#10B981' : isLast ? '#F59E0B' : '#C89B62'}
                    opacity={isTarget ? 0.95 : isPlaceHint ? 0.85 : 0.72}
                  />

                  {isPlaceHint && (
                    <circle
                      cx={x}
                      cy={y}
                      r={15}
                      fill="none"
                      stroke="#FDE68A"
                      strokeWidth="1.4"
                      strokeDasharray="2 3"
                      opacity="0.48"
                    />
                  )}

                  {isTarget && (
                    <circle
                      cx={x}
                      cy={y}
                      r={22}
                      fill="none"
                      stroke={isCaptureTarget ? '#FB7185' : '#34D399'}
                      strokeWidth="3"
                      strokeDasharray="5 3"
                    />
                  )}

                  {piece === 'T' && (
                    <g transform={`translate(${x}, ${y})`}>
                      {isSelected && <circle r={30} fill="none" stroke="#FDE047" strokeWidth="2.8" opacity="0.9" />}
                      <circle cx={0} cy={3.5} r={25} fill="rgba(0,0,0,0.48)" />
                      <circle
                        r={25}
                        fill="url(#tigerDisc)"
                        stroke={isSelected ? '#FDE047' : isCanSelect ? '#FED7AA' : '#D97706'}
                        strokeWidth={isSelected ? 3.8 : 2.2}
                      />
                      {/* Sculpted Geometric Tiger Emblem */}
                      <path d="M-12,-10 L-7,-16 L-3.5,-8 Z M12,-10 L7,-16 L3.5,-8 Z" fill="#FFF7ED" opacity="0.92" />
                      <circle cx="0" cy="1" r="12" fill="#7C2D12" opacity="0.35" />
                      <path d="M-9,-3.5 L-3.5,-1 M9,-3.5 L3.5,-1 M0,-9 L0,-3.5" stroke="#FEF3C7" strokeWidth="2.2" strokeLinecap="round" />
                      <circle cx="-4.8" cy="1.2" r="2.1" fill="#FEF08A" />
                      <circle cx="4.8" cy="1.2" r="2.1" fill="#FEF08A" />
                      <polygon points="0,6.2 -3.2,3.4 3.2,3.4" fill="#FFF7ED" />
                    </g>
                  )}

                  {piece === 'G' && (
                    <g transform={`translate(${x}, ${y})`}>
                      {isSelected && <circle r={25} fill="none" stroke="#FDE047" strokeWidth="2.8" opacity="0.9" />}
                      <circle cx={0} cy={3} r={20} fill="rgba(0,0,0,0.42)" />
                      <circle
                        r={20}
                        fill="url(#goatDisc)"
                        stroke={isSelected ? '#FDE047' : isCanSelect ? '#86EFAC' : '#9C8263'}
                        strokeWidth={isSelected ? 3.8 : 2.2}
                      />
                      {/* Sculpted Ivory Goat Crest */}
                      <path
                        d="M-7,-4.5 Q-10.5,-11.5 -3.5,-10 M7,-4.5 Q10.5,-11.5 3.5,-10"
                        fill="none"
                        stroke="#785B3C"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                      />
                      <ellipse cx="0" cy="2.2" rx="7.5" ry="8.2" fill="#D6C2A5" stroke="#856544" strokeWidth="1.4" />
                      <circle cx="-2.8" cy="0.6" r="1.3" fill="#4A3520" />
                      <circle cx="2.8" cy="0.6" r="1.3" fill="#4A3520" />
                    </g>
                  )}
                </g>
              );
            })}
          </svg>

          {state.winner && (
            <div className="absolute inset-0 bg-black/75 rounded-2xl flex items-center justify-center p-4 z-30">
              <div className="bg-[#1E1712] border border-amber-400/60 rounded-2xl p-5 max-w-xs w-full text-center space-y-3 shadow-2xl">
                <Trophy className="w-9 h-9 text-amber-300 mx-auto" />
                <h3 className="font-display text-xl font-bold text-amber-100">
                  {state.winner === 'G' ? `${goatPlayerName} विजयी!` : `${tigerPlayerName} विजयी!`}
                </h3>
                <p className="text-xs text-[#CBBBA6]">
                  {currentUser ? 'स्कोर प्रोफाइलमा सेभ भयो।' : 'अर्को बाजी खेल्नुहोस्!'}
                </p>
                <div className="flex items-center justify-center gap-2 pt-1">
                  {mode !== 'online' && (
                    <button
                      type="button"
                      onClick={() => handleRestart(aiPlayerSide)}
                      className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold cursor-pointer"
                    >
                      फेरि खेल्नुहोस्
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onExit}
                    className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-[#F5EFE6] text-xs font-medium cursor-pointer"
                  >
                    {mode === 'online'
                      ? (room?.gameState as { _groupId?: string } | undefined)?._groupId
                        ? 'रुममा फर्कनुहोस्'
                        : 'बाहिर जानुहोस्'
                      : 'लबी'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        <div
          className="w-full"
          style={{ maxWidth: 'min(96vw, calc((100dvh - 10.6rem) * 25 / 31))' }}
        >
          {renderSidePlate(bottomSide, 'bottom')}
        </div>
      </div>

      {/* Slim Bottom Event Hint */}
      <div
        className="w-full bg-[#1E1712] border border-amber-500/20 rounded-xl px-3 py-1.5 flex items-center justify-between gap-2 shrink-0"
        style={{ maxWidth: 'min(96vw, calc((100dvh - 10.6rem) * 25 / 31))' }}
      >
        <p className="text-xs text-[#E6D9C7] truncate text-center flex-1">{state.lastEvent}</p>
      </div>
    </div>
  );
};
