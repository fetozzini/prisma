import { createPieceFromShape, SHAPE_CATALOG, type ShapeDefinition } from './shapes';
import {
  GRID_SIZE,
  type CellOffset,
  type ColorId,
  type GameMode,
  type Piece,
  type PlacementPreview,
} from './types';

export interface TrayDirectorContext {
  mode?: GameMode;
  score?: number;
}

export function canPlacePiece(
  board: (ColorId | null)[][],
  cells: readonly CellOffset[],
  baseRow: number,
  baseCol: number,
): boolean {
  for (const [dr, dc] of cells) {
    const r = baseRow + dr;
    const c = baseCol + dc;
    if (r < 0 || r >= GRID_SIZE || c < 0 || c >= GRID_SIZE) return false;
    if (board[r][c] !== null) return false;
  }
  return true;
}

export function pieceFitsAnywhere(
  board: (ColorId | null)[][],
  cells: readonly CellOffset[],
): boolean {
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      if (canPlacePiece(board, cells, r, c)) return true;
    }
  }
  return false;
}

export interface MagneticSnapResult {
  row: number;
  col: number;
  magnetized: boolean;
}

export function findMagneticPlacement(
  board: (ColorId | null)[][],
  cells: readonly CellOffset[],
  pieceRows: number,
  pieceCols: number,
  floatRow: number,
  floatCol: number,
  margin = 0.35,
): MagneticSnapResult | null {
  const maxRow = GRID_SIZE - pieceRows;
  const maxCol = GRID_SIZE - pieceCols;

  if (
    floatRow < -0.5 - margin ||
    floatCol < -0.5 - margin ||
    floatRow > maxRow + 0.5 + margin ||
    floatCol > maxCol + 0.5 + margin
  ) {
    return null;
  }

  const r0 = Math.max(0, Math.min(maxRow, Math.round(floatRow)));
  const c0 = Math.max(0, Math.min(maxCol, Math.round(floatCol)));

  const edgeDist0 = Math.hypot(
    Math.max(0, Math.abs(floatRow - r0) - 0.5),
    Math.max(0, Math.abs(floatCol - c0) - 0.5),
  );
  if (edgeDist0 <= margin && canPlacePiece(board, cells, r0, c0)) {
    return { row: r0, col: c0, magnetized: false };
  }

  let bestR = -1;
  let bestC = -1;
  let bestCenterDist = Infinity;

  const rStart = Math.max(0, r0 - 1);
  const rEnd = Math.min(maxRow, r0 + 1);
  const cStart = Math.max(0, c0 - 1);
  const cEnd = Math.min(maxCol, c0 + 1);

  for (let r = rStart; r <= rEnd; r++) {
    const excessR = Math.max(0, Math.abs(floatRow - r) - 0.5);
    for (let c = cStart; c <= cEnd; c++) {
      if (r === r0 && c === c0) continue;
      const excessC = Math.max(0, Math.abs(floatCol - c) - 0.5);
      const edgeDist = Math.hypot(excessR, excessC);
      if (edgeDist > margin) continue;
      if (!canPlacePiece(board, cells, r, c)) continue;
      const centerDist = Math.hypot(floatRow - r, floatCol - c);
      if (centerDist < bestCenterDist) {
        bestCenterDist = centerDist;
        bestR = r;
        bestC = c;
      }
    }
  }

  if (bestR !== -1) {
    return { row: bestR, col: bestC, magnetized: true };
  }
  return null;
}

