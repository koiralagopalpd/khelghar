import type { BoardState, CandyColor, CandyPieceData, LevelConfig, ObjectiveMode, SpecialType } from './types';

export const CANDY_COLORS: CandyColor[] = ['red', 'yellow', 'purple', 'orange', 'green', 'blue'];

export const CANDY_HEX: Record<CandyColor | 'rainbow', string> = {
  red: '#f43f5e',
  yellow: '#facc15',
  purple: '#a855f7',
  orange: '#fb923c',
  green: '#22c55e',
  blue: '#38bdf8',
  rainbow: '#f472b6',
};

export const CANDY_NE_NAME: Record<CandyColor, string> = {
  red: 'स्ट्रबेरी',
  yellow: 'कागती',
  purple: 'अंगुर',
  orange: 'सुन्तला',
  green: 'स्याउ',
  blue: 'ब्लुबेरी',
};

let nextCandyUid = 1;
export function newCandy(color?: CandyColor, special: SpecialType = 'none', isNew = false): CandyPieceData {
  const chosenColor = color ?? CANDY_COLORS[Math.floor(Math.random() * CANDY_COLORS.length)];
  return {
    id: nextCandyUid++,
    color: special === 'color-bomb' ? 'rainbow' : chosenColor,
    special,
    isNew,
  };
}

export function isAdjacent(a: number, b: number): boolean {
  const ra = Math.floor(a / 8);
  const ca = a % 8;
  const rb = Math.floor(b / 8);
  const cb = b % 8;
  return Math.abs(ra - rb) + Math.abs(ca - cb) === 1;
}

export interface MatchGroup {
  indices: number[];
  color: CandyColor;
  specialToSpawn: SpecialType;
  spawnIndex: number;
}

export function findMatchGroups(board: BoardState, pivotIndices: number[] = []): MatchGroup[] {
  const hRuns: number[][] = [];
  const vRuns: number[][] = [];

  // Horizontal runs >= 3
  for (let r = 0; r < 8; r++) {
    let c = 0;
    while (c < 8) {
      const piece = board[r * 8 + c];
      if (!piece || piece.color === 'rainbow') {
        c++;
        continue;
      }
      const color = piece.color;
      let end = c + 1;
      while (end < 8 && board[r * 8 + end]?.color === color) {
        end++;
      }
      if (end - c >= 3) {
        const run: number[] = [];
        for (let k = c; k < end; k++) run.push(r * 8 + k);
        hRuns.push(run);
      }
      c = end;
    }
  }

  // Vertical runs >= 3
  for (let c = 0; c < 8; c++) {
    let r = 0;
    while (r < 8) {
      const piece = board[r * 8 + c];
      if (!piece || piece.color === 'rainbow') {
        r++;
        continue;
      }
      const color = piece.color;
      let end = r + 1;
      while (end < 8 && board[end * 8 + c]?.color === color) {
        end++;
      }
      if (end - r >= 3) {
        const run: number[] = [];
        for (let k = r; k < end; k++) run.push(k * 8 + c);
        vRuns.push(run);
      }
      r = end;
    }
  }

  // Merge intersecting runs of the same color into connected MatchGroups (L, T, 5-in-a-row, etc.)
  const allRuns = [
    ...hRuns.map((cells) => ({ dir: 'h' as const, cells })),
    ...vRuns.map((cells) => ({ dir: 'v' as const, cells })),
  ];
  const visited = new Array(allRuns.length).fill(false);
  const groups: MatchGroup[] = [];

  for (let i = 0; i < allRuns.length; i++) {
    if (visited[i]) continue;
    visited[i] = true;
    const queue = [i];
    const groupRuns = [allRuns[i]];
    const color = board[allRuns[i].cells[0]]!.color as CandyColor;

    while (queue.length) {
      const cur = queue.shift()!;
      const curSet = new Set(allRuns[cur].cells);
      for (let j = 0; j < allRuns.length; j++) {
        if (visited[j]) continue;
        const jColor = board[allRuns[j].cells[0]]?.color;
        if (jColor !== color) continue;
        if (allRuns[j].cells.some((idx) => curSet.has(idx))) {
          visited[j] = true;
          queue.push(j);
          groupRuns.push(allRuns[j]);
        }
      }
    }

    const indexSet = new Set<number>();
    let maxH = 0;
    let maxV = 0;
    groupRuns.forEach((run) => {
      run.cells.forEach((idx) => indexSet.add(idx));
      if (run.dir === 'h') maxH = Math.max(maxH, run.cells.length);
      if (run.dir === 'v') maxV = Math.max(maxV, run.cells.length);
    });

    const indices = [...indexSet];
    let specialToSpawn: SpecialType = 'none';
    if (maxH >= 5 || maxV >= 5) {
      specialToSpawn = 'color-bomb';
    } else if (maxH >= 3 && maxV >= 3) {
      specialToSpawn = 'wrapped';
    } else if (maxH === 4) {
      // Horizontal 4-match creates vertical stripe (like classic Candy Crush)
      specialToSpawn = 'striped-v';
    } else if (maxV === 4) {
      // Vertical 4-match creates horizontal stripe
      specialToSpawn = 'striped-h';
    }

    // Prefer spawning at the player's swapped pivot cell if included in this match
    const pivotHit = pivotIndices.find((p) => indexSet.has(p));
    const spawnIndex = pivotHit ?? indices[Math.floor(indices.length / 2)];

    groups.push({
      indices,
      color,
      specialToSpawn,
      spawnIndex,
    });
  }

  return groups;
}

