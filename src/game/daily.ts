import { generateFairTray } from './rng';
import {
  GRID_SIZE,
  type ColorId,
  type DailyObjective,
  type GameState,
} from './types';

export interface StatefulRng {
  next: () => number;
  getState: () => number;
}

export function getTodayDateKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getPreviousDateKey(dateKey: string): string {
  const parts = dateKey.split('-').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return getTodayDateKey();
  }
  const prev = new Date(parts[0], parts[1] - 1, parts[2] - 1);
  return getTodayDateKey(prev);
}

// FNV-1a 32-bit hash for deterministic daily seed from YYYY-MM-DD
export function hashDateSeed(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// Stateful Mulberry32 PRNG whose internal state can be persisted across moves
export function createStatefulRng(initialSeed: number): StatefulRng {
  let state = initialSeed >>> 0;
  return {
    next: () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    getState: () => state >>> 0,
  };
}

// 6 symmetric architectural templates (20–24 cells each, never exceeding 6 cells per row/col)
const DAILY_TEMPLATES: readonly (readonly string[])[] = [
  // 0: Corner bastions
  [
    '##....##',
    '#......#',
    '........',
    '...##...',
    '...##...',
    '........',
    '#......#',
    '##....##',
  ],
  // 1: Hollow diamond
  [
    '........',
    '...##...',
    '..#..#..',
    '.#....#.',
    '.#....#.',
    '..#..#..',
    '...##...',
    '........',
  ],
  // 2: Twin pillars
  [
    '........',
    '.#....#.',
    '.#....#.',
    '.##..##.',
    '.##..##.',
    '.#....#.',
    '.#....#.',
    '........',
  ],
  // 3: Stepped frame
  [
    '..####..',
    '........',
    '#......#',
    '#..##..#',
    '#..##..#',
    '#......#',
    '........',
    '..####..',
  ],
  // 4: Checkerboard islands
  [
    '........',
    '.##..##.',
    '.##..##.',
    '........',
    '........',
    '.##..##.',
    '.##..##.',
    '........',
  ],
  // 5: Cross alcoves
  [
    '...##...',
    '...##...',
    '........',
    '##....##',
    '##....##',
    '........',
    '...##...',
    '...##...',
  ],
];

function rowCount(board: (ColorId | null)[][], r: number): number {
  let n = 0;
  for (let c = 0; c < GRID_SIZE; c++) if (board[r][c] !== null) n++;
  return n;
}

function colCount(board: (ColorId | null)[][], c: number): number {
  let n = 0;
  for (let r = 0; r < GRID_SIZE; r++) if (board[r][c] !== null) n++;
  return n;
}

export function createDailyChallengeState(dateKey: string = getTodayDateKey()): GameState {
  const rng = createStatefulRng(hashDateSeed(`prisma-daily-v2-${dateKey}`));

  const kind: DailyObjective['kind'] = rng.next() < 0.55 ? 'lines' : 'gems';
  const lineTargets = [10, 12, 14, 15];
  const gemTargets = [5, 6, 7];
  const target =
    kind === 'lines'
      ? lineTargets[Math.floor(rng.next() * lineTargets.length)]
      : gemTargets[Math.floor(rng.next() * gemTargets.length)];

  const dailyObjective: DailyObjective = {
    kind,
    target,
    current: 0,
    label: kind === 'lines' ? `Limpe ${target} linhas` : `Colete ${target} Cristais`,
  };

  const board: (ColorId | null)[][] = Array.from({ length: GRID_SIZE }, () =>
    Array.from({ length: GRID_SIZE }, () => null),
  );
  const gems: boolean[][] = Array.from({ length: GRID_SIZE }, () =>
    Array.from({ length: GRID_SIZE }, () => false),
  );

  const templateIdx = Math.floor(rng.next() * DAILY_TEMPLATES.length);
  const template = DAILY_TEMPLATES[templateIdx];
  const primaryColor = Math.floor(rng.next() * 6) as ColorId;
  const secondaryColor = ((primaryColor + 2 + Math.floor(rng.next() * 2)) % 6) as ColorId;

  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      if (template[r][c] === '#') {
        const useSecondary = (r + c) % 3 === 0;
        board[r][c] = useSecondary ? secondaryColor : primaryColor;
      }
    }
  }

  // Add 4–6 mirrored accent blocks while ensuring no row/col starts > 6 filled
  const targetExtraPairs = 2 + Math.floor(rng.next() * 2); // 4 or 6 blocks
  let addedPairs = 0;
  for (let attempt = 0; attempt < 30 && addedPairs < targetExtraPairs; attempt++) {
    const r = Math.floor(rng.next() * GRID_SIZE);
    const c = Math.floor(rng.next() * 4);
    const mc = GRID_SIZE - 1 - c;
    if (board[r][c] !== null || board[r][mc] !== null) continue;
    if (rowCount(board, r) + 2 > 6) continue;
    if (colCount(board, c) + 1 > 6 || colCount(board, mc) + 1 > 6) continue;
    const color = ((primaryColor + 1 + (attempt % 4)) % 6) as ColorId;
    board[r][c] = color;
    board[r][mc] = color;
    addedPairs++;
  }

  // Place 2 (lines objective) or 3 (gems objective) starting Crystal gems onto occupied cells
  const occupied: [number, number][] = [];
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      if (board[r][c] !== null) occupied.push([r, c]);
    }
  }
  for (let i = occupied.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [occupied[i], occupied[j]] = [occupied[j], occupied[i]];
  }
  const startingGems = kind === 'gems' ? 3 : 2;
  for (let i = 0; i < Math.min(startingGems, occupied.length); i++) {
    const [r, c] = occupied[i];
    gems[r][c] = true;
  }

  const tray = generateFairTray(board, rng.next, kind === 'gems');

  return {
    board,
    gems,
    tray,
    hold: null,
    holdUsedThisRound: false,
    score: 0,
    combo: 0,
    comboMovesLeft: 0,
    maxCombo: 0,
    linesClearedTotal: 0,
    gemsCollectedTotal: 0,
    roundCount: 0,
    nextGemRound: kind === 'gems' ? 1 : 2,
    energy: 0,
    secondChanceUsed: false,
    mode: 'daily',
    status: 'playing',
    dailyDate: dateKey,
    dailyObjective,
    dailySeedState: rng.getState(),
  };
}
