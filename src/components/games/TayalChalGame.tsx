import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Lightbulb, RotateCcw, Shuffle, Trophy, Undo2 } from 'lucide-react';
import { GameRoom, PlayMode, UserProfile } from '../../types/game';
import { getServerNowMs, recordMatchResult, submitRoomMove } from '../../lib/cloudflareService';
import { loadAiGameState, saveAiGameState } from '../../lib/sessionStorage';
import { InGameChatTrigger } from '../InGameChatCorner';

type Tile = { id: string; x: number; y: number; z: number; face: string; label: string; removed: boolean };
type HistoryItem = { removedIds: string[]; seat: number; delta: number; byUid: string };
export interface TayalChalState {
  tiles: Tile[];
  scores: [number, number];
  turnSeat: number;
  turnEndsAtMs: number;
  level: number;
  combo: number;
  history: HistoryItem[];
  finished: boolean;
  winnerSeat: number | null;
  lastScoringSeat: number;
  lastAction: string;
  lastActionByUid: string;
  lastActionAtMs: number;
  lastEvent: string;
}

const FACES = [
  ['🏔️','हिमाल'],['🌺','लालीगुराँस'],['🦚','मयूर'],['🥁','मादल'],['🎻','सारङ्गी'],
  ['🪔','दीयो'],['☀️','सूर्य'],['🌙','चन्द्र'],['🐘','हात्ती'],['🐅','बाघ'],
  ['🦋','पुतली'],['🌾','धान'],['🍃','पात'],['🪷','कमल'],['🏵️','फूल'],
  ['🛕','मन्दिर'],['🪘','ढोल'],['🧿','मणि'],['🐟','माछा'],['🦌','मृग'],
  ['🍎','फल'],['🥥','नरिवल'],['🪁','चङ्गा'],['🧵','धागो'],['🪡','सियो'],
  ['🏺','घैँटो'],['🪕','बाजा'],['🦜','सुगा'],['🐚','शङ्ख'],['💠','वज्र'],
  ['🌈','इन्द्रेणी'],['🔥','अग्नि'],['🌳','रुख'],['🦢','हंस'],['🐢','कछुवा'],
  ['🎐','घण्टी'],['🧡','माया'],['🏞️','पहाड'],['🌼','सयपत्री'],['🦊','स्याल'],
  ['🍀','चारपाते'],['🪨','ढुङ्गा'],['🛶','डुङ्गा'],['🪶','प्वाँख'],['🐐','बाख्रा'],
];

const TURN_MS = 15_000;
const uidForSeat = (room: GameRoom | null, seat: number, currentUser: UserProfile | null) =>
  room?.players.find((p) => p.seatIndex === seat)?.uid || (seat === 0 ? currentUser?.uid || 'human' : 'ai');

function layoutForLevel(level: number): Array<{ w: number; h: number; z: number; ox: number; oy: number }> {
  const layouts = [
    [{ w: 4, h: 4, z: 0, ox: 2, oy: 1 }],
    [{ w: 6, h: 4, z: 0, ox: 1, oy: 1 }],
    [{ w: 6, h: 5, z: 0, ox: 1, oy: 0 }],
    [{ w: 8, h: 4, z: 0, ox: 0, oy: 1 }],
    [{ w: 8, h: 6, z: 0, ox: 0, oy: 0 }],
    [{ w: 8, h: 6, z: 0, ox: 0, oy: 0 }, { w: 4, h: 2, z: 1, ox: 2, oy: 2 }],
    [{ w: 8, h: 6, z: 0, ox: 0, oy: 0 }, { w: 6, h: 4, z: 1, ox: 1, oy: 1 }],
    [{ w: 8, h: 6, z: 0, ox: 0, oy: 0 }, { w: 6, h: 4, z: 1, ox: 1, oy: 1 }, { w: 4, h: 2, z: 2, ox: 2, oy: 2 }],
  ];
  return layouts[Math.min(7, Math.floor((level - 1) / 2))];
}

