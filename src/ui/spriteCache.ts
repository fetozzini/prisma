import type { BlockStyle, ThemePalette } from '../game/themes';
import { GRID_SIZE, type ColorId } from '../game/types';

export interface SpriteLayoutSpec {
  boardW: number;
  boardH: number;
  boardPad: number;
  cellSize: number;
  cellGap: number;
  trayCellSize: number;
  dockW: number;
  dockH: number;
  holdX: number; // local to dock
  holdY: number; // local to dock
  holdW: number;
  holdH: number;
  dividerX: number; // local to dock
  dpr: number;
}

export interface SpriteCache {
  gridBlocks: Record<ColorId, HTMLCanvasElement>;
  trayBlocks: Record<ColorId, HTMLCanvasElement>;
  gemGridBlocks: Record<ColorId, HTMLCanvasElement>;
  gemTrayBlocks: Record<ColorId, HTMLCanvasElement>;
  ghostBlocks: Record<ColorId, HTMLCanvasElement>;
  stoneBlock: HTMLCanvasElement;
  flashBlock: HTMLCanvasElement;
  lineHighlightCell: HTMLCanvasElement;
  pulseHighlightCell: HTMLCanvasElement;
  boardSurface: HTMLCanvasElement;
  dockSurface: HTMLCanvasElement;
}

function createCanvas(cssW: number, cssH: number, dpr: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(cssW * dpr));
  canvas.height = Math.max(1, Math.round(cssH * dpr));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Failed to create offscreen canvas 2D context');
  ctx.scale(dpr, dpr);
  return { canvas, ctx };
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawBeveledBlockToCtx(
  ctx: CanvasRenderingContext2D,
  size: number,
  style: BlockStyle,
  theme: ThemePalette,
  useWoodGrain = theme.woodGrain,
): void {
  const radius = Math.max(3, Math.round(size * 0.14));
  const bevel = Math.max(2.5, Math.min(size * 0.2, Math.round(size * 0.135 * 2) / 2));

  ctx.save();
  roundRectPath(ctx, 0, 0, size, size, radius);
  ctx.clip();

  ctx.fillStyle = style.base;
  ctx.fillRect(0, 0, size, size);

  // Top bevel
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(size, 0);
  ctx.lineTo(size - bevel, bevel);
  ctx.lineTo(bevel, bevel);
  ctx.closePath();
  ctx.fillStyle = style.highlight;
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.26)';
  ctx.fill();

  // Left bevel
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(bevel, bevel);
  ctx.lineTo(bevel, size - bevel);
  ctx.lineTo(0, size);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.fill();

  // Right bevel
  ctx.beginPath();
  ctx.moveTo(size, 0);
  ctx.lineTo(size, size);
  ctx.lineTo(size - bevel, size - bevel);
  ctx.lineTo(size - bevel, bevel);
  ctx.closePath();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
  ctx.fill();

  // Bottom bevel
  ctx.beginPath();
  ctx.moveTo(0, size);
  ctx.lineTo(bevel, size - bevel);
  ctx.lineTo(size - bevel, size - bevel);
  ctx.lineTo(size, size);
  ctx.closePath();
  ctx.fillStyle = style.shade;
  ctx.fill();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
  ctx.fill();

  // Inner raised face gradient (pre-rendered ONCE here, never per frame)
  const faceX = bevel;
  const faceY = bevel;
  const faceSize = Math.max(2, size - bevel * 2);
  const faceRadius = Math.max(1.5, radius * 0.45);
  const faceGrad = ctx.createLinearGradient(0, faceY, 0, faceY + faceSize);
  faceGrad.addColorStop(0, style.highlight);
  faceGrad.addColorStop(0.22, style.base);
  faceGrad.addColorStop(1, style.shade);
  roundRectPath(ctx, faceX, faceY, faceSize, faceSize, faceRadius);
  ctx.fillStyle = faceGrad;
  ctx.fill();

  if (useWoodGrain && size >= 14) {
    ctx.save();
    roundRectPath(ctx, faceX, faceY, faceSize, faceSize, faceRadius);
    ctx.clip();
    ctx.strokeStyle = 'rgba(42, 24, 12, 0.20)';
    ctx.lineWidth = 1;
    for (let frac = 0.25; frac <= 0.78; frac += 0.26) {
      const ly = faceY + faceSize * frac;
      ctx.beginPath();
      ctx.moveTo(faceX, ly);
      ctx.bezierCurveTo(
        faceX + faceSize * 0.35,
        ly - 1.2,
        faceX + faceSize * 0.65,
        ly + 1.2,
        faceX + faceSize,
        ly,
      );
      ctx.stroke();
    }
    ctx.restore();
  }

  // Subtle top specular sheen bar
  const sheenH = Math.max(2, faceSize * 0.16);
  const sheenPad = Math.max(1.5, faceSize * 0.09);
  roundRectPath(
    ctx,
    faceX + sheenPad,
    faceY + sheenPad * 0.7,
    faceSize - sheenPad * 2,
    sheenH,
    sheenH * 0.5,
  );
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.fill();

  roundRectPath(ctx, faceX + 0.5, faceY + 0.5, faceSize - 1, faceSize - 1, faceRadius);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.restore();

  roundRectPath(ctx, 0.5, 0.5, size - 1, size - 1, radius);
  ctx.strokeStyle = theme.isDark ? 'rgba(0, 0, 0, 0.26)' : 'rgba(15, 23, 42, 0.18)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawCrystalStarOverlay(ctx: CanvasRenderingContext2D, size: number): void {
  const cx = size * 0.5;
  const cy = size * 0.52;
  const outer = size * 0.31;
  const inner = size * 0.12;

  const traceStar = (rOut: number, rIn: number) => {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4 - Math.PI / 2;
      const r = i % 2 === 0 ? rOut : rIn;
      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  };

  ctx.save();
  // Dark contrast outer backing for readability on bright and dark tiles alike
  traceStar(outer + 1.4, inner + 1.1);
  ctx.fillStyle = 'rgba(10, 14, 22, 0.45)';
  ctx.fill();

  // Luminous golden-white 4-point star body
  traceStar(outer, inner);
  ctx.fillStyle = '#fff9db';
  ctx.fill();
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = Math.max(0.8, size * 0.032);
  ctx.stroke();

  // Crisp inner crystal diamond facet
  const core = size * 0.11;
  ctx.beginPath();
  ctx.moveTo(cx, cy - core);
  ctx.lineTo(cx + core * 0.85, cy);
  ctx.lineTo(cx, cy + core);
  ctx.lineTo(cx - core * 0.85, cy);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  ctx.restore();
}

