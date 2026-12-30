import { describe, expect, it } from 'vitest';
import { createDailyChallengeState } from '../src/game/daily';
import {
  canUseSecondChance,
  createEmptyBoard,
  createInitialGameState,
  holdTrayPiece,
  placePiece,
  PULSE_ENERGY_COST,
  ROTATE_ENERGY_COST,
  usePulsePower,
  useRotatePower,
  useSecondChance,
} from '../src/game/engine';
import {
  findMagneticPlacement,
  generateFairTray,
  getShapeWeightForDirector,
  maxSolvableInSequence,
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
  checkMeritThemeUnlocks,
  createDefaultPersistedData,
  deserializePersistedData,
  getEffectiveDailyStreak,
  recordDailyVictory,
  serializePersistedData,
  type PersistedData,
} from '../src/game/storage';
import { INITIAL_UNLOCKED_THEMES } from '../src/game/themes';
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
    expect(res.callouts).toContain('TABULEIRO LIMPO! +500');
    // 1*2 (place) + 40*1 (double clear) + 500 (all clear) = 542
    expect(res.pointsEarned).toBe(542);
    expect(res.state.combo).toBe(1);
    expect(res.state.comboMovesLeft).toBe(3);
    expect(res.state.energy).toBeGreaterThan(0);
  });

  it('keeps combo alive for 3 non-clearing moves and resets after grace window expires', () => {
    const board = createEmptyBoard();
    for (let c = 0; c < GRID_SIZE - 1; c++) {
      board[0][c] = 0;
      board[1][c] = 1;
    }

    const state: GameState = {
      ...createInitialGameState('classic', seededRng(3)),
      board,
      tray: [makePiece('dot_1', 'a'), makePiece('dot_1', 'b'), makePiece('dot_1', 'c')],
      combo: 0,
      comboMovesLeft: 0,
    };

    const r1 = placePiece(state, { kind: 'tray', index: 0 }, 0, 7, seededRng(4));
    expect(r1.state.combo).toBe(1);
    expect(r1.state.comboMovesLeft).toBe(3);
    expect(r1.pointsEarned).toBe(2 + 15 * 1);

    const r2 = placePiece(r1.state, { kind: 'tray', index: 1 }, 1, 7, seededRng(5));
    expect(r2.state.combo).toBe(2);
    expect(r2.state.comboMovesLeft).toBe(3);
    expect(r2.callouts).toContain('COMBO x2!');
    // 2 + 15*2 + 500 (all clear) = 532
    expect(r2.allClear).toBe(true);
    expect(r2.pointsEarned).toBe(2 + 15 * 2 + 500);

    // 1st non-clearing move -> combo persists, movesLeft drops 3 -> 2
    const m1 = placePiece(r2.state, { kind: 'tray', index: 2 }, 5, 5, seededRng(6));
    expect(m1.state.combo).toBe(2);
    expect(m1.state.comboMovesLeft).toBe(2);
    expect(m1.roundRefilled).toBe(true);

    // Prepare 2 more safe non-clearing moves
    const s2: GameState = {
      ...m1.state,
      tray: [makePiece('dot_1', 'd'), makePiece('dot_1', 'e'), makePiece('dot_1', 'f')],
    };
    const m2 = placePiece(s2, { kind: 'tray', index: 0 }, 6, 0, seededRng(7));
    expect(m2.state.combo).toBe(2);
    expect(m2.state.comboMovesLeft).toBe(1);

    // 3rd non-clearing move -> grace expires, combo resets to 0
    const m3 = placePiece(m2.state, { kind: 'tray', index: 1 }, 7, 7, seededRng(8));
    expect(m3.state.combo).toBe(0);
    expect(m3.state.comboMovesLeft).toBe(0);
  });

  it('shows INSANO! label on 4+ simultaneous line clears', () => {
    const board = createEmptyBoard();
    // Leave cols 0..3 open only on row 0; fill cols 0..3 on rows 1..7 and cols 4..7 on row 0
    for (let c = 0; c < 4; c++) {
      for (let r = 1; r < GRID_SIZE; r++) board[r][c] = 1;
    }
    for (let c = 4; c < GRID_SIZE; c++) board[0][c] = 2;

    const state: GameState = {
      ...createInitialGameState('classic', seededRng(9)),
      board,
      tray: [makePiece('bar_4h', 'quad'), makePiece('dot_1', 'q2'), makePiece('dot_1', 'q3')],
    };

    const res = placePiece(state, { kind: 'tray', index: 0 }, 0, 0, seededRng(10));
    expect(res.clearedRows).toEqual([0]);
    expect(res.clearedCols).toEqual([0, 1, 2, 3]);
    expect(res.callouts).toContain('INSANO!');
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
    expect(ROTATE_ENERGY_COST).toBe(50);
    expect(PULSE_ENERGY_COST).toBe(100);
    expect(asymRes.state.energy).toBe(50);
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

describe('localStorage serialization round-trip and v1 migration', () => {
  it('preserves exact v2 state including gems, daily progress, stats, and unlocked themes', () => {
    const classic = createInitialGameState('classic', seededRng(50));
    classic.board[2][3] = 5;
    classic.gems[2][3] = true;
    classic.score = 1234;
    classic.combo = 3;
    classic.comboMovesLeft = 2;
    classic.energy = 66;
    classic.hold = makePiece('l_2', 'held');
    classic.holdUsedThisRound = true;

    const data: PersistedData = {
      version: 2,
      activeMode: 'classic',
      theme: 'obsidian',
      soundEnabled: false,
      vibrationEnabled: false,
      unlockedThemes: [...INITIAL_UNLOCKED_THEMES, 'obsidian'],
      bestScores: { classic: 2500, zen: 900, daily: 400 },
      sessions: {
        classic,
        zen: createInitialGameState('zen', seededRng(51)),
        daily: createDailyChallengeState('2026-12-27'),
      },
      stats: {
        maxComboEver: 5,
        totalLinesCleared: 42,
        totalAllClears: 2,
        totalGemsCollected: 7,
        gamesPlayed: 4,
      },
      daily: {
        lastCompletedDate: '2026-12-27',
        currentStreak: 3,
        bestStreak: 3,
        completedDates: ['2026-12-25', '2026-12-26', '2026-12-27'],
      },
    };

    const restored = deserializePersistedData(serializePersistedData(data), '2026-12-27');
    expect(restored.theme).toBe('obsidian');
    expect(restored.soundEnabled).toBe(false);
    expect(restored.vibrationEnabled).toBe(false);
    expect(restored.bestScores.classic).toBe(2500);
    expect(restored.sessions.classic.board[2][3]).toBe(5);
    expect(restored.sessions.classic.gems[2][3]).toBe(true);
    expect(restored.sessions.classic.comboMovesLeft).toBe(2);
    expect(restored.unlockedThemes).toContain('obsidian');
    expect(restored.unlockedThemes).toContain('arctic'); // retroactively unlocked via totalAllClears >= 1
    expect(restored.stats.totalAllClears).toBe(2);
    expect(restored.daily.currentStreak).toBe(3);
  });

  it('migrates legacy v1 saves cleanly without losing board or score', () => {
    const legacyBoard = createEmptyBoard();
    legacyBoard[4][4] = 2;
    const legacyRaw = JSON.stringify({
      version: 1,
      activeMode: 'classic',
      theme: 'wood',
      soundEnabled: true,
      bestScores: { classic: 500, zen: 100 },
      sessions: {
        classic: {
          board: legacyBoard,
          tray: [makePiece('dot_1', 'old'), null, null],
          hold: null,
          holdUsedThisRound: false,
          score: 320,
          combo: 2,
          maxCombo: 2,
          linesClearedTotal: 5,
          energy: 44,
          mode: 'classic',
          status: 'playing',
        },
      },
    });

    const migrated = deserializePersistedData(legacyRaw, '2026-12-27');
    expect(migrated.theme).toBe('wood');
    expect(migrated.vibrationEnabled).toBe(true);
    expect(migrated.sessions.classic.board[4][4]).toBe(2);
    expect(migrated.sessions.classic.score).toBe(320);
    expect(migrated.sessions.classic.gems[4][4]).toBe(false);
    expect(migrated.sessions.classic.comboMovesLeft).toBe(3);
    expect(migrated.sessions.daily.dailyDate).toBe('2026-12-27');
  });
});

describe('Crystal gem bonus blocks', () => {
  it('spawns a gemCell on tray when requested and preserves it on 90-degree rotation', () => {
    const tray = generateFairTray(createEmptyBoard(), seededRng(77), true);
    const gemPieces = tray.filter((p) => p.gemCell !== undefined);
    expect(gemPieces).toHaveLength(1);

    const bar = makePiece('bar_3h', 'gembar');
    bar.gemCell = [0, 2]; // rightmost cell of 1x3 horizontal
    const rotated = rotatePiece90(bar);
    expect(rotated.changed).toBe(true);
    expect(rotated.piece.gemCell).toEqual([2, 0]); // bottom cell of 3x1 vertical
  });

  it('awards +50 points and rebalanced +25% energy when clearing a line containing a gem', () => {
    const board = createEmptyBoard();
    for (let c = 0; c < GRID_SIZE - 1; c++) {
      board[0][c] = 1;
    }
    const dot = makePiece('dot_1', 'g');
    dot.gemCell = [0, 0];

    const state: GameState = {
      ...createInitialGameState('classic', seededRng(88)),
      board,
      tray: [dot, makePiece('dot_1', 'g2'), makePiece('dot_1', 'g3')],
      energy: 0,
    };

    const res = placePiece(state, { kind: 'tray', index: 0 }, 0, 7, seededRng(89));
    expect(res.gemsCleared).toBe(1);
    expect(res.callouts).toContain('CRISTAL! +50');
    // 2 (place) + 15*1 (line) + 500 (all clear) + 50 (gem) = 567
    expect(res.pointsEarned).toBe(567);
    // 12 (line) + 25 (gem) = 37 energy
    expect(res.state.energy).toBe(37);
    expect(res.state.gems[0][7]).toBe(false);
  });
});

describe('Fair Second Chance (Classic 100% energy revival)', () => {
  it('allows 1x central 4x4 explosion revival when stuck at 100% energy', () => {
    const board = createEmptyBoard();
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        if ((r + c) % 4 !== 0) board[r][c] = 2;
      }
    }
    const stuck: GameState = {
      ...createInitialGameState('classic', seededRng(90)),
      board,
      tray: [makePiece('sq_3x3', 'big'), null, null],
      hold: null,
      holdUsedThisRound: true,
      energy: 100,
      status: 'gameover',
      secondChanceUsed: false,
    };

    expect(canUseSecondChance(stuck)).toBe(true);
    const rev = useSecondChance(stuck, seededRng(91));
    expect(rev.activated).toBe(true);
    expect(rev.clearedCells.length).toBeGreaterThan(0);
    expect(rev.state.status).toBe('playing');
    expect(rev.state.energy).toBe(0);
    expect(rev.state.secondChanceUsed).toBe(true);
    // Central 4x4 cleared
    for (let r = 2; r <= 5; r++) {
      for (let c = 2; c <= 5; c++) {
        expect(rev.state.board[r][c]).toBeNull();
      }
    }

    // Cannot trigger a second time in the same run
    const stuckAgain: GameState = { ...rev.state, energy: 100, status: 'gameover' };
    expect(canUseSecondChance(stuckAgain)).toBe(false);
  });
});

