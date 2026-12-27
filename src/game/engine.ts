import {
  boardHasEmptyCell,
  canPlacePiece,
  generateFairTray,
  pieceFitsAnywhere,
} from './rng';
import { rotatePiece90 } from './shapes';
import {
  GRID_SIZE,
  type ClearedCell,
  type ColorId,
  type GameMode,
  type GameState,
  type HoldResult,
  type Piece,
  type PieceSource,
  type PlaceResult,
  type PulsePowerResult,
  type RotatePowerResult,
} from './types';

export function createEmptyBoard(): (ColorId | null)[][] {
  return Array.from({ length: GRID_SIZE }, () =>
    Array.from({ length: GRID_SIZE }, () => null),
  );
}

export function cloneBoard(board: (ColorId | null)[][]): (ColorId | null)[][] {
  return board.map((row) => row.slice());
}

export function isBoardEmpty(board: (ColorId | null)[][]): boolean {
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      if (board[r][c] !== null) return false;
    }
  }
  return true;
}

export function createInitialGameState(
  mode: GameMode = 'classic',
  rng: () => number = Math.random,
): GameState {
  const board = createEmptyBoard();
  return {
    board,
    tray: generateFairTray(board, rng),
    hold: null,
    holdUsedThisRound: false,
    score: 0,
    combo: 0,
    maxCombo: 0,
    linesClearedTotal: 0,
    energy: 0,
    mode,
    status: 'playing',
  };
}

export function hasAnyValidMove(state: GameState): boolean {
  let nonNullTrayCount = 0;
  for (const piece of state.tray) {
    if (piece !== null) {
      nonNullTrayCount++;
      if (pieceFitsAnywhere(state.board, piece.cells)) return true;
    }
  }
  if (state.hold !== null && pieceFitsAnywhere(state.board, state.hold.cells)) {
    return true;
  }
  // If only 1 tray piece remains and Hold is empty & unused this round,
  // storing that last piece deals 3 fresh playable pieces (as long as there is space).
  if (
    state.hold === null &&
    !state.holdUsedThisRound &&
    nonNullTrayCount === 1 &&
    boardHasEmptyCell(state.board)
  ) {
    return true;
  }
  return false;
}

function getMultiClearLabel(linesCleared: number): string | null {
  if (linesCleared === 2) return 'DUPLO!';
  if (linesCleared === 3) return 'TRIPLO!';
  if (linesCleared === 4) return 'QUÁDRUPLO!';
  if (linesCleared >= 5) return 'PRISMA!';
  return null;
}

function computeLineBonus(linesCleared: number): number {
  if (linesCleared === 1) return 15;
  if (linesCleared === 2) return 40;
  if (linesCleared === 3) return 85;
  if (linesCleared === 4) return 150;
  return linesCleared * 45;
}

function applyZenRelief(
  state: GameState,
  rng: () => number,
): { state: GameState; zenReliefCells: ClearedCell[]; triggered: boolean; callouts: string[] } {
  const board = cloneBoard(state.board);
  const clearedMap = new Map<string, ClearedCell>();

  const clearCell = (r: number, c: number) => {
    const color = board[r][c];
    if (color !== null) {
      const key = `${r},${c}`;
      if (!clearedMap.has(key)) {
        clearedMap.set(key, { row: r, col: c, color });
      }
      board[r][c] = null;
    }
  };

  // Pick up to 3 occupied random rows/columns first
  type LineRef = { kind: 'row' | 'col'; index: number };
  const occupiedLines: LineRef[] = [];
  for (let r = 0; r < GRID_SIZE; r++) {
    if (board[r].some((cell) => cell !== null)) {
      occupiedLines.push({ kind: 'row', index: r });
    }
  }
  for (let c = 0; c < GRID_SIZE; c++) {
    let hasBlock = false;
    for (let r = 0; r < GRID_SIZE; r++) {
      if (board[r][c] !== null) {
        hasBlock = true;
        break;
      }
    }
    if (hasBlock) occupiedLines.push({ kind: 'col', index: c });
  }

  // Fisher-Yates shuffle
  for (let i = occupiedLines.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [occupiedLines[i], occupiedLines[j]] = [occupiedLines[j], occupiedLines[i]];
  }

  for (const line of occupiedLines.slice(0, 3)) {
    if (line.kind === 'row') {
      for (let c = 0; c < GRID_SIZE; c++) clearCell(line.index, c);
    } else {
      for (let r = 0; r < GRID_SIZE; r++) clearCell(r, line.index);
    }
  }

  // Guarantee space even for large pieces (e.g., 3x3 or 1x5) if random 3 lines didn't open a fit
  let candidate: GameState = { ...state, board, combo: 0, status: 'playing' };
  if (!hasAnyValidMove(candidate)) {
    for (let r = 2; r <= 5; r++) {
      for (let c = 2; c <= 5; c++) {
        clearCell(r, c);
      }
    }
    for (let c = 0; c < GRID_SIZE; c++) clearCell(3, c);
    for (let r = 0; r < GRID_SIZE; r++) clearCell(r, 3);
    candidate = { ...state, board, combo: 0, status: 'playing' };
  }

  // Absolute fallback if somehow still blocked (e.g., board empty? impossible, or custom test state)
  if (!hasAnyValidMove(candidate)) {
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        clearCell(r, c);
      }
    }
    candidate = { ...state, board, combo: 0, status: 'playing' };
  }

  return {
    state: candidate,
    zenReliefCells: Array.from(clearedMap.values()),
    triggered: true,
    callouts: ['BRISA ZEN ✦'],
  };
}

