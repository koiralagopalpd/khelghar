import React, { useEffect, useState } from 'react';
import confetti from 'canvas-confetti';
import { ArrowLeft, CheckCircle2, HelpCircle, RotateCcw, Star } from 'lucide-react';
import type { UserProfile } from '../../types/game';
import { recordMatchResult } from '../../lib/cloudflareService';
import { soundFX } from '../../lib/sound';
import { triggerHaptic } from '../../lib/haptics';

interface Props {
  currentUser?: UserProfile | null;
  onExit: () => void;
  onScoreSaved?: () => void;
}

type Cell = 'T' | 'G' | null;
interface PuzzleDef {
  id: number;
  title: string;
  goalText: string;
  role: 'G' | 'T';
  maxMoves: number;
  hint: string;
  board: Cell[];
  hintMove: { from?: number; to: number };
}

const PUZZLES: PuzzleDef[] = [
  {
    id: 1,
    title: 'कुनाको बाघ थुन्ने दाउ',
    goalText: '१ चालमा कुनाको बाघ (०) लाई बाख्रा राखेर थुन्नुहोस्!',
    role: 'G',
    maxMoves: 1,
    hint: 'बाघ र बाख्रा बीचको खाली बिन्दु ७ (दोस्रो पङ्क्ति, तेस्रो स्तम्भ) वा २ हेर्नुहोस्।',
    hintMove: { to: 6 },
    board: [
      'T', 'G', 'G', null, null,
      'G', null, 'G', null, null,
      'G', 'G', 'G', null, null,
      'G', 'G', 'G', 'G', 'G',
      'G', 'G', 'G', 'G', 'G',
    ],
  },
  {
    id: 2,
    title: 'बाघको शिकार दाउ',
    goalText: '१ चालमै बाख्रा उफ्रेर खानुहोस्!',
    role: 'T',
    maxMoves: 1,
    hint: 'केन्द्र (१२) मा रहेको बाघले दायाँको बाख्रा खान सक्छ!',
    hintMove: { from: 12, to: 14 },
    board: [
      'G', null, null, null, 'T',
      null, null, null, null, null,
      null, 'G', 'T', 'G', null,
      null, null, null, null, null,
      'T', null, null, null, 'T',
    ],
  },
  {
    id: 3,
    title: 'दुई बाघको घेराबन्दी',
    goalText: '२ चालभित्र दुवै सक्रिय बाघ थुन्नुहोस्!',
    role: 'G',
    maxMoves: 2,
    hint: 'पहिले बिन्दु २ र त्यसपछि ८ भर्नुहोस्।',
    hintMove: { to: 2 },
    board: [
      'T', 'G', null, 'G', 'T',
      'G', 'G', 'G', null, 'G',
      'G', 'G', 'G', 'G', 'G',
      'G', 'G', 'G', 'G', null,
      'G', 'G', 'G', null, null,
    ],
  },
  {
    id: 4,
    title: 'तिरछे फड्को शिकार',
    goalText: 'तिरछे रेखा हुँदै १ चालमा बाख्रा खानुहोस्!',
    role: 'T',
    maxMoves: 1,
    hint: 'बिन्दु ० बाट बाख्रा ६ माथि उफ्रेर १२ मा जानुहोस्।',
    hintMove: { from: 0, to: 12 },
    board: [
      'T', null, null, null, 'T',
      null, 'G', null, null, null,
      null, null, null, null, null,
      null, null, null, null, null,
      'T', null, null, null, 'T',
    ],
  },
  {
    id: 5,
    title: 'केन्द्र कब्जा र थुना',
    goalText: 'केन्द्र (१२) को बाघको बाटो १ चालमा बन्द गर्नुहोस्!',
    role: 'G',
    maxMoves: 1,
    hint: 'बिन्दु १८ खाली छ — त्यहीँ बाख्रा राख्नुहोस्!',
    hintMove: { to: 18 },
    board: [
      'G', 'G', 'G', 'G', 'G',
      'G', 'G', 'G', 'G', 'G',
      'G', 'G', 'T', 'G', 'G',
      'G', 'G', 'G', null, 'G',
      'G', 'G', 'G', 'G', 'G',
    ],
  },
  {
    id: 6,
    title: 'दायाँ कुनाको सुरक्षा',
    goalText: '१ चालमा कुना (४) को बाघको अन्तिम बाटो थुन्नुहोस्!',
    role: 'G',
    maxMoves: 1,
    hint: 'बिन्दु ८ मा बाख्रा राख्नुहोस्!',
    hintMove: { to: 8 },
    board: [
      'T', 'G', 'G', 'G', 'T',
      'G', 'G', 'G', null, 'G',
      'G', 'G', 'G', 'G', 'G',
      'G', 'G', 'G', 'G', 'G',
      'G', 'G', 'G', 'G', 'G',
    ],
  },
];

