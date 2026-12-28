import type { ColorId, ThemeId } from './types';

export interface BlockStyle {
  base: string;
  highlight: string;
  shade: string;
  glow: string;
}

export interface ThemePalette {
  id: ThemeId;
  label: string;
  shortLabel: string;
  bg: string;
  comboTint: string;
  bgAlt: string;
  surface: string;
  surfaceBorder: string;
  boardBg: string;
  boardBorder: string;
  cellEmpty: string;
  cellEmptyBorder: string;
  text: string;
  textMuted: string;
  accent: string;
  accentGlow: string;
  accentText: string;
  danger: string;
  clearHighlight: string;
  pulseHighlight: string;
  holdBg: string;
  holdBorder: string;
  dockBg: string;
  dockBorder: string;
  shadowColor: string;
  isDark: boolean;
  woodGrain: boolean;
  blocks: Record<ColorId, BlockStyle>;
}

export const INITIAL_UNLOCKED_THEMES: readonly ThemeId[] = ['neon', 'light', 'wood', 'pastel'];
export const ALL_THEMES_ORDER: readonly ThemeId[] = [
  'neon',
  'light',
  'wood',
  'pastel',
  'obsidian',
  'arctic',
];
export const THEME_ORDER = ALL_THEMES_ORDER;

export const THEME_UNLOCK_RULES: Partial<Record<ThemeId, string>> = {
  obsidian: '2.500 pontos ou Combo x5',
  arctic: '1 Desafio Diário ou 1 Tabuleiro Limpo',
};

