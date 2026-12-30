import {
  createDailyChallengeState,
  getPreviousDateKey,
  getTodayDateKey,
} from './daily';
import { createEmptyGems, createInitialGameState } from './engine';
import { ALL_THEMES_ORDER, INITIAL_UNLOCKED_THEMES } from './themes';
import {
  GRID_SIZE,
  type ColorId,
  type DailyObjective,
  type GameMode,
  type GameState,
  type Piece,
  type ThemeId,
} from './types';

export const STORAGE_KEY = 'prisma_save_v1';

export interface LifetimeStats {
  maxComboEver: number;
  totalLinesCleared: number;
  totalAllClears: number;
  totalGemsCollected: number;
  gamesPlayed: number;
}

export interface DailyProgress {
  lastCompletedDate: string | null;
  currentStreak: number;
  bestStreak: number;
  completedDates: string[];
}

export interface PersistedData {
  version: 2;
  activeMode: GameMode;
  theme: ThemeId;
  soundEnabled: boolean;
  vibrationEnabled: boolean;
  unlockedThemes: ThemeId[];
  bestScores: Record<GameMode, number>;
  sessions: Record<GameMode, GameState>;
  stats: LifetimeStats;
  daily: DailyProgress;
}

const VALID_MODES: readonly GameMode[] = ['classic', 'zen', 'daily'];

function isColorId(v: unknown): v is ColorId {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 5;
}

function isValidPiece(raw: unknown): raw is Piece {
  if (!raw || typeof raw !== 'object') return false;
  const p = raw as Partial<Piece>;
  if (typeof p.id !== 'string' || typeof p.shapeId !== 'string') return false;
  if (!isColorId(p.color)) return false;
  if (typeof p.rows !== 'number' || typeof p.cols !== 'number') return false;
  if (!Array.isArray(p.cells) || p.cells.length === 0) return false;
  const cellsOk = p.cells.every(
    (c) => Array.isArray(c) && c.length === 2 && typeof c[0] === 'number' && typeof c[1] === 'number',
  );
  if (!cellsOk) return false;
  if (p.gemCell !== undefined) {
    if (
      !Array.isArray(p.gemCell) ||
      p.gemCell.length !== 2 ||
      typeof p.gemCell[0] !== 'number' ||
      typeof p.gemCell[1] !== 'number'
    ) {
      return false;
    }
  }
  return true;
}

function isValidBoard(raw: unknown): raw is (ColorId | null)[][] {
  if (!Array.isArray(raw) || raw.length !== GRID_SIZE) return false;
  return raw.every(
    (row) =>
      Array.isArray(row) &&
      row.length === GRID_SIZE &&
      row.every((cell) => cell === null || isColorId(cell)),
  );
}

function sanitizeGems(raw: unknown): boolean[][] {
  if (!Array.isArray(raw) || raw.length !== GRID_SIZE) return createEmptyGems();
  return raw.map((row) =>
    Array.isArray(row) && row.length === GRID_SIZE
      ? row.map((cell) => Boolean(cell))
      : Array.from({ length: GRID_SIZE }, () => false),
  );
}

function sanitizeDailyObjective(raw: unknown): DailyObjective | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Partial<DailyObjective>;
  if (o.kind !== 'lines' && o.kind !== 'gems') return undefined;
  if (typeof o.target !== 'number' || !Number.isFinite(o.target) || o.target <= 0) return undefined;
  const current =
    typeof o.current === 'number' && Number.isFinite(o.current)
      ? Math.max(0, Math.min(Math.floor(o.target), Math.floor(o.current)))
      : 0;
  const target = Math.floor(o.target);
  const label =
    typeof o.label === 'string' && o.label.length > 0
      ? o.label
      : o.kind === 'lines'
        ? `Limpe ${target} linhas`
        : `Colete ${target} Cristais`;
  return { kind: o.kind, target, current, label };
}

