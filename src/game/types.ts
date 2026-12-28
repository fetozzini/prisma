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
  gemCell?: CellOffset;
}

export type GameMode = 'classic' | 'zen' | 'daily';

export type ThemeId = 'neon' | 'light' | 'wood' | 'pastel' | 'obsidian' | 'arctic';

export type PowerType = 'rotate' | 'pulse';

export type GameStatus = 'playing' | 'gameover' | 'victory';

export type PieceSource =
  | { kind: 'tray'; index: number }
  | { kind: 'hold' };

export interface ClearedCell {
  row: number;
  col: number;
  color: ColorId;
  hasGem?: boolean;
}

export interface DailyObjective {
  kind: 'lines' | 'gems';
  target: number;
  current: number;
  label: string;
}

export interface GameState {
  board: (ColorId | null)[][];
  gems: boolean[][];
  tray: (Piece | null)[];
  hold: Piece | null;
  holdUsedThisRound: boolean;
  score: number;
  combo: number;
  comboMovesLeft: number;
  maxCombo: number;
  linesClearedTotal: number;
  gemsCollectedTotal: number;
  roundCount: number;
  nextGemRound: number;
  energy: number;
  secondChanceUsed: boolean;
  mode: GameMode;
  status: GameStatus;
  dailyDate?: string;
  dailyObjective?: DailyObjective;
  dailySeedState?: number;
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
  gemsCleared: number;
  dailyJustCompleted: boolean;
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

export interface SecondChanceResult {
  state: GameState;
  activated: boolean;
  clearedCells: ClearedCell[];
  callouts: string[];
}