function resolvePostActionState(
  state: GameState,
  rng: () => number,
): { state: GameState; zenReliefCells: ClearedCell[]; zenReliefTriggered: boolean; callouts: string[] } {
  if (hasAnyValidMove(state)) {
    return {
      state: { ...state, status: 'playing' },
      zenReliefCells: [],
      zenReliefTriggered: false,
      callouts: [],
    };
  }

  if (state.mode === 'classic') {
    return {
      state: { ...state, status: 'gameover' },
      zenReliefCells: [],
      zenReliefTriggered: false,
      callouts: [],
    };
  }

  const relief = applyZenRelief(state, rng);
  return {
    state: relief.state,
    zenReliefCells: relief.zenReliefCells,
    zenReliefTriggered: relief.triggered,
    callouts: relief.callouts,
  };
}

export function placePiece(
  state: GameState,
  source: PieceSource,
  baseRow: number,
  baseCol: number,
  rng: () => number = Math.random,
): PlaceResult {
  const emptyResult: PlaceResult = {
    state,
    placed: false,
    placedCells: [],
    clearedRows: [],
    clearedCols: [],
    clearedCells: [],
    zenReliefCells: [],
    zenReliefTriggered: false,
    pointsEarned: 0,
    allClear: false,
    roundRefilled: false,
    powerJustBecameReady: false,
    callouts: [],
  };

  if (state.status !== 'playing') return emptyResult;

  const piece = source.kind === 'tray' ? state.tray[source.index] : state.hold;
  if (!piece) return emptyResult;

  if (!canPlacePiece(state.board, piece.cells, baseRow, baseCol)) {
    return emptyResult;
  }

  const board = cloneBoard(state.board);
  const placedCells: ClearedCell[] = [];
  for (const [dr, dc] of piece.cells) {
    const r = baseRow + dr;
    const c = baseCol + dc;
    board[r][c] = piece.color;
    placedCells.push({ row: r, col: c, color: piece.color });
  }

  const nextTray = state.tray.slice();
  let nextHold = state.hold;
  let nextHoldUsedThisRound = state.holdUsedThisRound;

  if (source.kind === 'tray') {
    nextTray[source.index] = null;
  } else {
    nextHold = null;
  }

  // Evaluate all 8 rows and all 8 columns simultaneously
  const clearedRows: number[] = [];
  const clearedCols: number[] = [];
  for (let r = 0; r < GRID_SIZE; r++) {
    if (board[r].every((cell) => cell !== null)) {
      clearedRows.push(r);
    }
  }
  for (let c = 0; c < GRID_SIZE; c++) {
    let full = true;
    for (let r = 0; r < GRID_SIZE; r++) {
      if (board[r][c] === null) {
        full = false;
        break;
      }
    }
    if (full) clearedCols.push(c);
  }

  const clearedMap = new Map<string, ClearedCell>();
  for (const r of clearedRows) {
    for (let c = 0; c < GRID_SIZE; c++) {
      const color = board[r][c];
      if (color !== null) {
        clearedMap.set(`${r},${c}`, { row: r, col: c, color });
      }
    }
  }
  for (const c of clearedCols) {
    for (let r = 0; r < GRID_SIZE; r++) {
      const color = board[r][c];
      if (color !== null) {
        const key = `${r},${c}`;
        if (!clearedMap.has(key)) {
          clearedMap.set(key, { row: r, col: c, color });
        }
      }
    }
  }

  const clearedCells = Array.from(clearedMap.values());
  for (const cell of clearedCells) {
    board[cell.row][cell.col] = null;
  }

  const linesCleared = clearedRows.length + clearedCols.length;
  let pointsEarned = piece.cells.length * 2;
  let nextCombo = 0;
  let nextMaxCombo = state.maxCombo;
  let nextEnergy = state.energy;
  let allClear = false;
  const callouts: string[] = [];

  if (linesCleared > 0) {
    nextCombo = state.combo + 1;
    if (nextCombo > nextMaxCombo) nextMaxCombo = nextCombo;

    const multiBonus = computeLineBonus(linesCleared);
    pointsEarned += multiBonus * nextCombo;

    allClear = isBoardEmpty(board);
    if (allClear) {
      pointsEarned += 300;
    }

    nextEnergy = Math.min(
      100,
      state.energy + linesCleared * 22 + (linesCleared > 1 ? (linesCleared - 1) * 6 : 0),
    );

    const multiLabel = getMultiClearLabel(linesCleared);
    if (multiLabel) callouts.push(multiLabel);
    if (nextCombo >= 2) callouts.push(`COMBO x${nextCombo}!`);
    if (allClear) callouts.push('TABULEIRO LIMPO!');
  } else {
    nextCombo = 0;
  }

  const powerJustBecameReady = state.energy < 100 && nextEnergy >= 100;

  let roundRefilled = false;
  let finalTray = nextTray;
  if (finalTray.every((p) => p === null)) {
    finalTray = generateFairTray(board, rng);
    nextHoldUsedThisRound = false;
    roundRefilled = true;
  }

  const preResolveState: GameState = {
    ...state,
    board,
    tray: finalTray,
    hold: nextHold,
    holdUsedThisRound: nextHoldUsedThisRound,
    score: state.score + pointsEarned,
    combo: nextCombo,
    maxCombo: nextMaxCombo,
    linesClearedTotal: state.linesClearedTotal + linesCleared,
    energy: nextEnergy,
    status: 'playing',
  };

  const resolved = resolvePostActionState(preResolveState, rng);
  if (resolved.callouts.length > 0) {
    callouts.push(...resolved.callouts);
  }

  return {
    state: resolved.state,
    placed: true,
    placedCells,
    clearedRows,
    clearedCols,
    clearedCells,
    zenReliefCells: resolved.zenReliefCells,
    zenReliefTriggered: resolved.zenReliefTriggered,
    pointsEarned,
    allClear,
    roundRefilled,
    powerJustBecameReady,
    callouts,
  };
}