function sanitizeSession(raw: unknown, mode: GameMode, todayKey: string): GameState {
  if (!raw || typeof raw !== 'object') {
    return mode === 'daily' ? createDailyChallengeState(todayKey) : createInitialGameState(mode);
  }
  const s = raw as Partial<GameState>;

  // Reset Daily session automatically when calendar date rolls over
  if (mode === 'daily' && s.dailyDate !== todayKey) {
    return createDailyChallengeState(todayKey);
  }

  if (!isValidBoard(s.board)) {
    return mode === 'daily' ? createDailyChallengeState(todayKey) : createInitialGameState(mode);
  }
  if (!Array.isArray(s.tray) || s.tray.length !== 3) {
    return mode === 'daily' ? createDailyChallengeState(todayKey) : createInitialGameState(mode);
  }

  const tray = s.tray.map((slot) => (slot === null ? null : isValidPiece(slot) ? slot : null));
  const hold = s.hold === null ? null : isValidPiece(s.hold) ? s.hold : null;

  let status: GameState['status'] = 'playing';
  if (s.status === 'gameover' && (mode === 'classic' || mode === 'daily')) {
    status = 'gameover';
  } else if (s.status === 'victory' && mode === 'daily') {
    status = 'victory';
  }

  const energy =
    typeof s.energy === 'number' && Number.isFinite(s.energy)
      ? Math.max(0, Math.min(100, s.energy))
      : 0;
  const combo =
    typeof s.combo === 'number' && Number.isFinite(s.combo) ? Math.max(0, Math.floor(s.combo)) : 0;
  const comboMovesLeft =
    typeof s.comboMovesLeft === 'number' && Number.isFinite(s.comboMovesLeft)
      ? Math.max(0, Math.min(3, Math.floor(s.comboMovesLeft)))
      : combo > 0
        ? 3
        : 0;

  const dailyObjective = mode === 'daily' ? sanitizeDailyObjective(s.dailyObjective) : undefined;
  if (mode === 'daily' && !dailyObjective) {
    return createDailyChallengeState(todayKey);
  }

  return {
    board: s.board,
    gems: sanitizeGems(s.gems),
    tray,
    hold,
    holdUsedThisRound: Boolean(s.holdUsedThisRound),
    score: typeof s.score === 'number' && Number.isFinite(s.score) ? Math.max(0, Math.floor(s.score)) : 0,
    combo,
    comboMovesLeft,
    maxCombo:
      typeof s.maxCombo === 'number' && Number.isFinite(s.maxCombo) ? Math.max(0, Math.floor(s.maxCombo)) : 0,
    linesClearedTotal:
      typeof s.linesClearedTotal === 'number' && Number.isFinite(s.linesClearedTotal)
        ? Math.max(0, Math.floor(s.linesClearedTotal))
        : 0,
    gemsCollectedTotal:
      typeof s.gemsCollectedTotal === 'number' && Number.isFinite(s.gemsCollectedTotal)
        ? Math.max(0, Math.floor(s.gemsCollectedTotal))
        : 0,
    roundCount:
      typeof s.roundCount === 'number' && Number.isFinite(s.roundCount)
        ? Math.max(0, Math.floor(s.roundCount))
        : 0,
    nextGemRound:
      typeof s.nextGemRound === 'number' && Number.isFinite(s.nextGemRound)
        ? Math.max(1, Math.floor(s.nextGemRound))
        : 2,
    energy,
    secondChanceUsed: Boolean(s.secondChanceUsed),
    mode,
    status,
    ...(mode === 'daily'
      ? {
          dailyDate: todayKey,
          dailyObjective,
          dailySeedState:
            typeof s.dailySeedState === 'number' && Number.isFinite(s.dailySeedState)
              ? s.dailySeedState >>> 0
              : 1,
        }
      : {}),
  };
}

function nonNegInt(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
}

export function createDefaultPersistedData(todayKey: string = getTodayDateKey()): PersistedData {
  return {
    version: 2,
    activeMode: 'classic',
    theme: 'neon',
    soundEnabled: true,
    vibrationEnabled: true,
    unlockedThemes: [...INITIAL_UNLOCKED_THEMES],
    bestScores: {
      classic: 0,
      zen: 0,
      daily: 0,
    },
    sessions: {
      classic: createInitialGameState('classic'),
      zen: createInitialGameState('zen'),
      daily: createDailyChallengeState(todayKey),
    },
    stats: {
      maxComboEver: 0,
      totalLinesCleared: 0,
      totalAllClears: 0,
      totalGemsCollected: 0,
      gamesPlayed: 0,
    },
    daily: {
      lastCompletedDate: null,
      currentStreak: 0,
      bestStreak: 0,
      completedDates: [],
    },
  };
}

export function getEffectiveDailyStreak(
  daily: DailyProgress,
  todayKey: string = getTodayDateKey(),
): number {
  if (!daily.lastCompletedDate) return 0;
  if (daily.lastCompletedDate === todayKey) return daily.currentStreak;
  if (daily.lastCompletedDate === getPreviousDateKey(todayKey)) return daily.currentStreak;
  return 0;
}

export function recordDailyVictory(
  data: PersistedData,
  todayKey: string = getTodayDateKey(),
): boolean {
  if (data.daily.lastCompletedDate === todayKey) {
    return false;
  }
  const prevKey = getPreviousDateKey(todayKey);
  const nextStreak =
    data.daily.lastCompletedDate === prevKey ? data.daily.currentStreak + 1 : 1;
  data.daily.lastCompletedDate = todayKey;
  data.daily.currentStreak = nextStreak;
  if (nextStreak > data.daily.bestStreak) {
    data.daily.bestStreak = nextStreak;
  }
  if (!data.daily.completedDates.includes(todayKey)) {
    data.daily.completedDates = [...data.daily.completedDates.slice(-60), todayKey];
  }
  return true;
}