function getBaghNeighbors(idx: number): number[] {
  const r = Math.floor(idx / 5), c = idx % 5;
  const diag = (r + c) % 2 === 0;
  const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1], ...(diag ? [[-1, -1], [-1, 1], [1, -1], [1, 1]] : [])];
  const res: number[] = [];
  for (const [dr, dc] of dirs) {
    const nr = r + dr, nc = c + dc;
    if (nr >= 0 && nr < 5 && nc >= 0 && nc < 5) res.push(nr * 5 + nc);
  }
  return res;
}

function getTigerMobility(board: Cell[]): number {
  let moves = 0;
  for (let i = 0; i < 25; i++) {
    if (board[i] !== 'T') continue;
    const r = Math.floor(i / 5), c = i % 5;
    const diag = (r + c) % 2 === 0;
    const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1], ...(diag ? [[-1, -1], [-1, 1], [1, -1], [1, 1]] : [])];
    for (const [dr, dc] of dirs) {
      const nr = r + dr, nc = c + dc;
      if (nr < 0 || nr >= 5 || nc < 0 || nc >= 5) continue;
      const mid = nr * 5 + nc;
      if (board[mid] === null) moves++;
      else if (board[mid] === 'G') {
        const jr = r + dr * 2, jc = c + dc * 2;
        if (jr >= 0 && jr < 5 && jc >= 0 && jc < 5 && board[jr * 5 + jc] === null) moves++;
      }
    }
  }
  return moves;
}

const STORE_KEY = 'khelghar.baghchal_puzzle.solved.v1';

