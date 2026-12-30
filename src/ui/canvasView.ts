import { getPulseArea } from '../game/engine';
import { findMagneticPlacement, pieceFitsAnywhere, previewPlacement } from '../game/rng';
import { lerpRgbCss, parseHexRgb, type RgbTuple, type ThemePalette } from '../game/themes';
import {
  GRID_SIZE,
  type ClearedCell,
  type ColorId,
  type GameState,
  type Piece,
  type PieceSource,
  type PowerType,
} from '../game/types';
import { buildSpriteCache, type SpriteCache } from './spriteCache';

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface LayoutMetrics {
  width: number;
  height: number;
  boardRect: Rect;
  boardPad: number;
  cellSize: number;
  cellGap: number;
  step: number;
  dockRect: Rect;
  traySlots: [Rect, Rect, Rect];
  holdRect: Rect;
  holdContentRect: Rect;
  dividerX: number;
  trayCellSize: number;
  trayCellGap: number;
  trayBlockScale: number;
}

interface DragState {
  pointerId: number;
  isTouch: boolean;
  source: PieceSource;
  piece: Piece;
  playable: boolean;
  startX: number;
  startY: number;
  pointerX: number;
  pointerY: number;
  offsetY: number;
  pickupElapsed: number;
  visualScale: number;
  lastMemoKey: string;
  lastPrimaryValid: boolean;
  lastPreviewRow: number;
  lastPreviewCol: number;
  hoverRow: number;
  hoverCol: number;
  hoverValid: boolean;
  wouldClearRows: number[];
  wouldClearCols: number[];
  hoverHold: boolean;
  ghostX: number;
  ghostY: number;
  ghostInitialized: boolean;
}

interface ReturnAnim {
  active: boolean;
  source: PieceSource;
  piece: Piece;
  startX: number;
  startY: number;
  startScale: number;
  endX: number;
  endY: number;
  endScale: number;
  elapsed: number;
  duration: number;
}

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
}

interface ClearAnimCell {
  active: boolean;
  row: number;
  col: number;
  color: ColorId;
  hasGem: boolean;
  colorHex: string;
  delay: number;
  elapsed: number;
  duration: number;
  sparksSpawned: boolean;
  isPulse: boolean;
}

interface FloatingCallout {
  active: boolean;
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  fontSize: number;
  life: number;
  maxLife: number;
}

export interface CanvasCallbacks {
  onPickup: () => void;
  onPlace: (source: PieceSource, row: number, col: number) => void;
  onHold: (trayIndex: number) => void;
  onInvalidDrop: () => void;
  onBlockedPiece: () => void;
  onCleanCancel: () => void;
  onCancelPower: () => void;
  onRotateTarget: (target: PieceSource) => void;
  onPulseTarget: (row: number, col: number) => void;
}

const MAX_PARTICLES = 60;
const MAX_CALLOUTS = 8;
const PICKUP_ANIM_DURATION = 0.07; // 70ms snappy elastic pickup pop
const SETTLE_ANIM_DURATION = 0.05; // 50ms crisp placement settle
const RETURN_ANIM_DURATION = 0.09; // 90ms elastic return to slot
const SLOT_SHAKE_DURATION = 0.12; // 120ms lateral shake on blocked piece
const CLEAR_CELL_DURATION = 0.085; // ~150ms cascading sweep with stagger
const CLEAR_STAGGER_STEP = 0.009;
const CLEAR_FLASH_TIME = 0.028;
const TRAY_REST_SCALE = 0.58;
const MAGNETIC_MARGIN = 0.35;
const GAMEOVER_CASCADE_ROW_STEP = 0.044; // rows 7..0 ~400ms total

function pointInRect(px: number, py: number, rect: Rect): boolean {
  return px >= rect.x && px <= rect.x + rect.w && py >= rect.y && py <= rect.y + rect.h;
}

function strokeRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
  ctx.stroke();
}

function elasticPopScale(progress: number): number {
  if (progress < 0.14) {
    const t = progress / 0.14;
    return 0.45 + (1.24 - 0.45) * (1 - (1 - t) * (1 - t));
  }
  if (progress < 0.24) {
    const t = (progress - 0.14) / 0.1;
    return 1.24 + (0.96 - 1.24) * t;
  }
  if (progress < 0.32) {
    const t = (progress - 0.24) / 0.08;
    return 0.96 + (1.0 - 0.96) * t;
  }
  return 1.0;
}

function slotIndexOf(source: PieceSource): number {
  return source.kind === 'tray' ? source.index : 3;
}

export class PrismaCanvasView {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private callbacks: CanvasCallbacks;
  private state: GameState;
  private theme: ThemePalette;
  private activePower: PowerType | null = null;
  private layout: LayoutMetrics;
  private sprites: SpriteCache;
  private dpr = 1;
  private canvasLeft = 0;
  private canvasTop = 0;
  private rafId: number | null = null;
  private lastTime = 0;
  private elapsed = 0;
  private boardVersion = 0;

  // Instant playability flags per slot (updated strictly when state changes)
  private trayPlayable: [boolean, boolean, boolean] = [true, true, true];
  private holdPlayable = true;
  private readonly slotShakeTimers = new Float32Array(4); // 0..2 tray, 3 hold

  // Cached combo background color interpolation
  private bgRgb: RgbTuple;
  private comboRgb: RgbTuple;
  private comboBgMix = 0;
  private lastBgMix = -1;
  private currentBgFill: string;

  // Stable slot weights per 3-piece round
  private lastTrayIds: [string, string, string] = ['', '', ''];
  private roundSlotWeights: [number, number, number] = [3, 3, 3];

  private drag: DragState | null = null;
  private readonly returnAnim: ReturnAnim;
  private pulseHoverCell: { row: number; col: number } | null = null;

  // Pre-allocated zero-GC object pools
  private readonly particlePool: Particle[];
  private particleCursor = 0;
  private readonly clearPool: ClearAnimCell[];
  private readonly settleTimers = new Float32Array(GRID_SIZE * GRID_SIZE);
  private readonly calloutPool: FloatingCallout[];
  private calloutCursor = 0;

  // Reusable lookup bitmasks for color-match preview
  private readonly clearRowMask = new Uint8Array(GRID_SIZE);
  private readonly clearColMask = new Uint8Array(GRID_SIZE);

  private hitStopTimer = 0;
  private shakeTimer = 0;
  private shakeDuration = 0;
  private shakeMagnitude = 0;
  private holdPulseTimer = 0;
  private rotateSpinSlot: { source: PieceSource; progress: number } | null = null;

  private gameOverCascadeActive = false;
  private gameOverCascadeElapsed = 0;