export function previewPlacement(
  board: (ColorId | null)[][],
  piece: Piece,
  baseRow: number,
  baseCol: number,
): PlacementPreview {
  if (!canPlacePiece(board, piece.cells, baseRow, baseCol)) {
    return { valid: false, wouldClearRows: [], wouldClearCols: [] };
  }

  const placedRowSet = new Set<number>();
  const placedColSet = new Set<number>();
  const placedKeySet = new Set<string>();
  for (const [dr, dc] of piece.cells) {
    const r = baseRow + dr;
    const c = baseCol + dc;
    placedRowSet.add(r);
    placedColSet.add(c);
    placedKeySet.add(`${r},${c}`);
  }

  const wouldClearRows: number[] = [];
  for (const r of placedRowSet) {
    let full = true;
    for (let c = 0; c < GRID_SIZE; c++) {
      if (board[r][c] === null && !placedKeySet.has(`${r},${c}`)) {
        full = false;
        break;
      }
    }
    if (full) wouldClearRows.push(r);
  }

  const wouldClearCols: number[] = [];
  for (const c of placedColSet) {
    let full = true;
    for (let r = 0; r < GRID_SIZE; r++) {
      if (board[r][c] === null && !placedKeySet.has(`${r},${c}`)) {
        full = false;
        break;
      }
    }
    if (full) wouldClearCols.push(c);
  }

  return { valid: true, wouldClearRows, wouldClearCols };
}

export function shapeCanClearLine(
  board: (ColorId | null)[][],
  cells: readonly CellOffset[],
): boolean {
  const tempPiece: Piece = {
    id: '__probe__',
    shapeId: '__probe__',
    cells: cells as CellOffset[],
    rows: 1,
    cols: 1,
    color: 0,
  };
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      if (canPlacePiece(board, cells, r, c)) {
        const preview = previewPlacement(board, tempPiece, r, c);
        if (preview.wouldClearRows.length > 0 || preview.wouldClearCols.length > 0) {
          return true;
        }
      }
    }
  }
  return false;
}

export function boardOccupancy(board: (ColorId | null)[][]): number {
  let filled = 0;
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      if (board[r][c] !== null) filled++;
    }
  }
  return filled / (GRID_SIZE * GRID_SIZE);
}

export function boardHasEmptyCell(board: (ColorId | null)[][]): boolean {
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      if (board[r][c] === null) return true;
    }
  }
  return false;
}

// ---------- Zero-allocation 64-bit [lo32, hi32] Bitboard Sequence Solver ----------

const COL_MASKS: readonly number[] = Array.from(
  { length: GRID_SIZE },
  (_, c) => (0x01010101 << c) >>> 0,
);
const ROW_MASKS: readonly number[] = [
  0x000000ff,
  0x0000ff00,
  0x00ff0000,
  0xff000000 >>> 0,
];

interface Bitboard {
  lo: number;
  hi: number;
}

function boardToBitboard(board: (ColorId | null)[][]): Bitboard {
  let lo = 0;
  let hi = 0;
  for (let r = 0; r < 4; r++) {
    const row = board[r];
    for (let c = 0; c < GRID_SIZE; c++) {
      if (row[c] !== null) lo |= 1 << (r * 8 + c);
    }
  }
  for (let r = 4; r < 8; r++) {
    const row = board[r];
    for (let c = 0; c < GRID_SIZE; c++) {
      if (row[c] !== null) hi |= 1 << ((r - 4) * 8 + c);
    }
  }
  return { lo: lo >>> 0, hi: hi >>> 0 };
}

function shapeToMasks(shape: ShapeDefinition, baseRow: number, baseCol: number): Bitboard {
  let lo = 0;
  let hi = 0;
  const cells = shape.cells;
  for (let i = 0; i < cells.length; i++) {
    const r = baseRow + cells[i][0];
    const c = baseCol + cells[i][1];
    if (r < 4) lo |= 1 << (r * 8 + c);
    else hi |= 1 << ((r - 4) * 8 + c);
  }
  return { lo: lo >>> 0, hi: hi >>> 0 };
}

