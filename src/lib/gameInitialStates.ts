import type { GameType } from '../types/game';
import { selectQuizQuestionIds, type QuizCategory } from './quizQuestions';

export type BagChalPiece = 'T' | 'G' | null;

export interface InitialBaghChalState {
  board: BagChalPiece[];
  turn: 'G' | 'T';
  goatsToPlace: number;
  goatsCaptured: number;
  winner: 'G' | 'T' | null;
  lastFrom: number | null;
  lastTo: number | null;
  lastEvent: string;
}

export interface InitialPasaLudoState {
  playerCount: number;
  colorIndices: number[];
  tokens: number[][];
  turnSeat: number;
  dice: number | null;
  phase: 'roll' | 'move' | 'finished';
  consecutiveSixes: number;
  winnerSeat: number | null;
  lastEvent: string;
}

export interface InitialCarromCoin {
  id: number;
  type: 'W' | 'B' | 'Q';
  x: number;
  y: number;
  vx: number;
  vy: number;
  pocketed: boolean;
}

export interface InitialCarromState {
  playerCount?: number;
  coins: InitialCarromCoin[];
  turnSeat: number;
  queenOwnerSeat: number | null;
  queenPendingSeat: number | null;
  scores: [number, number];
  seatScores?: number[];
  winnerSeat: number | null;
  lastShot: null;
  lastEvent: string;
}

export interface InitialTayalChalTile {
  id: string;
  x: number;
  y: number;
  z: number;
  face: string;
  label: string;
  removed: boolean;
}

export interface InitialTayalChalState {
  tiles: InitialTayalChalTile[];
  scores: [number, number];
  turnSeat: number;
  turnEndsAtMs: number;
  level: number;
  combo: number;
  history: Array<{ removedIds: string[]; seat: number; delta: number; byUid: string }>;
  finished: boolean;
  winnerSeat: number | null;
  lastScoringSeat: number;
  lastAction: string;
  lastActionByUid: string;
  lastActionAtMs: number;
  lastEvent: string;
}

const TAYAL_FACES = [
  ['🏔️', 'हिमाल'], ['🌺', 'लालीगुराँस'], ['🦚', 'मयूर'], ['🥁', 'मादल'], ['🎻', 'सारङ्गी'],
  ['🪔', 'दीयो'], ['☀️', 'सूर्य'], ['🌙', 'चन्द्र'], ['🐘', 'हात्ती'], ['🐅', 'बाघ'],
  ['🦋', 'पुतली'], ['🌾', 'धान'], ['🍃', 'पात'], ['🪷', 'कमल'], ['🏵️', 'फूल'],
  ['🛕', 'मन्दिर'], ['🪘', 'ढोल'], ['🧿', 'मणि'], ['🐟', 'माछा'], ['🦌', 'मृग'],
  ['🍎', 'फल'], ['🥥', 'नरिवल'], ['🪁', 'चङ्गा'], ['🧵', 'धागो'], ['🪡', 'सियो'],
  ['🏺', 'घैँटो'], ['🪕', 'बाजा'], ['🦜', 'सुगा'], ['🐚', 'शङ्ख'], ['💠', 'वज्र'],
  ['🌈', 'इन्द्रेणी'], ['🔥', 'अग्नि'], ['🌳', 'रुख'], ['🦢', 'हंस'], ['🐢', 'कछुवा'],
  ['🎐', 'घण्टी'], ['🧡', 'माया'], ['🏞️', 'पहाड'], ['🌼', 'सयपत्री'], ['🦊', 'स्याल'],
  ['🍀', 'चारपाते'], ['🪨', 'ढुङ्गा'], ['🛶', 'डुङ्गा'], ['🪶', 'प्वाँख'], ['🐐', 'बाख्रा'],
];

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

