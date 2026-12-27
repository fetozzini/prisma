import { describe, expect, it } from 'vitest';
import {
  createEmptyBoard,
  createInitialGameState,
  holdTrayPiece,
  placePiece,
  usePulsePower,
  useRotatePower,
} from '../src/game/engine';
import {
  findMagneticPlacement,
  generateFairTray,
  pieceFitsAnywhere,
  previewPlacement,
} from '../src/game/rng';
import {
  createPieceFromShape,
  getShapeById,
  normalizeCells,
  rotatePiece90,
} from '../src/game/shapes';
import {
  deserializePersistedData,
  serializePersistedData,
  type PersistedData,
} from '../src/game/storage';
import { GRID_SIZE, type GameState } from '../src/game/types';

function seededRng(seed = 42): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function makePiece(shapeId: string, idSuffix = 'test') {
  const shape = getShapeById(shapeId);
  if (!shape) throw new Error(`Missing shape ${shapeId}`);
  return createPieceFromShape(shape, idSuffix);
}

describe('shapes and rotation', () => {
  it('normalizes coordinates to origin and sorts them', () => {
    const normalized = normalizeCells([
      [4, 5],
      [2, 3],
      [2, 4],
    ]);
    expect(normalized).toEqual([
      [0, 0],
      [0, 1],
      [2, 2],
    ]);
  });

  it('does not change symmetric squares on rotation', () => {
    for (const id of ['dot_1', 'sq_2x2', 'sq_3x3']) {
      const piece = makePiece(id);
      const { changed } = rotatePiece90(piece);
      expect(changed).toBe(false);
    }
  });

  it('rotates asymmetric shapes by 90 degrees clockwise', () => {
    const bar = makePiece('bar_4h');
    const r1 = rotatePiece90(bar);
    expect(r1.changed).toBe(true);
    expect(r1.piece.rows).toBe(4);
    expect(r1.piece.cols).toBe(1);

    const lPiece = makePiece('l_1');
    const rl = rotatePiece90(lPiece);
    expect(rl.changed).toBe(true);
    expect(rl.piece.rows).toBe(2);
    expect(rl.piece.cols).toBe(3);

    const tPiece = makePiece('t_1');
    const rt = rotatePiece90(tPiece);
    expect(rt.changed).toBe(true);
    expect(rt.piece.rows).toBe(3);
    expect(rt.piece.cols).toBe(2);

    const zPiece = makePiece('z_h');
    const rz = rotatePiece90(zPiece);
    expect(rz.changed).toBe(true);
    expect(rz.piece.rows).toBe(3);
    expect(rz.piece.cols).toBe(2);

    const diag = makePiece('diag_2a');
    const rd = rotatePiece90(diag);
    expect(rd.changed).toBe(true);
    expect(rd.piece.cells).toEqual([
      [0, 1],
      [1, 0],
    ]);
  });
});

describe('Smart RNG fair piece generator', () => {
  it('always includes at least one fitting piece when only 1 cell is empty', () => {
    const board = createEmptyBoard();
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        board[r][c] = 0;
      }
    }
    board[5][6] = null;

    const rng = seededRng(101);
    for (let trial = 0; trial < 20; trial++) {
      const tray = generateFairTray(board, rng);
      expect(tray).toHaveLength(3);
      expect(tray.some((p) => pieceFitsAnywhere(board, p.cells))).toBe(true);
    }
  });

  it('guarantees a playable piece when only a 1x3 horizontal pocket is open', () => {
    const board = createEmptyBoard();
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        board[r][c] = 1;
      }
    }
    board[3][2] = null;
    board[3][3] = null;
    board[3][4] = null;

    const rng = seededRng(202);
    for (let trial = 0; trial < 20; trial++) {
      const tray = generateFairTray(board, rng);
      expect(tray.some((p) => pieceFitsAnywhere(board, p.cells))).toBe(true);
    }
  });
});