describe('Deterministic Daily Challenge and streaks', () => {
  it('produces identical board, objective, and initial tray for the same YYYY-MM-DD', () => {
    const a = createDailyChallengeState('2026-12-27');
    const b = createDailyChallengeState('2026-12-27');
    const c = createDailyChallengeState('2026-12-28');

    expect(a.board).toEqual(b.board);
    expect(a.gems).toEqual(b.gems);
    expect(a.dailyObjective).toEqual(b.dailyObjective);
    expect(a.tray.map((p) => p?.shapeId)).toEqual(b.tray.map((p) => p?.shapeId));
    expect(a.board).not.toEqual(c.board);
  });

  it('tracks victory, consecutive-day streak, and same-day idempotency', () => {
    const data = createDefaultPersistedData('2026-12-27');
    expect(recordDailyVictory(data, '2026-12-27')).toBe(true);
    expect(data.daily.currentStreak).toBe(1);
    // Same day again is idempotent
    expect(recordDailyVictory(data, '2026-12-27')).toBe(false);
    expect(data.daily.currentStreak).toBe(1);

    // Next consecutive day increments streak
    expect(recordDailyVictory(data, '2026-12-28')).toBe(true);
    expect(data.daily.currentStreak).toBe(2);
    expect(getEffectiveDailyStreak(data.daily, '2026-12-29')).toBe(2);
    // Skipping a day resets effective streak to 0
    expect(getEffectiveDailyStreak(data.daily, '2026-12-30')).toBe(0);
  });

  it('marks daily challenge status as victory when objective target is reached', () => {
    const board = createEmptyBoard();
    for (let c = 0; c < GRID_SIZE - 1; c++) board[0][c] = 0;

    const daily: GameState = {
      ...createDailyChallengeState('2026-12-27'),
      board,
      tray: [makePiece('dot_1', 'win'), null, null],
      dailyObjective: { kind: 'lines', target: 1, current: 0, label: 'Limpe 1 linha' },
    };

    const res = placePiece(daily, { kind: 'tray', index: 0 }, 0, 7, seededRng(99));
    expect(res.dailyJustCompleted).toBe(true);
    expect(res.state.status).toBe('victory');
    expect(res.state.dailyObjective?.current).toBe(1);
  });
});