export function createInitialPasaLudoState(playerCount = 2): InitialPasaLudoState {
  const colorIndices = playerCount === 2 ? [0, 2] : [0, 1, 2, 3].slice(0, playerCount);
  return {
    playerCount,
    colorIndices,
    tokens: Array.from({ length: playerCount }, () => [-1, -1, -1, -1]),
    turnSeat: 0,
    dice: null,
    phase: 'roll',
    consecutiveSixes: 0,
    winnerSeat: null,
    lastEvent: 'पासा घुमाएर खेल सुरु गर्नुहोस्!',
  };
}

export function createInitialBaghChalState(): InitialBaghChalState {
  const board: BagChalPiece[] = Array(25).fill(null);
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
  };
}

export function createInitialCarromState(playerCount = 2): InitialCarromState {
  const CENTER = 320;
  const COIN_R = 13.5;
  const count = playerCount >= 4 ? 4 : 2;
  const coins: InitialCarromCoin[] = [];
  let id = 0;

  coins.push({ id: id++, type: 'Q', x: CENTER, y: CENTER, vx: 0, vy: 0, pocketed: false });

  const r1 = COIN_R * 2 + 0.8;
  for (let i = 0; i < 6; i++) {
    const ang = (i * Math.PI) / 3;
    coins.push({
      id: id++,
      type: i % 2 === 0 ? 'W' : 'B',
      x: CENTER + Math.cos(ang) * r1,
      y: CENTER + Math.sin(ang) * r1,
      vx: 0,
      vy: 0,
      pocketed: false,
    });
  }

  const r2Corner = r1 * 2;
  const r2Mid = Math.sqrt(3) * r1;
  for (let i = 0; i < 12; i++) {
    const ang = (i * Math.PI) / 6;
    const dist = i % 2 === 0 ? r2Corner : r2Mid;
    coins.push({
      id: id++,
      type: i % 2 === 0 ? 'W' : 'B',
      x: CENTER + Math.cos(ang) * dist,
      y: CENTER + Math.sin(ang) * dist,
      vx: 0,
      vy: 0,
      pocketed: false,
    });
  }

  return {
    playerCount: count,
    coins,
    turnSeat: 0,
    queenOwnerSeat: null,
    queenPendingSeat: null,
    scores: [0, 0],
    seatScores: Array.from({ length: count }, () => 0),
    winnerSeat: null,
    lastShot: null,
    lastEvent: 'स्ट्राइकर सार्नुहोस् र तानेर हान्नुहोस्',
  };
}

export function createInitialTayalChalState(level = 1, now = Date.now()): InitialTayalChalState {
  const tiles: InitialTayalChalTile[] = [];
  let pairNo = 0;
  let seed = (Math.max(1, level) * 2654435761) >>> 0;
  const seededRandom = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const faceOrder = Array.from({ length: TAYAL_FACES.length }, (_, i) => i);
  for (let i = faceOrder.length - 1; i > 0; i--) {
    const j = Math.floor(seededRandom() * (i + 1));
    [faceOrder[i], faceOrder[j]] = [faceOrder[j], faceOrder[i]];
  }
  const layouts = layoutForLevel(Math.max(1, level));
  for (const layer of layouts) {
    for (let row = 0; row < layer.h; row++) {
      for (let pair = 0; pair < layer.w / 2; pair++) {
        const face = TAYAL_FACES[faceOrder[pairNo % TAYAL_FACES.length]];
        const left = pair;
        const right = layer.w - 1 - pair;
        for (const col of [left, right]) {
          tiles.push({
            id: 'L' + layer.z + '-R' + row + '-C' + col,
            x: layer.ox + col,
            y: layer.oy + row,
            z: layer.z,
            face: face[0],
            label: face[1],
            removed: false,
          });
        }
        pairNo++;
      }
    }
  }
  return {
    tiles,
    scores: [0, 0],
    turnSeat: 0,
    turnEndsAtMs: now + 15_000,
    level,
    combo: 0,
    history: [],
    finished: false,
    winnerSeat: null,
    lastScoringSeat: 0,
    lastAction: 'start',
    lastActionByUid: '',
    lastActionAtMs: now,
    lastEvent: 'तपाईंको पालो — १५ सेकेन्डमा सकेसम्म धेरै जोडी मिलाउनुहोस्।',
  };
}