export const THEMES: Record<ThemeId, ThemePalette> = {
  neon: {
    id: 'neon',
    label: 'Neon Dark',
    shortLabel: 'Neon',
    bg: '#0f1319',
    comboTint: '#112a34',
    bgAlt: '#141a22',
    surface: '#19202b',
    surfaceBorder: 'rgba(255, 255, 255, 0.08)',
    boardBg: '#171d26',
    boardBorder: 'rgba(255, 255, 255, 0.09)',
    cellEmpty: '#212936',
    cellEmptyBorder: 'rgba(255, 255, 255, 0.04)',
    text: '#f1f5f9',
    textMuted: '#8b9ab0',
    accent: '#06b6d4',
    accentGlow: 'rgba(6, 182, 212, 0.42)',
    accentText: '#06151a',
    danger: '#f43f5e',
    clearHighlight: '#38bdf8',
    pulseHighlight: '#f59e0b',
    holdBg: '#141b24',
    holdBorder: 'rgba(6, 182, 212, 0.3)',
    dockBg: '#151b24',
    dockBorder: 'rgba(255, 255, 255, 0.07)',
    shadowColor: 'rgba(0, 0, 0, 0.45)',
    isDark: true,
    woodGrain: false,
    blocks: {
      0: { base: '#06b6d4', highlight: '#5ce6f8', shade: '#087f99', glow: 'rgba(6, 182, 212, 0.45)' },
      1: { base: '#10b981', highlight: '#54ebb6', shade: '#0a7d58', glow: 'rgba(16, 185, 129, 0.42)' },
      2: { base: '#f59e0b', highlight: '#fcd34d', shade: '#b86b04', glow: 'rgba(245, 158, 11, 0.42)' },
      3: { base: '#f43f5e', highlight: '#fb8399', shade: '#b51f3b', glow: 'rgba(244, 63, 94, 0.42)' },
      4: { base: '#3b82f6', highlight: '#7fb2fc', shade: '#1f54ad', glow: 'rgba(59, 130, 246, 0.42)' },
      5: { base: '#84cc16', highlight: '#b8eb59', shade: '#588c0a', glow: 'rgba(132, 204, 22, 0.4)' },
    },
  },
  light: {
    id: 'light',
    label: 'Minimal Light',
    shortLabel: 'Claro',
    bg: '#f4f6f9',
    comboTint: '#dbeafe',
    bgAlt: '#e9eef4',
    surface: '#ffffff',
    surfaceBorder: 'rgba(15, 23, 42, 0.09)',
    boardBg: '#e2e8f0',
    boardBorder: 'rgba(15, 23, 42, 0.08)',
    cellEmpty: '#d3dce6',
    cellEmptyBorder: 'rgba(255, 255, 255, 0.55)',
    text: '#0f172a',
    textMuted: '#5b697c',
    accent: '#2563eb',
    accentGlow: 'rgba(37, 99, 235, 0.25)',
    accentText: '#ffffff',
    danger: '#e11d48',
    clearHighlight: '#2563eb',
    pulseHighlight: '#ea580c',
    holdBg: '#edf1f6',
    holdBorder: 'rgba(37, 99, 235, 0.28)',
    dockBg: '#e9eef5',
    dockBorder: 'rgba(15, 23, 42, 0.08)',
    shadowColor: 'rgba(15, 23, 42, 0.14)',
    isDark: false,
    woodGrain: false,
    blocks: {
      0: { base: '#2563eb', highlight: '#6091f5', shade: '#1a46aa', glow: 'rgba(37, 99, 235, 0.25)' },
      1: { base: '#0d9488', highlight: '#45c7bb', shade: '#08675f', glow: 'rgba(13, 148, 136, 0.25)' },
      2: { base: '#ea580c', highlight: '#f68b52', shade: '#b03f06', glow: 'rgba(234, 88, 12, 0.25)' },
      3: { base: '#e11d48', highlight: '#f25c7c', shade: '#a51234', glow: 'rgba(225, 29, 72, 0.25)' },
      4: { base: '#d97706', highlight: '#f2a43c', shade: '#9e5404', glow: 'rgba(217, 119, 6, 0.25)' },
      5: { base: '#16a34a', highlight: '#4cd17d', shade: '#0f7334', glow: 'rgba(22, 163, 74, 0.25)' },
    },
  },
  wood: {
    id: 'wood',
    label: 'Madeira',
    shortLabel: 'Madeira',
    bg: '#2a1d15',
    comboTint: '#4d2b16',
    bgAlt: '#322319',
    surface: '#3a271b',
    surfaceBorder: 'rgba(245, 212, 165, 0.14)',
    boardBg: '#432d1f',
    boardBorder: 'rgba(230, 185, 130, 0.22)',
    cellEmpty: '#332116',
    cellEmptyBorder: 'rgba(24, 14, 9, 0.5)',
    text: '#f5e7d3',
    textMuted: '#c2a684',
    accent: '#d99b52',
    accentGlow: 'rgba(217, 155, 82, 0.35)',
    accentText: '#23150c',
    danger: '#d15a45',
    clearHighlight: '#f2cb80',
    pulseHighlight: '#e89348',
    holdBg: '#362317',
    holdBorder: 'rgba(229, 184, 121, 0.36)',
    dockBg: '#382519',
    dockBorder: 'rgba(245, 212, 165, 0.12)',
    shadowColor: 'rgba(15, 8, 4, 0.48)',
    isDark: true,
    woodGrain: true,
    blocks: {
      0: { base: '#d99b52', highlight: '#ecc185', shade: '#9e6a2d', glow: 'rgba(217, 155, 82, 0.35)' },
      1: { base: '#e5b879', highlight: '#f5d9aa', shade: '#ab8045', glow: 'rgba(229, 184, 121, 0.35)' },
      2: { base: '#ba5e3c', highlight: '#dc8a6a', shade: '#853c22', glow: 'rgba(186, 94, 60, 0.35)' },
      3: { base: '#c88038', highlight: '#e3a668', shade: '#8c541f', glow: 'rgba(200, 128, 56, 0.35)' },
      4: { base: '#935937', highlight: '#b87d5a', shade: '#63371e', glow: 'rgba(147, 89, 55, 0.35)' },
      5: { base: '#ad8850', highlight: '#cfa972', shade: '#785a2f', glow: 'rgba(173, 136, 80, 0.35)' },
    },
  },
  pastel: {
    id: 'pastel',
    label: 'Pastel',
    shortLabel: 'Pastel',
    bg: '#f3eee8',
    comboTint: '#fce7d2',
    bgAlt: '#ebe4dc',
    surface: '#faf7f3',
    surfaceBorder: 'rgba(92, 77, 65, 0.1)',
    boardBg: '#e5ddd4',
    boardBorder: 'rgba(92, 77, 65, 0.11)',
    cellEmpty: '#d9d0c5',
    cellEmptyBorder: 'rgba(255, 255, 255, 0.45)',
    text: '#463b33',
    textMuted: '#7d6e63',
    accent: '#6fa4c7',
    accentGlow: 'rgba(111, 164, 199, 0.28)',
    accentText: '#ffffff',
    danger: '#db7a7a',
    clearHighlight: '#6fa4c7',
    pulseHighlight: '#e09b63',
    holdBg: '#ede6de',
    holdBorder: 'rgba(111, 164, 199, 0.38)',
    dockBg: '#ece5dd',
    dockBorder: 'rgba(92, 77, 65, 0.09)',
    shadowColor: 'rgba(70, 59, 51, 0.12)',
    isDark: false,
    woodGrain: false,
    blocks: {
      0: { base: '#88b3d4', highlight: '#b3d1e8', shade: '#618db0', glow: 'rgba(136, 179, 212, 0.3)' },
      1: { base: '#88c29f', highlight: '#b2dbc2', shade: '#5e9976', glow: 'rgba(136, 194, 159, 0.3)' },
      2: { base: '#f0b57d', highlight: '#f7d1ad', shade: '#c9884f', glow: 'rgba(240, 181, 125, 0.3)' },
      3: { base: '#eb9494', highlight: '#f5bbbb', shade: '#c26b6b', glow: 'rgba(235, 148, 148, 0.3)' },
      4: { base: '#e6ca73', highlight: '#f2e0a5', shade: '#bfa047', glow: 'rgba(230, 202, 115, 0.3)' },
      5: { base: '#db9583', highlight: '#ebb8ab', shade: '#b36e5c', glow: 'rgba(219, 149, 131, 0.3)' },
    },
  },
  // Merit Unlockable 1: 2.500 points or Combo x5
  obsidian: {
    id: 'obsidian',
    label: 'Obsidiana & Ouro',
    shortLabel: 'Ouro',
    bg: '#0b0d11',
    comboTint: '#2b2009',
    bgAlt: '#11141b',
    surface: '#161a23',
    surfaceBorder: 'rgba(234, 179, 8, 0.2)',
    boardBg: '#12151c',
    boardBorder: 'rgba(234, 179, 8, 0.24)',
    cellEmpty: '#1a1f29',
    cellEmptyBorder: 'rgba(255, 255, 255, 0.04)',
    text: '#faf3e0',
    textMuted: '#a89f87',
    accent: '#eab308',
    accentGlow: 'rgba(234, 179, 8, 0.35)',
    accentText: '#1a1303',
    danger: '#e11d48',
    clearHighlight: '#facc15',
    pulseHighlight: '#f97316',
    holdBg: '#11141b',
    holdBorder: 'rgba(234, 179, 8, 0.36)',
    dockBg: '#11141c',
    dockBorder: 'rgba(234, 179, 8, 0.16)',
    shadowColor: 'rgba(0, 0, 0, 0.55)',
    isDark: true,
    woodGrain: false,
    blocks: {
      0: { base: '#eab308', highlight: '#fef08a', shade: '#a16207', glow: 'rgba(234, 179, 8, 0.45)' },
      1: { base: '#c28340', highlight: '#e7b97d', shade: '#854d1b', glow: 'rgba(194, 131, 64, 0.42)' },
      2: { base: '#e5d3a8', highlight: '#fff7e0', shade: '#a69369', glow: 'rgba(229, 211, 168, 0.4)' },
      3: { base: '#be123c', highlight: '#fb7185', shade: '#881337', glow: 'rgba(190, 18, 60, 0.42)' },
      4: { base: '#059669', highlight: '#6ee7b7', shade: '#065f46', glow: 'rgba(5, 150, 105, 0.42)' },
      5: { base: '#64748b', highlight: '#cbd5e1', shade: '#334155', glow: 'rgba(100, 116, 139, 0.4)' },
    },
  },
  // Merit Unlockable 2: 1 Daily Challenge or 1 All-Clear
  arctic: {
    id: 'arctic',
    label: 'Cristal Ártico',
    shortLabel: 'Ártico',
    bg: '#eaf4fa',
    comboTint: '#c3e5f8',
    bgAlt: '#dfeef7',
    surface: '#f5fbff',
    surfaceBorder: 'rgba(2, 132, 199, 0.16)',
    boardBg: '#d5e8f4',
    boardBorder: 'rgba(2, 132, 199, 0.2)',
    cellEmpty: '#c1dbed',
    cellEmptyBorder: 'rgba(255, 255, 255, 0.65)',
    text: '#0c253a',
    textMuted: '#4e6f88',
    accent: '#0284c7',
    accentGlow: 'rgba(2, 132, 199, 0.26)',
    accentText: '#ffffff',
    danger: '#e11d48',
    clearHighlight: '#0ea5e9',
    pulseHighlight: '#0891b2',
    holdBg: '#e2f0f9',
    holdBorder: 'rgba(2, 132, 199, 0.34)',
    dockBg: '#deedf6',
    dockBorder: 'rgba(2, 132, 199, 0.15)',
    shadowColor: 'rgba(12, 37, 58, 0.14)',
    isDark: false,
    woodGrain: false,
    blocks: {
      0: { base: '#06b6d4', highlight: '#a5f3fc', shade: '#0e7490', glow: 'rgba(6, 182, 212, 0.3)' },
      1: { base: '#0284c7', highlight: '#7dd3fc', shade: '#075985', glow: 'rgba(2, 132, 199, 0.3)' },
      2: { base: '#0d9488', highlight: '#99f6e4', shade: '#115e59', glow: 'rgba(13, 148, 136, 0.3)' },
      3: { base: '#38bdf8', highlight: '#e0f2fe', shade: '#0369a1', glow: 'rgba(56, 189, 248, 0.3)' },
      4: { base: '#10b981', highlight: '#a7f3d0', shade: '#047857', glow: 'rgba(16, 185, 129, 0.3)' },
      5: { base: '#475569', highlight: '#94a3b8', shade: '#1e293b', glow: 'rgba(71, 85, 105, 0.3)' },
    },
  },
};

