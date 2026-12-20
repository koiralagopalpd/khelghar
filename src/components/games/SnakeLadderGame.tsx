import React, { useEffect, useMemo, useState } from 'react';
import confetti from 'canvas-confetti';

type Player = { name: string; emoji: string; color: string; position: number };
const LADDERS: Record<number, number> = { 3: 22, 8: 30, 20: 41, 28: 55, 36: 57, 51: 72, 71: 92, 80: 99 };
const SNAKES: Record<number, number> = { 17: 4, 34: 12, 47: 26, 62: 19,  hasNope: 0,  64: 60,  87: 24, 93: 73, 98: 78 };
const PAWNS = [{ emoji: '🐯', color: '#f97316' }, { emoji: '🐼', color: '#64748b' }, { emoji: '🐵', color: '#a16207' }, { emoji: '🐰', color: '#db2777' }];

function playTone(freq: number, duration = 0.13, type: OscillatorType = 'sine') {
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type; osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
    osc.connect(gain); gain.connect(ctx.destination); osc.start(); osc.stop(ctx.currentTime + duration);
    osc.onended = () => void ctx.close();
  } catch {}
}

export const SnakeLadderGame: React.FC<{ onExit: () => void }> = ({ onExit }) => {
  const [players, setPlayers] = useState<Player[]>([]);
  const [count, setCount] = useState(2);
  const [started, setStarted] = useState(false);
  const [turn, setTurn] = useState(0);
  const [dice, setDice] = useState<number | null>(null);
  const [rolling, setRolling] = useState(false);
  const [message, setMessage] = useState('पासा फाल्नुहोस् र रमाइलो यात्रा सुरु गर्नुहोस्!');
  const [winner, setWinner] = useState<number | null>(null);
  const [soundOn, setSoundOn] = useState(true);
  const [moving, setMoving] = useState(false);
  const boardNumbers = useMemo(() => Array.from({ length: 100 }, (_, i) => {
    const row = Math.floor(i / 10);
    const col = i % 10;
    return row % 2 === 0 ? row * 10 + (10 - col) : row * 10 + col + 1;
  }), []);

  useEffect(() => {
    if (!winner) return;
    confetti({ particleCount: 150, spread: 90, origin: { y: 0.58 } });
    if (soundOn) { playTone(523); window.setTimeout(() => playTone(659), 140); window.setTimeout(() => playTone(784), 280); }
  }, [winner, soundOn]);

  const start = () => {
    setPlayers(Array.from({ length: count }, (_, i) => ({
      name: ['तपाईं', 'मित्र २', 'मित्र ३', 'मित्र ४'][i],
      emoji: PAWNS[i].emoji, color: PAWNS[i].color, position: 0,
    })));
    setTurn(0); setDice(null); setWinner(null); setStarted(true);
    setMessage('खेल सुरु भयो! पहिलो खेलाडीले पासा फाल्नुहोस्।');
  };

  const roll = () => {
    if (!started || rolling || moving || winner !== null) return;
    setRolling(true);
    if (soundOn) playTone(260, 0.1, 'triangle');
    let ticks = 0;
    const timer = window.setInterval(() => {
      setDice(1 + Math.floor(Math.random() * 6));
      ticks++;
      if (ticks >= 9) {
        window.clearInterval(timer);
        const value = 1 + Math.floor(Math.random() * 6);
        setDice(value); setRolling(false); setMoving(true);
        const current = players[turn];
        const target = current.position + value > 100 ? current.position : current.position + value;
        let nextMessage = `${current.name} ले ${value} आयो!`;
        const moveTimer = window.setInterval(() => {
          setPlayers(prev => prev.map((p, i) => i === turn && p.position < target ? { ...p, position: p.position + 1 } : p));
          if (soundOn) playTone(420 + Math.random() * 90, 0.035);
          if (players[turn].position + 1 >= target) {
            window.clearInterval(moveTimer);
            let finalPos = target;
            if (LADDERS[target]) { finalPos = LADDERS[target]; nextMessage = '🎉 वाह! सिँढी चढेर माथि पुग्नुभयो!'; if (soundOn) { playTone(660); window.setTimeout(() => playTone(880), 100); } }
            else if (SNAKES[target]) { finalPos = SNAKES[target]; nextMessage = '🐍 ओहो! सर्पले तल झार्‍यो, फेरि प्रयास गरौँ!'; if (soundOn) playTone(170, 0.35, 'sawtooth'); }
            setPlayers(prev => prev.map((p, i) => i === turn ? { ...p, position: finalPos } : p));
            if (finalPos === 100) { setWinner(turn); setMessage(`🏆 ${current.name} विजेता बन्नुभयो!`); }
            else { setMessage(nextMessage); setTurn(prev => (prev + 1) % players.length); }
            setMoving(false);
          }
        }, 75);
      }
    }, 75);
  };

  const reset = () => { setStarted(false); setPlayers([]); setWinner(null); setDice(null); setMessage('खेलाडी छानेर खेल सुरु गर्नुहोस्।'); };

  return (
    <div className="fixed inset-0 z-[120] flex flex-col overflow-hidden text-white" style={{ background: 'radial-gradient(circle at 50% 0%, #2f855a 0%, #123d36 48%, #082b2b 100%)', paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <header className="flex shrink-0 items-center justify-between px-3 py-2">
        <button onClick={onExit} className="rounded-full bg-white/15 px-3 py-2 text-sm font-bold">✕ बाहिर</button>
        <div className="text-center"><div className="text-lg font-black tracking-wide">🐍 सर्प र सिँढी</div><div className="text-[10px] text-emerald-100">नेपाली बाल चौतारी</div></div>
        <button onClick={() => setSoundOn(v => !v)} className="rounded-full bg-white/15 px-3 py-2 text-sm">{soundOn ? '🔊' : '🔇'}</button>
      </header>

      {!started ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-5 p-5 text-center">
          <div className="text-7xl">🐯 🐍 🪜</div>
          <h1 className="text-2xl font-black">रमाइलो खेल सुरु गरौँ!</h1>
          <p className="max-w-xs text-sm text-emerald-100">सिँढी चढ्दै १०० नम्बरको चौतारी पुग्नुहोस्। सर्पबाट भने होसियार!</p>
          <div className="rounded-2xl border border-white/20 bg-white/10 p-4">
            <div className="mb-3 text-sm font-bold">कति जना खेल्ने?</div>
            <div className="flex gap-2">{[2,3,4].map(n => <button key={n} onClick={() => setCount(n)} className={`rounded-xl px-5 py-3 font-black ${count === n ? 'bg-amber-400 text-emerald-950' : 'bg-white/15'}`}>{n}</button>)}</div>
          </div>
          <button onClick={start} className="rounded-full bg-gradient-to-r from-amber-300 to-yellow-500 px-10 py-4 text-lg font-black text-emerald-950 shadow-xl">▶ खेल सुरु</button>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-2 pb-2">
          <div className="flex w-full max-w-[560px] items-center justify-between gap-1">
            {players.map((p, i) => <div key={i} className={`flex-1 rounded-xl border p-2 text-center ${turn === i && winner === null ? 'border-amber-300 bg-amber-300/20' : 'border-white/15 bg-white/5'}`}><div className="text-xl">{p.emoji}</div><div className="truncate text-[10px] font-bold">{p.name}</div><div className="text-xs font-black">{p.position}/100</div></div>)}
          </div>
          <div className="relative w-full max-w-[min(94vw,560px)] aspect-square overflow-hidden rounded-xl border-[5px] border-amber-300 bg-[#fff3ce] shadow-2xl">
            <div className="grid h-full w-full grid-cols-10 grid-rows-10">
              {boardNumbers.map((num, idx) => {
                const row = Math.floor(idx / 10);
                const col = idx % 10;
                const cellNum = row % 2 === 0 ? row * 10 + (10 - col) : row * 10 + col + 1;
                const ladder = LADDERS[cellNum]; const snake = SNAKES[cellNum];
                const occupants = players.filter(p => p.position === cellNum);
                return <div key={num} className={`relative flex min-w-0 flex-col items-center justify-center border border-emerald-900/10 ${(row + col) % 2 ? 'bg-[#f6dca3]' : 'bg-[#fff0c8]'}`}>
                  <span className="absolute left-0.5 top-0.5 text-[clamp(7px,1.8vw,11px)] font-black text-emerald-950">{cellNum}</span>
                  {ladder && <span className="text-[clamp(12px,3vw,23px)]">🪜</span>}
                  {snake && <span className="text-[clamp(12px,3vw,23px)]">🐍</span>}
                  <div className="flex flex-wrap justify-center gap-0">{occupants.map(p => <span key={p.name} className="text-[clamp(12px,3vw,22px)] drop-shadow">{p.emoji}</span>)}</div>
                  {cellNum === 100 && <span className="absolute bottom-0 right-0 text-[10px]">🏆</span>}
                </div>;
              })}
            </div>
            <div className="pointer-events-none absolute bottom-1 left-1/2 -translate-x-1/2 rounded-full bg-emerald-950/80 px-2 py-0.5 text-[9px] font-bold text-white">हिमालको चौतारी · १००</div>
          </div>
          <div className="flex w-full max-w-[560px] items-center gap-3 rounded-2xl border border-white/15 bg-white/10 p-2">
            <button onClick={roll} disabled={rolling || moving || winner !== null} className="flex min-w-[92px] flex-col items-center rounded-xl bg-gradient-to-b from-amber-300 to-yellow-500 px-4 py-2 font-black text-emerald-950 disabled:opacity-50"><span className="text-3xl">{dice ? ['⚀','⚁','⚂','⚃','⚄','⚅'][dice-1] : '🎲'}</span><span className="text-xs">{rolling ? 'घुम्दै…' : 'पासा फाल्नुहोस्'}</span></button>
            <div className="min-w-0 flex-1 text-center text-xs font-bold leading-relaxed">{message}</div>
            {winner !== null && <button onClick={reset} className="rounded-xl bg-emerald-400 px-3 py-2 text-xs font-black text-emerald-950">फेरि खेल</button>}
          </div>
          {winner !== null && <div className="animate-bounce text-center text-xl font-black text-amber-200">🏆 बधाई छ! 🎉</div>}
        </div>
      )}
    </div>
  );
};