export type CardSuit = 'S' | 'H' | 'D' | 'C';

export interface CallBreakCard {
  suit: CardSuit;
  rank: number; // 2..14 (14 = Ace)
}

export interface CallBreakPlayedCard {
  seat: number;
  card: CallBreakCard;
}

export interface InitialCallBreakState {
  round: number;
  totalRounds: number;
  phase: 'bid' | 'play' | 'round_summary' | 'finished';
  dealerSeat: number;
  turnSeat: number;
  hands: CallBreakCard[][];
  bids: Array<number | null>;
  tricksWon: number[];
  trick: CallBreakPlayedCard[];
  lastTrick: CallBreakPlayedCard[];
  lastTrickWinner: number | null;
  scores: number[];
  roundScores: number[][];
  winnerSeat: number | null;
  lastEvent: string;
}

export interface QuizSeatAnswer {
  choiceIdx: number;
  answeredAtMs: number;
  correct: boolean;
  points: number;
}

export interface InitialQuizState {
  playerCount: number;
  category: QuizCategory;
  questionIds: number[];
  currentQ: number;
  phase: 'question' | 'reveal' | 'finished';
  questionStartedAtMs: number;
  scores: number[];
  answers: Array<Record<string, QuizSeatAnswer>>;
  winnerSeat: number | null;
  lastEvent: string;
}

const SUITS: CardSuit[] = ['S', 'H', 'D', 'C'];
const SUIT_ORDER: Record<CardSuit, number> = { S: 0, H: 1, C: 2, D: 3 };

export function dealCallBreakHands(seedInput?: number): CallBreakCard[][] {
  const deck: CallBreakCard[] = [];
  for (const suit of SUITS) {
    for (let rank = 2; rank <= 14; rank++) {
      deck.push({ suit, rank });
    }
  }
  let seed = (seedInput ?? Date.now()) >>> 0;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return Array.from({ length: 4 }, (_, seat) =>
    deck
      .slice(seat * 13, (seat + 1) * 13)
      .sort((a, b) => SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit] || b.rank - a.rank)
  );
}

export function createInitialCallBreakState(totalRounds = 5, now = Date.now()): InitialCallBreakState {
  return {
    round: 1,
    totalRounds,
    phase: 'bid',
    dealerSeat: 0,
    turnSeat: 1,
    hands: dealCallBreakHands(now),
    bids: [null, null, null, null],
    tricksWon: [0, 0, 0, 0],
    trick: [],
    lastTrick: [],
    lastTrickWinner: null,
    scores: [0, 0, 0, 0],
    roundScores: [],
    winnerSeat: null,
    lastEvent: 'चरण १ · आफ्नो हात हेरेर बोल (Call) छान्नुहोस्!',
  };
}

export function createInitialQuizState(
  playerCount = 2,
  category: QuizCategory = 'mixed',
  now = Date.now()
): InitialQuizState {
  const count = Math.max(1, Math.min(4, playerCount));
  const questionIds = selectQuizQuestionIds(category, 10, now);
  return {
    playerCount: count,
    category,
    questionIds,
    currentQ: 0,
    phase: 'question',
    questionStartedAtMs: now,
    scores: Array.from({ length: count }, () => 0),
    answers: questionIds.map(() => ({})),
    winnerSeat: null,
    lastEvent: 'हाजिरी जवाफ सुरु भयो — १५ सेकेन्डमा सही उत्तर छान्नुहोस्!',
  };
}

export interface ChangaChetState {
  strings: [number, number];
  positions: [number, number];
  wind: number;
  round: number;
  turn: number;
  lastMove: { seat: number; action: 'pull' | 'loose' | 'cut' | 'dodge'; dmg: number; text: string } | null;
  winnerSeat: number | null;
  lastEvent: string;
}