function buildBlockSprite(
  size: number,
  style: BlockStyle,
  theme: ThemePalette,
  dpr: number,
  withGem = false,
): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(size, size, dpr);
  drawBeveledBlockToCtx(ctx, size, style, theme);
  if (withGem) {
    drawCrystalStarOverlay(ctx, size);
  }
  return canvas;
}

function buildStoneSprite(size: number, theme: ThemePalette, dpr: number): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(size, size, dpr);
  const stoneStyle: BlockStyle = theme.isDark
    ? { base: '#434b59', highlight: '#5c6678', shade: '#2a303b', glow: 'transparent' }
    : { base: '#94a3b8', highlight: '#b2c0d1', shade: '#64748b', glow: 'transparent' };
  drawBeveledBlockToCtx(ctx, size, stoneStyle, theme, false);
  return canvas;
}

function buildGhostSprite(
  size: number,
  style: BlockStyle,
  dpr: number,
): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(size, size, dpr);
  const radius = Math.max(3, Math.round(size * 0.14));

  roundRectPath(ctx, 0, 0, size, size, radius);
  ctx.fillStyle = style.base;
  ctx.globalAlpha = 0.36;
  ctx.fill();

  roundRectPath(ctx, 2, 2, size - 4, Math.max(3, size * 0.2), Math.max(2, radius * 0.5));
  ctx.fillStyle = style.highlight;
  ctx.globalAlpha = 0.34;
  ctx.fill();

  ctx.globalAlpha = 0.85;
  roundRectPath(ctx, 1, 1, size - 2, size - 2, Math.max(2, radius - 0.5));
  ctx.strokeStyle = style.highlight;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  return canvas;
}

function buildFlashSprite(size: number, dpr: number): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(size, size, dpr);
  const radius = Math.max(3, Math.round(size * 0.14));
  roundRectPath(ctx, 0, 0, size, size, radius);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  return canvas;
}

function buildHighlightSprite(size: number, color: string, dpr: number): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(size, size, dpr);
  const radius = Math.max(3, Math.round(size * 0.14));
  roundRectPath(ctx, 0, 0, size, size, radius);
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.32;
  ctx.fill();

  ctx.globalAlpha = 0.92;
  roundRectPath(ctx, 1, 1, size - 2, size - 2, Math.max(2, radius - 0.5));
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.stroke();

  return canvas;
}