  private resizeObserver: ResizeObserver | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    initialState: GameState,
    initialTheme: ThemePalette,
    callbacks: CanvasCallbacks,
  ) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;
    this.state = initialState;
    this.theme = initialTheme;
    this.callbacks = callbacks;

    this.bgRgb = parseHexRgb(initialTheme.bg);
    this.comboRgb = parseHexRgb(initialTheme.comboTint);
    this.currentBgFill = initialTheme.bg;

    this.returnAnim = {
      active: false,
      source: { kind: 'tray', index: 0 },
      piece: {
        id: '',
        shapeId: '',
        cells: [],
        rows: 1,
        cols: 1,
        color: 0,
      },
      startX: 0,
      startY: 0,
      startScale: 1,
      endX: 0,
      endY: 0,
      endScale: 0.58,
      elapsed: 0,
      duration: RETURN_ANIM_DURATION,
    };

    this.particlePool = Array.from({ length: MAX_PARTICLES }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      size: 4,
      color: '#ffffff',
      life: 0,
      maxLife: 0.3,
    }));

    this.clearPool = Array.from({ length: GRID_SIZE * GRID_SIZE }, (_, idx) => ({
      active: false,
      row: Math.floor(idx / GRID_SIZE),
      col: idx % GRID_SIZE,
      color: 0,
      hasGem: false,
      colorHex: '#ffffff',
      delay: 0,
      elapsed: 0,
      duration: CLEAR_CELL_DURATION,
      sparksSpawned: false,
      isPulse: false,
    }));

    this.calloutPool = Array.from({ length: MAX_CALLOUTS }, () => ({
      active: false,
      x: 0,
      y: 0,
      vy: -54,
      text: '',
      color: '#ffffff',
      fontSize: 19,
      life: 0,
      maxLife: 0.9,
    }));

    this.syncPlayabilityFlags(initialState);
    this.syncRoundSlotWeights(initialState.tray);
    this.layout = this.computeLayout(360, 560);
    this.sprites = this.rebuildSprites();
    this.setupListeners();
    this.handleResize();
    this.startLoop();
  }

  private syncPlayabilityFlags(state: GameState): void {
    for (let i = 0; i < 3; i++) {
      const p = state.tray[i];
      this.trayPlayable[i] = p ? pieceFitsAnywhere(state.board, p.cells) : false;
    }
    this.holdPlayable = state.hold
      ? pieceFitsAnywhere(state.board, state.hold.cells)
      : false;
  }

  setState(state: GameState): void {
    this.state = state;
    this.boardVersion++;
    this.syncPlayabilityFlags(state);
    const weightsChanged = this.syncRoundSlotWeights(state.tray);
    if (weightsChanged) {
      this.layout = this.computeLayout(this.layout.width, this.layout.height);
    }
    if (state.status === 'playing' && this.gameOverCascadeActive) {
      this.gameOverCascadeActive = false;
      this.gameOverCascadeElapsed = 0;
    }
    if (this.drag) {
      if (state.status !== 'playing') {
        this.drag = null;
      } else {
        this.drag.lastMemoKey = '';
      }
    }
    if (this.returnAnim.active && state.status !== 'playing') {
      this.returnAnim.active = false;
    }
  }

  setTheme(theme: ThemePalette): void {
    this.theme = theme;
    this.bgRgb = parseHexRgb(theme.bg);
    this.comboRgb = parseHexRgb(theme.comboTint);
    this.lastBgMix = -1;
    this.currentBgFill = lerpRgbCss(this.bgRgb, this.comboRgb, this.comboBgMix);
    this.sprites = this.rebuildSprites();
  }

  setActivePower(power: PowerType | null): void {
    this.activePower = power;
    if (power !== null) {
      this.drag = null;
      this.returnAnim.active = false;
    }
    this.pulseHoverCell = null;
    this.canvas.style.cursor =
      power === 'pulse' ? 'crosshair' : power === 'rotate' ? 'pointer' : 'default';
  }

  triggerGameOverCascade(): void {
    this.gameOverCascadeActive = true;
    this.gameOverCascadeElapsed = 0;
    this.drag = null;
    this.returnAnim.active = false;
  }

  clearGameOverCascade(): void {
    this.gameOverCascadeActive = false;
    this.gameOverCascadeElapsed = 0;
  }

  triggerPlacementPop(cells: ClearedCell[]): void {
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      const idx = c.row * GRID_SIZE + c.col;
      this.settleTimers[idx] = SETTLE_ANIM_DURATION;
      this.clearPool[idx].active = false;
    }
  }

  triggerClearFX(
    clearedCells: ClearedCell[],
    linesCleared: number,
    combo: number,
    callouts: string[],
    pointsEarned: number,
    kind: 'clear' | 'zen' | 'pulse' | 'revive' = 'clear',
    clearedRows: number[] = [],
    clearedCols: number[] = [],
  ): void {
    const { boardRect, boardPad, cellSize, step } = this.layout;
    const isPulse = kind === 'pulse';
    const isZen = kind === 'zen';
    const isRevive = kind === 'revive';

    const rowSet = new Set(clearedRows);
    const colSet = new Set(clearedCols);

    let sumX = 0;
    let sumY = 0;

    for (let i = 0; i < clearedCells.length; i++) {
      const cell = clearedCells[i];
      const idx = cell.row * GRID_SIZE + cell.col;
      const anim = this.clearPool[idx];

      let staggerIndex = i % 8;
      if (rowSet.has(cell.row)) {
        staggerIndex = cell.col;
      } else if (colSet.has(cell.col)) {
        staggerIndex = cell.row;
      } else if (isRevive) {
        staggerIndex = Math.abs(cell.row - 3.5) + Math.abs(cell.col - 3.5);
      }

      anim.active = true;
      anim.row = cell.row;
      anim.col = cell.col;
      anim.color = cell.color;
      anim.hasGem = Boolean(cell.hasGem);
      anim.colorHex = cell.hasGem
        ? '#fde047'
        : isPulse || isRevive
          ? this.theme.pulseHighlight
          : this.theme.blocks[cell.color].base;
      anim.delay = isZen ? Math.min(0.08, staggerIndex * 0.01) : staggerIndex * CLEAR_STAGGER_STEP;
      anim.elapsed = 0;
      anim.duration = isZen ? 0.14 : isRevive ? 0.12 : CLEAR_CELL_DURATION;
      anim.sparksSpawned = false;
      anim.isPulse = isPulse || isRevive;

      sumX += boardRect.x + boardPad + cell.col * step + cellSize * 0.5;
      sumY += boardRect.y + boardPad + cell.row * step + cellSize * 0.5;
    }

    const centerX =
      clearedCells.length > 0 ? sumX / clearedCells.length : boardRect.x + boardRect.w * 0.5;
    const centerY =
      clearedCells.length > 0 ? sumY / clearedCells.length : boardRect.y + boardRect.h * 0.5;

    if (pointsEarned > 0 && clearedCells.length > 0) {
      this.spawnCallout(`+${pointsEarned}`, centerX, centerY - 6, this.theme.text, 19);
    }

    for (let i = 0; i < callouts.length; i++) {
      const label = callouts[i];
      const color = label.includes('CRISTA')
        ? '#fde047'
        : label.includes('LIMPO') || label.includes('ZEN') || label.includes('CHANCE')
          ? this.theme.accent
          : label.includes('PULSO')
            ? this.theme.pulseHighlight
            : this.theme.text;
      const fontSize =
        label.includes('INSANO') || label.includes('LIMPO') || label.includes('COMBO') ? 24 : 21;
      const y = Math.max(boardRect.y + 42, centerY - 30 - i * 27);
      this.spawnCallout(label, boardRect.x + boardRect.w * 0.5, y, color, fontSize);
    }

    if ((kind === 'clear' && (linesCleared >= 2 || combo >= 3)) || isRevive) {
      this.hitStopTimer = 0.025;
      this.shakeMagnitude =
        linesCleared >= 3 || combo >= 5 || isRevive ? 5 : linesCleared >= 2 ? 4 : 3;
      this.shakeDuration = 0.13;
      this.shakeTimer = 0.13;
    }
  }

  triggerCenterCallout(text: string, color?: string): void {
    const cx = this.layout.boardRect.x + this.layout.boardRect.w * 0.5;
    const cy = this.layout.boardRect.y + this.layout.boardRect.h * 0.5;
    this.spawnCallout(text, cx, cy, color ?? this.theme.accent, 22);
  }

  triggerRotateSpin(source: PieceSource): void {
    this.rotateSpinSlot = { source, progress: 0 };
  }

  triggerHoldPulse(): void {
    this.holdPulseTimer = 0.18;
  }

  destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver?.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('touchstart', this.onTouchPrevent);
    this.canvas.removeEventListener('touchmove', this.onTouchPrevent);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerCancel);
    window.removeEventListener('resize', this.onWindowResize);
  }

  private getSlotCenter(source: PieceSource): { x: number; y: number; scale: number } {
    const rect =
      source.kind === 'tray' ? this.layout.traySlots[source.index] : this.layout.holdContentRect;
    return {
      x: rect.x + rect.w * 0.5,
      y: rect.y + rect.h * 0.5,
      scale: source.kind === 'hold' ? this.layout.trayBlockScale * 0.9 : this.layout.trayBlockScale,
    };
  }

  private triggerSlotShake(source: PieceSource): void {
    this.slotShakeTimers[slotIndexOf(source)] = SLOT_SHAKE_DURATION;
  }

  private startReturnAnimation(drag: DragState): void {
    const target = this.getSlotCenter(drag.source);
    const anim = this.returnAnim;
    anim.active = true;
    anim.source = drag.source;
    anim.piece = drag.piece;
    anim.startX = drag.pointerX;
    anim.startY = drag.pointerY + drag.offsetY;
    anim.startScale = drag.visualScale;
    anim.endX = target.x;
    anim.endY = target.y;
    anim.endScale = target.scale;
    anim.elapsed = 0;
    anim.duration = RETURN_ANIM_DURATION;
  }

  // Adaptive Touch Offset: ~76px at top/center, smoothly reducing to ~35px near bottom rows 6–7
  private computeDynamicTouchOffset(pointerY: number, pieceRows: number): number {
    const { boardRect, cellSize } = this.layout;
    const highOffset = 76 + (pieceRows >= 4 ? 8 : 0);
    const lowOffset = 35;
    const yStart = boardRect.y + boardRect.h * 0.6;
    const yEnd = boardRect.y + boardRect.h + cellSize * 0.85;
    if (pointerY <= yStart) return -highOffset;
    if (pointerY >= yEnd) return -lowOffset;
    const t = (pointerY - yStart) / Math.max(1, yEnd - yStart);
    const smooth = t * t * (3 - 2 * t);
    return -Math.round(highOffset + (lowOffset - highOffset) * smooth);
  }

  private syncRoundSlotWeights(tray: (Piece | null)[]): boolean {
    const ids: [string, string, string] = [
      tray[0]?.id ?? '',
      tray[1]?.id ?? '',
      tray[2]?.id ?? '',
    ];
    let isFreshRound = true;
    for (let i = 0; i < 3; i++) {
      if (ids[i] === '' || ids[i] === this.lastTrayIds[i]) {
        isFreshRound = false;
      }
    }

    let changed = false;
    if (
      isFreshRound ||
      (this.lastTrayIds[0] === '' && this.lastTrayIds[1] === '' && this.lastTrayIds[2] === '')
    ) {
      for (let i = 0; i < 3; i++) {
        const piece = tray[i];
        if (piece) {
          const w = Math.max(2.2, piece.cols + 0.3);
          if (Math.abs(this.roundSlotWeights[i] - w) > 0.01) {
            this.roundSlotWeights[i] = w;
            changed = true;
          }
        }
      }
    } else {
      for (let i = 0; i < 3; i++) {
        const piece = tray[i];
        if (piece && ids[i] !== this.lastTrayIds[i]) {
          const needed = Math.max(2.2, piece.cols + 0.3);
          if (needed > this.roundSlotWeights[i]) {
            this.roundSlotWeights[i] = needed;
            changed = true;
          }
        }
      }
    }

    this.lastTrayIds = ids;
    return changed;
  }

  private spawnParticle(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const p = this.particlePool[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;

      const angle = Math.random() * Math.PI * 2;
      const speed = 90 + Math.random() * 175;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 12;
      p.y = y + (Math.random() - 0.5) * 12;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed - 65;
      p.size = 4 + Math.random() * 4.5;
      p.color = color;
      p.maxLife = 0.24 + Math.random() * 0.18;
      p.life = p.maxLife;
    }
  }

  private spawnCallout(text: string, x: number, y: number, color: string, fontSize: number): void {
    const ft = this.calloutPool[this.calloutCursor];
    this.calloutCursor = (this.calloutCursor + 1) % MAX_CALLOUTS;

    ft.active = true;
    ft.x = Math.max(96, Math.min(this.layout.width - 96, x));
    ft.y = y;
    ft.vy = -58;
    ft.text = text;
    ft.color = color;
    ft.fontSize = fontSize;
    ft.maxLife = 0.86;
    ft.life = 0.86;
  }

  private rebuildSprites(): SpriteCache {
    return buildSpriteCache(
      {
        boardW: this.layout.boardRect.w,
        boardH: this.layout.boardRect.h,
        boardPad: this.layout.boardPad,
        cellSize: this.layout.cellSize,
        cellGap: this.layout.cellGap,
        trayCellSize: this.layout.trayCellSize,
        dockW: this.layout.dockRect.w,
        dockH: this.layout.dockRect.h,
        holdX: this.layout.holdRect.x - this.layout.dockRect.x,
        holdY: this.layout.holdRect.y - this.layout.dockRect.y,
        holdW: this.layout.holdRect.w,
        holdH: this.layout.holdRect.h,
        dividerX: this.layout.dividerX - this.layout.dockRect.x,
        dpr: this.dpr,
      },
      this.theme,
    );
  }

  private onTouchPrevent = (e: TouchEvent): void => {
    e.preventDefault();
  };

  private onWindowResize = (): void => {
    this.handleResize();
  };

  private setupListeners(): void {
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('touchstart', this.onTouchPrevent, { passive: false });
    this.canvas.addEventListener('touchmove', this.onTouchPrevent, { passive: false });
    window.addEventListener('pointermove', this.onPointerMove, { passive: false });
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerCancel);

    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.canvas.parentElement);
    } else {
      window.addEventListener('resize', this.onWindowResize);
    }
  }

  private refreshCanvasOrigin(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.canvasLeft = rect.left;
    this.canvasTop = rect.top;
  }

  private handleResize(): void {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const w = Math.max(260, Math.floor(rect.width));
    const h = Math.max(360, Math.floor(rect.height));

    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;

    this.layout = this.computeLayout(w, h);
    this.sprites = this.rebuildSprites();
    this.refreshCanvasOrigin();
  }

  private computeLayout(width: number, height: number): LayoutMetrics {
    // Tighter dock & padding let the 8x8 grid grow even larger & more imposing
    const dockH = Math.round(Math.max(104, Math.min(162, height * 0.215)));
    const gapBetween = Math.max(6, Math.min(12, Math.round(height * 0.014)));

    const availW = width;
    const availBoardH = height - dockH - gapBetween - 2;
    const rawBoardSide = Math.max(220, Math.min(availW, availBoardH));

    const cellGap = rawBoardSide >= 440 ? 3 : 2;
    const boardPad = 3;
    const cellSize = Math.floor(
      (rawBoardSide - boardPad * 2 - cellGap * (GRID_SIZE - 1)) / GRID_SIZE,
    );
    const step = cellSize + cellGap;
    const boardSide = cellSize * GRID_SIZE + cellGap * (GRID_SIZE - 1) + boardPad * 2;

    const totalStackH = boardSide + gapBetween + dockH;
    const startY = Math.max(0, Math.floor((height - totalStackH) / 2));

    const boardRect: Rect = {
      x: Math.floor((width - boardSide) / 2),
      y: startY,
      w: boardSide,
      h: boardSide,
    };

    const dockRect: Rect = {
      x: boardRect.x,
      y: boardRect.y + boardRect.h + gapBetween,
      w: boardRect.w,
      h: dockH,
    };

    const dockPad = 6;
    const dividerGap = 8;
    const innerDockW = dockRect.w - dockPad * 2;
    const holdW = Math.floor(innerDockW * 0.22);
    const trayTotalW = innerDockW - holdW - dividerGap;
    const slotGap = 4;
    const availableSlotW = trayTotalW - slotGap * 2;

    const [w0, w1, w2] = this.roundSlotWeights;
    const weightSum = w0 + w1 + w2;
    const sw0 = Math.floor((availableSlotW * w0) / weightSum);
    const sw1 = Math.floor((availableSlotW * w1) / weightSum);
    const sw2 = availableSlotW - sw0 - sw1;
    const slotH = dockRect.h - dockPad * 2;

    const traySlots: [Rect, Rect, Rect] = [
      { x: dockRect.x + dockPad, y: dockRect.y + dockPad, w: sw0, h: slotH },
      { x: dockRect.x + dockPad + sw0 + slotGap, y: dockRect.y + dockPad, w: sw1, h: slotH },
      {
        x: dockRect.x + dockPad + sw0 + slotGap + sw1 + slotGap,
        y: dockRect.y + dockPad,
        w: sw2,
        h: slotH,
      },
    ];

    const dividerX = dockRect.x + dockPad + trayTotalW + Math.floor(dividerGap / 2);
    const holdRect: Rect = {
      x: dockRect.x + dockPad + trayTotalW + dividerGap,
      y: dockRect.y + dockPad,
      w: holdW,
      h: slotH,
    };
    const holdContentRect: Rect = {
      x: holdRect.x + 4,
      y: holdRect.y + 14,
      w: holdRect.w - 8,
      h: holdRect.h - 27,
    };

    const trayCellSize = Math.max(12, Math.round(cellSize * TRAY_REST_SCALE));
    const trayCellGap = Math.max(1, Math.round(cellGap * TRAY_REST_SCALE));

    return {
      width,
      height,
      boardRect,
      boardPad,
      cellSize,
      cellGap,
      step,
      dockRect,
      traySlots,
      holdRect,
      holdContentRect,
      dividerX,
      trayCellSize,
      trayCellGap,
      trayBlockScale: trayCellSize / cellSize,
    };
  }

  private hitTestBoardCell(px: number, py: number): { row: number; col: number } | null {
    const { boardRect, boardPad, cellGap, step } = this.layout;
    const lx = px - (boardRect.x + boardPad);
    const ly = py - (boardRect.y + boardPad);
    if (lx < -cellGap || ly < -cellGap || lx > GRID_SIZE * step || ly > GRID_SIZE * step) {
      return null;
    }
    return {
      row: Math.max(0, Math.min(GRID_SIZE - 1, Math.floor(ly / step))),
      col: Math.max(0, Math.min(GRID_SIZE - 1, Math.floor(lx / step))),
    };
  }

  private hitTestSlot(px: number, py: number): PieceSource | null {
    for (let i = 0; i < 3; i++) {
      if (pointInRect(px, py, this.layout.traySlots[i])) {
        return { kind: 'tray', index: i };
      }
    }
    if (pointInRect(px, py, this.layout.holdRect)) {
      return { kind: 'hold' };
    }
    return null;
  }

  private updateDragProjection(drag: DragState): void {
    const { boardRect, boardPad, cellGap, step, holdRect } = this.layout;

    if (drag.source.kind === 'tray' && pointInRect(drag.pointerX, drag.pointerY, holdRect)) {
      drag.hoverHold = true;
      drag.hoverValid = false;
      drag.wouldClearRows = [];
      drag.wouldClearCols = [];
      drag.lastMemoKey = 'hold';
      drag.lastPrimaryValid = false;
      drag.ghostInitialized = false;
      return;
    }
    drag.hoverHold = false;

    const visualCenterX = drag.pointerX;
    const visualCenterY = drag.pointerY + drag.offsetY;
    const pieceW = drag.piece.cols * step - cellGap;
    const pieceH = drag.piece.rows * step - cellGap;
    const topLeftX = visualCenterX - pieceW * 0.5;
    const topLeftY = visualCenterY - pieceH * 0.5;

    const originX = boardRect.x + boardPad;
    const originY = boardRect.y + boardPad;
    const floatRow = (topLeftY - originY) / step;
    const floatCol = (topLeftX - originX) / step;

    const gridRow = Math.round(floatRow);
    const gridCol = Math.round(floatCol);

    if (
      drag.lastPrimaryValid &&
      drag.hoverRow === gridRow &&
      drag.hoverCol === gridCol &&
      drag.lastMemoKey !== ''
    ) {
      return;
    }

    const dRow = floatRow - gridRow;
    const dCol = floatCol - gridCol;
    const qRow = dRow < -0.15 ? -1 : dRow > 0.15 ? 1 : 0;
    const qCol = dCol < -0.15 ? -1 : dCol > 0.15 ? 1 : 0;
    const memoKey = `${this.boardVersion}|${gridRow}|${gridCol}|${qRow}|${qCol}`;

    if (memoKey === drag.lastMemoKey) {
      return;
    }
    drag.lastMemoKey = memoKey;

    const snap = findMagneticPlacement(
      this.state.board,
      drag.piece.cells,
      drag.piece.rows,
      drag.piece.cols,
      floatRow,
      floatCol,
      MAGNETIC_MARGIN,
    );

    if (!snap) {
      drag.hoverValid = false;
      drag.lastPrimaryValid = false;
      drag.lastPreviewRow = -1;
      drag.lastPreviewCol = -1;
      drag.wouldClearRows = [];
      drag.wouldClearCols = [];
      drag.ghostInitialized = false;
      return;
    }

    drag.hoverValid = true;
    drag.hoverRow = snap.row;
    drag.hoverCol = snap.col;
    drag.lastPrimaryValid = !snap.magnetized;

    const targetX = originX + snap.col * step;
    const targetY = originY + snap.row * step;
    if (!drag.ghostInitialized) {
      drag.ghostX = targetX;
      drag.ghostY = targetY;
      drag.ghostInitialized = true;
    }

    if (snap.row !== drag.lastPreviewRow || snap.col !== drag.lastPreviewCol) {
      drag.lastPreviewRow = snap.row;
      drag.lastPreviewCol = snap.col;
      const preview = previewPlacement(this.state.board, drag.piece, snap.row, snap.col);
      drag.wouldClearRows = preview.wouldClearRows;
      drag.wouldClearCols = preview.wouldClearCols;
    }
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (this.state.status !== 'playing') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    this.refreshCanvasOrigin();
    const px = e.clientX - this.canvasLeft;
    const py = e.clientY - this.canvasTop;

    // Power modes: tapping outside valid target cancels cleanly without spending energy
    if (this.activePower === 'rotate') {
      const slot = this.hitTestSlot(px, py);
      if (slot) {
        const piece = slot.kind === 'tray' ? this.state.tray[slot.index] : this.state.hold;
        if (piece) {
          this.callbacks.onRotateTarget(slot);
          return;
        }
      }
      this.callbacks.onCancelPower();
      return;
    }

    if (this.activePower === 'pulse') {
      const cell = this.hitTestBoardCell(px, py);
      if (cell) {
        this.pulseHoverCell = cell;
        if (e.pointerType === 'mouse') {
          this.callbacks.onPulseTarget(cell.row, cell.col);
        }
      } else {
        this.callbacks.onCancelPower();
      }
      return;
    }

    const slot = this.hitTestSlot(px, py);
    if (!slot) return;
    const piece = slot.kind === 'tray' ? this.state.tray[slot.index] : this.state.hold;
    if (!piece) return;

    const playable = slot.kind === 'tray' ? this.trayPlayable[slot.index] : this.holdPlayable;

    // Blocked piece feedback: 120ms lateral shake (unless tray piece can still go into open RESERVA)
    if (!playable) {
      const canStoreInHold = slot.kind === 'tray' && !this.state.holdUsedThisRound;
      if (!canStoreInHold) {
        this.triggerSlotShake(slot);
        this.callbacks.onBlockedPiece();
        return;
      }
    }

    // Cancel any ongoing elastic return on the same piece
    if (this.returnAnim.active && this.returnAnim.piece.id === piece.id) {
      this.returnAnim.active = false;
    }

    const isTouch = e.pointerType === 'touch' || e.pointerType === 'pen';
    const offsetY = isTouch ? this.computeDynamicTouchOffset(py, piece.rows) : 0;

    const drag: DragState = {
      pointerId: e.pointerId,
      isTouch,
      source: slot,
      piece,
      playable,
      startX: px,
      startY: py,
      pointerX: px,
      pointerY: py,
      offsetY,
      pickupElapsed: 0,
      visualScale: this.layout.trayBlockScale,
      lastMemoKey: '',
      lastPrimaryValid: false,
      lastPreviewRow: -1,
      lastPreviewCol: -1,
      hoverRow: -1,
      hoverCol: -1,
      hoverValid: false,
      wouldClearRows: [],
      wouldClearCols: [],
      hoverHold: false,
      ghostX: 0,
      ghostY: 0,
      ghostInitialized: false,
    };

    this.drag = drag;
    this.updateDragProjection(drag);
    this.callbacks.onPickup();
    e.preventDefault();
  };

  private onPointerMove = (e: PointerEvent): void => {
    const px = e.clientX - this.canvasLeft;
    const py = e.clientY - this.canvasTop;

    if (this.activePower === 'pulse') {
      this.pulseHoverCell = this.hitTestBoardCell(px, py);
      return;
    }

    const drag = this.drag;
    if (!drag || e.pointerId !== drag.pointerId) return;

    // Unplayable tray piece pulled upward toward board instead of sideways to Hold -> block + shake
    if (!drag.playable && drag.source.kind === 'tray') {
      const dy = py - drag.startY;
      const dx = Math.abs(px - drag.startX);
      if (dy < -24 && dx < this.layout.cellSize * 0.75) {
        this.drag = null;
        this.triggerSlotShake(drag.source);
        this.callbacks.onBlockedPiece();
        return;
      }
    }

    drag.pointerX = px;
    drag.pointerY = py;
    if (drag.isTouch) {
      drag.offsetY = this.computeDynamicTouchOffset(py, drag.piece.rows);
    }
    this.updateDragProjection(drag);
    e.preventDefault();
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (this.activePower === 'pulse' && e.pointerType !== 'mouse') {
      const px = e.clientX - this.canvasLeft;
      const py = e.clientY - this.canvasTop;
      const cell = this.hitTestBoardCell(px, py) ?? this.pulseHoverCell;
      this.pulseHoverCell = null;
      if (cell) {
        this.callbacks.onPulseTarget(cell.row, cell.col);
      } else {
        this.callbacks.onCancelPower();
      }
      return;
    }

    const drag = this.drag;
    if (!drag || e.pointerId !== drag.pointerId) return;

    drag.pointerX = e.clientX - this.canvasLeft;
    drag.pointerY = e.clientY - this.canvasTop;
    if (drag.isTouch) {
      drag.offsetY = this.computeDynamicTouchOffset(drag.pointerY, drag.piece.rows);
    }
    this.updateDragProjection(drag);
    this.drag = null;

    if (drag.hoverHold && drag.source.kind === 'tray') {
      this.callbacks.onHold(drag.source.index);
      return;
    }

    if (drag.hoverValid) {
      this.callbacks.onPlace(drag.source, drag.hoverRow, drag.hoverCol);
      return;
    }

    // Clean elastic return to slot (~90ms)
    this.startReturnAnimation(drag);

    // Dragged back down into dock area = silent cancel; dropped on invalid board spot = knock feedback
    if (drag.pointerY >= this.layout.dockRect.y - 12) {
      this.callbacks.onCleanCancel();
      return;
    }

    const visualY = drag.pointerY + drag.offsetY;
    if (pointInRect(drag.pointerX, visualY, this.layout.boardRect)) {
      this.callbacks.onInvalidDrop();
    } else {
      this.callbacks.onCleanCancel();
    }
  };

  private onPointerCancel = (e: PointerEvent): void => {
    if (this.drag && e.pointerId === this.drag.pointerId) {
      const drag = this.drag;
      this.drag = null;
      this.startReturnAnimation(drag);
    }
  };

  private startLoop(): void {
    this.lastTime = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;
      this.elapsed += dt;
      this.update(dt);
      this.render();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private update(dt: number): void {
    const drag = this.drag;
    if (drag) {
      if (drag.pickupElapsed < PICKUP_ANIM_DURATION) {
        drag.pickupElapsed += dt;
        const t = Math.min(1, drag.pickupElapsed / PICKUP_ANIM_DURATION);
        if (t < 0.72) {
          const p = t / 0.72;
          const ease = 1 - (1 - p) * (1 - p);
          drag.visualScale =
            this.layout.trayBlockScale + (1.05 - this.layout.trayBlockScale) * ease;
        } else {
          const p = (t - 0.72) / 0.28;
          drag.visualScale = 1.05 - 0.05 * p;
        }
      } else {
        drag.visualScale = 1;
      }

      if (drag.hoverValid && drag.ghostInitialized) {
        const originX = this.layout.boardRect.x + this.layout.boardPad;
        const originY = this.layout.boardRect.y + this.layout.boardPad;
        const targetX = originX + drag.hoverCol * this.layout.step;
        const targetY = originY + drag.hoverRow * this.layout.step;
        const k = 1 - Math.exp(-48 * dt);
        drag.ghostX += (targetX - drag.ghostX) * k;
        drag.ghostY += (targetY - drag.ghostY) * k;
      }
    }

    if (this.returnAnim.active) {
      this.returnAnim.elapsed += dt;
      if (this.returnAnim.elapsed >= this.returnAnim.duration) {
        this.returnAnim.active = false;
      }
    }

    for (let i = 0; i < 4; i++) {
      if (this.slotShakeTimers[i] > 0) {
        this.slotShakeTimers[i] = Math.max(0, this.slotShakeTimers[i] - dt);
      }
    }

    const targetMix =
      this.state.combo <= 1 ? 0 : Math.min(1, (this.state.combo - 1) * 0.18);
    this.comboBgMix += (targetMix - this.comboBgMix) * (1 - Math.exp(-6 * dt));
    if (Math.abs(this.comboBgMix - this.lastBgMix) > 0.004) {
      this.lastBgMix = this.comboBgMix;
      this.currentBgFill = lerpRgbCss(this.bgRgb, this.comboRgb, this.comboBgMix);
    }

    if (this.gameOverCascadeActive) {
      this.gameOverCascadeElapsed += dt;
    }

    if (this.holdPulseTimer > 0) {
      this.holdPulseTimer = Math.max(0, this.holdPulseTimer - dt);
    }

    if (this.rotateSpinSlot) {
      this.rotateSpinSlot.progress += dt / 0.16;
      if (this.rotateSpinSlot.progress >= 1) this.rotateSpinSlot = null;
    }

    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - dt);
      return;
    }

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    }

    for (let i = 0; i < 64; i++) {
      if (this.settleTimers[i] > 0) {
        this.settleTimers[i] = Math.max(0, this.settleTimers[i] - dt);
      }
    }

    const { boardRect, boardPad, cellSize, step } = this.layout;
    for (let i = 0; i < 64; i++) {
      const c = this.clearPool[i];
      if (!c.active) continue;
      if (c.delay > 0) {
        c.delay -= dt;
        continue;
      }
      if (!c.sparksSpawned) {
        c.sparksSpawned = true;
        const cx = boardRect.x + boardPad + c.col * step + cellSize * 0.5;
        const cy = boardRect.y + boardPad + c.row * step + cellSize * 0.5;
        this.spawnParticle(cx, cy, c.colorHex, c.hasGem ? 4 : 2);
      }
      c.elapsed += dt;
      if (c.elapsed >= c.duration) {
        c.active = false;
      }
    }

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particlePool[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.vy += 420 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    for (let i = 0; i < MAX_CALLOUTS; i++) {
      const ft = this.calloutPool[i];
      if (!ft.active) continue;
      ft.life -= dt;
      if (ft.life <= 0) {
        ft.active = false;
        continue;
      }
      ft.y += ft.vy * dt;
      ft.vy *= Math.pow(0.2, dt);
    }
  }

  private render(): void {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    ctx.fillStyle = this.currentBgFill;
    ctx.fillRect(0, 0, this.layout.width, this.layout.height);

    if (this.shakeTimer > 0 && this.shakeDuration > 0) {
      const amp = this.shakeMagnitude * (this.shakeTimer / this.shakeDuration);
      ctx.translate((Math.random() - 0.5) * 2 * amp, (Math.random() - 0.5) * 2 * amp);
    }

    this.drawBoard(ctx);
    this.drawDock(ctx);
    this.drawParticlesAndCallouts(ctx);
    this.drawReturningPiece(ctx);
    this.drawDraggedPiece(ctx);
  }

  private drawBoard(ctx: CanvasRenderingContext2D): void {
    const { boardRect, boardPad, cellSize, step } = this.layout;
    const originX = boardRect.x + boardPad;
    const originY = boardRect.y + boardPad;

    ctx.drawImage(this.sprites.boardSurface, boardRect.x, boardRect.y, boardRect.w, boardRect.h);

    this.clearRowMask.fill(0);
    this.clearColMask.fill(0);
    const drag = this.drag;
    let hasLineHighlight = false;
    if (drag && drag.hoverValid) {
      const rows = drag.wouldClearRows;
      const cols = drag.wouldClearCols;
      for (let i = 0; i < rows.length; i++) {
        this.clearRowMask[rows[i]] = 1;
        hasLineHighlight = true;
      }
      for (let i = 0; i < cols.length; i++) {
        this.clearColMask[cols[i]] = 1;
        hasLineHighlight = true;
      }
    }

    const gridSprites = this.sprites.gridBlocks;
    const gemSprites = this.sprites.gemGridBlocks;
    const flashSprite = this.sprites.flashBlock;
    const stoneSprite = this.sprites.stoneBlock;
    const board = this.state.board;
    const gems = this.state.gems;
    const previewColor = drag && drag.hoverValid ? drag.piece.color : null;
    const pulseWave = hasLineHighlight ? 0.5 + 0.5 * Math.sin(this.elapsed * 14) : 0;

    for (let r = 0; r < GRID_SIZE; r++) {
      const row = board[r];
      const gemRow = gems[r];
      const y = originY + r * step;
      const rowWillClear = hasLineHighlight && this.clearRowMask[r] === 1;

      const rowCascadeThreshold = (GRID_SIZE - 1 - r) * GAMEOVER_CASCADE_ROW_STEP;
      const rowPetrified =
        this.gameOverCascadeActive && this.gameOverCascadeElapsed >= rowCascadeThreshold;
      const rowPopAge = rowPetrified
        ? this.gameOverCascadeElapsed - rowCascadeThreshold
        : 1;

      for (let c = 0; c < GRID_SIZE; c++) {
        const colorId = row[c];
        if (colorId === null) continue;
        const x = originX + c * step;
        const hasGem = Boolean(gemRow?.[c]);

        if (rowPetrified) {
          if (rowPopAge < 0.04) {
            const s = 1 + (1 - rowPopAge / 0.04) * 0.06;
            const sz = cellSize * s;
            const off = (cellSize - sz) * 0.5;
            ctx.drawImage(stoneSprite, x + off, y + off, sz, sz);
          } else {
            ctx.drawImage(stoneSprite, x, y, cellSize, cellSize);
          }
          continue;
        }

        const willClear = rowWillClear || (hasLineHighlight && this.clearColMask[c] === 1);
        const drawColor = willClear && previewColor !== null ? previewColor : colorId;
        const sprite = hasGem ? gemSprites[drawColor] : gridSprites[drawColor];

        const idx = r * GRID_SIZE + c;
        const settle = this.settleTimers[idx];
        if (settle > 0) {
          const t = settle / SETTLE_ANIM_DURATION;
          const s = 1 + t * 0.06;
          const sz = cellSize * s;
          const off = (cellSize - sz) * 0.5;
          ctx.drawImage(sprite, x + off, y + off, sz, sz);
        } else {
          ctx.drawImage(sprite, x, y, cellSize, cellSize);
        }

        if (willClear) {
          ctx.globalAlpha = 0.12 + pulseWave * 0.18;
          ctx.drawImage(flashSprite, x, y, cellSize, cellSize);
          ctx.globalAlpha = 1;
        }
      }
    }

    for (let i = 0; i < 64; i++) {
      const anim = this.clearPool[i];
      if (!anim.active) continue;
      const x = originX + anim.col * step;
      const y = originY + anim.row * step;
      const sprite = anim.hasGem ? gemSprites[anim.color] : gridSprites[anim.color];
      if (anim.delay > 0) {
        ctx.drawImage(sprite, x, y, cellSize, cellSize);
      } else if (anim.elapsed < CLEAR_FLASH_TIME) {
        ctx.drawImage(flashSprite, x, y, cellSize, cellSize);
      } else {
        const p =
          (anim.elapsed - CLEAR_FLASH_TIME) /
          Math.max(0.01, anim.duration - CLEAR_FLASH_TIME);
        const scale = Math.max(0, 1 - p * p);
        const sz = cellSize * scale;
        const off = (cellSize - sz) * 0.5;
        ctx.drawImage(sprite, x + off, y + off, sz, sz);
      }
    }

    if (hasLineHighlight) {
      ctx.globalAlpha = 0.45 + 0.45 * pulseWave;
      const hlSprite = this.sprites.lineHighlightCell;
      for (let r = 0; r < GRID_SIZE; r++) {
        const y = originY + r * step;
        const rowHit = this.clearRowMask[r] === 1;
        for (let c = 0; c < GRID_SIZE; c++) {
          if (board[r][c] === null && (rowHit || this.clearColMask[c] === 1)) {
            ctx.drawImage(hlSprite, originX + c * step, y, cellSize, cellSize);
          }
        }
      }
      ctx.globalAlpha = 1;
    }

    if (this.activePower === 'pulse') {
      if (this.pulseHoverCell) {
        const bounds = getPulseArea(this.pulseHoverCell.row, this.pulseHoverCell.col);
        const pSprite = this.sprites.pulseHighlightCell;
        ctx.globalAlpha = 0.72 + 0.28 * Math.sin(this.elapsed * 12);
        for (let r = bounds.rMin; r <= bounds.rMax; r++) {
          const y = originY + r * step;
          for (let c = bounds.cMin; c <= bounds.cMax; c++) {
            ctx.drawImage(pSprite, originX + c * step, y, cellSize, cellSize);
          }
        }
        ctx.globalAlpha = 1;
      }

      ctx.strokeStyle = this.theme.pulseHighlight;
      ctx.lineWidth = 2.4;
      ctx.globalAlpha = 0.65 + 0.35 * Math.sin(this.elapsed * 8);
      strokeRoundRect(ctx, boardRect.x - 1, boardRect.y - 1, boardRect.w + 2, boardRect.h + 2, 13);
      ctx.globalAlpha = 1;
    }

    if (drag && drag.hoverValid && drag.ghostInitialized) {
      const ghostSprite = this.sprites.ghostBlocks[drag.piece.color];
      const cells = drag.piece.cells;
      for (let i = 0; i < cells.length; i++) {
        const gx = drag.ghostX + cells[i][1] * step;
        const gy = drag.ghostY + cells[i][0] * step;
        ctx.drawImage(ghostSprite, gx, gy, cellSize, cellSize);
      }
    }
  }

  private drawPieceInSlot(
    ctx: CanvasRenderingContext2D,
    piece: Piece,
    rect: Rect,
    baseBlockSize: number,
    baseGap: number,
    alpha: number,
    spinAngle: number,
    shakeOffsetX: number,
  ): void {
    const maxW = rect.w - 10;
    const maxH = rect.h - 10;
    const rawStep = baseBlockSize + baseGap;
    const rawW = piece.cols * rawStep - baseGap;
    const rawH = piece.rows * rawStep - baseGap;
    const fitScale = Math.min(1, maxW / rawW, maxH / rawH);

    const drawSize = baseBlockSize * fitScale;
    const drawGap = baseGap * fitScale;
    const drawStep = drawSize + drawGap;
    const totalW = piece.cols * drawStep - drawGap;
    const totalH = piece.rows * drawStep - drawGap;
    const cx = rect.x + rect.w * 0.5 + shakeOffsetX;
    const cy = rect.y + rect.h * 0.5;

    const baseSprite = this.sprites.trayBlocks[piece.color];
    const gemSprite = this.sprites.gemTrayBlocks[piece.color];
    const gemR = piece.gemCell ? piece.gemCell[0] : -1;
    const gemC = piece.gemCell ? piece.gemCell[1] : -1;
    const cells = piece.cells;

    if (alpha !== 1) ctx.globalAlpha = alpha;
    if (spinAngle !== 0) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(spinAngle);
      const sx = -totalW * 0.5;
      const sy = -totalH * 0.5;
      for (let i = 0; i < cells.length; i++) {
        const r = cells[i][0];
        const c = cells[i][1];
        const sprite = r === gemR && c === gemC ? gemSprite : baseSprite;
        ctx.drawImage(sprite, sx + c * drawStep, sy + r * drawStep, drawSize, drawSize);
      }
      ctx.restore();
    } else {
      const sx = cx - totalW * 0.5;
      const sy = cy - totalH * 0.5;
      for (let i = 0; i < cells.length; i++) {
        const r = cells[i][0];
        const c = cells[i][1];
        const sprite = r === gemR && c === gemC ? gemSprite : baseSprite;
        ctx.drawImage(sprite, sx + c * drawStep, sy + r * drawStep, drawSize, drawSize);
      }
    }
    if (alpha !== 1) ctx.globalAlpha = 1;
  }

  private getSlotShakeX(idx: number): number {
    const t = this.slotShakeTimers[idx];
    if (t <= 0) return 0;
    const progress = 1 - t / SLOT_SHAKE_DURATION;
    return Math.sin(progress * Math.PI * 5) * 7 * (t / SLOT_SHAKE_DURATION);
  }

  private drawDock(ctx: CanvasRenderingContext2D): void {
    const { dockRect, traySlots, holdRect, holdContentRect, trayCellSize, trayCellGap } = this.layout;
    const rotateArmed = this.activePower === 'rotate';

    ctx.drawImage(this.sprites.dockSurface, dockRect.x, dockRect.y, dockRect.w, dockRect.h);

    const drag = this.drag;
    const ret = this.returnAnim;
    const tray = this.state.tray;

    for (let i = 0; i < 3; i++) {
      const slot = traySlots[i];
      const piece = tray[i];
      if (!piece) continue;
      if (drag && drag.source.kind === 'tray' && drag.source.index === i) continue;
      if (ret.active && ret.source.kind === 'tray' && ret.source.index === i) continue;

      if (rotateArmed && !piece.symmetric) {
        ctx.strokeStyle = this.theme.accent;
        ctx.lineWidth = 1.8;
        ctx.globalAlpha = 0.65 + 0.35 * Math.sin(this.elapsed * 9);
        strokeRoundRect(ctx, slot.x + 1, slot.y + 1, slot.w - 2, slot.h - 2, 10);
        ctx.globalAlpha = 1;
      }

      const spin =
        this.rotateSpinSlot &&
        this.rotateSpinSlot.source.kind === 'tray' &&
        this.rotateSpinSlot.source.index === i
          ? (1 - this.rotateSpinSlot.progress) * (-Math.PI / 2)
          : 0;

      // Dim unplayable pieces to ~35% opacity for instant board readability
      const playable = this.trayPlayable[i];
      let alpha = 1;
      if (rotateArmed) {
        alpha = piece.symmetric ? 0.35 : 1;
      } else if (!playable) {
        alpha = 0.35;
      }

      this.drawPieceInSlot(
        ctx,
        piece,
        slot,
        trayCellSize,
        trayCellGap,
        alpha,
        spin,
        this.getSlotShakeX(i),
      );

      if (rotateArmed && !piece.symmetric) {
        ctx.fillStyle = this.theme.accent;
        ctx.font = '700 13px Outfit, system-ui, sans-serif';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        ctx.fillText('↻', slot.x + slot.w - 5, slot.y + 3);
      }
    }

    const hoveringHold = Boolean(drag && drag.hoverHold);
    const holdBlocked = this.state.holdUsedThisRound && drag?.source.kind === 'tray';

    if (hoveringHold) {
      ctx.fillStyle = holdBlocked ? this.theme.danger : this.theme.accent;
      ctx.globalAlpha = 0.14;
      ctx.fillRect(holdRect.x + 1, holdRect.y + 1, holdRect.w - 2, holdRect.h - 2);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = holdBlocked ? this.theme.danger : this.theme.accent;
      ctx.lineWidth = 2;
      strokeRoundRect(ctx, holdRect.x, holdRect.y, holdRect.w, holdRect.h, 10);
    } else if (this.holdPulseTimer > 0) {
      ctx.strokeStyle = this.theme.accent;
      ctx.lineWidth = 2;
      strokeRoundRect(ctx, holdRect.x, holdRect.y, holdRect.w, holdRect.h, 10);
    } else if (rotateArmed && this.state.hold && !this.state.hold.symmetric) {
      ctx.strokeStyle = this.theme.accent;
      ctx.lineWidth = 1.8;
      strokeRoundRect(ctx, holdRect.x, holdRect.y, holdRect.w, holdRect.h, 10);
    } else {
      ctx.strokeStyle = this.theme.holdBorder;
      ctx.lineWidth = 1.25;
      if (!this.state.hold) ctx.setLineDash([4, 4]);
      strokeRoundRect(ctx, holdRect.x + 0.5, holdRect.y + 0.5, holdRect.w - 1, holdRect.h - 1, 10);
      if (!this.state.hold) ctx.setLineDash([]);
    }

    ctx.font = '700 8.5px Outfit, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = hoveringHold
      ? holdBlocked
        ? this.theme.danger
        : this.theme.accent
      : this.theme.textMuted;
    ctx.fillText('RESERVA', holdRect.x + holdRect.w * 0.5, holdRect.y + 4);

    const isHoldDragged = drag?.source.kind === 'hold';
    const isHoldReturning = ret.active && ret.source.kind === 'hold';
    if (this.state.hold && !isHoldDragged && !isHoldReturning) {
      const spin =
        this.rotateSpinSlot && this.rotateSpinSlot.source.kind === 'hold'
          ? (1 - this.rotateSpinSlot.progress) * (-Math.PI / 2)
          : 0;
      let alpha = 1;
      if (rotateArmed) {
        alpha = this.state.hold.symmetric ? 0.35 : 1;
      } else if (!this.holdPlayable) {
        alpha = 0.35;
      }

      this.drawPieceInSlot(
        ctx,
        this.state.hold,
        holdContentRect,
        trayCellSize * 0.9,
        trayCellGap,
        alpha,
        spin,
        this.getSlotShakeX(3),
      );
      if (rotateArmed && !this.state.hold.symmetric) {
        ctx.fillStyle = this.theme.accent;
        ctx.font = '700 12px Outfit, system-ui, sans-serif';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        ctx.fillText('↻', holdRect.x + holdRect.w - 4, holdRect.y + 13);
      }
    } else if (!this.state.hold) {
      ctx.strokeStyle = this.theme.textMuted;
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 1.6;
      const cx = holdContentRect.x + holdContentRect.w * 0.5;
      const cy = holdContentRect.y + holdContentRect.h * 0.5;
      ctx.beginPath();
      ctx.moveTo(cx - 7, cy);
      ctx.lineTo(cx + 7, cy);
      ctx.moveTo(cx, cy - 7);
      ctx.lineTo(cx, cy + 7);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.font = '600 8px Outfit, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = this.state.holdUsedThisRound ? this.theme.danger : this.theme.textMuted;
    ctx.globalAlpha = this.state.holdUsedThisRound ? 0.88 : 0.65;
    ctx.fillText(
      this.state.holdUsedThisRound ? 'USADO' : '1x / rodada',
      holdRect.x + holdRect.w * 0.5,
      holdRect.y + holdRect.h - 4,
    );
    ctx.globalAlpha = 1;
  }

  private drawParticlesAndCallouts(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particlePool[i];
      if (!p.active) continue;
      const alpha = p.life / p.maxLife;
      const sz = p.size * (0.45 + alpha * 0.55);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - sz * 0.5, p.y - sz * 0.5, sz, sz);
    }
    ctx.globalAlpha = 1;

    const strokeColor = this.theme.isDark ? 'rgba(8, 11, 16, 0.88)' : 'rgba(255, 255, 255, 0.94)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4;
    for (let i = 0; i < MAX_CALLOUTS; i++) {
      const ft = this.calloutPool[i];
      if (!ft.active) continue;
      const progress = 1 - ft.life / ft.maxLife;
      const alpha = progress < 0.65 ? 1 : Math.max(0, (1 - progress) / 0.35);
      const scale = elasticPopScale(progress);
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${Math.round(ft.fontSize * scale)}px Outfit, system-ui, sans-serif`;
      ctx.strokeStyle = strokeColor;
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.globalAlpha = 1;
  }

  private drawReturningPiece(ctx: CanvasRenderingContext2D): void {
    const anim = this.returnAnim;
    if (!anim.active) return;

    const t = Math.min(1, anim.elapsed / anim.duration);
    // Snappy ease-out-back for crisp tactile return (~90ms)
    const c1 = 1.4;
    const c3 = c1 + 1;
    const inv = t - 1;
    const ease = 1 + c3 * inv * inv * inv + c1 * inv * inv;

    const cx = anim.startX + (anim.endX - anim.startX) * ease;
    const cy = anim.startY + (anim.endY - anim.startY) * ease;
    const scale = anim.startScale + (anim.endScale - anim.startScale) * ease;

    const { cellSize, cellGap } = this.layout;
    const blockSize = cellSize * scale;
    const gap = cellGap * scale;
    const step = blockSize + gap;
    const pieceW = anim.piece.cols * step - gap;
    const pieceH = anim.piece.rows * step - gap;
    const startX = cx - pieceW * 0.5;
    const startY = cy - pieceH * 0.5;

    const baseSprite = this.sprites.gridBlocks[anim.piece.color];
    const gemSprite = this.sprites.gemGridBlocks[anim.piece.color];
    const gemR = anim.piece.gemCell ? anim.piece.gemCell[0] : -1;
    const gemC = anim.piece.gemCell ? anim.piece.gemCell[1] : -1;
    const cells = anim.piece.cells;

    for (let i = 0; i < cells.length; i++) {
      const r = cells[i][0];
      const c = cells[i][1];
      const sprite = r === gemR && c === gemC ? gemSprite : baseSprite;
      ctx.drawImage(sprite, startX + c * step, startY + r * step, blockSize, blockSize);
    }
  }

  private drawDraggedPiece(ctx: CanvasRenderingContext2D): void {
    const drag = this.drag;
    if (!drag) return;

    const { cellSize, cellGap } = this.layout;
    const scale = drag.visualScale;
    const blockSize = cellSize * scale;
    const gap = cellGap * scale;
    const step = blockSize + gap;
    const pieceW = drag.piece.cols * step - gap;
    const pieceH = drag.piece.rows * step - gap;

    const startX = drag.pointerX - pieceW * 0.5;
    const startY = drag.pointerY + drag.offsetY - pieceH * 0.5;

    const baseSprite = this.sprites.gridBlocks[drag.piece.color];
    const gemSprite = this.sprites.gemGridBlocks[drag.piece.color];
    const gemR = drag.piece.gemCell ? drag.piece.gemCell[0] : -1;
    const gemC = drag.piece.gemCell ? drag.piece.gemCell[1] : -1;
    const cells = drag.piece.cells;

    for (let i = 0; i < cells.length; i++) {
      const r = cells[i][0];
      const c = cells[i][1];
      const sprite = r === gemR && c === gemC ? gemSprite : baseSprite;
      ctx.drawImage(sprite, startX + c * step, startY + r * step, blockSize, blockSize);
    }
  }
}