export function createInitialChangaChetState(): ChangaChetState {
  return {
    strings: [100, 100],
    positions: [36, 64],
    wind: 1,
    round: 1,
    turn: 0,
    lastMove: null,
    winnerSeat: null,
    lastEvent: 'चङ्गा उडाउनुहोस्! हावाको वेग हेरेर झट्का वा ढिल दिनुहोस्।',
  };
}

export interface DandiBiyoState {
  round: number;
  maxRounds: number;
  scores: [number, number];
  turn: number;
  lastShot: { seat: number; flipQuality: number; strikeQuality: number; distance: number } | null;
  winnerSeat: number | null;
  lastEvent: string;
}

export function createInitialDandiBiyoState(): DandiBiyoState {
  return {
    round: 1,
    maxRounds: 5,
    scores: [0, 0],
    turn: 0,
    lastShot: null,
    winnerSeat: null,
    lastEvent: 'डन्डी बियो सुरु! बियो उछालेर ठीक समयमा प्रहार गर्नुहोस्।',
  };
}

export interface GattiState {
  levels: [number, number];
  scores: [number, number];
  round: number;
  turn: number;
  lastAttempt: { seat: number; level: number; cleared: boolean; scoreGain: number } | null;
  winnerSeat: number | null;
  lastEvent: string;
}

export function createInitialGattiState(): GattiState {
  return {
    levels: [1, 1],
    scores: [0, 0],
    round: 1,
    turn: 0,
    lastAttempt: null,
    winnerSeat: null,
    lastEvent: 'गट्टी सुरु! पहिले चरण १ (एक-एक गट्टी समेट्ने) खेल्नुहोस्।',
  };
}

export type Suit29 = 'S' | 'H' | 'D' | 'C';
export interface Card29 {
  suit: Suit29;
  rank: 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14; // 11=J, 12=Q, 13=K, 14=A
}

export interface TwentyNineState {
  round: number;
  dealerSeat: number;
  hands: Card29[][];
  phase: 'bid' | 'trump_pick' | 'play' | 'round_summary' | 'finished';
  turn: number;
  bids: (number | 'pass' | null)[];
  highBid: number;
  bidderSeat: number | null;
  trumpSuit: Suit29 | null;
  trumpRevealed: boolean;
  trick: { seat: number; card: Card29 }[];
  lastTrick: { seat: number; card: Card29 }[];
  lastTrickWinner: number | null;
  cardPoints: [number, number];
  teamScores: [number, number];
  winnerSeat: number | null;
  lastEvent: string;
}

export function createTwentyNineHands(seed = Date.now()): Card29[][] {
  const suits: Suit29[] = ['S', 'H', 'D', 'C'];
  const ranks: Card29['rank'][] = [7, 8, 9, 10, 11, 12, 13, 14];
  const deck: Card29[] = [];
  for (const suit of suits) {
    for (const rank of ranks) deck.push({ suit, rank });
  }
  let s = Math.floor(seed % 2147483647) || 123456;
  const rnd = () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647;
  };
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return [deck.slice(0, 8), deck.slice(8, 16), deck.slice(16, 24), deck.slice(24, 32)];
}

export function createInitialTwentyNineState(now = Date.now()): TwentyNineState {
  return {
    round: 1,
    dealerSeat: 0,
    hands: createTwentyNineHands(now),
    phase: 'bid',
    turn: 1,
    bids: [null, null, null, null],
    highBid: 15,
    bidderSeat: null,
    trumpSuit: null,
    trumpRevealed: false,
    trick: [],
    lastTrick: [],
    lastTrickWinner: null,
    cardPoints: [0, 0],
    teamScores: [0, 0],
    winnerSeat: null,
    lastEvent: 'चरण १ · सुरुका ४ पत्ती हेरेर १६–२८ बीच बोल (Bid) लगाउनुहोस्!',
  };
}