function buildBoardSurface(spec: SpriteLayoutSpec, theme: ThemePalette): HTMLCanvasElement {
  const { boardW, boardH, boardPad, cellSize, cellGap, dpr } = spec;
  const { canvas, ctx } = createCanvas(boardW, boardH, dpr);
  const step = cellSize + cellGap;
  const boardRadius = 12;

  roundRectPath(ctx, 0, 0, boardW, boardH, boardRadius);
  ctx.fillStyle = theme.boardBg;
  ctx.fill();

  roundRectPath(ctx, 0.5, 0.5, boardW - 1, boardH - 1, boardRadius);
  ctx.strokeStyle = theme.boardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const cellRadius = Math.max(3, Math.round(cellSize * 0.13));
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      const x = boardPad + c * step;
      const y = boardPad + r * step;

      roundRectPath(ctx, x, y, cellSize, cellSize, cellRadius);
      ctx.fillStyle = theme.cellEmpty;
      ctx.fill();

      ctx.save();
      roundRectPath(ctx, x, y, cellSize, cellSize, cellRadius);
      ctx.clip();
      ctx.fillStyle = theme.isDark ? 'rgba(0, 0, 0, 0.18)' : 'rgba(15, 23, 42, 0.08)';
      ctx.fillRect(x, y, cellSize, Math.max(2, Math.round(cellSize * 0.07)));
      ctx.restore();

      roundRectPath(ctx, x + 0.5, y + 0.5, cellSize - 1, cellSize - 1, cellRadius);
      ctx.strokeStyle = theme.cellEmptyBorder;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  return canvas;
}

function buildDockSurface(spec: SpriteLayoutSpec, theme: ThemePalette): HTMLCanvasElement {
  const { dockW, dockH, holdX, holdY, holdW, holdH, dividerX, dpr } = spec;
  const { canvas, ctx } = createCanvas(dockW, dockH, dpr);

  roundRectPath(ctx, 0, 0, dockW, dockH, 12);
  ctx.fillStyle = theme.dockBg;
  ctx.fill();
  roundRectPath(ctx, 0.5, 0.5, dockW - 1, dockH - 1, 12);
  ctx.strokeStyle = theme.dockBorder;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.strokeStyle = theme.dockBorder;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(dividerX, 12);
  ctx.lineTo(dividerX, dockH - 12);
  ctx.stroke();

  roundRectPath(ctx, holdX, holdY, holdW, holdH, 10);
  ctx.fillStyle = theme.holdBg;
  ctx.fill();

  return canvas;
}

const COLOR_IDS: readonly ColorId[] = [0, 1, 2, 3, 4, 5];

export function buildSpriteCache(spec: SpriteLayoutSpec, theme: ThemePalette): SpriteCache {
  const gridBlocks = {} as Record<ColorId, HTMLCanvasElement>;
  const trayBlocks = {} as Record<ColorId, HTMLCanvasElement>;
  const gemGridBlocks = {} as Record<ColorId, HTMLCanvasElement>;
  const gemTrayBlocks = {} as Record<ColorId, HTMLCanvasElement>;
  const ghostBlocks = {} as Record<ColorId, HTMLCanvasElement>;

  for (const id of COLOR_IDS) {
    const style = theme.blocks[id];
    gridBlocks[id] = buildBlockSprite(spec.cellSize, style, theme, spec.dpr, false);
    trayBlocks[id] = buildBlockSprite(spec.trayCellSize, style, theme, spec.dpr, false);
    gemGridBlocks[id] = buildBlockSprite(spec.cellSize, style, theme, spec.dpr, true);
    gemTrayBlocks[id] = buildBlockSprite(spec.trayCellSize, style, theme, spec.dpr, true);
    ghostBlocks[id] = buildGhostSprite(spec.cellSize, style, spec.dpr);
  }

  return {
    gridBlocks,
    trayBlocks,
    gemGridBlocks,
    gemTrayBlocks,
    ghostBlocks,
    stoneBlock: buildStoneSprite(spec.cellSize, theme, spec.dpr),
    flashBlock: buildFlashSprite(spec.cellSize, spec.dpr),
    lineHighlightCell: buildHighlightSprite(spec.cellSize, theme.clearHighlight, spec.dpr),
    pulseHighlightCell: buildHighlightSprite(spec.cellSize, theme.pulseHighlight, spec.dpr),
    boardSurface: buildBoardSurface(spec, theme),
    dockSurface: buildDockSurface(spec, theme),
  };
}