function canPlaceOnBitboard(
  lo: number,
  hi: number,
  shape: ShapeDefinition,
  baseRow: number,
  baseCol: number,
): boolean {
  const cells = shape.cells;
  for (let i = 0; i < cells.length; i++) {
    const r = baseRow + cells[i][0];
    const c = baseCol + cells[i][1];
    if (r < 0 || r >= GRID_SIZE || c < 0 || c >= GRID_SIZE) return false;
    if (r < 4) {
      if ((lo & (1 << (r * 8 + c))) !== 0) return false;
    } else {
      if ((hi & (1 << ((r - 4) * 8 + c))) !== 0) return false;
    }
  }
  return true;
}

function applyClearMasks(lo: number, hi: number): { lo: number; hi: number; cleared: number } {
  let clearLo = 0;
  let clearHi = 0;
  let cleared = 0;

  for (let r = 0; r < 4; r++) {
    const m = ROW_MASKS[r];
    if (((lo & m) >>> 0) === m) {
      clearLo |= m;
      cleared++;
    }
  }
  for (let r = 0; r < 4; r++) {
    const m = ROW_MASKS[r];
    if (((hi & m) >>> 0) === m) {
      clearHi |= m;
      cleared++;
    }
  }
  for (let c = 0; c < GRID_SIZE; c++) {
    const m = COL_MASKS[c];
    if (((lo & m) >>> 0) === m && ((hi & m) >>> 0) === m) {
      clearLo |= m;
      clearHi |= m;
      cleared++;
    }
  }

  return {
    lo: (lo & ~clearLo) >>> 0,
    hi: (hi & ~clearHi) >>> 0,
    cleared,
  };
}

interface CandidatePlacement {
  lo: number;
  hi: number;
  cleared: number;
}

function gatherBestPlacements(
  lo: number,
  hi: number,
  shape: ShapeDefinition,
  maxKeep: number,
): CandidatePlacement[] {
  const clearing: CandidatePlacement[] = [];
  const normal: CandidatePlacement[] = [];
  const maxR = GRID_SIZE - shape.rows;
  const maxC = GRID_SIZE - shape.cols;

  for (let r = 0; r <= maxR; r++) {
    for (let c = 0; c <= maxC; c++) {
      if (!canPlaceOnBitboard(lo, hi, shape, r, c)) continue;
      const pm = shapeToMasks(shape, r, c);
      const next = applyClearMasks((lo | pm.lo) >>> 0, (hi | pm.hi) >>> 0);
      if (next.cleared > 0) {
        clearing.push(next);
      } else if (normal.length < maxKeep) {
        normal.push(next);
      }
      if (clearing.length >= maxKeep) return clearing;
    }
  }

  if (clearing.length > 0) {
    clearing.sort((a, b) => b.cleared - a.cleared);
    const out = clearing.slice(0, maxKeep);
    for (let i = 0; i < normal.length && out.length < maxKeep; i++) {
      out.push(normal[i]);
    }
    return out;
  }
  return normal;
}

function solveOrderDepth(
  lo: number,
  hi: number,
  shapes: readonly ShapeDefinition[],
  order: readonly number[],
  depth: number,
): number {
  if (depth >= order.length) return depth;
  const shape = shapes[order[depth]];
  const maxBranch = depth === 0 ? 10 : depth === 1 ? 8 : 1;
  const placements = gatherBestPlacements(lo, hi, shape, maxBranch);
  if (placements.length === 0) return depth;
  if (depth === order.length - 1) return order.length;

  let best = depth + 1;
  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    const reached = solveOrderDepth(p.lo, p.hi, shapes, order, depth + 1);
    if (reached > best) best = reached;
    if (best === order.length) return best;
  }
  return best;
}

const PERMUTATIONS_3: readonly (readonly [number, number, number])[] = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
];