export interface CheckersState {
  board: number[]; // 64 cells: 0 empty, 1/-1 man, 2/-2 king
  turn: number;
  mustContinueFrom: number | null;
  captures: [number, number];
  lastMove: { from: number; to: number; jumped: number[] } | null;
  winnerSeat: number | null;
  lastEvent: string;
}

export function createInitialCheckersState(): CheckersState {
  const board = Array(64).fill(0);
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if ((r + c) % 2 === 1) {
        if (r < 3) board[r * 8 + c] = -1;
        else if (r > 4) board[r * 8 + c] = 1;
      }
    }
  }
  return {
    board,
    turn: 0,
    mustContinueFrom: null,
    captures: [0, 0],
    lastMove: null,
    winnerSeat: null,
    lastEvent: 'चेकर्स सुरु भयो — रातो गोटीको पालो।',
  };
}

export interface AksharKhelState {
  questionIds: number[];
  currentQ: number;
  phase: 'question' | 'reveal' | 'finished';
  scores: number[];
  answers: Record<string, { choiceIdx: number; correct: boolean; points: number }>[];
  winnerSeat: number | null;
  lastEvent: string;
}

export function createInitialAksharKhelState(playerCount = 2, now = Date.now()): AksharKhelState {
  const count = Math.max(1, Math.min(2, playerCount));
  const pool = Array.from({ length: 24 }, (_, i) => i);
  let s = Math.floor(now % 2147483647) || 4321;
  for (let i = pool.length - 1; i > 0; i--) {
    s = (s * 48271) % 2147483647;
    const j = s % (i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const questionIds = pool.slice(0, 10);
  return {
    questionIds,
    currentQ: 0,
    phase: 'question',
    scores: Array.from({ length: count }, () => 0),
    answers: questionIds.map(() => ({})),
    winnerSeat: null,
    lastEvent: 'अक्षर खेल सुरु भयो — चित्र हेरेर सही नेपाली अक्षर वा शब्द छान्नुहोस्!',
  };
}

export interface HisabProblem {
  a: number;
  b: number;
  op: '+' | '-' | '×';
  ans: number;
  options: number[];
  emoji: string;
}

export interface HisabDaudState {
  problems: HisabProblem[];
  currentQ: number;
  phase: 'question' | 'reveal' | 'finished';
  positions: number[];
  scores: number[];
  answers: Record<string, { choiceIdx: number; correct: boolean; points: number }>[];
  winnerSeat: number | null;
  lastEvent: string;
}

export function createInitialHisabDaudState(playerCount = 2, now = Date.now()): HisabDaudState {
  const count = Math.max(1, Math.min(2, playerCount));
  const emojis = ['🍎', '🥭', '🍌', '🍊', '⭐', '🦋', '🌸', '🍓', '🧸', '🎈'];
  let s = Math.floor(now % 2147483647) || 9876;
  const rnd = () => {
    s = (s * 48271) % 2147483647;
    return s;
  };
  const problems: HisabProblem[] = [];
  for (let i = 0; i < 10; i++) {
    const mode = i < 4 ? '+' : i < 7 ? '-' : '×';
    let a = 1 + (rnd() % 9);
    let b = 1 + (rnd() % 9);
    if (mode === '-' && b > a) [a, b] = [b, a];
    if (mode === '×') {
      a = 2 + (rnd() % 7);
      b = 2 + (rnd() % 6);
    }
    const ans = mode === '+' ? a + b : mode === '-' ? a - b : a * b;
    const opts = new Set<number>([ans]);
    while (opts.size < 4) {
      const delta = (rnd() % 7) - 3;
      const cand = Math.max(0, ans + (delta === 0 ? 4 : delta));
      opts.add(cand);
    }
    const arr = Array.from(opts);
    for (let k = arr.length - 1; k > 0; k--) {
      const j = rnd() % (k + 1);
      [arr[k], arr[j]] = [arr[j], arr[k]];
    }
    problems.push({ a, b, op: mode, ans, options: arr, emoji: emojis[i % emojis.length] });
  }
  return {
    problems,
    currentQ: 0,
    phase: 'question',
    positions: Array.from({ length: count }, () => 0),
    scores: Array.from({ length: count }, () => 0),
    answers: problems.map(() => ({})),
    winnerSeat: null,
    lastEvent: 'हिसाब दौड सुरु! सगरमाथा पुग्न छिटो र सही उत्तर दिनुहोस्!',
  };
}

export interface NepalKhojState {
  cards: { id: number; pairId: string; flipped: boolean; matchedBy: number | null }[];
  turn: number;
  scores: [number, number];
  flippedIndices: number[];
  lastFact: string;
  winnerSeat: number | null;
  lastEvent: string;
}

export function createInitialNepalKhojState(now = Date.now()): NepalKhojState {
  const pairIds = ['danphe', 'gurans', 'sagarmatha', 'gainda', 'lumbini', 'sarangi', 'dhaka', 'khukuri'];
  const raw = [...pairIds, ...pairIds];
  let s = Math.floor(now % 2147483647) || 5555;
  for (let i = raw.length - 1; i > 0; i--) {
    s = (s * 48271) % 2147483647;
    const j = s % (i + 1);
    [raw[i], raw[j]] = [raw[j], raw[i]];
  }
  return {
    cards: raw.map((pairId, idx) => ({ id: idx, pairId, flipped: false, matchedBy: null })),
    turn: 0,
    scores: [0, 0],
    flippedIndices: [],
    lastFact: 'नेपालका प्रसिद्ध प्रतीकहरूको जोडा मिलाएर ज्ञान बटुल्नुहोस्!',
    winnerSeat: null,
    lastEvent: 'नेपाल खोज सुरु भयो — पहिलो कार्ड पल्टाउनुहोस्!',
  };
}

export function buildRoomInitialState(gameType: GameType, maxPlayers: number, now = Date.now()): Record<string, unknown> {
  if (gameType === 'pasa_ludo') {
    return createInitialPasaLudoState(maxPlayers) as unknown as Record<string, unknown>;
  }
  if (gameType === 'snake_ladder') {
    return { positions: [0, 0], turn: 0, dice: null, winnerSeat: null, lastEvent: 'खेल सुरु भयो — पहिलो खेलाडीको पालो।' };
  }
  if (gameType === 'bagh_chal') {
    return createInitialBaghChalState() as unknown as Record<string, unknown>;
  }
  if (gameType === 'tayal_chal') {
    return createInitialTayalChalState(1, now) as unknown as Record<string, unknown>;
  }
  if (gameType === 'call_break') {
    return createInitialCallBreakState(5, now) as unknown as Record<string, unknown>;
  }
  if (gameType === 'quiz') {
    return createInitialQuizState(maxPlayers, 'mixed', now) as unknown as Record<string, unknown>;
  }
  if (gameType === 'changa_chet') {
    return createInitialChangaChetState() as unknown as Record<string, unknown>;
  }
  if (gameType === 'dandi_biyo') {
    return createInitialDandiBiyoState() as unknown as Record<string, unknown>;
  }
  if (gameType === 'gatti') {
    return createInitialGattiState() as unknown as Record<string, unknown>;
  }
  if (gameType === 'twenty_nine') {
    return createInitialTwentyNineState(now) as unknown as Record<string, unknown>;
  }
  if (gameType === 'checkers') {
    return createInitialCheckersState() as unknown as Record<string, unknown>;
  }
  if (gameType === 'akshar_khel') {
    return createInitialAksharKhelState(maxPlayers, now) as unknown as Record<string, unknown>;
  }
  if (gameType === 'hisab_daud') {
    return createInitialHisabDaudState(maxPlayers, now) as unknown as Record<string, unknown>;
  }
  if (gameType === 'nepal_khoj') {
    return createInitialNepalKhojState(now) as unknown as Record<string, unknown>;
  }
  return createInitialCarromState(maxPlayers) as unknown as Record<string, unknown>;
}