describe('Merit theme unlocks', () => {
  it('unlocks obsidian at 2500 pts or Combo x5 and arctic on All-Clear or Daily victory', () => {
    const data = createDefaultPersistedData('2026-12-27');
    expect(data.unlockedThemes).toEqual([...INITIAL_UNLOCKED_THEMES]);

    const highScoreState: GameState = {
      ...createInitialGameState('classic', seededRng(111)),
      score: 2500,
    };
    const u1 = checkMeritThemeUnlocks(data, highScoreState);
    expect(u1).toEqual(['obsidian']);

    const u2 = checkMeritThemeUnlocks(data, highScoreState, { dailyWon: true });
    expect(u2).toEqual(['arctic']);
  });
});

describe('Lookahead Sequence Solver & Difficulty Director', () => {
  it('guarantees all 3 pieces are sequentially solvable when board is <60% full', () => {
    const board = createEmptyBoard();
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        if ((r + c) % 2 === 0) board[r][c] = 1; // 16/64 = 25% full
      }
    }
    const rng = seededRng(314);
    for (let trial = 0; trial < 10; trial++) {
      const tray = generateFairTray(board, rng, false, { mode: 'classic', score: 200 });
      const shapes = tray.map((p) => getShapeById(p.shapeId)!);
      expect(maxSolvableInSequence(board, shapes)).toBe(3);
    }
  });

  it('guarantees at least 2 pieces solvable sequentially when board is >=60% full', () => {
    const board = createEmptyBoard();
    // Fill 40/64 cells = 62.5% full leaving clean pockets on bottom rows
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < GRID_SIZE; c++) board[r][c] = 2;
    }
    // Poke a couple holes so rows 0..4 aren't trivially full on start
    board[0][0] = null;
    board[1][3] = null;
    board[2][6] = null;
    // Now 37 filled; fill 3 more on row 5 -> 40/64 = 62.5%
    board[5][0] = 3;
    board[5][1] = 3;
    board[5][2] = 3;

    const rng = seededRng(628);
    for (let trial = 0; trial < 8; trial++) {
      const tray = generateFairTray(board, rng, false, { mode: 'classic', score: 1500 });
      const shapes = tray.map((p) => getShapeById(p.shapeId)!);
      expect(maxSolvableInSequence(board, shapes)).toBeGreaterThanOrEqual(2);
    }
  });

  it('scales Classic shape weights progressively across 0-1000, 1000-3500, and 3500+ pts', () => {
    const sq2 = getShapeById('sq_2x2')!;
    const sq3 = getShapeById('sq_3x3')!;
    const dot = getShapeById('dot_1')!;

    const wLowCompact = getShapeWeightForDirector(sq2, { mode: 'classic', score: 200 });
    const wHighCompact = getShapeWeightForDirector(sq2, { mode: 'classic', score: 4000 });
    expect(wLowCompact).toBeGreaterThan(wHighCompact);

    const wLowHeavy = getShapeWeightForDirector(sq3, { mode: 'classic', score: 200 });
    const wMidHeavy = getShapeWeightForDirector(sq3, { mode: 'classic', score: 2000 });
    const wHighHeavy = getShapeWeightForDirector(sq3, { mode: 'classic', score: 4000 });
    expect(wMidHeavy).toBeGreaterThan(wLowHeavy);
    expect(wHighHeavy).toBeGreaterThan(wMidHeavy);

    const wDotLow = getShapeWeightForDirector(dot, { mode: 'classic', score: 200 });
    const wDotHigh = getShapeWeightForDirector(dot, { mode: 'classic', score: 4000 });
    expect(wDotLow).toBeGreaterThan(wDotHigh);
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

