export const GRID_SIZE = 8;

export type ColorId = 0 | 1 | 2 | 3 | 4 | 5;

export type CellOffset = readonly [row: number, col: number];

export interface Piece {
  id: string;
  shapeId: string;
  cells: CellOffset[];
  rows: number;
  cols: number;
  color: ColorId;
  symmetric?: boolean;
}

export type GameMode = 'classic' | 'zen';

export type ThemeId = 'neon' | 'light' | 'wood' | 'pastel';

export type PowerType = 'rotate' | 'pulse';

export type GameStatus = 'playing' | 'gameover';

export type PieceSource =
  | { kind: 'tray'; index: number }
  | { kind: 'hold' };

export interface ClearedCell {
  row: number;
  col: number;
  color: ColorId;
}

export interface GameState {
  board: (ColorId | null)[][];
  tray: (Piece | null)[];
  hold: Piece | null;
  holdUsedThisRound: boolean;
  score: number;
  combo: number;
  maxCombo: number;
  linesClearedTotal: number;
  energy: number;
  mode: GameMode;
  status: GameStatus;
}

export interface PlacementPreview {
  valid: boolean;
  wouldClearRows: number[];
  wouldClearCols: number[];
}

export interface PlaceResult {
  state: GameState;
  placed: boolean;
  placedCells: ClearedCell[];
  clearedRows: number[];
  clearedCols: number[];
  clearedCells: ClearedCell[];
  zenReliefCells: ClearedCell[];
  zenReliefTriggered: boolean;
  pointsEarned: number;
  allClear: boolean;
  roundRefilled: boolean;
  powerJustBecameReady: boolean;
  callouts: string[];
}

export interface HoldResult {
  state: GameState;
  changed: boolean;
  swapped: boolean;
  roundRefilled: boolean;
  zenReliefCells: ClearedCell[];
  zenReliefTriggered: boolean;
  rejectedReason?: 'already_used' | 'empty_slot' | 'gameover';
  callouts: string[];
}

export interface RotatePowerResult {
  state: GameState;
  rotated: boolean;
  zenReliefCells: ClearedCell[];
  zenReliefTriggered: boolean;
  reason?: 'not_ready' | 'empty_slot' | 'symmetric' | 'gameover';
  callouts: string[];
}

export interface PulsePowerResult {
  state: GameState;
  activated: boolean;
  clearedCells: ClearedCell[];
  zenReliefCells: ClearedCell[];
  zenReliefTriggered: boolean;
  pointsEarned: number;
  reason?: 'not_ready' | 'invalid_target' | 'gameover';
  callouts: string[];
}