export function holdTrayPiece(
  state: GameState,
  trayIndex: number,
  rng: () => number = Math.random,
): HoldResult {
  if (state.status !== 'playing') {
    return {
      state,
      changed: false,
      swapped: false,
      roundRefilled: false,
      zenReliefCells: [],
      zenReliefTriggered: false,
      rejectedReason: 'gameover',
      callouts: [],
    };
  }

  if (state.holdUsedThisRound) {
    return {
      state,
      changed: false,
      swapped: false,
      roundRefilled: false,
      zenReliefCells: [],
      zenReliefTriggered: false,
      rejectedReason: 'already_used',
      callouts: [],
    };
  }

  const piece = state.tray[trayIndex];
  if (!piece) {
    return {
      state,
      changed: false,
      swapped: false,
      roundRefilled: false,
      zenReliefCells: [],
      zenReliefTriggered: false,
      rejectedReason: 'empty_slot',
      callouts: [],
    };
  }

  let nextTray: (Piece | null)[] = state.tray.slice();
  const prevHold = state.hold;
  let nextHoldUsedThisRound = true;
  let roundRefilled = false;

  if (prevHold === null) {
    nextTray[trayIndex] = null;
    if (nextTray.every((p) => p === null)) {
      nextTray = generateFairTray(state.board, rng);
      nextHoldUsedThisRound = false;
      roundRefilled = true;
    }
  } else {
    nextTray[trayIndex] = prevHold;
  }

  const preResolve: GameState = {
    ...state,
    tray: nextTray,
    hold: piece,
    holdUsedThisRound: nextHoldUsedThisRound,
  };

  const resolved = resolvePostActionState(preResolve, rng);
  return {
    state: resolved.state,
    changed: true,
    swapped: prevHold !== null,
    roundRefilled,
    zenReliefCells: resolved.zenReliefCells,
    zenReliefTriggered: resolved.zenReliefTriggered,
    callouts: resolved.callouts,
  };
}

