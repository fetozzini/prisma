import { createPieceFromShape, SHAPE_CATALOG, type ShapeDefinition } from './shapes';
import { GRID_SIZE, type CellOffset, type ColorId, type Piece, type PlacementPreview } from './types';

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

function pickWeightedShape(
  pool: readonly ShapeDefinition[],
  rng: () => number,
): ShapeDefinition {
  let totalWeight = 0;
  for (const s of pool) totalWeight += s.weight;
  let roll = rng() * totalWeight;
  for (const s of pool) {
    roll -= s.weight;
    if (roll <= 0) return s;
  }
  return pool[pool.length - 1];
}

export function generateFairTray(
  board: (ColorId | null)[][],
  rng: () => number = Math.random,
  spawnGem = false,
): [Piece, Piece, Piece] {
  const occupancy = boardOccupancy(board);
  const maxHeavy = occupancy > 0.5 ? 1 : 2;
  const maxAttempts = 24;

  let bestTriplet: ShapeDefinition[] | null = null;
  let bestScore = -1;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const candidate: ShapeDefinition[] = [];
    let heavyCount = 0;

    for (let slot = 0; slot < 3; slot++) {
      const pool =
        heavyCount >= maxHeavy
          ? SHAPE_CATALOG.filter((s) => s.cells.length < 5)
          : SHAPE_CATALOG;
      const picked = pickWeightedShape(pool, rng);
      if (picked.cells.length >= 5) heavyCount++;
      candidate.push(picked);
    }

    let fitCount = 0;
    let canClear = false;
    for (const s of candidate) {
      if (pieceFitsAnywhere(board, s.cells)) {
        fitCount++;
        if (!canClear && shapeCanClearLine(board, s.cells)) {
          canClear = true;
        }
      }
    }

    const quality = fitCount * 2 + (canClear ? 2 : 0);
    if (fitCount >= 1 && (fitCount >= 2 || canClear || attempt >= 12)) {
      bestTriplet = candidate;
      bestScore = quality;
      break;
    }
    if (quality > bestScore) {
      bestScore = quality;
      bestTriplet = candidate;
    }
  }

  const chosen = bestTriplet ?? [
    SHAPE_CATALOG[0],
    SHAPE_CATALOG[1],
    SHAPE_CATALOG[3],
  ];

  // Deterministic Fairness Guarantee:
  // If no piece in the triplet fits AND the board has at least 1 empty cell,
  // replace a slot with a guaranteed-fitting shape (preferring one that clears a line).
  const anyFits = chosen.some((s) => pieceFitsAnywhere(board, s.cells));
  if (!anyFits && boardHasEmptyCell(board)) {
    const fitting = SHAPE_CATALOG.filter((s) => pieceFitsAnywhere(board, s.cells));
    if (fitting.length > 0) {
      const clearing = fitting.filter((s) => shapeCanClearLine(board, s.cells));
      const pool = clearing.length > 0 ? clearing : fitting;
      const replacement = pickWeightedShape(pool, rng);
      const replaceIdx = Math.min(2, Math.floor(rng() * 3));
      chosen[replaceIdx] = replacement;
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