describe('placement, simultaneous clears, combos, and All-Clear', () => {
  it('detects ghost preview clears for both row and column simultaneously', () => {
    const board = createEmptyBoard();
    for (let i = 0; i < GRID_SIZE; i++) {
      if (i !== 4) {
        board[4][i] = 0;
        board[i][4] = 1;
      }
    }
    const dot = makePiece('dot_1');
    const preview = previewPlacement(board, dot, 4, 4);
    expect(preview.valid).toBe(true);
    expect(preview.wouldClearRows).toEqual([4]);
    expect(preview.wouldClearCols).toEqual([4]);
  });

  it('performs simultaneous cross clear, gives Multi-Clear + All-Clear bonuses', () => {
    const board = createEmptyBoard();
    for (let i = 0; i < GRID_SIZE; i++) {
      if (i !== 4) {
        board[4][i] = 0;
        board[i][4] = 1;
      }
    }

    const state: GameState = {
      ...createInitialGameState('classic', seededRng(1)),
      board,
      tray: [makePiece('dot_1'), makePiece('bar_2h'), makePiece('sq_2x2')],
      combo: 0,
      score: 0,
    };

    const res = placePiece(state, { kind: 'tray', index: 0 }, 4, 4, seededRng(2));
    expect(res.placed).toBe(true);
    expect(res.clearedRows).toEqual([4]);
    expect(res.clearedCols).toEqual([4]);
    expect(res.allClear).toBe(true);
    expect(res.callouts).toContain('DUPLO!');
    expect(res.callouts).toContain('TABULEIRO LIMPO!');
    // 1*2 (place) + 40*1 (double clear) + 300 (all clear) = 342
    expect(res.pointsEarned).toBe(342);
    expect(res.state.combo).toBe(1);
    expect(res.state.energy).toBeGreaterThan(0);
  });

  it('multiplies points on consecutive streaks and resets combo on non-clearing move', () => {
    const board = createEmptyBoard();
    for (let c = 0; c < GRID_SIZE - 1; c++) {
      board[0][c] = 0;
      board[1][c] = 1;
    }

    let state: GameState = {
      ...createInitialGameState('classic', seededRng(3)),
      board,
      tray: [makePiece('dot_1', 'a'), makePiece('dot_1', 'b'), makePiece('dot_1', 'c')],
      combo: 0,
    };

    const r1 = placePiece(state, { kind: 'tray', index: 0 }, 0, 7, seededRng(4));
    expect(r1.state.combo).toBe(1);
    expect(r1.pointsEarned).toBe(2 + 15 * 1);

    const r2 = placePiece(r1.state, { kind: 'tray', index: 1 }, 1, 7, seededRng(5));
    expect(r2.state.combo).toBe(2);
    expect(r2.callouts).toContain('COMBO x2!');
    // Board is also cleared empty on r2! 2 + 15*2 + 300 = 332
    expect(r2.allClear).toBe(true);
    expect(r2.pointsEarned).toBe(2 + 15 * 2 + 300);

    const r3 = placePiece(r2.state, { kind: 'tray', index: 2 }, 5, 5, seededRng(6));
    expect(r3.state.combo).toBe(0);
    expect(r3.roundRefilled).toBe(true);
  });
});

describe('Hold slot mechanics', () => {
  it('stores once per round, rejects second swap, resets on new round, and allows playing from hold', () => {
    const p0 = makePiece('bar_2h', '0');
    const p1 = makePiece('bar_3h', '1');
    const p2 = makePiece('dot_1', '2');

    let state: GameState = {
      ...createInitialGameState('classic', seededRng(10)),
      tray: [p0, p1, p2],
    };

    const h1 = holdTrayPiece(state, 0, seededRng(11));
    expect(h1.changed).toBe(true);
    expect(h1.swapped).toBe(false);
    expect(h1.state.hold?.id).toBe(p0.id);
    expect(h1.state.tray[0]).toBeNull();
    expect(h1.state.holdUsedThisRound).toBe(true);

    // Blocked on same round
    const h2 = holdTrayPiece(h1.state, 1, seededRng(12));
    expect(h2.changed).toBe(false);
    expect(h2.rejectedReason).toBe('already_used');

    // Play remaining 2 tray pieces to trigger new round & unlock hold
    const a = placePiece(h1.state, { kind: 'tray', index: 1 }, 0, 0, seededRng(13));
    const b = placePiece(a.state, { kind: 'tray', index: 2 }, 4, 4, seededRng(14));
    expect(b.roundRefilled).toBe(true);
    expect(b.state.holdUsedThisRound).toBe(false);
    expect(b.state.hold?.id).toBe(p0.id);

    // Play directly from hold
    const fromHold = placePiece(b.state, { kind: 'hold' }, 7, 0, seededRng(15));
    expect(fromHold.placed).toBe(true);
    expect(fromHold.state.hold).toBeNull();
  });
});

describe('Energy powers (Rotate & Pulse 3x3)', () => {
  it('protects energy when tapping symmetric piece in Rotate mode, spends on asymmetric piece', () => {
    const state: GameState = {
      ...createInitialGameState('classic', seededRng(20)),
      tray: [makePiece('sq_2x2', 'sym'), makePiece('bar_4h', 'asym'), null],
      energy: 100,
    };

    const symRes = useRotatePower(state, { kind: 'tray', index: 0 }, seededRng(21));
    expect(symRes.rotated).toBe(false);
    expect(symRes.reason).toBe('symmetric');
    expect(symRes.state.energy).toBe(100);

    const asymRes = useRotatePower(state, { kind: 'tray', index: 1 }, seededRng(22));
    expect(asymRes.rotated).toBe(true);
    expect(asymRes.state.energy).toBe(0);
    expect(asymRes.state.tray[1]?.rows).toBe(4);
    expect(asymRes.state.tray[1]?.cols).toBe(1);
  });

  it('clears clamped 3x3 region with Pulse power and awards points', () => {
    const board = createEmptyBoard();
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        board[r][c] = 2;
      }
    }
    const state: GameState = {
      ...createInitialGameState('classic', seededRng(25)),
      board,
      energy: 100,
    };

    const res = usePulsePower(state, 1, 1, seededRng(26));
    expect(res.activated).toBe(true);
    expect(res.clearedCells).toHaveLength(9);
    expect(res.pointsEarned).toBe(45);
    expect(res.state.energy).toBe(0);
    expect(res.state.board[1][1]).toBeNull();
  });
});

