import { createInitialGameState } from './engine';
import {
  GRID_SIZE,
  type ColorId,
  type GameMode,
  type GameState,
  type Piece,
  type ThemeId,
} from './types';

export const STORAGE_KEY = 'prisma_save_v1';

export interface PersistedData {
  version: 1;
  activeMode: GameMode;
  theme: ThemeId;
  soundEnabled: boolean;
  bestScores: Record<GameMode, number>;
  sessions: Record<GameMode, GameState>;
}

const VALID_THEMES: readonly ThemeId[] = ['neon', 'light', 'wood', 'pastel'];
const VALID_MODES: readonly GameMode[] = ['classic', 'zen'];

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
  return p.cells.every(
    (c) => Array.isArray(c) && c.length === 2 && typeof c[0] === 'number' && typeof c[1] === 'number',
  );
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

function sanitizeSession(raw: unknown, mode: GameMode): GameState {
  if (!raw || typeof raw !== 'object') return createInitialGameState(mode);
  const s = raw as Partial<GameState>;
  if (!isValidBoard(s.board)) return createInitialGameState(mode);
  if (!Array.isArray(s.tray) || s.tray.length !== 3) return createInitialGameState(mode);
  const tray = s.tray.map((slot) => (slot === null ? null : isValidPiece(slot) ? slot : null));
  const hold = s.hold === null ? null : isValidPiece(s.hold) ? s.hold : null;

  const status = s.status === 'gameover' && mode === 'classic' ? 'gameover' : 'playing';
  const energy =
    typeof s.energy === 'number' && Number.isFinite(s.energy)
      ? Math.max(0, Math.min(100, s.energy))
      : 0;

  return {
    board: s.board,
    tray,
    hold,
    holdUsedThisRound: Boolean(s.holdUsedThisRound),
    score: typeof s.score === 'number' && Number.isFinite(s.score) ? Math.max(0, Math.floor(s.score)) : 0,
    combo: typeof s.combo === 'number' && Number.isFinite(s.combo) ? Math.max(0, Math.floor(s.combo)) : 0,
    maxCombo:
      typeof s.maxCombo === 'number' && Number.isFinite(s.maxCombo) ? Math.max(0, Math.floor(s.maxCombo)) : 0,
    linesClearedTotal:
      typeof s.linesClearedTotal === 'number' && Number.isFinite(s.linesClearedTotal)
        ? Math.max(0, Math.floor(s.linesClearedTotal))
        : 0,
    energy,
    mode,
    status,
  };
}

export function createDefaultPersistedData(): PersistedData {
  return {
    version: 1,
    activeMode: 'classic',
    theme: 'neon',
    soundEnabled: true,
    bestScores: {
      classic: 0,
      zen: 0,
    },
    sessions: {
      classic: createInitialGameState('classic'),
      zen: createInitialGameState('zen'),
    },
  };
}

export function serializePersistedData(data: PersistedData): string {
  return JSON.stringify(data);
}

export function deserializePersistedData(raw: string | null): PersistedData {
  if (!raw) return createDefaultPersistedData();
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedData>;
    const activeMode: GameMode =
      parsed.activeMode && VALID_MODES.includes(parsed.activeMode) ? parsed.activeMode : 'classic';
    const theme: ThemeId =
      parsed.theme && VALID_THEMES.includes(parsed.theme) ? parsed.theme : 'neon';
    const soundEnabled = typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true;
    const classicBest =
      typeof parsed.bestScores?.classic === 'number' && Number.isFinite(parsed.bestScores.classic)
        ? Math.max(0, Math.floor(parsed.bestScores.classic))
        : 0;
    const zenBest =
      typeof parsed.bestScores?.zen === 'number' && Number.isFinite(parsed.bestScores.zen)
        ? Math.max(0, Math.floor(parsed.bestScores.zen))
        : 0;

    return {
      version: 1,
      activeMode,
      theme,
      soundEnabled,
      bestScores: {
        classic: classicBest,
        zen: zenBest,
      },
      sessions: {
        classic: sanitizeSession(parsed.sessions?.classic, 'classic'),
        zen: sanitizeSession(parsed.sessions?.zen, 'zen'),
      },
    };
  } catch {
    return createDefaultPersistedData();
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