export function createInitialTayalChalState(level = 1, now = Date.now()): TayalChalState {
  const tiles: Tile[] = [];
  let pairNo = 0;
  let seed = (Math.max(1, level) * 2654435761) >>> 0;
  const seededRandom = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const faceOrder = Array.from({ length: FACES.length }, (_, i) => i);
  for (let i = faceOrder.length - 1; i > 0; i--) { const j = Math.floor(seededRandom() * (i + 1)); [faceOrder[i], faceOrder[j]] = [faceOrder[j], faceOrder[i]]; }
  const layouts = layoutForLevel(Math.max(1, level));
  for (const layer of layouts) {
    for (let row = 0; row < layer.h; row++) {
      for (let pair = 0; pair < layer.w / 2; pair++) {
        const face = FACES[faceOrder[pairNo % FACES.length]];
        const left = pair;
        const right = layer.w - 1 - pair;
        for (const col of [left, right]) {
          tiles.push({
            id: 'L' + layer.z + '-R' + row + '-C' + col,
            x: layer.ox + col, y: layer.oy + row, z: layer.z,
            face: face[0], label: face[1], removed: false,
          });
        }
        pairNo++;
      }
    }
  }
  return {
    tiles, scores: [0, 0], turnSeat: 0, turnEndsAtMs: now + TURN_MS,
    level, combo: 0, history: [], finished: false, winnerSeat: null,
    lastScoringSeat: 0, lastAction: 'start', lastActionByUid: '',
    lastActionAtMs: now, lastEvent: 'तपाईंको पालो — १५ सेकेन्डमा सकेसम्म धेरै जोडी मिलाउनुहोस्।',
  };
}

function isCovered(tile: Tile, tiles: Tile[]): boolean {
  return tiles.some((other) => !other.removed && other.z > tile.z && other.x === tile.x && other.y === tile.y);
}
export function getTayalChalFreeTiles(tiles: Tile[]): Tile[] {
  const active = tiles.filter((t) => !t.removed);
  return active.filter((tile) => {
    if (isCovered(tile, active)) return false;
    const leftBlocked = active.some((t) => t.z === tile.z && t.y === tile.y && t.x === tile.x - 1);
    const rightBlocked = active.some((t) => t.z === tile.z && t.y === tile.y && t.x === tile.x + 1);
    return !leftBlocked || !rightBlocked;
  });
}
function findPair(tiles: Tile[]): Tile[] | null {
  const free = getTayalChalFreeTiles(tiles);
  for (let i = 0; i < free.length; i++) {
    const other = free.slice(i + 1).find((t) => t.face === free[i].face);
    if (other) return [free[i], other];
  }
  return null;
}
function shuffleTiles(tiles: Tile[]): Tile[] {
  const active = tiles.filter((t) => !t.removed);
  const faces = active.map((t) => t.face);
  for (let i = faces.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [faces[i], faces[j]] = [faces[j], faces[i]];
  }
  let index = 0;
  return tiles.map((t) => t.removed ? t : { ...t, face: faces[index++] });
}

interface Props {
  mode: PlayMode;
  room: GameRoom | null;
  currentUser: UserProfile | null;
  onExit: () => void;
  chatBubbles?: Record<string, string>;
  onSendInGameChat?: (text: string) => void;
}