export function findAllMatchedIndices(board: BoardState): number[] {
  const set = new Set<number>();
  findMatchGroups(board).forEach((g) => g.indices.forEach((i) => set.add(i)));
  return [...set];
}

export function findHintPair(board: BoardState): [number, number] | null {
  // Priority 1: Special+Special adjacent swap
  for (let i = 0; i < 64; i++) {
    const p = board[i];
    if (!p) continue;
    const neighbors = [i % 8 < 7 ? i + 1 : -1, i < 56 ? i + 8 : -1].filter((n) => n >= 0);
    for (const j of neighbors) {
      const q = board[j];
      if (!q) continue;
      if (p.special === 'color-bomb' || q.special === 'color-bomb') return [i, j];
      if (p.special !== 'none' && q.special !== 'none') return [i, j];
    }
  }

  // Priority 2: Standard swap producing >= 3 match
  for (let i = 0; i < 64; i++) {
    const p = board[i];
    if (!p) continue;
    const neighbors = [i % 8 < 7 ? i + 1 : -1, i < 56 ? i + 8 : -1].filter((n) => n >= 0);
    for (const j of neighbors) {
      const q = board[j];
      if (!q || p.color === q.color) continue;
      const clone = [...board];
      clone[i] = q;
      clone[j] = p;
      if (findAllMatchedIndices(clone).length > 0) {
        return [i, j];
      }
    }
  }
  return null;
}

export function createPlayableBoard(): BoardState {
  for (let attempt = 0; attempt < 30; attempt++) {
    const board: BoardState = new Array(64).fill(null);
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const forbidden = new Set<CandyColor>();
        if (c >= 2) {
          const c1 = board[r * 8 + c - 1]?.color;
          const c2 = board[r * 8 + c - 2]?.color;
          if (c1 && c1 === c2 && c1 !== 'rainbow') forbidden.add(c1);
        }
        if (r >= 2) {
          const r1 = board[(r - 1) * 8 + c]?.color;
          const r2 = board[(r - 2) * 8 + c]?.color;
          if (r1 && r1 === r2 && r1 !== 'rainbow') forbidden.add(r1);
        }
        const allowed = CANDY_COLORS.filter((col) => !forbidden.has(col));
        const chosen = allowed[Math.floor(Math.random() * allowed.length)];
        board[r * 8 + c] = newCandy(chosen, 'none', false);
      }
    }
    if (findHintPair(board)) return board;
  }
  return createFallbackBoard();
}

