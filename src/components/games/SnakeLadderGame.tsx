import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { HelpCircle, RotateCcw, Users, Volume2, VolumeX } from 'lucide-react';
import { GameRoom, PlayMode, UserProfile } from '../../types/game';
import { recordMatchResult, submitRoomMove } from '../../lib/cloudflareService';
import { soundFX } from '../../lib/sound';
import { triggerHaptic } from '../../lib/haptics';
import { InGameChatTrigger, InGameSpeechBubble } from '../InGameChatCorner';

type LastMoveTrace = {
  id: number;
  seat: number;
  from: number;
  dice: number;
  stepEnd: number;
  to: number;
  via: 'normal' | 'ladder' | 'snake' | 'bounce';
};

type SnakeLadderState = {
  positions: number[];
  turn: number;
  dice: number | null;
  winnerSeat: number | null;
  lastEvent: string;
  lastMove?: LastMoveTrace;
};

type Props = {
  mode: PlayMode;
  room: GameRoom | null;
  currentUser: UserProfile | null;
  onExit: () => void;
  onScoreSaved?: () => void;
  chatBubbles?: Record<string, string>;
  onSendInGameChat?: (text: string) => void;
};

type SoloSubMode = 'ai' | 'pass';

const LADDERS: Record<number, number> = {
  3: 22,
  8: 30,
  20: 41,
  28: 55,
  36: 57,
  51: 72,
  71: 92,
  80: 99,
};

const SNAKES: Record<number, number> = {
  17: 4,
  34: 12,
  47: 26,
  62: 19,
  64: 60,
  87: 24,
  93: 73,
  98: 78,
};

const SNAKE_THEMES = [
  { body: '#FB7185', spot: '#FFE4E6', head: '#E11D48', belly: '#FDA4AF' },
  { body: '#2DD4BF', spot: '#CCFBF1', head: '#0F766E', belly: '#99F6E4' },
  { body: '#A78BFA', spot: '#EDE9FE', head: '#6D28D9', belly: '#DDD6FE' },
  { body: '#FB923C', spot: '#FFEDD5', head: '#C2410C', belly: '#FED7AA' },
  { body: '#38BDF8', spot: '#E0F2FE', head: '#0369A1', belly: '#BAE6FD' },
  { body: '#F472B6', spot: '#FCE7F3', head: '#BE185D', belly: '#FBCFE8' },
  { body: '#4ADE80', spot: '#DCFCE7', head: '#15803D', belly: '#BBF7D0' },
  { body: '#FBBF24', spot: '#FEF3C7', head: '#B45309', belly: '#FDE68A' },
];

const ANIMAL_PAWNS = [
  { id: 'lion', icon: '🦁', nameNe: 'सिंह', grad: 'from-amber-400 to-orange-600', ring: '#FEF3C7' },
  { id: 'panda', icon: '🐼', nameNe: 'पाण्डा', grad: 'from-slate-500 to-slate-800', ring: '#E2E8F0' },
  { id: 'rabbit', icon: '🐰', nameNe: 'खरायो', grad: 'from-pink-400 to-rose-600', ring: '#FCE7F3' },
  { id: 'tiger', icon: '🐯', nameNe: 'बाघ', grad: 'from-orange-400 to-red-600', ring: '#FFEDD5' },
  { id: 'frog', icon: '🐸', nameNe: 'भ्यागुता', grad: 'from-emerald-400 to-green-700', ring: '#DCFCE7' },
  { id: 'fox', icon: '🦊', nameNe: 'स्याल', grad: 'from-amber-500 to-rose-600', ring: '#FEF08A' },
] as const;

const PIP_LAYOUTS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[27, 27], [50, 50], [73, 73]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[27, 27], [73, 27], [50, 50], [27, 73], [73, 73]],
  6: [[28, 23], [72, 23], [28, 50], [72, 50], [28, 77], [72, 77]],
};

const SOLO_STORE_KEY = 'khelghar.snake_ladder.solo.v2';
const AVATAR_STORE_KEY = 'khelghar.snake_ladder.avatar.v1';

const initialState = (): SnakeLadderState => ({
  positions: [0, 0],
  turn: 0,
  dice: null,
  winnerSeat: null,
  lastEvent: 'तपाईंको पालो — पासा थिचेर खेल सुरु गरौँ!',
});

const isValidState = (v: unknown): v is SnakeLadderState => {
  const s = v as SnakeLadderState | null;
  return Boolean(
    s &&
      Array.isArray(s.positions) &&
      s.positions.length >= 2 &&
      typeof s.turn === 'number' &&
      s.positions.every((n) => Number.isInteger(n) && n >= 0 && n <= 100)
  );
};

function cellPoint(n: number): { x: number; y: number } {
  if (n <= 0) return { x: 4.5, y: 95.8 };
  const row = Math.floor((n - 1) / 10);
  const offset = (n - 1) % 10;
  const col = row % 2 === 0 ? offset : 9 - offset;
  return { x: col * 10 + 5, y: 95 - row * 10 };
}

function getSnakeGeometry(fromNum: number, toNum: number) {
  const a = cellPoint(fromNum);
  const b = cellPoint(toNum);
  const bend = (fromNum % 2 ? 1 : -1) * 9.5;
  const cp1 = { x: Math.max(4, Math.min(96, a.x + bend)), y: a.y + 11 };
  const cp2 = { x: Math.max(4, Math.min(96, b.x - bend)), y: b.y - 11 };
  const d = `M ${a.x} ${a.y} C ${cp1.x} ${cp1.y}, ${cp2.x} ${cp2.y}, ${b.x} ${b.y}`;
  const angleRad = Math.atan2(cp1.y - a.y, cp1.x - a.x);
  const headDeg = (angleRad * 180) / Math.PI - 90;
  return { a, b, cp1, cp2, d, headDeg };
}

function evalCubicBezier(
  a: { x: number; y: number },
  cp1: { x: number; y: number },
  cp2: { x: number; y: number },
  b: { x: number; y: number },
  t: number
): { x: number; y: number } {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  return {
    x: uuu * a.x + 3 * uu * t * cp1.x + 3 * u * tt * cp2.x + ttt * b.x,
    y: uuu * a.y + 3 * uu * t * cp1.y + 3 * u * tt * cp2.y + ttt * b.y,
  };
}

function getPawnCoord(pos: number, seat: number, sameSquare: boolean): { x: number; y: number } {
  if (pos <= 0) {
    return { x: seat === 0 ? 3.3 : 6.9, y: 96.4 };
  }
  const base = cellPoint(pos);
  if (!sameSquare) return base;
  return {
    x: base.x + (seat === 0 ? -1.9 : 1.9),
    y: base.y + (seat === 0 ? -0.9 : 1.1),
  };
}