export function useRotatePower(
  state: GameState,
  target: PieceSource,
  rng: () => number = Math.random,
): RotatePowerResult {
  if (state.status !== 'playing') {
    return {
      state,
      rotated: false,
      zenReliefCells: [],
      zenReliefTriggered: false,
      reason: 'gameover',
      callouts: [],
    };
  }
  if (state.energy < 100) {
    return {
      state,
      rotated: false,
      zenReliefCells: [],
      zenReliefTriggered: false,
      reason: 'not_ready',
      callouts: [],
    };
  }

  const piece = target.kind === 'tray' ? state.tray[target.index] : state.hold;
  if (!piece) {
    return {
      state,
      rotated: false,
      zenReliefCells: [],
      zenReliefTriggered: false,
      reason: 'empty_slot',
      callouts: [],
    };
  }

  const { piece: rotated, changed } = rotatePiece90(piece);
  if (!changed) {
    // Protect the player's 100% energy when tapping symmetric squares
    return {
      state,
      rotated: false,
      zenReliefCells: [],
      zenReliefTriggered: false,
      reason: 'symmetric',
      callouts: [],
    };
  }

  const nextTray = state.tray.slice();
  let nextHold = state.hold;
  if (target.kind === 'tray') {
    nextTray[target.index] = rotated;
  } else {
    nextHold = rotated;
  }

  const preResolve: GameState = {
    ...state,
    tray: nextTray,
    hold: nextHold,
    energy: 0,
  };

  const resolved = resolvePostActionState(preResolve, rng);
  return {
    state: resolved.state,
    rotated: true,
    zenReliefCells: resolved.zenReliefCells,
    zenReliefTriggered: resolved.zenReliefTriggered,
    callouts: ['GIRADO!', ...resolved.callouts],
  };
}

export function getPulseArea(centerRow: number, centerCol: number): { rMin: number; rMax: number; cMin: number; cMax: number } {
  return {
    rMin: Math.max(0, centerRow - 1),
    rMax: Math.min(GRID_SIZE - 1, centerRow + 1),
    cMin: Math.max(0, centerCol - 1),
    cMax: Math.min(GRID_SIZE - 1, centerCol + 1),
  };
}

export function usePulsePower(
  state: GameState,
  centerRow: number,
  centerCol: number,
  rng: () => number = Math.random,
): PulsePowerResult {
  if (state.status !== 'playing') {
    return {
      state,
      activated: false,
      clearedCells: [],
      zenReliefCells: [],
      zenReliefTriggered: false,
      pointsEarned: 0,
      reason: 'gameover',
      callouts: [],
    };
  }
  if (state.energy < 100) {
    return {
      state,
      activated: false,
      clearedCells: [],
      zenReliefCells: [],
      zenReliefTriggered: false,
      pointsEarned: 0,
      reason: 'not_ready',
      callouts: [],
    };
  }
  if (
    centerRow < 0 ||
    centerRow >= GRID_SIZE ||
    centerCol < 0 ||
    centerCol >= GRID_SIZE
  ) {
    return {
      state,
      activated: false,
      clearedCells: [],
      zenReliefCells: [],
      zenReliefTriggered: false,
      pointsEarned: 0,
      reason: 'invalid_target',
      callouts: [],
    };
  }

  const board = cloneBoard(state.board);
  const { rMin, rMax, cMin, cMax } = getPulseArea(centerRow, centerCol);
  const clearedCells: ClearedCell[] = [];

  for (let r = rMin; r <= rMax; r++) {
    for (let c = cMin; c <= cMax; c++) {
      const color = board[r][c];
      if (color !== null) {
        clearedCells.push({ row: r, col: c, color });
        board[r][c] = null;
      }
    }
  }

  const pointsEarned = clearedCells.length * 5;
  const callouts = ['PULSO 3x3!'];

  const preResolve: GameState = {
    ...state,
    board,
    score: state.score + pointsEarned,
    energy: 0,
  };

  const resolved = resolvePostActionState(preResolve, rng);
  if (resolved.callouts.length > 0) {
    callouts.push(...resolved.callouts);
  }

  return {
    state: resolved.state,
    activated: true,
    clearedCells,
    zenReliefCells: resolved.zenReliefCells,
    zenReliefTriggered: resolved.zenReliefTriggered,
    pointsEarned,
    callouts,
  };
}
