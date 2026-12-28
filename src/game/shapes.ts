import type { CellOffset, ColorId, Piece } from './types';

export interface ShapeDefinition {
  id: string;
  cells: CellOffset[];
  rows: number;
  cols: number;
  weight: number;
  color: ColorId;
  symmetric: boolean;
}

export function normalizeCells(cells: readonly CellOffset[]): CellOffset[] {
  if (cells.length === 0) return [];
  let minRow = Infinity;
  let minCol = Infinity;
  for (const [r, c] of cells) {
    if (r < minRow) minRow = r;
    if (c < minCol) minCol = c;
  }
  const shifted = cells.map(([r, c]) => [r - minRow, c - minCol] as const);
  shifted.sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
  return shifted;
}

export function getBounds(cells: readonly CellOffset[]): { rows: number; cols: number } {
  let maxRow = 0;
  let maxCol = 0;
  for (const [r, c] of cells) {
    if (r > maxRow) maxRow = r;
    if (c > maxCol) maxCol = c;
  }
  return { rows: maxRow + 1, cols: maxCol + 1 };
}

function cellsKey(cells: readonly CellOffset[]): string {
  return cells.map(([r, c]) => `${r},${c}`).join('|');
}

function rotateCellsOnce(cells: readonly CellOffset[]): CellOffset[] {
  const { rows } = getBounds(cells);
  return normalizeCells(cells.map(([r, c]) => [c, rows - 1 - r] as const));
}

function isRotationallySymmetric(cells: readonly CellOffset[]): boolean {
  const norm = normalizeCells(cells);
  const rotated = rotateCellsOnce(norm);
  return cellsKey(norm) === cellsKey(rotated);
}

function def(
  id: string,
  rawCells: readonly CellOffset[],
  weight: number,
  color: ColorId,
): ShapeDefinition {
  const cells = normalizeCells(rawCells);
  const { rows, cols } = getBounds(cells);
  return {
    id,
    cells,
    rows,
    cols,
    weight,
    color,
    symmetric: isRotationallySymmetric(cells),
  };
}

