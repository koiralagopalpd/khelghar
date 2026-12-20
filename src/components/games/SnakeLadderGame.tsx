import React, { useEffect, useMemo, useState } from 'react';
import confetti from 'canvas-confetti';
import { GameRoom, PlayMode, UserProfile } from '../../types/game';
import { submitRoomMove } from '../../lib/cloudflareService';

type SnakeLadderState = {
  positions: number[];
  turn: number;
  dice: number | null;
  winnerSeat: number | null;
  lastEvent: string;
};
type Props = {
  mode: PlayMode;
  room: GameRoom | null;
  currentUser: UserProfile | null;
  onExit: () => void;
};

const LADDERS: Record<number, number> = { 3: 22, 8: 30, 20: 41, 28: 55, 36: 57, 51: 72, 71: 92, 80: 99 };
const SNAKES: Record<number, number> = { 17: 4, 34: 12, 47: 26, 62: 19, 64: 60, 87: 24, 93: 73, 98: 78 };
const PAWNS = [
  { icon: '🦁', name: 'सिंह', color: '#f97316', ring: '#fed7aa' },
  { icon: '🐼', name: 'पाण्डा', color: '#475569', ring: '#cbd5e1' },
];
const initialState = (): SnakeLadderState => ({
  positions: [0, 0], turn: 0, dice: null, winnerSeat: null,
  lastEvent: 'तपाईंको पालो — पासा फाल्नुहोस्।',
});
const isValidState = (v: unknown): v is SnakeLadderState => {
  const s = v as SnakeLadderState | null;
  return Boolean(s && Array.isArray(s.positions) && s.positions.length >= 2 &&
    typeof s.turn === 'number' && s.positions.every((n) => Number.isInteger(n) && n >= 0 && n <= 100));
};
function cellPoint(n: number) {
  const row = Math.floor((n - 1) / 10);
  const offset = (n - 1) % 10;
  const col = row % 2 === 0 ? offset : 9 - offset;
  return { x: col * 10 + 5, y: 95 - row * 10 };
}
function playCue(kind: 'dice' | 'ladder' | 'snake' | 'win') {
  try {
    const AudioCtx = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = kind === 'ladder' ? [660, 880] : kind === 'snake' ? [220] : kind === 'win' ? [523, 659, 784, 1047] : [390];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = ctx.currentTime + i * (kind === 'win' ? 0.13 : 0.08);
      osc.type = kind === 'snake' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.075, start + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
      osc.connect(gain); gain.connect(ctx.destination);
      osc.start(start); osc.stop(start + 0.17);
    });
    window.setTimeout(() => void ctx.close(), 900);
  } catch { /* Audio is optional; gameplay must never depend on it. */ }
}