export const BaghChalPuzzleGame: React.FC<Props> = ({ currentUser, onExit, onScoreSaved }) => {
  const [puzzleIdx, setPuzzleIdx] = useState(0);
  const puzzle = PUZZLES[puzzleIdx];
  const [board, setBoard] = useState<Cell[]>(() => [...puzzle.board]);
  const [movesUsed, setMovesUsed] = useState(0);
  const [selectedTiger, setSelectedTiger] = useState<number | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [status, setStatus] = useState<'playing' | 'won' | 'failed'>('playing');
  const [solvedIds, setSolvedIds] = useState<number[]>(() => {
    try { return JSON.parse(localStorage.getItem(STORE_KEY) || '[]'); } catch { return []; }
  });

  useEffect(() => {
    setBoard([...puzzle.board]);
    setMovesUsed(0);
    setSelectedTiger(null);
    setShowHint(false);
    setStatus('playing');
  }, [puzzle]);

  const markSolved = () => {
    setStatus('won');
    soundFX.playWin();
    triggerHaptic('success');
    confetti({ particleCount: 55, spread: 60, origin: { y: 0.6 } });
    if (!solvedIds.includes(puzzle.id)) {
      const next = [...solvedIds, puzzle.id];
      setSolvedIds(next);
      try { localStorage.setItem(STORE_KEY, JSON.stringify(next)); } catch {}
      if (currentUser) {
        void recordMatchResult({ uid: currentUser.uid, gameType: 'baghchal_puzzle', won: true })
          .then(() => onScoreSaved?.())
          .catch(() => {});
      }
    }
  };

  const handleCellTap = (idx: number) => {
    if (status !== 'playing') return;
    if (puzzle.role === 'G') {
      if (board[idx] !== null) return;
      const next = [...board];
      next[idx] = 'G';
      const used = movesUsed + 1;
      setBoard(next);
      setMovesUsed(used);
      soundFX.playPlace();
      triggerHaptic('light');
      if (getTigerMobility(next) === 0) markSolved();
      else if (used >= puzzle.maxMoves) {
        soundFX.playFoul();
        setStatus('failed');
      }
      return;
    }

    // Tiger puzzle
    if (board[idx] === 'T') {
      setSelectedTiger(idx);
      soundFX.playStep();
      return;
    }
    if (selectedTiger === null || board[idx] !== null) return;
    const r1 = Math.floor(selectedTiger / 5), c1 = selectedTiger % 5;
    const r2 = Math.floor(idx / 5), c2 = idx % 5;
    const dr = r2 - r1, dc = c2 - c1;
    const isJump = Math.abs(dr) === 2 || Math.abs(dc) === 2;
    const mid = (r1 + dr / 2) * 5 + (c1 + dc / 2);
    const valid =
      (!isJump && getBaghNeighbors(selectedTiger).includes(idx)) ||
      (isJump && (Math.abs(dr) === 2 || dr === 0) && (Math.abs(dc) === 2 || dc === 0) && ((r1 + c1) % 2 === 0 || dr === 0 || dc === 0) && board[mid] === 'G');
    if (!valid) return;

    const next = [...board];
    next[selectedTiger] = null;
    next[idx] = 'T';
    if (isJump) next[mid] = null;
    const used = movesUsed + 1;
    setBoard(next);
    setMovesUsed(used);
    setSelectedTiger(null);
    if (isJump) {
      soundFX.playCapture();
      markSolved();
    } else if (used >= puzzle.maxMoves) {
      soundFX.playFoul();
      setStatus('failed');
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-gradient-to-b from-[#2b1507] via-[#1c0d04] to-[#0f0602] text-amber-50">
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-amber-500/20 bg-black/35 px-3 py-2.5">
        <button type="button" onClick={onExit} className="flex h-10 items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 text-xs font-bold cursor-pointer">
          <ArrowLeft className="h-4 w-4" />
          <span>बाहिर</span>
        </button>
        <div className="text-center">
          <h1 className="text-sm font-black text-amber-200">बाघचाल पजल · {puzzle.id}/{PUZZLES.length}</h1>
          <p className="text-[11px] text-amber-300/80">{puzzle.title}</p>
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => setShowHint((h) => !h)} className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-400/30 bg-amber-500/15 text-amber-200 cursor-pointer" aria-label="संकेत">
            <HelpCircle className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => { setBoard([...puzzle.board]); setMovesUsed(0); setStatus('playing'); setSelectedTiger(null); }}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/5 cursor-pointer"
            aria-label="पुनः सुरु"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Level Pills */}
      <div className="flex shrink-0 justify-center gap-1.5 px-3 py-2">
        {PUZZLES.map((p, idx) => {
          const solved = solvedIds.includes(p.id);
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => setPuzzleIdx(idx)}
              className={`flex h-9 w-10 items-center justify-center rounded-xl border text-xs font-black cursor-pointer ${
                idx === puzzleIdx
                  ? 'border-amber-300 bg-amber-500 text-slate-950'
                  : solved
                    ? 'border-emerald-400/40 bg-emerald-500/20 text-emerald-200'
                    : 'border-white/10 bg-white/5 text-slate-300'
              }`}
            >
              {solved ? <Star className="h-3.5 w-3.5 fill-current" /> : p.id}
            </button>
          );
        })}
      </div>

      <div className="px-4 text-center">
        <p className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-100">
          {puzzle.role === 'G' ? '🐐 बाख्रा चाल:' : '🐯 बाघ चाल:'} {puzzle.goalText} ({movesUsed}/{puzzle.maxMoves})
        </p>
        {showHint && <p className="mt-1.5 text-[11px] font-semibold text-cyan-300">💡 संकेत: {puzzle.hint}</p>}
      </div>

      <div className="flex min-h-0 flex-1 items-center justify-center p-3">
        <div className="relative aspect-square w-full max-w-[min(90vw,410px)] rounded-3xl border-4 border-amber-600/50 bg-[#f0cfa0] p-5 shadow-2xl">
          <svg viewBox="0 0 400 400" className="h-full w-full">
            <g stroke="#78350f" strokeWidth="3.5">
              {[0, 100, 200, 300, 400].map((v) => (
                <React.Fragment key={v}>
                  <line x1="0" y1={v} x2="400" y2={v} />
                  <line x1={v} y1="0" x2={v} y2="400" />
                </React.Fragment>
              ))}
              <line x1="0" y1="0" x2="400" y2="400" />
              <line x1="400" y1="0" x2="0" y2="400" />
              <line x1="200" y1="0" x2="400" y2="200" />
              <line x1="200" y1="0" x2="0" y2="200" />
              <line x1="0" y1="200" x2="200" y2="400" />
              <line x1="400" y1="200" x2="200" y2="400" />
            </g>
            {board.map((cell, idx) => {
              const r = Math.floor(idx / 5), c = idx % 5;
              const x = c * 100, y = r * 100;
              const isHintTarget = showHint && (puzzle.hintMove.to === idx || puzzle.hintMove.from === idx);
              return (
                <g key={idx} onClick={() => handleCellTap(idx)} className="cursor-pointer">
                  <circle cx={x} cy={y} r="28" fill="transparent" />
                  <circle cx={x} cy={y} r={isHintTarget ? 22 : 16} fill={cell === 'T' ? '#ea580c' : cell === 'G' ? '#059669' : isHintTarget ? '#fde047' : '#d6a96f'} stroke={selectedTiger === idx ? '#fef08a' : '#451a03'} strokeWidth={selectedTiger === idx ? 5 : 2.5} />
                  {cell && <text x={x} y={y + 6} fontSize="18" textAnchor="middle">{cell === 'T' ? '🐯' : '🐐'}</text>}
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {status !== 'playing' && (
        <div className="shrink-0 bg-black/55 px-4 py-3 pb-[max(1rem,env(safe-area-inset-bottom))] text-center">
          <div className="flex items-center justify-center gap-2 text-sm font-black text-emerald-300">
            {status === 'won' ? (
              <>
                <CheckCircle2 className="h-5 w-5" />
                <span>उत्कृष्ट! पजल समाधान भयो!</span>
              </>
            ) : (
              <span className="text-rose-300">चाल मिल्यो जस्तो लागेन — फेरि प्रयास गर्नुहोस्!</span>
            )}
          </div>
          <div className="mt-2 flex justify-center gap-2">
            {status === 'won' && puzzleIdx < PUZZLES.length - 1 ? (
              <button type="button" onClick={() => setPuzzleIdx((i) => i + 1)} className="rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-black text-white cursor-pointer">
                अर्को पजल →
              </button>
            ) : (
              <button type="button" onClick={() => { setBoard([...puzzle.board]); setMovesUsed(0); setStatus('playing'); }} className="rounded-xl bg-amber-600 px-5 py-2.5 text-xs font-black text-white cursor-pointer">
                फेरि प्रयास
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