const StoryDiceFace: React.FC<{
  value: number;
  rolling: boolean;
  active: boolean;
  onClick?: () => void;
  disabled?: boolean;
}> = ({ value, rolling, active, onClick, disabled = false }) => {
  const pips = PIP_LAYOUTS[value] || PIP_LAYOUTS[1];
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label="पासा"
      className={`group relative flex flex-col items-center justify-center shrink-0 focus:outline-none ${
        active && !disabled ? 'cursor-pointer' : 'cursor-default'
      }`}
    >
      {/* Dynamic ground shadow reacting to dice bounce */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute -bottom-1.5 h-2.5 w-12 rounded-full bg-black/55 blur-[2px] transition-all ${
          rolling ? 'sl-dice-shadow' : active ? 'opacity-85 scale-100' : 'opacity-45 scale-90'
        }`}
      />
      {active && !rolling && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -inset-1.5 rounded-[22px] bg-amber-300/40 blur-[4px] animate-pulse"
        />
      )}
      <div
        className={`relative flex h-14 w-14 items-center justify-center rounded-2xl border-2 transition-transform ${
          rolling
            ? 'sl-dice-tumble border-amber-300 bg-gradient-to-br from-[#FFFFFF] via-[#FEF5D4] to-[#E6C57E] shadow-[0_6px_0_#92400E,0_14px_24px_rgba(0,0,0,0.5)]'
            : active
            ? 'border-amber-200 bg-gradient-to-br from-[#FFFFFF] via-[#FFF8DC] to-[#F3D27A] shadow-[0_5px_0_#92400E,0_10px_20px_rgba(251,191,36,0.45)] group-hover:-translate-y-0.5 group-active:translate-y-0.5 group-active:scale-95'
            : 'border-[#92400E]/60 bg-gradient-to-br from-[#F7F0DF] via-[#E8DBB8] to-[#C8B282] shadow-[0_3px_0_#6B3F12,0_5px_12px_rgba(0,0,0,0.35)] opacity-75'
        }`}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-2 top-1 h-2 rounded-full bg-white/80 blur-[0.5px]"
        />
        <svg viewBox="0 0 100 100" className="h-10 w-10 drop-shadow-[0_1px_0_rgba(255,255,255,0.65)]" aria-hidden="true">
          {pips.map(([cx, cy], idx) => (
            <g key={idx}>
              <circle
                cx={cx}
                cy={cy}
                r={value === 1 ? 16 : 10.8}
                fill={value === 1 ? '#E11D48' : value === 6 ? '#059669' : '#1E293B'}
              />
              <circle
                cx={cx - (value === 1 ? 3.5 : 2)}
                cy={cy - (value === 1 ? 3.5 : 2)}
                r={value === 1 ? 3.5 : 2.1}
                fill="rgba(255,255,255,0.35)"
              />
            </g>
          ))}
        </svg>
      </div>
    </button>
  );
};

export const SnakeLadderGame: React.FC<Props> = ({
  mode,
  room,
  currentUser,
  onExit,
  onScoreSaved,
  chatBubbles,
  onSendInGameChat,
}) => {
  const online = mode === 'online' && Boolean(room);

  const [soloSubMode, setSoloSubMode] = useState<SoloSubMode>(() => {
    try {
      const saved = localStorage.getItem(SOLO_STORE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.subMode === 'pass') return 'pass';
      }
    } catch {
      // ignore storage errors
    }
    return 'ai';
  });

  const [myAnimalIdx, setMyAnimalIdx] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(AVATAR_STORE_KEY);
      const idx = Number(raw);
      if (Number.isInteger(idx) && idx >= 0 && idx < ANIMAL_PAWNS.length) return idx;
    } catch {
      // ignore storage errors
    }
    return 0;
  });

  const [localState, setLocalState] = useState<SnakeLadderState>(() => {
    try {
      const saved = localStorage.getItem(SOLO_STORE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (isValidState(parsed?.state) && parsed.state.winnerSeat === null) {
          return parsed.state;
        }
      }
    } catch {
      // ignore storage errors
    }
    return initialState();
  });

  const [visualPositions, setVisualPositions] = useState<number[]>(() =>
    online && room && isValidState(room.gameState) ? room.gameState.positions : localState.positions
  );
  const visualPositionsRef = useRef<number[]>(visualPositions);
  visualPositionsRef.current = visualPositions;

  const [glideOverride, setGlideOverride] = useState<Record<number, { x: number; y: number }>>({});
  const [hoppingSeat, setHoppingSeat] = useState<number | null>(null);
  const [activeSnakeKey, setActiveSnakeKey] = useState<number | null>(null);
  const [activeLadderKey, setActiveLadderKey] = useState<number | null>(null);
  const [rolling, setRolling] = useState(false);
  const [diceFace, setDiceFace] = useState<number>(
    () => (online && room && isValidState(room.gameState) ? room.gameState.dice : localState.dice) || 5
  );
  const [bannerMoment, setBannerMoment] = useState<{
    kind: 'ladder' | 'snake' | 'six' | 'bounce';
    text: string;
  } | null>(null);
  const [muted, setMuted] = useState<boolean>(() => soundFX.isMuted());
  const [busy, setBusy] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [showAnimalPicker, setShowAnimalPicker] = useState(false);
  const [celebrated, setCelebrated] = useState(false);
  const [scoreSaved, setScoreSaved] = useState(false);
  const [notice, setNotice] = useState('');

  const rollLock = useRef(false);
  const mountedRef = useRef(true);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const lastRemoteAnimIdRef = useRef<number>(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, []);

  const state = useMemo(() => {
    if (online && room && isValidState(room.gameState)) return room.gameState;
    return localState;
  }, [online, room, localState]);

  useEffect(() => {
    if (online) return;
    try {
      localStorage.setItem(
        SOLO_STORE_KEY,
        JSON.stringify({ subMode: soloSubMode, state: localState })
      );
    } catch {
      // ignore storage errors
    }
  }, [online, soloSubMode, localState]);

  useEffect(() => {
    try {
      localStorage.setItem(AVATAR_STORE_KEY, String(myAnimalIdx));
    } catch {
      // ignore storage errors
    }
  }, [myAnimalIdx]);

  const getAudioCtx = useCallback((): AudioContext | null => {
    if (muted || typeof window === 'undefined') return null;
    if (!audioCtxRef.current) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) audioCtxRef.current = new AudioCtx();
    }
    if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      void audioCtxRef.current.resume().catch(() => {});
    }
    return audioCtxRef.current;
  }, [muted]);

  const playTone = useCallback(
    (
      freq: number,
      duration: number,
      oscType: OscillatorType = 'triangle',
      peak = 0.13,
      delay = 0,
      endFreq?: number
    ) => {
      try {
        const ctx = getAudioCtx();
        if (!ctx) return;
        const start = ctx.currentTime + delay;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = oscType;
        osc.frequency.setValueAtTime(freq, start);
        if (endFreq !== undefined) {
          osc.frequency.exponentialRampToValueAtTime(Math.max(50, endFreq), start + duration);
        }
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(peak, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + duration + 0.02);
      } catch {
        // Audio is optional; gameplay never depends on it.
      }
    },
    [getAudioCtx]
  );

  const playSound = useCallback(
    (kind: 'dice' | 'hop' | 'ladder' | 'snake' | 'six' | 'bounce' | 'win', stepIdx = 0) => {
      if (muted) return;
      if (kind === 'dice') {
        [310, 420, 360, 490].forEach((f, i) => playTone(f, 0.045, 'triangle', 0.08, i * 0.055));
      } else if (kind === 'hop') {
        const scale = [392, 440, 493.88, 587.33, 659.25, 783.99];
        const f = scale[stepIdx % scale.length];
        playTone(f, 0.095, 'sine', 0.13, 0, f * 1.18);
      } else if (kind === 'ladder') {
        const notes = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1318.51];
        notes.forEach((f, i) => playTone(f, 0.16, 'triangle', 0.13, i * 0.075));
      } else if (kind === 'snake') {
        playTone(760, 0.56, 'sine', 0.13, 0, 190);
        playTone(210, 0.14, 'triangle', 0.11, 0.56, 260);
      } else if (kind === 'six') {
        [659.25, 783.99, 1046.5].forEach((f, i) => playTone(f, 0.16, 'sine', 0.12, i * 0.07));
      } else if (kind === 'bounce') {
        playTone(260, 0.14, 'triangle', 0.12, 0, 190);
        playTone(220, 0.14, 'sine', 0.1, 0.12, 290);
      } else if (kind === 'win') {
        [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((f, i) =>
          playTone(f, i >= 3 ? 0.36 : 0.18, 'triangle', 0.15, i * 0.11)
        );
      }
    },
    [muted, playTone]
  );

  const handleToggleMute = () => {
    const nextMuted = soundFX.toggleMute();
    setMuted(nextMuted);
    if (!nextMuted) {
      playTone(587.33, 0.11, 'sine', 0.11, 0, 783.99);
    }
  };

  const seatPawns = useMemo(() => {
    if (online) {
      return [ANIMAL_PAWNS[0], ANIMAL_PAWNS[1]];
    }
    const mine = ANIMAL_PAWNS[myAnimalIdx] || ANIMAL_PAWNS[0];
    const other = ANIMAL_PAWNS[(myAnimalIdx + 1) % ANIMAL_PAWNS.length];
    return [mine, other];
  }, [online, myAnimalIdx]);

  const mySeat = online && room && currentUser
    ? room.players.find((p) => p.uid === currentUser.uid)?.seatIndex ?? -1
    : soloSubMode === 'pass'
    ? state.turn
    : 0;

  const forfeitedUids = Array.isArray(
    (room?.gameState as { _forfeitedUids?: string[] } | undefined)?._forfeitedUids
  )
    ? ((room?.gameState as { _forfeitedUids?: string[] })._forfeitedUids as string[])
    : [];

  const spectator =
    online &&
    (mySeat < 0 ||
      !room?.playerUids.includes(currentUser?.uid || '') ||
      forfeitedUids.includes(currentUser?.uid || ''));

  const playerCount = 2;
  const playerNames = online
    ? [
        room?.players.find((p) => p.seatIndex === 0)?.displayName || 'खेलाडी १',
        room?.players.find((p) => p.seatIndex === 1)?.displayName || 'खेलाडी २',
      ]
    : soloSubMode === 'pass'
    ? [currentUser?.displayName || 'खेलाडी १', 'खेलाडी २']
    : [currentUser?.displayName || 'तपाईं', 'G साथी'];

  const controlPhase = (room?.gameState as { _roomControl?: { phase?: string } } | undefined)
    ?._roomControl?.phase;

  const canRoll =
    !busy &&
    state.winnerSeat === null &&
    (online ? state.turn === mySeat && room?.status === 'playing' && (!controlPhase || controlPhase === 'active') : soloSubMode === 'pass' || state.turn === 0) &&
    !spectator;

  const cellNumbers = useMemo(
    () =>
      Array.from({ length: 100 }, (_, i) => {
        const displayRow = Math.floor(i / 10);
        const col = i % 10;
        const boardRow = 9 - displayRow;
        return boardRow * 10 + (boardRow % 2 === 0 ? col + 1 : 10 - col);
      }),
    []
  );

  const showFloatingMoment = useCallback(
    (kind: 'ladder' | 'snake' | 'six' | 'bounce', text: string) => {
      setBannerMoment({ kind, text });
      window.setTimeout(() => {
        if (!mountedRef.current) return;
        setBannerMoment((prev) => (prev?.text === text ? null : prev));
      }, 2200);
    },
    []
  );

  const animatePathGlide = useCallback(
    (
      seat: number,
      fromNum: number,
      toNum: number,
      kind: 'ladder' | 'snake'
    ): Promise<void> => {
      return new Promise((resolve) => {
        const reducedMotion =
          typeof window !== 'undefined' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (reducedMotion) {
          setVisualPositions((prev) => prev.map((p, idx) => (idx === seat ? toNum : p)));
          resolve();
          return;
        }

        const duration = kind === 'snake' ? 760 : 620;
        const startAt = performance.now();
        const ladderStart = cellPoint(fromNum);
        const ladderEnd = cellPoint(toNum);
        const snakeGeo = kind === 'snake' ? getSnakeGeometry(fromNum, toNum) : null;

        if (kind === 'ladder') setActiveLadderKey(fromNum);
        else setActiveSnakeKey(fromNum);

        const step = (now: number) => {
          if (!mountedRef.current) {
            resolve();
            return;
          }
          const raw = Math.min(1, (now - startAt) / duration);
          const eased = raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2;

          let pt: { x: number; y: number };
          if (kind === 'snake' && snakeGeo) {
            pt = evalCubicBezier(snakeGeo.a, snakeGeo.cp1, snakeGeo.cp2, snakeGeo.b, eased);
          } else {
            pt = {
              x: ladderStart.x + (ladderEnd.x - ladderStart.x) * eased,
              y: ladderStart.y + (ladderEnd.y - ladderStart.y) * eased,
            };
          }
          setGlideOverride((prev) => ({ ...prev, [seat]: pt }));

          if (raw < 1) {
            requestAnimationFrame(step);
          } else {
            setGlideOverride((prev) => {
              const copy = { ...prev };
              delete copy[seat];
              return copy;
            });
            setActiveLadderKey(null);
            setActiveSnakeKey(null);
            setVisualPositions((prev) => prev.map((p, idx) => (idx === seat ? toNum : p)));
            resolve();
          }
        };

        requestAnimationFrame(step);
      });
    },
    []
  );

  const commit = async (next: SnakeLadderState): Promise<boolean> => {
    setNotice('');
    if (online && room) {
      const winner =
        next.winnerSeat === null
          ? undefined
          : room.players.find((p) => p.seatIndex === next.winnerSeat);
      try {
        await submitRoomMove({
          roomId: room.id,
          moveCount: room.moveCount + 1,
          currentTurnSeat: next.turn,
          gameState: {
            ...next,
            ...((room.gameState as Record<string, unknown> | undefined)?._roomControl
              ? { _roomControl: (room.gameState as Record<string, unknown>)._roomControl }
              : {}),
          },
          winnerUid: winner?.uid || '',
          winnerName: winner?.displayName || '',
        });
      } catch (err) {
        setVisualPositions(state.positions || [0, 0]);
        setNotice(
          err instanceof Error ? err.message : 'चाल सुरक्षित गर्न सकिएन। अवस्था रिफ्रेस हुँदैछ...'
        );
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('khelghar:force-resync'));
        }
        return false;
      }
    } else {
      setLocalState(next);
    }

    if (next.winnerSeat !== null && !celebrated) {
      setCelebrated(true);
      playSound('win');
      triggerHaptic('success');
      void confetti({ particleCount: 160, spread: 95, origin: { y: 0.56 } });
    }
    return true;
  };

  const makeMove = async (seat: number) => {
    if (rollLock.current || state.winnerSeat !== null || state.turn !== seat) return;
    rollLock.current = true;
    setBusy(true);
    setNotice('');
    setRolling(true);
    playSound('dice');
    triggerHaptic('light');

    try {
      for (let i = 0; i < 8; i += 1) {
        if (!mountedRef.current) return;
        setDiceFace(1 + Math.floor(Math.random() * 6));
        await new Promise((resolve) => window.setTimeout(resolve, 68));
      }
      if (!mountedRef.current) return;
      const value = 1 + Math.floor(Math.random() * 6);
      setDiceFace(value);
      setRolling(false);
      triggerHaptic(value === 6 ? 'medium' : 'light');

      const oldPosition = state.positions[seat] || 0;
      const target = oldPosition + value;
      let position = target > 100 ? oldPosition : target;
      let stepEnd = position;
      let via: LastMoveTrace['via'] = 'normal';
      let event = `${playerNames[seat]} लाई ${value} आयो।`;

      if (target > 100) {
        via = 'bounce';
        event = `${playerNames[seat]} लाई ${value} आयो — १०० पुग्न ठ्याक्कै ${100 - oldPosition} चाहिन्छ!`;
        playSound('bounce');
        showFloatingMoment('bounce', `ठ्याक्कै ${100 - oldPosition} चाहिन्छ!`);
      } else {
        for (let step = oldPosition + 1; step <= position; step += 1) {
          if (!mountedRef.current) return;
          setHoppingSeat(seat);
          setVisualPositions((prev) => prev.map((p, index) => (index === seat ? step : p)));
          playSound('hop', step - oldPosition - 1);
          await new Promise((resolve) => window.setTimeout(resolve, 165));
        }
        setHoppingSeat(null);
        stepEnd = position;

        if (LADDERS[position]) {
          const from = position;
          position = LADDERS[from];
          via = 'ladder';
          event = `🪜 वाह! ${playerNames[seat]} सिँढी चढेर ${position} पुग्नुभयो!`;
          playSound('ladder');
          triggerHaptic('success');
          showFloatingMoment('ladder', `🪜 सिँढी चढ्यो! ${from} → ${position}`);
          await new Promise((resolve) => window.setTimeout(resolve, 140));
          await animatePathGlide(seat, from, position, 'ladder');
        } else if (SNAKES[position]) {
          const from = position;
          position = SNAKES[from];
          via = 'snake';
          event = `🐍 सुलुल्ल! ${playerNames[seat]} ${from} बाट ${position} झर्नुभयो!`;
          playSound('snake');
          triggerHaptic('medium');
          showFloatingMoment('snake', `🐍 सुलुल्ल झर्‍यो! ${from} → ${position}`);
          await new Promise((resolve) => window.setTimeout(resolve, 140));
          await animatePathGlide(seat, from, position, 'snake');
        } else if (value === 6 && position < 100) {
          playSound('six');
          showFloatingMoment('six', '🎉 छक्का (6)! बोनस पालो!');
        }
      }

      if (!mountedRef.current) return;
      const positions = [...state.positions];
      positions[seat] = position;
      const won = position === 100;
      const bonusTurn = value === 6 && !won;
      const nextTurn = won || bonusTurn ? seat : (seat + 1) % playerCount;

      const finalEvent = won
        ? `🏆 बधाई छ! ${playerNames[seat]} १०० मा पुगी विजयी हुनुभयो!`
        : bonusTurn && via !== 'snake'
        ? `${event} बोनस पालो!`
        : event;

      const next: SnakeLadderState = {
        positions,
        turn: nextTurn,
        dice: value,
        winnerSeat: won ? seat : null,
        lastEvent: finalEvent,
        lastMove: {
          id: Date.now(),
          seat,
          from: oldPosition,
          dice: value,
          stepEnd,
          to: position,
          via,
        },
      };

      setVisualPositions(positions);
      await commit(next);
    } finally {
      if (mountedRef.current) {
        setHoppingSeat(null);
        setRolling(false);
        setBusy(false);
      }
      rollLock.current = false;
    }
  };

  // Remote opponent smooth hop + snake/ladder glide animation in online multiplayer
  useEffect(() => {
    if (!online || !room || !state.positions) return;
    let cancelled = false;
    const lm = state.lastMove;
    const runRemoteAnim = async () => {
      if (lm && lm.id && lm.id !== lastRemoteAnimIdRef.current && lm.seat !== mySeat) {
        lastRemoteAnimIdRef.current = lm.id;
        setDiceFace(lm.dice);
        if (lm.via !== 'bounce') {
          for (let step = lm.from + 1; step <= lm.stepEnd; step += 1) {
            if (cancelled || !mountedRef.current) return;
            setHoppingSeat(lm.seat);
            setVisualPositions((prev) => prev.map((p, idx) => (idx === lm.seat ? step : p)));
            playSound('hop', step - lm.from - 1);
            await new Promise((resolve) => window.setTimeout(resolve, 155));
          }
          setHoppingSeat(null);
          if (lm.via === 'ladder') {
            playSound('ladder');
            showFloatingMoment('ladder', `🪜 सिँढी चढ्यो! ${lm.stepEnd} → ${lm.to}`);
            await animatePathGlide(lm.seat, lm.stepEnd, lm.to, 'ladder');
          } else if (lm.via === 'snake') {
            playSound('snake');
            showFloatingMoment('snake', `🐍 सुलुल्ल झर्‍यो! ${lm.stepEnd} → ${lm.to}`);
            await animatePathGlide(lm.seat, lm.stepEnd, lm.to, 'snake');
          }
        }
      }
      if (cancelled || !mountedRef.current) return;
      for (let seat = 0; seat < 2; seat += 1) {
        const target = state.positions[seat] || 0;
        if (visualPositionsRef.current[seat] !== target) {
          setVisualPositions((prev) => prev.map((p, idx) => (idx === seat ? target : p)));
        }
      }
    };
    void runRemoteAnim();
    return () => {
      cancelled = true;
    };
  }, [online, room?.id, room?.moveCount]);

  // Solo AI turn automation
  useEffect(() => {
    if (online || soloSubMode !== 'ai' || state.winnerSeat !== null || state.turn !== 1 || busy || rolling) {
      return;
    }
    const timer = window.setTimeout(() => {
      void makeMove(1);
    }, 780);
    return () => window.clearTimeout(timer);
  }, [online, soloSubMode, state.winnerSeat, state.turn, state.positions, busy, rolling]);

  useEffect(() => {
    setCelebrated(false);
    setScoreSaved(false);
    setNotice('');
    setGlideOverride({});
  }, [room?.id]);

  useEffect(() => {
    if (state.winnerSeat !== null && currentUser && !scoreSaved && !spectator) {
      setScoreSaved(true);
      const won = online
        ? state.winnerSeat === mySeat
        : soloSubMode === 'pass'
        ? true
        : state.winnerSeat === 0;
      recordMatchResult({
        uid: currentUser.uid,
        gameType: 'snake_ladder',
        won,
        roomId: room?.id,
      })
        .then(() => onScoreSaved?.())
        .catch(() => {});
    }
  }, [state.winnerSeat, currentUser, scoreSaved, spectator, online, soloSubMode, mySeat, room?.id, onScoreSaved]);

  // Keyboard Space/Enter shortcut to roll dice
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.code === 'Space' || e.code === 'Enter') && canRoll && !showRules && !showAnimalPicker) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
        e.preventDefault();
        void makeMove(online ? mySeat : state.turn);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canRoll, online, mySeat, state.turn, showRules, showAnimalPicker]);

  const reset = (nextSubMode: SoloSubMode = soloSubMode) => {
    setSoloSubMode(nextSubMode);
    setLocalState(initialState());
    setVisualPositions([0, 0]);
    setGlideOverride({});
    setHoppingSeat(null);
    setBusy(false);
    setRolling(false);
    setBannerMoment(null);
    rollLock.current = false;
    setCelebrated(false);
    setScoreSaved(false);
    setNotice('');
    try {
      localStorage.removeItem(SOLO_STORE_KEY);
    } catch {
      // ignore
    }
  };

  const ladderArt = useMemo(
    () =>
      Object.entries(LADDERS).map(([fromStr, to]) => {
        const from = Number(fromStr);
        const a = cellPoint(from);
        const b = cellPoint(to);
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const px = (-dy / len) * 1.45;
        const py = (dx / len) * 1.45;
        const rungCount = Math.max(4, Math.round(len / 5.4));
        return { key: from, a, b, dx, dy, px, py, rungCount };
      }),
    []
  );

  const snakeArt = useMemo(
    () =>
      Object.entries(SNAKES).map(([fromStr, to], idx) => {
        const from = Number(fromStr);
        const geo = getSnakeGeometry(from, to);
        const theme = SNAKE_THEMES[idx % SNAKE_THEMES.length];
        return { key: from, ...geo, theme };
      }),
    []
  );

  const activeSeatForRoll = online ? mySeat : state.turn;
  const bothOnSameSquare = visualPositions[0] === visualPositions[1];

  return (
    <div
      className="relative flex h-full w-full flex-col justify-between overflow-hidden text-white select-none px-2 sm:px-4 py-1.5 sm:py-2"
      style={{
        background:
          'radial-gradient(circle at 50% 0%, #17594A 0%, #0E3B36 52%, #072226 100%)',
      }}
    >
      <style>{`
        @keyframes slDiceTumble {
          0% { transform: translateY(0) rotate(0deg) scale(1, 1); }
          18% { transform: translateY(-20px) rotate(135deg) scale(1.16, 1.16); }
          38% { transform: translateY(-26px) rotate(315deg) scale(1.08, 1.22); }
          58% { transform: translateY(-7px) rotate(500deg) scale(1.14, 0.92); }
          78% { transform: translateY(-13px) rotate(650deg) scale(1.06, 1.08); }
          92% { transform: translateY(2px) rotate(715deg) scale(1.12, 0.88); }
          100% { transform: translateY(0) rotate(720deg) scale(1, 1); }
        }
        @keyframes slDiceShadow {
          0%, 100% { transform: scale(1); opacity: 0.72; }
          36% { transform: scale(0.5); opacity: 0.25; }
          60% { transform: scale(0.88); opacity: 0.6; }
          78% { transform: scale(0.66); opacity: 0.35; }
        }
        @keyframes slMomentPop {
          0% { opacity: 0; transform: translate(-50%, 10px) scale(0.84); }
          18% { opacity: 1; transform: translate(-50%, 0) scale(1.04); }
          85% { opacity: 1; transform: translate(-50%, 0) scale(1); }
          100% { opacity: 0; transform: translate(-50%, -8px) scale(0.96); }
        }
        .sl-dice-tumble { animation: slDiceTumble 0.56s cubic-bezier(0.28, 0.84, 0.42, 1) infinite; }
        .sl-dice-shadow { animation: slDiceShadow 0.56s ease-in-out infinite; }
        .sl-moment-pop { animation: slMomentPop 2.2s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
      `}</style>

      {/* Single Compact Fullscreen Top Action Bar */}
      <header className="mx-auto flex h-10 w-full max-w-[600px] shrink-0 items-center justify-between gap-2">
        <button
          type="button"
          onClick={onExit}
          className="flex min-h-[38px] items-center gap-1 rounded-xl border border-white/15 bg-black/25 px-3 text-xs font-bold text-amber-50 hover:bg-black/40 whitespace-nowrap shrink-0"
        >
          ‹ बाहिर
        </button>

        <div className="flex min-w-0 items-center gap-2">
          <h1 className="truncate font-display text-sm sm:text-base font-bold text-amber-200">
            सर्प र सिँढी
          </h1>
          {!online ? (
            <div className="flex items-center rounded-lg bg-black/30 p-0.5 border border-white/10">
              <button
                type="button"
                onClick={() => reset('ai')}
                className={`px-2 py-1 text-[11px] font-bold rounded-md whitespace-nowrap transition-colors ${
                  soloSubMode === 'ai'
                    ? 'bg-amber-400 text-amber-950'
                    : 'text-emerald-100 hover:text-white'
                }`}
              >
                G साथी
              </button>
              <button
                type="button"
                onClick={() => reset('pass')}
                className={`px-2 py-1 text-[11px] font-bold rounded-md whitespace-nowrap transition-colors ${
                  soloSubMode === 'pass'
                    ? 'bg-amber-400 text-amber-950'
                    : 'text-emerald-100 hover:text-white'
                }`}
              >
                २ साथी
              </button>
            </div>
          ) : (
            <span className="font-mono-tabular text-[11px] text-amber-200/90 whitespace-nowrap">
              {room?.roomCode}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!online && (
            <>
              <button
                type="button"
                onClick={() => setShowAnimalPicker((v) => !v)}
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-black/25 text-base hover:bg-black/40"
                title="आफ्नो साथी छान्नुहोस्"
                aria-label="आफ्नो साथी छान्नुहोस्"
              >
                {seatPawns[0].icon}
              </button>
              <button
                type="button"
                onClick={() => reset(soloSubMode)}
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-black/25 text-emerald-100 hover:bg-black/40"
                title="नयाँ खेल"
                aria-label="नयाँ खेल"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setShowRules((v) => !v)}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-black/25 text-emerald-100 hover:bg-black/40"
            title="खेलको नियम"
            aria-label="खेलको नियम"
          >
            <HelpCircle className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleToggleMute}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-black/25 text-amber-200 hover:bg-black/40"
            title={muted ? 'आवाज खोल्नुहोस्' : 'आवाज बन्द गर्नुहोस्'}
            aria-label={muted ? 'आवाज खोल्नुहोस्' : 'आवाज बन्द गर्नुहोस्'}
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Player Status Strip */}
      <div className="mx-auto mt-1 flex w-full max-w-[600px] shrink-0 gap-2">
        {[0, 1].map((seat) => {
          const pawn = seatPawns[seat];
          const pos = visualPositions[seat] || 0;
          const active = state.turn === seat && state.winnerSeat === null;
          const uidKey =
            online && room
              ? room.players.find((p) => p.seatIndex === seat)?.uid ?? ''
              : seat === 0
              ? currentUser?.uid || 'local'
              : '';
          const bubbleText = uidKey ? chatBubbles?.[uidKey] : undefined;
          const roleText = online
            ? seat === mySeat
              ? 'तपाईं'
              : 'साथी'
            : soloSubMode === 'pass'
            ? `खेलाडी ${seat + 1}`
            : seat === 0
            ? 'तपाईं'
            : 'G साथी';

          return (
            <div
              key={seat}
              className={`relative flex flex-1 min-w-0 items-center gap-2 rounded-2xl border px-2.5 py-1.5 transition-colors ${
                active
                  ? 'border-amber-300 bg-amber-400/18 shadow-[0_0_16px_rgba(251,191,36,0.24)]'
                  : 'border-white/12 bg-black/20'
              }`}
            >
              <InGameSpeechBubble text={bubbleText} side="top" align={seat === 0 ? 'left' : 'right'} />
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 bg-gradient-to-br ${pawn.grad} text-xl shadow`}
                style={{ borderColor: pawn.ring }}
              >
                {pawn.icon}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-xs font-bold text-white">{playerNames[seat]}</span>
                  <span className="font-mono-tabular text-[11px] font-bold text-amber-200 shrink-0">
                    {pos === 0 ? 'सुरु' : `${pos}/100`}
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-1.5">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/35">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-amber-300 to-emerald-400 transition-all duration-200"
                      style={{ width: `${Math.max(4, pos)}%` }}
                    />
                  </div>
                  <span className="text-[10px] text-emerald-100/90 whitespace-nowrap">
                    {active ? 'पालो' : roleText}
                  </span>
                </div>
              </div>
              {online && seat === mySeat && onSendInGameChat && (
                <InGameChatTrigger
                  onSend={onSendInGameChat}
                  align={seat === 0 ? 'left' : 'right'}
                  allowTyping={room?.status === 'waiting'}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Main Centered 10x10 Storybook Board — fits 100% on both Mobile & Desktop */}
      <div className="relative flex min-h-0 flex-1 w-full items-center justify-center py-1">
        <div
          className="relative aspect-square rounded-[20px] border-[5px] border-[#92400E] bg-[#FEF3C7] p-[3px] shadow-[0_14px_38px_rgba(0,0,0,0.52)] [--sl-chrome:12.6rem] md:[--sl-chrome:17rem]"
          style={{
            width: 'min(95vw, calc(100dvh - var(--sl-chrome)), 560px)',
          }}
        >
          <div className="relative h-full w-full overflow-hidden rounded-[13px] border-2 border-[#FDE68A] bg-[#FFFDF5]">
            <div className="grid h-full w-full grid-cols-10 grid-rows-10">
              {cellNumbers.map((num, idx) => {
                const row = Math.floor(idx / 10);
                const col = idx % 10;
                const isLadderStart = Boolean(LADDERS[num]);
                const isSnakeHead = Boolean(SNAKES[num]);
                const isGoal = num === 100;
                const isStart = num === 1;
                const isMilestone = num === 25 || num === 50 || num === 75;

                const tileBg = isGoal
                  ? 'linear-gradient(145deg, #FEF08A, #F59E0B)'
                  : isStart
                  ? 'linear-gradient(145deg, #A7F3D0, #34D399)'
                  : isLadderStart
                  ? 'linear-gradient(145deg, #ECFCCB, #BEF264)'
                  : isSnakeHead
                  ? 'linear-gradient(145deg, #FFE4E6, #FECDD3)'
                  : (row + col) % 2 === 0
                  ? '#FFFDF5'
                  : num % 4 === 0
                  ? '#EFF6FF'
                  : '#FEF9C3';

                return (
                  <div
                    key={num}
                    className="relative flex min-w-0 items-center justify-center border border-[#D97706]/20"
                    style={{ background: tileBg }}
                  >
                    <span
                      className={`absolute left-[2px] top-[1px] z-[2] font-mono-tabular leading-none font-extrabold ${
                        isGoal
                          ? 'text-[#78350F] text-[clamp(8px,2vw,12px)]'
                          : 'text-[#451A03] text-[clamp(7px,1.75vw,11px)]'
                      }`}
                    >
                      {num}
                    </span>
                    {isGoal && (
                      <span className="text-[clamp(13px,3vw,20px)] leading-none" aria-hidden="true">
                        👑
                      </span>
                    )}
                    {isStart && (
                      <span className="absolute bottom-[1px] right-[2px] text-[clamp(8px,1.9vw,12px)]" aria-hidden="true">
                        🚩
                      </span>
                    )}
                    {isMilestone && (
                      <span className="text-[clamp(8px,1.8vw,12px)] opacity-45" aria-hidden="true">
                        ⭐
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Illustrated Storybook Ladders & Friendly Cartoon Snakes */}
            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 h-full w-full z-[3]"
              aria-hidden="true"
            >
              {/* Wooden / Bamboo Ladders */}
              {ladderArt.map(({ key, a, b, dx, dy, px, py, rungCount }) => {
                const lit = activeLadderKey === key;
                return (
                  <g key={`lad-${key}`} opacity={lit ? 1 : 0.94}>
                    {/* Drop shadow */}
                    <path
                      d={`M ${a.x + px + 0.4} ${a.y + py + 0.5} L ${b.x + px + 0.4} ${b.y + py + 0.5} M ${a.x - px + 0.4} ${a.y - py + 0.5} L ${b.x - px + 0.4} ${b.y - py + 0.5}`}
                      stroke="rgba(69,26,3,0.28)"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                    />
                    {/* Ladder rungs */}
                    {Array.from({ length: rungCount }, (_, i) => {
                      const t = (i + 1) / (rungCount + 1);
                      const rx = a.x + dx * t;
                      const ry = a.y + dy * t;
                      return (
                        <g key={i}>
                          <path
                            d={`M ${rx + px} ${ry + py} L ${rx - px} ${ry - py}`}
                            stroke="#92400E"
                            strokeWidth="1.2"
                            strokeLinecap="round"
                          />
                          <path
                            d={`M ${rx + px * 0.8} ${ry + py * 0.8} L ${rx - px * 0.8} ${ry - py * 0.8}`}
                            stroke="#FDE68A"
                            strokeWidth="0.55"
                            strokeLinecap="round"
                          />
                        </g>
                      );
                    })}
                    {/* Side rails */}
                    <path
                      d={`M ${a.x + px} ${a.y + py} L ${b.x + px} ${b.y + py} M ${a.x - px} ${a.y - py} L ${b.x - px} ${b.y - py}`}
                      stroke="#B45309"
                      strokeWidth="1.35"
                      strokeLinecap="round"
                    />
                    <path
                      d={`M ${a.x + px} ${a.y + py} L ${b.x + px} ${b.y + py} M ${a.x - px} ${a.y - py} L ${b.x - px} ${b.y - py}`}
                      stroke={lit ? '#FEF08A' : '#FBBF24'}
                      strokeWidth="0.5"
                      strokeLinecap="round"
                    />
                    {/* Top arrival sparkle star */}
                    <circle cx={b.x} cy={b.y} r={lit ? 2 : 1.15} fill="#FACC15" opacity="0.85" />
                  </g>
                );
              })}

              {/* Cute Friendly Storybook Snakes */}
              {snakeArt.map(({ key, a, b, d, headDeg, theme }) => {
                const lit = activeSnakeKey === key;
                return (
                  <g key={`snk-${key}`}>
                    {/* Soft shadow */}
                    <path
                      d={d}
                      fill="none"
                      stroke="rgba(15,23,42,0.22)"
                      strokeWidth="3.5"
                      strokeLinecap="round"
                      transform="translate(0.45 0.55)"
                    />
                    {/* Snake outer body */}
                    <path
                      d={d}
                      fill="none"
                      stroke={theme.head}
                      strokeWidth={lit ? 3.5 : 3.0}
                      strokeLinecap="round"
                    />
                    {/* Vibrant colored back */}
                    <path
                      d={d}
                      fill="none"
                      stroke={theme.body}
                      strokeWidth={lit ? 2.6 : 2.15}
                      strokeLinecap="round"
                    />
                    {/* Playful polka stripes */}
                    <path
                      d={d}
                      fill="none"
                      stroke={theme.spot}
                      strokeWidth="1.15"
                      strokeLinecap="round"
                      strokeDasharray="0.8 2.6"
                    />
                    {/* Cute tail tip */}
                    <circle cx={b.x} cy={b.y} r="1.15" fill={theme.belly} stroke={theme.head} strokeWidth="0.35" />

                    {/* Expressive Cartoon Snake Head */}
                    <g transform={`translate(${a.x}, ${a.y}) rotate(${headDeg})`}>
                      {/* Cute little forked smile tongue */}
                      <path
                        d="M 0 -2.3 L 0 -3.5 M 0 -3.5 L -0.6 -4.1 M 0 -3.5 L 0.6 -4.1"
                        stroke="#F43F5E"
                        strokeWidth="0.45"
                        strokeLinecap="round"
                        fill="none"
                      />
                      {/* Rounded head */}
                      <ellipse cx="0" cy="0" rx="2.45" ry="2.2" fill={theme.head} stroke="#FFFBEB" strokeWidth="0.45" />
                      {/* Rosy cheeks */}
                      <circle cx="-1.45" cy="-0.4" r="0.42" fill="#FDA4AF" opacity="0.85" />
                      <circle cx="1.45" cy="-0.4" r="0.42" fill="#FDA4AF" opacity="0.85" />
                      {/* Big friendly eyes */}
                      <circle cx="-0.95" cy="-0.35" r="0.72" fill="#FFFFFF" />
                      <circle cx="0.95" cy="-0.35" r="0.72" fill="#FFFFFF" />
                      <circle cx="-0.9" cy="-0.45" r="0.36" fill="#0F172A" />
                      <circle cx="0.9" cy="-0.45" r="0.36" fill="#0F172A" />
                      <circle cx="-1.05" cy="-0.6" r="0.14" fill="#FFFFFF" />
                      <circle cx="0.75" cy="-0.6" r="0.14" fill="#FFFFFF" />
                    </g>
                  </g>
                );
              })}
            </svg>

            {/* Animated Animal Pawns */}
            {visualPositions.map((position, seat) => {
              const pawn = seatPawns[seat];
              const override = glideOverride[seat];
              const pt = override ?? getPawnCoord(position, seat, bothOnSameSquare);
              const isTurnSeat = state.turn === seat && state.winnerSeat === null;
              const isHop = hoppingSeat === seat;
              const isStartPos = position <= 0 && !override;

              return (
                <div
                  key={seat}
                  className={`pointer-events-none absolute z-10 flex h-[9.2%] w-[9.2%] items-center justify-center rounded-full border-[2.5px] bg-gradient-to-br ${pawn.grad} text-[clamp(15px,4vw,25px)] ${
                    isTurnSeat
                      ? 'ring-[3px] ring-amber-300 shadow-[0_6px_14px_rgba(0,0,0,0.68),0_0_14px_rgba(251,191,36,0.9)]'
                      : 'shadow-[0_4px_10px_rgba(0,0,0,0.6)]'
                  }`}
                  style={{
                    left: `${pt.x}%`,
                    top: `${pt.y}%`,
                    borderColor: '#FFFFFF',
                    boxShadow: isTurnSeat
                      ? '0 5px 12px rgba(0,0,0,0.72), 0 0 0 2px #1B120B, 0 0 14px rgba(251,191,36,0.95)'
                      : '0 4px 8px rgba(0,0,0,0.62), 0 0 0 1.5px #1B120B',
                    transform: `translate(-50%, -50%) translateY(${isHop ? '-30%' : '0%'}) scale(${
                      isHop ? 1.22 : isStartPos ? 0.8 : 1.04
                    })`,
                    transition: override
                      ? 'none'
                      : 'left 145ms cubic-bezier(0.22, 1, 0.36, 1), top 145ms cubic-bezier(0.22, 1, 0.36, 1), transform 145ms ease',
                  }}
                >
                  <span className="drop-shadow-[0_1px_2px_rgba(0,0,0,0.5)]">{pawn.icon}</span>
                </div>
              );
            })}

            {/* Non-blocking Floating Moment Burst */}
            {bannerMoment && (
              <div
                className={`sl-moment-pop pointer-events-none absolute left-1/2 top-3 z-20 rounded-2xl border-2 px-4 py-1.5 text-center text-xs sm:text-sm font-black shadow-2xl whitespace-nowrap ${
                  bannerMoment.kind === 'ladder'
                    ? 'border-emerald-200 bg-emerald-500 text-emerald-950'
                    : bannerMoment.kind === 'snake'
                    ? 'border-rose-200 bg-rose-500 text-white'
                    : bannerMoment.kind === 'six'
                    ? 'border-amber-100 bg-amber-400 text-amber-950'
                    : 'border-sky-200 bg-sky-500 text-white'
                }`}
              >
                {bannerMoment.text}
              </div>
            )}

            {/* Final Match Winner Celebration Overlay */}
            {state.winnerSeat !== null && (
              <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]">
                <div className="w-full max-w-xs rounded-3xl border-4 border-amber-300 bg-gradient-to-b from-[#1A3B34] to-[#0E2421] p-5 text-center shadow-2xl">
                  <div className="mx-auto mb-2 flex h-16 w-16 items-center justify-center rounded-full border-2 border-amber-300 bg-amber-400/20 text-4xl">
                    {seatPawns[state.winnerSeat]?.icon || '🏆'}
                  </div>
                  <h2 className="font-display text-xl font-bold text-amber-200">
                    🏆 {playerNames[state.winnerSeat]} विजयी!
                  </h2>
                  <p className="mt-1 text-xs text-emerald-100">
                    {online && currentUser
                      ? 'स्कोर प्रोफाइलमा सुरक्षित गरियो।'
                      : '१०० मा पुग्न सफल हुनुभयो, बधाई छ!'}
                  </p>
                  <div className="mt-4 flex items-center justify-center gap-2">
                    {!online && (
                      <button
                        type="button"
                        onClick={() => reset(soloSubMode)}
                        className="min-h-[42px] flex-1 rounded-xl bg-amber-400 hover:bg-amber-300 px-4 py-2 text-xs font-black text-amber-950 whitespace-nowrap"
                      >
                        फेरि खेलौँ!
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onExit}
                      className="min-h-[42px] rounded-xl bg-white/15 hover:bg-white/25 px-4 py-2 text-xs font-bold text-white whitespace-nowrap"
                    >
                      बाहिर जाऔँ
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Online Move Error / Resync Notice */}
      {notice && (
        <div className="mx-auto mb-1 w-full max-w-[600px] shrink-0 rounded-xl border border-rose-400/50 bg-rose-950/85 px-3 py-1.5 text-center text-xs font-semibold text-rose-100">
          {notice}
        </div>
      )}

      {/* Waiting indicator when online friend hasn't joined yet */}
      {online && room?.status !== 'playing' && (
        <div className="mx-auto mb-1 text-center text-[11px] font-semibold text-amber-200 shrink-0">
          अर्को खेलाडी जोडिएपछि खेल सुरु हुन्छ।
        </div>
      )}

      {/* Bottom Tactile 3D Dice Bar (tap dice directly — no roll text button) */}
      <div className="mx-auto flex w-full max-w-[600px] shrink-0 items-center justify-between gap-3 rounded-2xl border border-white/15 bg-black/35 px-3.5 py-2 backdrop-blur-sm">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 bg-gradient-to-br ${
              seatPawns[state.turn]?.grad || 'from-amber-400 to-orange-600'
            } text-lg shadow`}
            style={{ borderColor: '#FFFFFF' }}
          >
            {seatPawns[state.turn]?.icon}
          </div>
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-xs font-bold leading-snug text-amber-50">
              {state.lastEvent}
            </p>
            {!online && soloSubMode === 'ai' && state.turn === 1 && state.winnerSeat === null && (
              <p className="mt-0.5 text-[10px] font-semibold text-emerald-300">
                G साथी चल्दैछ…
              </p>
            )}
          </div>
        </div>

        {state.winnerSeat !== null ? (
          <button
            type="button"
            onClick={online ? onExit : () => reset(soloSubMode)}
            className="min-h-[48px] shrink-0 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-black text-emerald-950 shadow-lg whitespace-nowrap"
          >
            {online ? 'बाहिर जाऔँ' : 'फेरि खेलौँ'}
          </button>
        ) : (
          <StoryDiceFace
            value={diceFace}
            rolling={rolling}
            active={canRoll}
            disabled={!canRoll}
            onClick={() => void makeMove(activeSeatForRoll)}
          />
        )}
      </div>

      {/* Kid-Friendly Rules Modal */}
      {showRules && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setShowRules(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl border-2 border-amber-300/60 bg-[#132F2B] p-5 text-white shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-amber-200">
                🐍 सर्प र सिँढी — कसरी खेल्ने?
              </h2>
              <button
                type="button"
                onClick={() => setShowRules(false)}
                className="rounded-lg bg-white/10 px-2.5 py-1 text-xs font-bold"
              >
                बन्द
              </button>
            </div>
            <ul className="space-y-2 text-xs leading-relaxed text-emerald-50">
              <li>🎲 पालो अनुसार ठूलो पासा बटन थिचेर अगाडि बढ्नुहोस्।</li>
              <li>🎉 छक्का (6) आएमा एक पटक बोनस पासा फाल्न पाइन्छ!</li>
              <li>🪜 सिँढीको फेदमा पुगे तुरुन्तै माथि चढ्न पाइन्छ।</li>
              <li>🐍 रमाइलो सर्पको टाउकोमा पुगे पुच्छरतिर सुलुल्ल झरिन्छ।</li>
              <li>👑 जित्नका लागि ठ्याक्कै १०० नम्बरको घरमा पुग्नुपर्छ।</li>
            </ul>
            <div className="flex items-center justify-between pt-1 text-[11px] text-amber-200">
              <span className="flex items-center gap-1">
                <Users className="h-3.5 w-3.5" />
                {online ? 'अनलाइन २ खेलाडी' : 'G साथी वा २ साथी सँगै'}
              </span>
              <button
                type="button"
                onClick={() => setShowRules(false)}
                className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-black text-amber-950"
              >
                खेलौँ!
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Animal Friend Picker Modal (Solo / Local Play) */}
      {showAnimalPicker && !online && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={() => setShowAnimalPicker(false)}
        >
          <div
            className="w-full max-w-xs rounded-3xl border-2 border-amber-300/60 bg-[#132F2B] p-4 text-center shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-display text-base font-bold text-amber-200">
              आफ्नो मनपर्ने साथी छान्नुहोस्
            </h2>
            <div className="grid grid-cols-3 gap-2">
              {ANIMAL_PAWNS.map((animal, idx) => (
                <button
                  key={animal.id}
                  type="button"
                  onClick={() => {
                    setMyAnimalIdx(idx);
                    setShowAnimalPicker(false);
                    playSound('six');
                  }}
                  className={`flex flex-col items-center gap-1 rounded-2xl border p-2.5 transition ${
                    myAnimalIdx === idx
                      ? 'border-amber-300 bg-amber-400/25'
                      : 'border-white/15 bg-white/5 hover:bg-white/10'
                  }`}
                >
                  <span className="text-3xl">{animal.icon}</span>
                  <span className="text-[11px] font-bold text-white">{animal.nameNe}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