describe('Classic Game Over vs Zen Relief', () => {
  it('triggers gameover in Classic mode when neither tray nor hold fits', () => {
    const board = createEmptyBoard();
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        // Leave isolated gaps on diagonal so no row/col completes when dot_1 is placed at (0,0)
        if ((r + c) % 4 !== 0) {
          board[r][c] = 3;
        }
      }
    }
    board[0][0] = null;

    const state: GameState = {
      ...createInitialGameState('classic', seededRng(30)),
      board,
      tray: [makePiece('dot_1'), makePiece('sq_3x3'), null],
      hold: makePiece('bar_5h'),
      holdUsedThisRound: true,
    };

    const res = placePiece(state, { kind: 'tray', index: 0 }, 0, 0, seededRng(31));
    expect(res.placed).toBe(true);
    expect(res.clearedRows).toEqual([]);
    expect(res.clearedCols).toEqual([]);
    expect(res.state.status).toBe('gameover');
  });

  it('triggers automatic Zen Relief clearing and resets combo instead of Game Over', () => {
    const board = createEmptyBoard();
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        if ((r + c) % 4 !== 0) {
          board[r][c] = 4;
        }
      }
    }
    board[0][0] = null;

    const state: GameState = {
      ...createInitialGameState('zen', seededRng(40)),
      board,
      tray: [makePiece('dot_1'), makePiece('sq_3x3'), null],
      hold: null,
      holdUsedThisRound: true,
      combo: 4,
    };

    const res = placePiece(state, { kind: 'tray', index: 0 }, 0, 0, seededRng(41));
    expect(res.placed).toBe(true);
    expect(res.state.status).toBe('playing');
    expect(res.zenReliefTriggered).toBe(true);
    expect(res.zenReliefCells.length).toBeGreaterThan(0);
    expect(res.state.combo).toBe(0);
    // Guarantee the remaining 3x3 piece fits after Zen Relief!
    expect(pieceFitsAnywhere(res.state.board, res.state.tray[1]!.cells)).toBe(true);
  });
});

describe('localStorage serialization round-trip', () => {
  it('preserves exact board, tray, hold, scores, theme, and mode', () => {
    const classic = createInitialGameState('classic', seededRng(50));
    classic.board[2][3] = 5;
    classic.score = 1234;
    classic.combo = 3;
    classic.energy = 66;
    classic.hold = makePiece('l_2', 'held');
    classic.holdUsedThisRound = true;

    const data: PersistedData = {
      version: 1,
      activeMode: 'classic',
      theme: 'wood',
      soundEnabled: false,
      bestScores: { classic: 2500, zen: 900 },
      sessions: {
        classic,
        zen: createInitialGameState('zen', seededRng(51)),
      },
    };

    const restored = deserializePersistedData(serializePersistedData(data));
    expect(restored.theme).toBe('wood');
    expect(restored.soundEnabled).toBe(false);
    expect(restored.bestScores.classic).toBe(2500);
    expect(restored.sessions.classic.board[2][3]).toBe(5);
    expect(restored.sessions.classic.score).toBe(1234);
    expect(restored.sessions.classic.combo).toBe(3);
    expect(restored.sessions.classic.energy).toBe(66);
    expect(restored.sessions.classic.hold?.id).toBe(classic.hold?.id);
    expect(restored.sessions.classic.holdUsedThisRound).toBe(true);
  });
});

describe('findMagneticPlacement', () => {
  it('snaps directly to the primary valid cell without magnetization', () => {
    const board = createEmptyBoard();
    const dot = makePiece('dot_1');
    const res = findMagneticPlacement(board, dot.cells, dot.rows, dot.cols, 3.1, 4.2, 0.35);
    expect(res).toEqual({ row: 3, col: 4, magnetized: false });
  });

  it('magnetically pulls into an adjacent valid cell within 0.35 margin when primary is occupied', () => {
    const board = createEmptyBoard();
    board[3][3] = 0; // primary occupied
    board[3][2] = null; // neighbor open
    const dot = makePiece('dot_1');

    // floatCol 2.72 -> round is 3 (blocked); distance past col 2's border (2.5) is 0.22 <= 0.35
    const res = findMagneticPlacement(board, dot.cells, dot.rows, dot.cols, 3.0, 2.72, 0.35);
    expect(res).toEqual({ row: 3, col: 2, magnetized: true });
  });

  it('returns null when occupied primary has no valid neighbor within 0.35 margin', () => {
    const board = createEmptyBoard();
    board[3][3] = 0;
    board[3][4] = 0;
    board[2][3] = 0;
    board[4][3] = 0;
    board[3][2] = null;
    const dot = makePiece('dot_1');

    // floatCol 2.92 -> distance past col 2's border (2.5) is 0.42 > 0.35
    const res = findMagneticPlacement(board, dot.cells, dot.rows, dot.cols, 3.0, 2.92, 0.35);
    expect(res).toBeNull();
  });
});