export type RgbTuple = readonly [r: number, g: number, b: number];

export function parseHexRgb(hex: string): RgbTuple {
  const clean = hex.replace('#', '');
  const num = Number.parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function lerpRgbCss(a: RgbTuple, b: RgbTuple, t: number): string {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  const r = Math.round(a[0] + (b[0] - a[0]) * k);
  const g = Math.round(a[1] + (b[1] - a[1]) * k);
  const bl = Math.round(a[2] + (b[2] - a[2]) * k);
  return `rgb(${r},${g},${bl})`;
}

export function applyTheme(themeId: ThemeId): ThemePalette {
  const theme = THEMES[themeId];
  const root = document.documentElement;
  root.dataset.theme = themeId;
  root.style.setProperty('--bg', theme.bg);
  root.style.setProperty('--bg-alt', theme.bgAlt);
  root.style.setProperty('--surface', theme.surface);
  root.style.setProperty('--surface-border', theme.surfaceBorder);
  root.style.setProperty('--text', theme.text);
  root.style.setProperty('--text-muted', theme.textMuted);
  root.style.setProperty('--accent', theme.accent);
  root.style.setProperty('--accent-glow', theme.accentGlow);
  root.style.setProperty('--accent-text', theme.accentText);
  root.style.setProperty('--danger', theme.danger);
  root.style.setProperty('--shadow', theme.shadowColor);
  root.style.setProperty('--board-bg', theme.boardBg);

  const metaThemeColor = document.querySelector('meta[name="theme-color"]');
  if (metaThemeColor) {
    metaThemeColor.setAttribute('content', theme.bg);
  }
  return theme;
}

export function getNextThemeId(
  current: ThemeId,
  unlocked: readonly ThemeId[] = INITIAL_UNLOCKED_THEMES,
): ThemeId {
  const list = ALL_THEMES_ORDER.filter((id) => unlocked.includes(id));
  if (list.length === 0) return 'neon';
  const idx = list.indexOf(current);
  return list[(idx + 1) % list.length];
}