function createFallbackBoard(): BoardState {
  const board: BoardState = [];
  for (let i = 0; i < 64; i++) {
    board.push(newCandy(CANDY_COLORS[(i + Math.floor(i / 8) * 2) % CANDY_COLORS.length]));
  }
  return board;
}

export function shufflePlayableBoard(current: BoardState): BoardState {
  // Keep special candies in place if possible, shuffle colors of normal candies until valid move exists & no immediate matches
  const specials = new Map<number, CandyPieceData>();
  const normals: CandyPieceData[] = [];
  current.forEach((cell, idx) => {
    if (!cell) return;
    if (cell.special !== 'none') specials.set(idx, cell);
    else normals.push(cell);
  });

  for (let attempt = 0; attempt < 25; attempt++) {
    const pool = [...normals];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const next: BoardState = new Array(64).fill(null);
    let cursor = 0;
    for (let i = 0; i < 64; i++) {
      if (specials.has(i)) next[i] = specials.get(i)!;
      else next[i] = { ...pool[cursor++], isNew: true };
    }
    if (findAllMatchedIndices(next).length === 0 && findHintPair(next)) {
      return next;
    }
  }
  return createPlayableBoard();
}

export function buildLevelConfig(level: number, checkpointDiff?: 'easy' | 'medium' | 'hard'): LevelConfig {
  const difficulty: 'easy' | 'medium' | 'hard' =
    checkpointDiff ?? (level < 35 ? 'easy' : level < 75 ? 'medium' : 'hard');

  const mode: ObjectiveMode =
    level >= 2 && level % 3 === 1
      ? 'jelly'
      : level % 3 === 2
      ? 'collect'
      : level >= 6 && level % 6 === 0
      ? 'both'
      : level === 1
      ? 'score'
      : 'jelly';

  // Let level 1 be a brisk iconic Score & Combo intro, level 2+ rotate Jelly, Collect, Both, Score
  const resolvedMode: ObjectiveMode =
    level === 1 ? 'score' : level % 4 === 2 ? 'jelly' : level % 4 === 3 ? 'collect' : level % 4 === 0 ? 'both' : 'score';

  const moves =
    difficulty === 'hard'
      ? 22 + (level % 3)
      : difficulty === 'medium'
      ? 24 + (level % 3)
      : 26 + (level % 3);

  const baseGoal =
    difficulty === 'hard'
      ? 1600 + level * 20
      : difficulty === 'medium'
      ? 1250 + level * 15
      : 900 + level * 12;

  const targetColor = CANDY_COLORS[(level - 1) % CANDY_COLORS.length];
  const targetCount = Math.min(34, 14 + Math.floor(level / 5) * 2);

  // Jelly patterns (0 = none, 1 = single jelly, 2 = double frosted jelly on harder levels)
  const initialJelly = new Array(64).fill(0);
  if (resolvedMode === 'jelly') {
    const doubleLayers = level >= 12;
    const patternType = level % 3;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const idx = r * 8 + c;
        let put = false;
        if (patternType === 0) {
          // Center 4x4 or 6x4 block
          put = r >= 2 && r <= 5 && c >= 1 && c <= 6;
        } else if (patternType === 1) {
          // Checkerboard center
          put = r >= 1 && r <= 6 && c >= 1 && c <= 6 && (r + c) % 2 === 0;
        } else {
          // Twin pillars
          put = r >= 1 && r <= 6 && (c === 1 || c === 2 || c === 5 || c === 6);
        }
        if (put) {
          initialJelly[idx] = doubleLayers && (r === 3 || r === 4) && (c === 3 || c === 4) ? 2 : 1;
        }
      }
    }
  }

  const totalJellyLayers = initialJelly.reduce((acc, v) => acc + v, 0);

  return {
    level,
    mode: resolvedMode,
    moves,
    goalScore: baseGoal,
    starThresholds: [baseGoal, Math.round(baseGoal * 1.45), Math.round(baseGoal * 2.0)],
    targetColor,
    targetCount,
    initialJelly,
    totalJellyLayers,
    difficulty,
  };
}