export function checkMeritThemeUnlocks(
  data: PersistedData,
  state: GameState,
  opts?: { allClear?: boolean; dailyWon?: boolean },
): ThemeId[] {
  const newlyUnlocked: ThemeId[] = [];
  const unlock = (id: ThemeId) => {
    if (!data.unlockedThemes.includes(id)) {
      data.unlockedThemes.push(id);
      newlyUnlocked.push(id);
    }
  };

  // Obsidiana & Ouro: 2.500 points or Combo x5
  if (
    state.score >= 2500 ||
    data.bestScores.classic >= 2500 ||
    state.combo >= 5 ||
    state.maxCombo >= 5 ||
    data.stats.maxComboEver >= 5
  ) {
    unlock('obsidian');
  }

  // Cristal Ártico: 1 Daily Challenge victory or 1 All-Clear
  if (
    opts?.allClear ||
    opts?.dailyWon ||
    data.stats.totalAllClears >= 1 ||
    data.daily.completedDates.length >= 1
  ) {
    unlock('arctic');
  }

  return newlyUnlocked;
}

export function serializePersistedData(data: PersistedData): string {
  return JSON.stringify(data);
}

export function deserializePersistedData(
  raw: string | null,
  todayKey: string = getTodayDateKey(),
): PersistedData {
  if (!raw) return createDefaultPersistedData(todayKey);
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedData>;
    const activeMode: GameMode =
      parsed.activeMode && VALID_MODES.includes(parsed.activeMode) ? parsed.activeMode : 'classic';

    const unlockedSet = new Set<ThemeId>(INITIAL_UNLOCKED_THEMES);
    if (Array.isArray(parsed.unlockedThemes)) {
      for (const id of parsed.unlockedThemes) {
        if (ALL_THEMES_ORDER.includes(id as ThemeId)) {
          unlockedSet.add(id as ThemeId);
        }
      }
    }
    const unlockedThemes = ALL_THEMES_ORDER.filter((id) => unlockedSet.has(id));

    const themeCandidate = parsed.theme as ThemeId | undefined;
    const theme: ThemeId =
      themeCandidate && unlockedSet.has(themeCandidate) ? themeCandidate : 'neon';

    const soundEnabled = typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true;
    const vibrationEnabled =
      typeof parsed.vibrationEnabled === 'boolean' ? parsed.vibrationEnabled : true;

    const classicSession = sanitizeSession(parsed.sessions?.classic, 'classic', todayKey);
    const zenSession = sanitizeSession(parsed.sessions?.zen, 'zen', todayKey);
    const dailySession = sanitizeSession(parsed.sessions?.daily, 'daily', todayKey);

    const bestScores: Record<GameMode, number> = {
      classic: nonNegInt(parsed.bestScores?.classic),
      zen: nonNegInt(parsed.bestScores?.zen),
      daily: nonNegInt(parsed.bestScores?.daily),
    };

    const stats: LifetimeStats = {
      maxComboEver: Math.max(
        nonNegInt(parsed.stats?.maxComboEver),
        classicSession.maxCombo,
        zenSession.maxCombo,
        dailySession.maxCombo,
      ),
      totalLinesCleared: nonNegInt(parsed.stats?.totalLinesCleared),
      totalAllClears: nonNegInt(parsed.stats?.totalAllClears),
      totalGemsCollected: nonNegInt(parsed.stats?.totalGemsCollected),
      gamesPlayed: nonNegInt(parsed.stats?.gamesPlayed),
    };

    const completedDates = Array.isArray(parsed.daily?.completedDates)
      ? parsed.daily.completedDates.filter((d): d is string => typeof d === 'string')
      : [];

    const daily: DailyProgress = {
      lastCompletedDate:
        typeof parsed.daily?.lastCompletedDate === 'string'
          ? parsed.daily.lastCompletedDate
          : null,
      currentStreak: nonNegInt(parsed.daily?.currentStreak),
      bestStreak: nonNegInt(parsed.daily?.bestStreak),
      completedDates,
    };

    const result: PersistedData = {
      version: 2,
      activeMode,
      theme,
      soundEnabled,
      vibrationEnabled,
      unlockedThemes,
      bestScores,
      sessions: {
        classic: classicSession,
        zen: zenSession,
        daily: dailySession,
      },
      stats,
      daily,
    };

    // Ensure merit themes retroactively unlock if stats already qualify
    checkMeritThemeUnlocks(result, classicSession);
    return result;
  } catch {
    return createDefaultPersistedData(todayKey);
  }
}

export function loadPersistedData(): PersistedData {
  try {
    return deserializePersistedData(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return createDefaultPersistedData();
  }
}

export function savePersistedData(data: PersistedData): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, serializePersistedData(data));
  } catch {
    // Ignore storage quota or private-browsing failures silently
  }
}