export const SnakeLadderGame: React.FC<Props> = ({ mode, room, currentUser, onExit }) => {
  const online = mode === 'online' && Boolean(room);
  const [localState, setLocalState] = useState<SnakeLadderState>(initialState);
  const [visualPositions, setVisualPositions] = useState<number[]>([0, 0]);
  const [rolling, setRolling] = useState(false);
  const [diceFace, setDiceFace] = useState(1);
  const [moment, setMoment] = useState<'ladder' | 'snake' | 'winner' | null>(null);
  const rollLock = React.useRef(false);
  const [soundOn, setSoundOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [celebrated, setCelebrated] = useState(false);
  const state = useMemo(() => {
    if (online && room && isValidState(room.gameState)) return room.gameState;
    return localState;
  }, [online, room, localState]);
  const mySeat = online && room && currentUser
    ? room.players.find((p) => p.uid === currentUser.uid)?.seatIndex ?? -1
    : 0;
  const spectator = online && (mySeat < 0 || !room?.playerUids.includes(currentUser?.uid || ''));
  const playerCount = online ? Math.max(2, Math.min(2, room?.players.length || 2)) : 2;
  const playerNames = online
    ? [room?.players.find((p) => p.seatIndex === 0)?.displayName || 'खेलाडी १', room?.players.find((p) => p.seatIndex === 1)?.displayName || 'खेलाडी २']
    : [currentUser?.displayName || 'तपाईं', 'G साथी'];
  const controlPhase = (room?.gameState as { _roomControl?: { phase?: string } } | undefined)?._roomControl?.phase;
  const canRoll = !busy && state.winnerSeat === null && state.turn === mySeat &&
    (!online || (room?.status === 'playing' && (!controlPhase || controlPhase === 'active'))) && !spectator;
  const cellNumbers = useMemo(() => Array.from({ length: 100 }, (_, i) => {
    const displayRow = Math.floor(i / 10);
    const col = i % 10;
    const boardRow = 9 - displayRow;
    return boardRow * 10 + (boardRow % 2 === 0 ? col + 1 : 10 - col);
  }), []);

  const commit = async (next: SnakeLadderState) => {
    if (online && room) {
      const winner = next.winnerSeat === null ? undefined : room.players.find((p) => p.seatIndex === next.winnerSeat);
      try {
        await submitRoomMove({
          roomId: room.id,
          moveCount: room.moveCount + 1,
          currentTurnSeat: next.turn,
          gameState: {
            ...next,
            ...((room.gameState as Record<string, unknown> | undefined)?._roomControl
              ? { _roomControl: (room.gameState as Record<string, unknown>)._roomControl } : {}),
          },
          winnerUid: winner?.uid || '',
          winnerName: winner?.displayName || '',
        });
      } catch {
        setBusy(false);
      }
    } else {
      setLocalState(next);
    }
    setBusy(false);
    if (next.winnerSeat !== null && !celebrated) {
      setCelebrated(true);
      confetti({ particleCount: 180, spread: 100, origin: { y: 0.58 } });
      if (soundOn) playCue('win');
    }
  };

  const makeMove = async (seat: number) => {
    if (rollLock.current || state.winnerSeat !== null || state.turn !== seat) return;
    rollLock.current = true;
    setBusy(true);
    setMoment(null);
    setRolling(true);
    for (let i = 0; i < 9; i += 1) {
      setDiceFace(1 + Math.floor(Math.random() * 6));
      await new Promise((resolve) => window.setTimeout(resolve, 75));
    }
    const value = 1 + Math.floor(Math.random() * 6);
    setDiceFace(value);
    setRolling(false);
    if (soundOn) playCue('dice');
    const oldPosition = state.positions[seat] || 0;
    const target = oldPosition + value;
    let position = target > 100 ? oldPosition : target;
    let event = playerNames[seat] + ' ले ' + value + ' फाल्नुभयो।';
    let special: 'ladder' | 'snake' | null = null;
    if (target > 100) {
      event += ' १०० पुग्न ठ्याक्कै चाहिन्छ।';
    } else {
      for (let step = oldPosition + 1; step <= position; step += 1) {
        setVisualPositions((prev) => prev.map((p, index) => index === seat ? step : p));
        await new Promise((resolve) => window.setTimeout(resolve, 175));
      }
      if (LADDERS[position]) {
        const from = position;
        position = LADDERS[from];
        special = 'ladder';
        event = '🎉 ' + playerNames[seat] + ' सिँढी चढेर ' + position + ' पुग्नुभयो!';
        if (soundOn) playCue('ladder');
        await new Promise((resolve) => window.setTimeout(resolve, 180));
        setVisualPositions((prev) => prev.map((p, index) => index === seat ? position : p));
        await new Promise((resolve) => window.setTimeout(resolve, 550));
      } else if (SNAKES[position]) {
        const from = position;
        position = SNAKES[from];
        special = 'snake';
        event = '🐍 ' + playerNames[seat] + ' लाई सर्पले ' + position + ' मा झार्‍यो!';
        if (soundOn) playCue('snake');
        await new Promise((resolve) => window.setTimeout(resolve, 180));
        setVisualPositions((prev) => prev.map((p, index) => index === seat ? position : p));
        await new Promise((resolve) => window.setTimeout(resolve, 550));
      }
    }
    const positions = [...state.positions];
    positions[seat] = position;
    const won = position === 100;
    const next: SnakeLadderState = {
      positions,
      turn: won ? seat : (seat + 1) % playerCount,
      dice: value,
      winnerSeat: won ? seat : null,
      lastEvent: won ? '🏆 ' + playerNames[seat] + ' विजेता!' : event,
    };
    setVisualPositions(positions);
    await commit(next);
    rollLock.current = false;
    if (won) {
      setMoment('winner');
      confetti({ particleCount: 220, spread: 110, origin: { y: 0.58 } });
      if (soundOn) playCue('win');
    } else if (special) {
      setMoment(special);
    }
  };

  useEffect(() => {
    if (!online || !room || !state.positions) return;
    let cancelled = false;
    const animateRemoteMove = async () => {
      for (let seat = 0; seat < 2; seat += 1) {
        const target = state.positions[seat] || 0;
        let current = visualPositions[seat] || 0;
        if (target > current && target - current <= 6) {
          while (current < target && !cancelled) {
            current += 1;
            const next = current;
            setVisualPositions((prev) => prev.map((p, index) => index === seat ? next : p));
            await new Promise((resolve) => window.setTimeout(resolve, 165));
          }
        } else if (target !== current) {
          setVisualPositions((prev) => prev.map((p, index) => index === seat ? target : p));
        }
      }
    };
    void animateRemoteMove();
    return () => { cancelled = true; };
  }, [online, room?.id, room?.moveCount]);

  useEffect(() => {
    if (online || state.winnerSeat !== null || state.turn !== 1 || busy || rolling) return;
    const timer = window.setTimeout(() => { void makeMove(1); }, 850);
    return () => window.clearTimeout(timer);
  }, [online, state, busy, rolling]);

  useEffect(() => {
    setCelebrated(false);
  }, [room?.id]);

  const reset = () => {
    setLocalState(initialState());
    setVisualPositions([0, 0]);
    setBusy(false);
    setRolling(false);
    setMoment(null);
    rollLock.current = false;
    setCelebrated(false);
  };

  const ladderPaths = Object.entries(LADDERS).map(([from, to]) => {
    const a = cellPoint(Number(from)); const b = cellPoint(to);
    return { key: from, a, b };
  });
  const snakePaths = Object.entries(SNAKES).map(([from, to]) => {
    const a = cellPoint(Number(from)); const b = cellPoint(to);
    const bend = (Number(from) % 2 ? 1 : -1) * 7;
    return { key: from, d: `M ${a.x} ${a.y} C ${a.x + bend} ${a.y + 10}, ${b.x - bend} ${b.y - 10}, ${b.x} ${b.y}`, a };
  });

  return (
    <div className="fixed inset-0 z-[120] flex flex-col overflow-hidden text-white" style={{ background: 'radial-gradient(ellipse at 50% 0%,#285d4a 0%,#102d2b 62%,#091b22 100%)', paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <style>{'@keyframes slDiceSpin{0%{transform:rotate(0) scale(1)}25%{transform:rotate(100deg) scale(1.15)}50%{transform:rotate(210deg) scale(.9)}75%{transform:rotate(310deg) scale(1.12)}100%{transform:rotate(360deg) scale(1)}}.sl-dice-roll{animation:slDiceSpin .68s ease-in-out}'}</style>
      <header className="flex shrink-0 items-center justify-between px-3 py-2">
        <button onClick={onExit} className="rounded-full bg-white/10 px-3 py-2 text-sm font-bold">‹ बाहिर</button>
        <div className="text-center"><div className="text-lg font-black">🐍 सर्प र सिँढी</div><div className="text-[10px] text-emerald-100">चौतारीको रमाइलो यात्रा</div></div>
        <div className="flex gap-2">
          <button onClick={() => setShowRules(v => !v)} className="rounded-full bg-white/10 px-3 py-2 text-sm">नियम</button>
          <button onClick={() => setSoundOn(v => !v)} className="rounded-full bg-white/10 px-3 py-2 text-sm" aria-label="ध्वनि">{soundOn ? '🔊' : '🔇'}</button>
        </div>
      </header>
      {showRules && <div className="mx-3 mb-2 rounded-xl border border-white/15 bg-black/30 p-3 text-xs leading-5">१ देखि १०० सम्म पुग्नुहोस्। सिँढी चढेर माथि जानुहोस्, सर्पले तल झार्छ। जित्न १०० मा ठ्याक्कै पुग्नुपर्छ। पालो अनुसार पासा फाल्नुहोस्।</div>}
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-2 pb-2">
        <div className="flex w-full max-w-[560px] gap-2">
          {[0,1].map((seat) => {
            const pawn = PAWNS[seat];
            const active = state.turn === seat && state.winnerSeat === null;
            return <div key={seat} className={`flex flex-1 items-center gap-2 rounded-xl border p-2 ${active ? 'border-amber-300 bg-amber-300/15 shadow-lg shadow-amber-300/10' : 'border-white/10 bg-white/5'}`}>
              <span className="flex h-10 w-10 items-center justify-center rounded-full text-2xl" style={{ background: pawn.color }}>{pawn.icon}</span>
              <span className="min-w-0 flex-1"><span className="block truncate text-xs font-black">{playerNames[seat]}</span><span className="text-[10px] text-emerald-100">{seat === 1 && !online ? 'G कम्प्युटर' : online ? (seat === mySeat ? 'तपाईं' : 'अनलाइन साथी') : 'खेलाडी'} · {visualPositions[seat]}/100</span></span>
              {active && <span className="text-[10px] font-black text-amber-200">पालो</span>}
            </div>;
          })}
        </div>
        <div className="relative w-full max-w-[min(94vw,560px)] aspect-square overflow-hidden rounded-[18px] border-[5px] border-[#e5a83b] bg-[#f7e6bd] shadow-[0_16px_50px_rgba(0,0,0,.4)]">
          <div className="grid h-full w-full grid-cols-10 grid-rows-10">
            {cellNumbers.map((num, idx) => {
              const row = Math.floor(idx / 10); const col = idx % 10;
              const isLadder = Boolean(LADDERS[num]); const isSnake = Boolean(SNAKES[num]);
              const occupants = [0,1].filter(seat => state.positions[seat] === num);
              const special = num === 100;
              const start = num === 1;
              const tileBackground = special
                ? 'linear-gradient(145deg,#fff3a6,#f6bd35)'
                : start
                  ? 'linear-gradient(145deg,#baf7d7,#63d6a4)'
                  : isLadder
                    ? 'linear-gradient(145deg,#e1f7c8,#b8e58e)'
                    : isSnake
                      ? 'linear-gradient(145deg,#ffd7d9,#f7a7b0)'
                      : (row + col) % 2
                        ? 'linear-gradient(145deg,#f8e5b7,#edcf91)'
                        : 'linear-gradient(145deg,#fff6dc,#f4dfb2)';
              return <div key={num} className="relative flex min-w-0 items-center justify-center border border-[#8b673b]/20" style={{ background: tileBackground }}>
                <span className="absolute left-[2px] top-[1px] z-[2] text-[clamp(7px,1.7vw,11px)] font-extrabold text-[#62431d]">{num}</span>
                {special && <span className="absolute bottom-0 right-0 text-[clamp(10px,2.4vw,16px)]">🏆</span>}
                {start && <span className="absolute bottom-0 right-0 text-[clamp(8px,2vw,13px)]">🚩</span>}{isLadder && <span className="absolute bottom-0 right-0 z-[1] text-[clamp(8px,2vw,13px)]">🪜</span>}
                {isSnake && <span className="absolute bottom-0 right-0 z-[1] text-[clamp(8px,2vw,13px)]">🐍</span>}
                <div className="relative z-[3] flex flex-wrap items-center justify-center gap-0.5">
                  {/* animated pawns are rendered above the board */}
                </div>
              </div>;
            })}
          </div>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
            {ladderPaths.map(({key,a,b}) => {
              const dx = b.x-a.x; const dy = b.y-a.y; const len = Math.hypot(dx,dy); const px = -dy/len*1.1; const py = dx/len*1.1;
              return <g key={key} strokeLinecap="round" fill="none">
                <path d={`M ${a.x+px} ${a.y+py} L ${b.x+px} ${b.y+py} M ${a.x-px} ${a.y-py} L ${b.x-px} ${b.y-py}`} stroke="#75421f" strokeWidth="1.25"/>
                {Array.from({length:5},(_,i)=>{const t=(i+1)/6;const x=a.x+dx*t;const y=a.y+dy*t;return <path key={i} d={`M ${x+px} ${y+py} L ${x-px} ${y-py}`} stroke="#fef3c7" strokeWidth=".8"/>;})}
              </g>;
            })}
            {snakePaths.map(({key,d,a}) => <g key={key}>
              <path d={d} fill="none" stroke="#164e63" strokeWidth="3.1" strokeLinecap="round" opacity=".92"/>
              <path d={d} fill="none" stroke="#22a06b" strokeWidth="2.1" strokeLinecap="round"/>
              <circle cx={a.x} cy={a.y} r="2.1" fill="#14532d" stroke="#fef08a" strokeWidth=".65"/>
              <circle cx={a.x-.65} cy={a.y-.35} r=".3" fill="white"/><circle cx={a.x+.65} cy={a.y-.35} r=".3" fill="white"/>
            </g>)}
          </svg>
          {visualPositions.map((position, seat) => {
            const row = Math.floor((Math.max(1, position) - 1) / 10);
            const offset = (Math.max(1, position) - 1) % 10;
            const col = row % 2 === 0 ? offset : 9 - offset;
            const x = col * 10 + 5 + (seat === 0 ? -1.6 : 1.6);
            const y = 95 - row * 10;
            return <div key={seat} className="pointer-events-none absolute z-10 flex h-[8%] w-[8%] items-center justify-center rounded-full border-[3px] text-[clamp(15px,4vw,25px)] shadow-lg" style={{ left: x + '%', top: y + '%', transform: 'translate(-50%,-50%)', background: 'linear-gradient(145deg,' + PAWNS[seat].color + ',#172554)', borderColor: PAWNS[seat].ring, transition: 'left 160ms ease, top 160ms ease' }}>{PAWNS[seat].icon}</div>;
          })}
        </div>
        <div className="flex w-full max-w-[560px] items-center gap-3 rounded-2xl border border-white/10 bg-white/10 p-2">
          <div className="flex min-w-[78px] flex-col items-center rounded-xl bg-[#f6c95d] px-3 py-2 text-[#3d2b10]">
            <span className={'text-4xl leading-none ' + (rolling ? 'sl-dice-roll' : '')}>{['⚀','⚁','⚂','⚃','⚄','⚅'][diceFace-1]}</span>
            <span className="mt-1 text-[10px] font-black">{rolling ? 'घुम्दैछ…' : state.dice ? 'आयो ' + state.dice : 'पासा'}</span>
          </div>
          <div className="min-w-0 flex-1 text-center text-xs font-bold leading-relaxed">{state.lastEvent}</div>
          {state.winnerSeat !== null
            ? <button onClick={online ? onExit : reset} className="rounded-xl bg-emerald-400 px-3 py-3 text-xs font-black text-emerald-950">{online ? 'बाहिर' : 'फेरि खेल'}</button>
            : <button onClick={() => void makeMove(mySeat)} disabled={!canRoll} className="rounded-xl bg-gradient-to-b from-amber-300 to-yellow-500 px-4 py-3 text-xs font-black text-[#3d2b10] shadow-lg disabled:opacity-40">{busy ? 'चल्दैछ…' : canRoll ? '🎲 पासा फाल्नुहोस्' : spectator ? 'हेर्दै हुनुहुन्छ' : 'अर्को खेलाडीको पालो'}</button>}
        </div>
        {state.winnerSeat !== null && <div className="animate-bounce text-center text-xl font-black text-amber-200">🏆 बधाई छ, {playerNames[state.winnerSeat]}! 🎉</div>}
        {online && room?.status !== 'playing' && <p className="text-xs text-amber-200">अर्को खेलाडी जोडिएपछि खेल सुरु हुन्छ।</p>}
      </div>
      {moment && <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/55 p-5" onClick={() => setMoment(null)}>
        <div className="w-full max-w-sm rounded-[28px] border-4 border-white bg-gradient-to-br from-yellow-100 to-amber-300 p-5 text-center text-emerald-950 shadow-2xl" onClick={(event) => event.stopPropagation()}>
          <div className="mb-2 text-6xl">{moment === 'ladder' ? '🪜' : moment === 'snake' ? '🐍' : '🏆'}</div>
          <div className="text-2xl font-black">{moment === 'ladder' ? 'वाह! सिँढी चढ्नुभयो!' : moment === 'snake' ? 'ओहो! सर्पले भेट्यो!' : 'विजेता बन्नुभयो!'}</div>
          <p className="mt-2 text-sm font-semibold">{moment === 'ladder' ? 'ताली र खुसीको आवाज! रमाइलो गर्दै अगाडि बढौँ।' : moment === 'snake' ? 'चिन्ता नगर्नुहोस्, फेरि पासा फालेर अगाडि बढ्नुहोस्।' : 'ताली! आतसबाजी र विशेष धुन! सबैलाई बधाई!'}</p>
          <div className="mt-3 text-3xl">🎊 👏 🎉 🥳</div>
          <button onClick={() => setMoment(null)} className="mt-4 rounded-full bg-emerald-800 px-6 py-3 text-sm font-black text-white">{moment === 'winner' ? 'बधाई!' : 'अगाडि बढौँ'}</button>
        </div>
      </div>}
    </div>
  );
};