export function maxSolvableInSequence(
  board: (ColorId | null)[][],
  shapes: readonly ShapeDefinition[],
): number {
  const { lo, hi } = boardToBitboard(board);
  if (shapes.length === 3) {
    let best = 0;
    const seen = new Set<string>();
    for (let i = 0; i < PERMUTATIONS_3.length; i++) {
      const perm = PERMUTATIONS_3[i];
      const key = `${shapes[perm[0]].id}|${shapes[perm[1]].id}|${shapes[perm[2]].id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const depth = solveOrderDepth(lo, hi, shapes, perm, 0);
      if (depth > best) best = depth;
      if (best === 3) return 3;
    }
    return best;
  }
  const order = shapes.map((_, idx) => idx);
  return solveOrderDepth(lo, hi, shapes, order, 0);
}

// ---------- Progressive Difficulty Director ----------

function isCompactShape(s: ShapeDefinition): boolean {
  return s.cells.length <= 3 || s.id === 'sq_2x2';
}

function isHeavyShape(s: ShapeDefinition): boolean {
  return s.cells.length >= 5;
}

export function getShapeWeightForDirector(
  s: ShapeDefinition,
  context?: TrayDirectorContext,
): number {
  const mode = context?.mode ?? 'classic';
  const score = context?.score ?? 0;

  if (mode !== 'classic') {
    return s.weight;
  }

  // Tier 1 (0–999 pts): fast, compact & fluid shapes
  if (score < 1000) {
    if (isCompactShape(s)) return s.weight * 1.45;
    if (isHeavyShape(s)) return s.weight * 0.35;
    return s.weight * 0.9;
  }

  // Tier 2 (1.000–3.499 pts): balanced mix introducing large pieces smoothly
  if (score < 3500) {
    if (isCompactShape(s)) return s.weight * 1.0;
    if (isHeavyShape(s)) return s.weight * 1.15;
    return s.weight * 1.15;
  }

  // Tier 3 (3.500+ pts): intense tactical planning requiring Hold mastery
  if (s.id === 'dot_1') return s.weight * 0.45;
  if (isCompactShape(s)) return s.weight * 0.72;
  if (isHeavyShape(s)) return s.weight * 1.55;
  return s.weight * 1.35;
}

function getMaxHeavyForContext(occupancy: number, context?: TrayDirectorContext): number {
  const mode = context?.mode ?? 'classic';
  const score = context?.score ?? 0;
  if (mode === 'classic') {
    if (score < 1000) return 1;
    if (score < 3500) return occupancy > 0.52 ? 1 : 2;
    return occupancy > 0.58 ? 1 : 2;
  }
  return occupancy > 0.5 ? 1 : 2;
}

function pickWeightedShape(
  pool: readonly ShapeDefinition[],
  rng: () => number,
  context?: TrayDirectorContext,
): ShapeDefinition {
  let totalWeight = 0;
  for (let i = 0; i < pool.length; i++) {
    totalWeight += getShapeWeightForDirector(pool[i], context);
  }
  let roll = rng() * totalWeight;
  for (let i = 0; i < pool.length; i++) {
    roll -= getShapeWeightForDirector(pool[i], context);
    if (roll <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

function fittingShapesOnBitboard(lo: number, hi: number): ShapeDefinition[] {
  const out: ShapeDefinition[] = [];
  for (let i = 0; i < SHAPE_CATALOG.length; i++) {
    const s = SHAPE_CATALOG[i];
    const maxR = GRID_SIZE - s.rows;
    const maxC = GRID_SIZE - s.cols;
    let fits = false;
    for (let r = 0; r <= maxR && !fits; r++) {
      for (let c = 0; c <= maxC; c++) {
        if (canPlaceOnBitboard(lo, hi, s, r, c)) {
          fits = true;
          break;
        }
      }
    }
    if (fits) out.push(s);
  }
  return out;
}

function buildConstructiveSequence(
  board: (ColorId | null)[][],
  targetDepth: number,
  rng: () => number,
  context?: TrayDirectorContext,
): ShapeDefinition[] {
  let { lo, hi } = boardToBitboard(board);
  const picked: ShapeDefinition[] = [];

  for (let step = 0; step < 3; step++) {
    const fitting = fittingShapesOnBitboard(lo, hi);
    if (fitting.length === 0) {
      picked.push(pickWeightedShape(SHAPE_CATALOG, rng, context));
      continue;
    }

    // Prefer line-clearing shapes when we still need to guarantee sequence depth
    let pool = fitting;
    if (step < targetDepth) {
      const clearing = fitting.filter((s) => {
        const maxR = GRID_SIZE - s.rows;
        const maxC = GRID_SIZE - s.cols;
        for (let r = 0; r <= maxR; r++) {
          for (let c = 0; c <= maxC; c++) {
            if (!canPlaceOnBitboard(lo, hi, s, r, c)) continue;
            const pm = shapeToMasks(s, r, c);
            if (applyClearMasks((lo | pm.lo) >>> 0, (hi | pm.hi) >>> 0).cleared > 0) {
              return true;
            }
          }
        }
        return false;
      });
      if (clearing.length > 0) pool = clearing;
    }

    const shape = pickWeightedShape(pool, rng, context);
    picked.push(shape);

    const best = gatherBestPlacements(lo, hi, shape, 1);
    if (best.length > 0) {
      lo = best[0].lo;
      hi = best[0].hi;
    }
  }

  // Shuffle order so the player still reads the puzzle authentically
  for (let i = picked.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [picked[i], picked[j]] = [picked[j], picked[i]];
  }
  return picked;
}

export function generateFairTray(
  board: (ColorId | null)[][],
  rng: () => number = Math.random,
  spawnGem = false,
  context?: TrayDirectorContext,
): [Piece, Piece, Piece] {
  const occupancy = boardOccupancy(board);
  const targetDepth = occupancy < 0.6 ? 3 : 2;
  const maxHeavy = getMaxHeavyForContext(occupancy, context);
  const maxAttempts = 28;
  const nonHeavyPool = SHAPE_CATALOG.filter((s) => s.cells.length < 5);

  let bestTriplet: ShapeDefinition[] | null = null;
  let bestDepth = -1;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const candidate: ShapeDefinition[] = [];
    let heavyCount = 0;

    for (let slot = 0; slot < 3; slot++) {
      const pool = heavyCount >= maxHeavy ? nonHeavyPool : SHAPE_CATALOG;
      const picked = pickWeightedShape(pool, rng, context);
      if (picked.cells.length >= 5) heavyCount++;
      candidate.push(picked);
    }

    const depth = maxSolvableInSequence(board, candidate);
    if (depth >= targetDepth) {
      bestTriplet = candidate;
      bestDepth = depth;
      break;
    }
    if (depth > bestDepth) {
      bestDepth = depth;
      bestTriplet = candidate;
    }
  }

  // Constructive lookahead fallback guarantees solvable sequence when space exists
  let chosen = bestTriplet ?? [SHAPE_CATALOG[0], SHAPE_CATALOG[1], SHAPE_CATALOG[3]];
  if (bestDepth < targetDepth && boardHasEmptyCell(board)) {
    const constructive = buildConstructiveSequence(board, targetDepth, rng, context);
    const constructiveDepth = maxSolvableInSequence(board, constructive);
    if (constructiveDepth >= bestDepth) {
      chosen = constructive;
    }
  }

  const tray: [Piece, Piece, Piece] = [
    createPieceFromShape(chosen[0]),
    createPieceFromShape(chosen[1]),
    createPieceFromShape(chosen[2]),
  ];

  if (spawnGem) {
    const pieceIdx = Math.min(2, Math.floor(rng() * 3));
    const targetPiece = tray[pieceIdx];
    const cellIdx = Math.min(
      targetPiece.cells.length - 1,
      Math.floor(rng() * targetPiece.cells.length),
    );
    const [gr, gc] = targetPiece.cells[cellIdx];
    targetPiece.gemCell = [gr, gc];
  }

  return tray;
}