export const TayalChalGame: React.FC<Props> = ({
  mode, room, currentUser, onExit, chatBubbles, onSendInGameChat,
}) => {
  const [localState, setLocalState] = useState<TayalChalState>(() => {
    const saved = loadAiGameState<TayalChalState>('tayal_chal');
    return saved && Array.isArray(saved.tiles) && saved.tiles.length ? saved : createInitialTayalChalState();
  });
  const [selected, setSelected] = useState<string[]>([]);
  const [hintIds, setHintIds] = useState<string[]>([]);
  const [clock, setClock] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const passLock = useRef<number>(0);
  const aiLock = useRef(false);
  const scoreLock = useRef(false);

  const state = useMemo(() => {
    if (mode === 'online' && room?.gameState && Array.isArray((room.gameState as unknown as TayalChalState).tiles)) {
      return room.gameState as unknown as TayalChalState;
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
  const mySeat = mode === 'online'
    ? (room?.players.find((p) => p.uid === currentUser?.uid)?.seatIndex ?? -1)
    : 0;
  const effectiveSeat = mySeat >= 0 ? mySeat : 0;
  const isMyTurn = !isSpectator && mySeat >= 0 && state.turnSeat === mySeat;
  const remaining = Math.max(0, state.turnEndsAtMs - (mode === 'online' ? getServerNowMs() : clock));
  const freeTiles = useMemo(() => getTayalChalFreeTiles(state.tiles), [state.tiles]);
  const freeIds = useMemo(() => new Set(freeTiles.map((t) => t.id)), [freeTiles]);
  const remainingTiles = state.tiles.filter((t) => !t.removed).length;
  const seatNames: [string, string] = mode === 'online'
    ? [
        room?.players.find((p) => p.seatIndex === 0)?.displayName || 'खेलाडी १',
        room?.players.find((p) => p.seatIndex === 1)?.displayName || 'खेलाडी २',
      ]
    : [currentUser?.displayName || 'तपाईं', 'कम्प्युटर'];
  const opponentName = seatNames[1 - effectiveSeat] || 'साथी';

  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 200);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (mode === 'ai') saveAiGameState('tayal_chal', localState);
  }, [mode, localState]);

  useEffect(() => {
    setSelected([]);
    setHintIds([]);
  }, [state.turnSeat, state.lastActionAtMs]);

  const commit = async (next: TayalChalState, action: string, winnerSeat: number | null = null) => {
    const now = mode === 'online' ? getServerNowMs() : Date.now();
    const finalState: TayalChalState = {
      ...next, lastAction: action,
      lastActionByUid: mode === 'ai' && next.turnSeat === 1 ? 'ai' : (currentUser?.uid || 'human'),
      lastActionAtMs: now,
      finished: winnerSeat !== null,
      winnerSeat,
    };
    if (mode === 'ai') {
      setLocalState(finalState);
      return;
    }
    if (!room || !currentUser || busy || isSpectator) return;
    setBusy(true);
    try {
      const winner = winnerSeat === null ? null : room.players.find((p) => p.seatIndex === winnerSeat);
      await submitRoomMove({
        roomId: room.id, moveCount: room.moveCount + 1,
        currentTurnSeat: finalState.turnSeat,
        gameState: finalState as unknown as Record<string, unknown>,
        winnerUid: winner?.uid, winnerName: winner?.displayName,
      });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'चाल सुरक्षित गर्न सकिएन। फेरि प्रयास गर्नुहोस्।');
    } finally {
      setBusy(false);
    }
  };

  const passTurn = async () => {
    if (state.finished || remaining > 0 || (!room && mode === 'online') || isSpectator) return;
    const deadline = state.turnEndsAtMs;
    if (passLock.current === deadline) return;
    passLock.current = deadline;
    const nextSeat = (state.turnSeat + 1) % 2;
    const now = mode === 'online' ? getServerNowMs() : Date.now();
    const next = {
      ...state, turnSeat: nextSeat, turnEndsAtMs: now + TURN_MS, combo: 0,
      lastEvent: nextSeat === mySeat ? 'तपाईंको पालो सुरु भयो!' : (mode === 'ai' && nextSeat === 1 ? 'कम्प्युटरको पालो…' : seatNames[nextSeat] + ' को पालो…'),
    };
    if (mode === 'ai') setLocalState({ ...next, lastAction: 'turn_pass', lastActionByUid: 'system', lastActionAtMs: now });
    else if (currentUser && room) {
      try {
        await submitRoomMove({
          roomId: room.id, moveCount: room.moveCount + 1, currentTurnSeat: nextSeat,
          gameState: { ...next, lastAction: 'turn_pass', lastActionByUid: currentUser.uid, lastActionAtMs: now } as unknown as Record<string, unknown>,
        });
      } catch {
        // Retry on the next timer tick if the server did not advance this turn.
        passLock.current = 0;
      }
    }
  };

  useEffect(() => {
    if (!state.finished && remaining <= 0) void passTurn();
  }, [remaining, state.finished, state.turnEndsAtMs]);

  const applyPair = async (a: Tile, b: Tile, bySeat: number, byUid: string) => {
    const ids = [a.id, b.id];
    const tiles = state.tiles.map((t) => ids.includes(t.id) ? { ...t, removed: true } : t);
    const combo = state.combo + 1;
    const delta = 10 + (combo >= 3 ? 5 : 0);
    const scores: [number, number] = [...state.scores];
    scores[bySeat] += delta;
    const history = [...state.history, { removedIds: ids, seat: bySeat, delta, byUid }].slice(-30);
    const next: TayalChalState = {
      ...state, tiles, scores, combo, history, lastScoringSeat: bySeat,
      turnSeat: bySeat, turnEndsAtMs: state.turnEndsAtMs,
      lastEvent: combo >= 3 ? '🔥 लगातार जोडी! +' + delta : 'मिल्यो! +' + delta,
    };
    const empty = tiles.every((t) => t.removed);
    const winnerSeat = empty ? (scores[0] === scores[1] ? state.lastScoringSeat : (scores[0] > scores[1] ? 0 : 1)) : null;
    await commit(next, 'match', winnerSeat);
  };

  const chooseTile = async (tile: Tile) => {
    if (!freeIds.has(tile.id) || !isMyTurn || state.finished || busy || remaining <= 0) return;
    if (selected.length === 0) {
      setSelected([tile.id]);
      return;
    }
    const first = state.tiles.find((t) => t.id === selected[0]);
    if (!first) { setSelected([tile.id]); return; }
    if (first.id === tile.id) { setSelected([]); return; }
    setSelected([]);
    if (first.face === tile.face) {
      await applyPair(first, tile, mySeat, currentUser?.uid || 'human');
    } else {
      const scores: [number, number] = [...state.scores];
      scores[mySeat] -= 2;
      const next = {
        ...state, scores, combo: 0,
        history: [...state.history, { removedIds: [], seat: mySeat, delta: -2, byUid: currentUser?.uid || 'human' }].slice(-30),
        lastEvent: 'मिलेन् — २ अङ्क घट्यो।',
      };
      await commit(next, 'wrong');
    }
  };

  const handleHint = () => {
    const pair = findPair(state.tiles);
    if (!pair) {
      setNotice('अहिले मिल्ने जोडी छैन। फेरबदल गर्नुहोस्।');
      return;
    }
    setHintIds(pair.map((t) => t.id));
    setTimeout(() => setHintIds([]), 2200);
  };

  const handleShuffle = async () => {
    if (!isMyTurn || busy || state.finished) return;
    const next = { ...state, tiles: shuffleTiles(state.tiles), combo: 0, lastEvent: 'बाँकी टायलहरू फेरबदल गरियो।' };
    await commit(next, 'shuffle');
    setSelected([]);
  };

  const handleUndo = async () => {
    const last = state.history[state.history.length - 1];
    if (!last || last.byUid !== (currentUser?.uid || 'human') || !isMyTurn || busy || state.finished) return;
    const tiles = state.tiles.map((t) => last.removedIds.includes(t.id) ? { ...t, removed: false } : t);
    const scores: [number, number] = [...state.scores];
    scores[last.seat] -= last.delta;
    const next = { ...state, tiles, scores, history: state.history.slice(0, -1), combo: 0, lastEvent: 'अघिल्लो चाल फिर्ता गरियो।' };
    await commit(next, 'undo');
  };

  useEffect(() => {
    if (mode !== 'ai' || state.finished || state.turnSeat !== 1 || aiLock.current) return;
    aiLock.current = true;
    const timer = setTimeout(async () => {
      try {
        if (Date.now() >= state.turnEndsAtMs || state.finished || state.turnSeat !== 1) return;
        const pair = findPair(state.tiles);
        if (pair) await applyPair(pair[0], pair[1], 1, 'ai');
        else {
          const shuffled = shuffleTiles(state.tiles);
          const next = { ...state, tiles: shuffled, lastEvent: 'कम्प्युटरले टायल फेरबदल गर्‍यो।' };
          setLocalState({ ...next, lastAction: 'shuffle', lastActionByUid: 'ai', lastActionAtMs: Date.now() });
        }
      } finally {
        aiLock.current = false;
        setClock(Date.now());
      }
    }, 950);
    return () => {
      clearTimeout(timer);
      aiLock.current = false;
    };
  }, [mode, state.turnSeat, state.lastActionAtMs, state.turnEndsAtMs, state.finished]);

  useEffect(() => {
    if (!state.finished || !currentUser || scoreLock.current || isSpectator) return;
    scoreLock.current = true;
    const won = state.winnerSeat === mySeat;
    void recordMatchResult({
      uid: currentUser.uid, gameType: 'tayal_chal', won,
      roomId: mode === 'online' ? room?.id : undefined,
    }).catch(() => { scoreLock.current = false; });
  }, [state.finished, state.winnerSeat, currentUser?.uid, isSpectator, mySeat, mode, room?.id]);

  const startNextLevel = () => {
    const nextLevel = state.level + 1;
    const next = createInitialTayalChalState(nextLevel);
    setLocalState(next);
    setSelected([]);
    scoreLock.current = false;
    try { localStorage.setItem('khelghar.tayalchal.level', String(nextLevel)); } catch {}
  };

  const levelNumber = mode === 'ai' ? Math.max(state.level, Number(localStorage.getItem('khelghar.tayalchal.level') || 1)) : state.level;
  const lastHistory = state.history[state.history.length - 1];
  const canUndo = !!lastHistory && lastHistory.byUid === (currentUser?.uid || 'human') && isMyTurn && !state.finished;

  return (
    <div className="w-full h-full min-h-0 flex flex-col bg-[#120E0B] text-[#F8F1E5] overflow-hidden">
      <div className="w-full shrink-0 px-3 sm:px-5 pt-2 pb-1 flex items-center justify-between gap-2">
        <button type="button" onClick={onExit} className="flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs text-amber-100 hover:bg-white/15">
          <ArrowLeft className="w-4 h-4" /> बाहिर
        </button>
        <div className="text-center min-w-0">
          <div className="text-[11px] text-amber-300">नेपाली टायल मिलाउने खेल</div>
          <h2 className="font-display text-lg sm:text-2xl font-bold text-amber-100">तायलचाल</h2>
        </div>
        <div className="text-right text-[11px] text-[#B9A58E]">
          चरण <b className="text-amber-200">{levelNumber}</b>
          <div>{mode === 'online' ? 'अनलाइन' : 'AI सँग'}</div>
        </div>
      </div>

      <div className="w-full shrink-0 px-3 sm:px-5 pb-1 grid grid-cols-2 gap-2">
        {[0, 1].map((seat) => (
          <div key={seat} className={'rounded-xl border px-3 py-2 flex items-center justify-between ' + (state.turnSeat === seat ? 'border-amber-400 bg-amber-500/15' : 'border-white/10 bg-white/5')}>
            <div className="min-w-0">
              <div className="text-[11px] text-[#CBBBA6] truncate">
                {!isSpectator && seat === mySeat ? (currentUser?.displayName || 'तपाईं') : seatNames[seat]}
              </div>
              <div className="font-mono-tabular text-xl font-bold text-amber-100">{state.scores[seat]}</div>
            </div>
            <div className="text-right">
              <div className="text-[10px] text-[#A89682]">{state.turnSeat === seat ? 'खेल्दै' : 'प्रतीक्षा'}</div>
              {state.turnSeat === seat && <div className="font-mono-tabular text-sm text-amber-300">{Math.ceil(remaining / 1000)}s</div>}
            </div>
          </div>
        ))}
      </div>

      <div className="w-full shrink-0 px-3 sm:px-5 flex items-center justify-between gap-2 text-[11px] text-[#B9A58E] pb-1">
        <span>{isMyTurn ? 'तपाईंको पालो — १५ सेकेन्ड!' : (seatNames[state.turnSeat] + ' को पालो…')}</span>
        <span>{remainingTiles} टायल बाँकी · {freeTiles.length} खुला</span>
      </div>
      <div className="w-full shrink-0 px-3 sm:px-5 pb-1 text-center text-[10px] sm:text-xs text-[#CBBBA6]">
        एउटै चित्र भएका २ खुला टायल छान्नुहोस् · जोडी +१० · गलत जोडी −२ · लगातार जोडीमा बोनस +५
      </div>

      <div className="flex-1 min-h-0 w-full flex items-stretch justify-center px-1 pb-1">
        <div className="relative w-full h-full max-w-none rounded-xl border border-amber-700/50 bg-gradient-to-br from-[#59402B] via-[#302014] to-[#1B120C] shadow-[inset_0_0_55px_rgba(0,0,0,.65)] overflow-hidden">
          <div className="absolute inset-2 rounded-xl border border-amber-300/10 pointer-events-none" />
          <div className="absolute inset-0 opacity-20 pointer-events-none" style={{ backgroundImage: 'radial-gradient(circle at 50% 50%, #D7A65A 0, transparent 60%)' }} />
          {state.tiles.filter((t) => !t.removed).sort((a, b) => a.z - b.z).map((tile) => {
            const free = freeIds.has(tile.id);
            const chosen = selected.includes(tile.id);
            const hinted = hintIds.includes(tile.id);
            return (
              <button
                key={tile.id}
                type="button"
                disabled={!free || !isMyTurn || state.finished || busy || remaining <= 0}
                onClick={() => void chooseTile(tile)}
                aria-label={tile.label + (free ? ' खुला' : ' रोकिएको')}
                className={'absolute rounded-md sm:rounded-lg border flex flex-col items-center justify-center gap-0.5 transition-all duration-150 select-none ' +
                  (chosen ? 'border-yellow-200 bg-yellow-100 text-[#3B2412] scale-105 ring-2 ring-yellow-300 shadow-xl' :
                   hinted ? 'border-emerald-200 bg-emerald-100 text-[#173A2A] ring-2 ring-emerald-300 animate-pulse' :
                   free ? 'border-[#E6C98D] bg-gradient-to-br from-[#FFF5D9] to-[#DCC18A] text-[#4A2D18] shadow-[2px_4px_0_#7B542D] active:scale-95' :
                   'border-[#92744D] bg-gradient-to-br from-[#9B8059] to-[#6B5236] text-[#CDBB9D] opacity-80')}
                style={{
                  left: (tile.x * 12.0 + tile.z * 0.8) + '%',
                  top: (tile.y * 16.0 - tile.z * 1.3) + '%',
                  width: '11.4%', height: '15.5%',
                  zIndex: 10 + tile.z,
                }}
              >
                <span className="text-[clamp(20px,6vw,42px)] leading-none drop-shadow-sm">{tile.face}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="w-full shrink-0 px-3 sm:px-5 pt-1 pb-2 space-y-1.5">
        <div className="flex items-center justify-center gap-2 flex-wrap">
          <button type="button" onClick={handleHint} disabled={state.finished} className="flex items-center gap-1.5 rounded-xl bg-sky-700/80 hover:bg-sky-600 px-3 py-2 text-xs font-semibold disabled:opacity-40"><Lightbulb className="w-4 h-4" /> सङ्केत</button>
          <button type="button" onClick={() => void handleShuffle()} disabled={!isMyTurn || busy || state.finished} className="flex items-center gap-1.5 rounded-xl bg-violet-700/80 hover:bg-violet-600 px-3 py-2 text-xs font-semibold disabled:opacity-40"><Shuffle className="w-4 h-4" /> फेरबदल</button>
          <button type="button" onClick={() => void handleUndo()} disabled={!canUndo || busy} className="flex items-center gap-1.5 rounded-xl bg-amber-700/80 hover:bg-amber-600 px-3 py-2 text-xs font-semibold disabled:opacity-40"><Undo2 className="w-4 h-4" /> फिर्ता</button>
          <button type="button" onClick={() => { setLocalState(createInitialTayalChalState(state.level)); setSelected([]); scoreLock.current = false; }} disabled={mode === 'online'} className="flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/15 px-3 py-2 text-xs font-semibold disabled:opacity-30"><RotateCcw className="w-4 h-4" /> फेरि</button>
        </div>
        <div className="min-h-5 text-center text-xs text-amber-200">{notice || state.lastEvent}</div>
      </div>

      {state.finished && (
        <div className="fixed inset-0 z-[100] bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl border border-amber-400/50 bg-[#21170F] p-6 text-center space-y-4 shadow-2xl">
            <Trophy className="w-12 h-12 mx-auto text-amber-300" />
            <h3 className="text-2xl font-bold text-amber-100">चरण पूरा भयो!</h3>
            <p className="text-sm text-[#D8C8B2]">
              {isSpectator
                ? `${room?.winnerName || seatNames[state.winnerSeat ?? 0]} विजयी हुनुभयो!`
                : state.scores[0] === state.scores[1]
                  ? state.winnerSeat === mySeat
                    ? 'अङ्क बराबर — अन्तिम जोडी तपाईंले मिलाउनुभयो, तपाईं विजयी!'
                    : 'अङ्क बराबर — अन्तिम जोडी ' + opponentName + ' ले मिलाउनुभयो।'
                  : state.winnerSeat === mySeat
                    ? 'बधाई छ, तपाईं विजयी हुनुभयो!'
                    : opponentName + ' विजयी हुनुभयो।'}
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-white/5 p-3">
                <div className="text-xs text-[#B9A58E]">{isSpectator ? seatNames[0] : 'तपाईं'}</div>
                <b className="text-2xl text-amber-200">{state.scores[effectiveSeat]}</b>
              </div>
              <div className="rounded-xl bg-white/5 p-3">
                <div className="text-xs text-[#B9A58E]">{opponentName}</div>
                <b className="text-2xl text-amber-200">{state.scores[1 - effectiveSeat]}</b>
              </div>
            </div>
            {mode === 'ai' ? (
              <button type="button" onClick={startNextLevel} className="w-full rounded-xl bg-amber-600 hover:bg-amber-500 py-3 font-bold">अर्को चरण खेल्नुहोस्</button>
            ) : (
              <button type="button" onClick={onExit} className="w-full rounded-xl bg-amber-600 hover:bg-amber-500 py-3 font-bold">
                {(room?.gameState as { _groupId?: string } | undefined)?._groupId ? 'रुममा फर्कनुहोस्' : 'बाहिर जानुहोस्'}
              </button>
            )}
          </div>
        </div>
      )}
      {onSendInGameChat && <div className="fixed bottom-4 right-4 z-40"><InGameChatTrigger onSend={onSendInGameChat} allowTyping={mode === 'online' && room?.status === 'waiting'} /></div>}
    </div>
  );
};