export const SHAPE_CATALOG: readonly ShapeDefinition[] = [
  // Singles & Lines (1x1..1x5)
  def('dot_1', [[0, 0]], 1.4, 2),
  def('bar_2h', [[0, 0], [0, 1]], 1.6, 0),
  def('bar_2v', [[0, 0], [1, 0]], 1.6, 0),
  def('bar_3h', [[0, 0], [0, 1], [0, 2]], 1.8, 1),
  def('bar_3v', [[0, 0], [1, 0], [2, 0]], 1.8, 1),
  def('bar_4h', [[0, 0], [0, 1], [0, 2], [0, 3]], 1.15, 4),
  def('bar_4v', [[0, 0], [1, 0], [2, 0], [3, 0]], 1.15, 4),
  def('bar_5h', [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]], 0.72, 3),
  def('bar_5v', [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]], 0.72, 3),

  // Squares (2x2, 3x3)
  def('sq_2x2', [[0, 0], [0, 1], [1, 0], [1, 1]], 1.85, 2),
  def(
    'sq_3x3',
    [
      [0, 0], [0, 1], [0, 2],
      [1, 0], [1, 1], [1, 2],
      [2, 0], [2, 1], [2, 2],
    ],
    0.58,
    3,
  ),

  // Small 3-block L corners (4 orientations)
  def('sl_1', [[0, 0], [1, 0], [1, 1]], 1.25, 5),
  def('sl_2', [[0, 0], [0, 1], [1, 0]], 1.25, 5),
  def('sl_3', [[0, 0], [0, 1], [1, 1]], 1.25, 5),
  def('sl_4', [[0, 1], [1, 0], [1, 1]], 1.25, 5),

  // Classic 4-block L (4 orientations)
  def('l_1', [[0, 0], [1, 0], [2, 0], [2, 1]], 0.9, 2),
  def('l_2', [[0, 0], [0, 1], [0, 2], [1, 0]], 0.9, 2),
  def('l_3', [[0, 0], [0, 1], [1, 1], [2, 1]], 0.9, 2),
  def('l_4', [[0, 2], [1, 0], [1, 1], [1, 2]], 0.9, 2),

  // Classic 4-block J (4 orientations)
  def('j_1', [[0, 1], [1, 1], [2, 0], [2, 1]], 0.9, 4),
  def('j_2', [[0, 0], [1, 0], [1, 1], [1, 2]], 0.9, 4),
  def('j_3', [[0, 0], [0, 1], [1, 0], [2, 0]], 0.9, 4),
  def('j_4', [[0, 0], [0, 1], [0, 2], [1, 2]], 0.9, 4),

  // Big 5-block 3x3 L corners (4 orientations)
  def('bl_1', [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2]], 0.52, 3),
  def('bl_2', [[0, 0], [0, 1], [0, 2], [1, 0], [2, 0]], 0.52, 3),
  def('bl_3', [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2]], 0.52, 3),
  def('bl_4', [[0, 2], [1, 2], [2, 0], [2, 1], [2, 2]], 0.52, 3),

  // T-shapes (4 orientations)
  def('t_1', [[0, 0], [0, 1], [0, 2], [1, 1]], 0.9, 1),
  def('t_2', [[0, 1], [1, 0], [1, 1], [2, 1]], 0.9, 1),
  def('t_3', [[0, 1], [1, 0], [1, 1], [1, 2]], 0.9, 1),
  def('t_4', [[0, 0], [1, 0], [1, 1], [2, 0]], 0.9, 1),

  // Z & S shapes (2 orientations each)
  def('z_h', [[0, 0], [0, 1], [1, 1], [1, 2]], 0.78, 3),
  def('z_v', [[0, 1], [1, 0], [1, 1], [2, 0]], 0.78, 3),
  def('s_h', [[0, 1], [0, 2], [1, 0], [1, 1]], 0.78, 5),
  def('s_v', [[0, 0], [1, 0], [1, 1], [2, 1]], 0.78, 5),

  // Short Diagonals (2-block & 3-block)
  def('diag_2a', [[0, 0], [1, 1]], 0.68, 0),
  def('diag_2b', [[0, 1], [1, 0]], 0.68, 0),
  def('diag_3a', [[0, 0], [1, 1], [2, 2]], 0.55, 5),
  def('diag_3b', [[0, 2], [1, 1], [2, 0]], 0.55, 5),
];

let pieceSeq = 1;

export function createPieceFromShape(shape: ShapeDefinition, idSuffix?: string): Piece {
  const suffix = idSuffix ?? `${Date.now().toString(36)}_${pieceSeq++}`;
  return {
    id: `p_${shape.id}_${suffix}`,
    shapeId: shape.id,
    cells: shape.cells.map(([r, c]) => [r, c] as const),
    rows: shape.rows,
    cols: shape.cols,
    color: shape.color,
    symmetric: shape.symmetric,
  };
}

export function rotatePiece90(piece: Piece): { piece: Piece; changed: boolean } {
  const currentNorm = normalizeCells(piece.cells);
  const rawRotated = currentNorm.map(([r, c]) => [c, piece.rows - 1 - r] as const);
  let minRow = Infinity;
  let minCol = Infinity;
  for (const [r, c] of rawRotated) {
    if (r < minRow) minRow = r;
    if (c < minCol) minCol = c;
  }
  const rotatedCells = normalizeCells(rawRotated);
  const changed = cellsKey(currentNorm) !== cellsKey(rotatedCells);
  if (!changed) {
    return {
      piece: {
        ...piece,
        symmetric: true,
      },
      changed: false,
    };
  }
  const { rows, cols } = getBounds(rotatedCells);
  let nextGemCell: CellOffset | undefined;
  if (piece.gemCell) {
    const [gr, gc] = piece.gemCell;
    nextGemCell = [gc - minRow, piece.rows - 1 - gr - minCol];
  }
  return {
    piece: {
      ...piece,
      cells: rotatedCells,
      rows,
      cols,
      symmetric: false,
      ...(nextGemCell ? { gemCell: nextGemCell } : {}),
    },
    changed: true,
  };
}

export function getShapeById(shapeId: string): ShapeDefinition | undefined {
  return SHAPE_CATALOG.find((s) => s.id === shapeId);
}
