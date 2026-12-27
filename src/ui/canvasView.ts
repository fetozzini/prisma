import { getPulseArea } from '../game/engine';
import { previewPlacement } from '../game/rng';
import type { BlockStyle, ThemePalette } from '../game/themes';
import {
  GRID_SIZE,
  type ClearedCell,
  type ColorId,
  type GameState,
  type Piece,
  type PieceSource,
  type PowerType,
} from '../game/types';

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
  dockRect: Rect;
  traySlots: [Rect, Rect, Rect];
  holdRect: Rect;
  trayBlockScale: number;
}

interface DragState {
  pointerId: number;
  pointerType: string;
  source: PieceSource;
  piece: Piece;
  pointerX: number;
  pointerY: number;
  offsetY: number;
  visualScale: number;
  targetScale: number;
  grabColFrac: number;
  grabRowFrac: number;
  hoverRow: number | null;
  hoverCol: number | null;
  hoverValid: boolean;
  wouldClearRows: number[];
  wouldClearCols: number[];
  hoverHold: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  rotation: number;
  vRot: number;
  shape: 'square' | 'diamond' | 'triangle';
}

interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  scale: number;
  life: number;
  maxLife: number;
}

interface FlashCell {
  row: number;
  col: number;
  color: string;
  life: number;
  maxLife: number;
  kind: 'clear' | 'zen' | 'pulse';
}

interface PopCell {
  row: number;
  col: number;
  life: number;
  maxLife: number;
}

export interface CanvasCallbacks {
  onPickup: () => void;
  onPlace: (source: PieceSource, row: number, col: number) => void;
  onHold: (trayIndex: number) => void;
  onInvalidDrop: () => void;
  onRotateTarget: (target: PieceSource) => void;
  onPulseTarget: (row: number, col: number) => void;
}

const TOUCH_DRAG_OFFSET_Y = -75;

function roundRectPath(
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
}

function pointInRect(px: number, py: number, rect: Rect): boolean {
  return px >= rect.x && px <= rect.x + rect.w && py >= rect.y && py <= rect.y + rect.h;
}

export class PrismaCanvasView {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private callbacks: CanvasCallbacks;
  private state: GameState;
  private theme: ThemePalette;
  private activePower: PowerType | null = null;
  private layout: LayoutMetrics;
  private dpr = 1;
  private rafId: number | null = null;
  private lastTime = 0;
  private elapsed = 0;

  private drag: DragState | null = null;
  private pulseHoverCell: { row: number; col: number } | null = null;
  private particles: Particle[] = [];
  private floatingTexts: FloatingText[] = [];
  private flashCells: FlashCell[] = [];
  private popCells: PopCell[] = [];
  private shakeTimer = 0;
  private shakeDuration = 0;
  private shakeMagnitude = 0;
  private holdPulseTimer = 0;
  private rotateSpinSlot: { source: PieceSource; progress: number } | null = null;
  private resizeObserver: ResizeObserver | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    initialState: GameState,
    initialTheme: ThemePalette,
    callbacks: CanvasCallbacks,
  ) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;
    this.state = initialState;
    this.theme = initialTheme;
    this.callbacks = callbacks;

    this.layout = this.computeLayout(360, 560);
    this.setupListeners();
    this.handleResize();
    this.startLoop();
  }

  setState(state: GameState): void {
    this.state = state;
    if (this.drag && state.status !== 'playing') {
      this.drag = null;
    }
  }

  setTheme(theme: ThemePalette): void {
    this.theme = theme;
  }

  setActivePower(power: PowerType | null): void {
    this.activePower = power;
    if (power !== null) {
      this.drag = null;
    }
    this.pulseHoverCell = null;
    this.canvas.style.cursor = power === 'pulse' ? 'crosshair' : power === 'rotate' ? 'pointer' : 'default';
  }

  triggerPlacementPop(cells: ClearedCell[]): void {
    for (const c of cells) {
      this.popCells.push({ row: c.row, col: c.col, life: 0.16, maxLife: 0.16 });
    }
  }

  triggerClearFX(
    clearedCells: ClearedCell[],
    linesCleared: number,
    callouts: string[],
    pointsEarned: number,
    kind: 'clear' | 'zen' | 'pulse' = 'clear',
  ): void {
    const { boardRect, boardPad, cellSize, cellGap } = this.layout;
    const step = cellSize + cellGap;

    let sumX = 0;
    let sumY = 0;

    for (const cell of clearedCells) {
      const style = this.theme.blocks[cell.color];
      const cx = boardRect.x + boardPad + cell.col * step + cellSize / 2;
      const cy = boardRect.y + boardPad + cell.row * step + cellSize / 2;
      sumX += cx;
      sumY += cy;

      this.flashCells.push({
        row: cell.row,
        col: cell.col,
        color: kind === 'pulse' ? this.theme.pulseHighlight : style.highlight,
        life: kind === 'zen' ? 0.55 : 0.28,
        maxLife: kind === 'zen' ? 0.55 : 0.28,
        kind,
      });

      const count = linesCleared >= 2 ? 5 : 4;
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.7;
        const speed = 75 + Math.random() * 145;
        const shapes: Particle['shape'][] = ['square', 'diamond', 'triangle'];
        this.particles.push({
          x: cx + (Math.random() - 0.5) * cellSize * 0.35,
          y: cy + (Math.random() - 0.5) * cellSize * 0.35,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 40,
          size: 4 + Math.random() * 5.5,
          color: i % 3 === 0 ? style.highlight : style.base,
          life: 0.42 + Math.random() * 0.28,
          maxLife: 0.42 + Math.random() * 0.28,
          rotation: Math.random() * Math.PI,
          vRot: (Math.random() - 0.5) * 10,
          shape: shapes[(i + cell.row + cell.col) % shapes.length],
        });
      }
    }

    const centerX = clearedCells.length > 0 ? sumX / clearedCells.length : boardRect.x + boardRect.w / 2;
    const centerY = clearedCells.length > 0 ? sumY / clearedCells.length : boardRect.y + boardRect.h / 2;

    if (pointsEarned > 0 && clearedCells.length > 0) {
      this.spawnText(`+${pointsEarned}`, centerX, centerY - 6, this.theme.text, 1.0);
    }

    callouts.forEach((label, idx) => {
      const yOffset = -34 - idx * 28;
      const color =
        label.includes('LIMPO') || label.includes('ZEN')
          ? this.theme.accent
          : label.includes('PULSO')
            ? this.theme.pulseHighlight
            : this.theme.text;
      this.spawnText(label, boardRect.x + boardRect.w / 2, Math.max(boardRect.y + 42, centerY + yOffset), color, label.includes('COMBO') || label.includes('LIMPO') ? 1.28 : 1.15);
    });

    // Micro screen-shake strictly ONLY on combos of 2+ lines
    if (kind === 'clear' && linesCleared >= 2) {
      this.shakeMagnitude = Math.min(7, 2.2 + linesCleared * 1.15);
      this.shakeDuration = 0.22;
      this.shakeTimer = 0.22;
    }
  }

  triggerCenterCallout(text: string, color?: string): void {
    const cx = this.layout.boardRect.x + this.layout.boardRect.w / 2;
    const cy = this.layout.boardRect.y + this.layout.boardRect.h / 2;
    this.spawnText(text, cx, cy, color ?? this.theme.accent, 1.15);
  }

  triggerRotateSpin(source: PieceSource): void {
    this.rotateSpinSlot = { source, progress: 0 };
  }

  triggerHoldPulse(): void {
    this.holdPulseTimer = 0.26;
  }

  destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver?.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerCancel);
  }

  private spawnText(text: string, x: number, y: number, color: string, scale: number): void {
    const clampedX = Math.max(82, Math.min(this.layout.width - 82, x));
    this.floatingTexts.push({
      x: clampedX,
      y,
      vy: -56,
      text,
      color,
      scale,
      life: 1.05,
      maxLife: 1.05,
    });
  }

  private setupListeners(): void {
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove, { passive: false });
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerCancel);

    if (typeof ResizeObserver !== 'undefined' && this.canvas.parentElement) {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.canvas.parentElement);
    } else {
      window.addEventListener('resize', () => this.handleResize());
    }
  }

  private handleResize(): void {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const w = Math.max(260, Math.floor(rect.width));
    const h = Math.max(360, Math.floor(rect.height));
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.layout = this.computeLayout(w, h);
  }

  private computeLayout(width: number, height: number): LayoutMetrics {
    const gapBetweenBoardAndDock = Math.max(12, Math.min(20, height * 0.025));
    const maxBoardW = width - 4;
    const maxBoardH = height * 0.72;
    const minDockH = Math.max(106, Math.min(138, height * 0.22));
    const boardSide = Math.max(
      210,
      Math.floor(Math.min(maxBoardW, maxBoardH, height - minDockH - gapBetweenBoardAndDock - 4)),
    );

    const dockH = Math.max(
      98,
      Math.min(144, Math.floor(height - boardSide - gapBetweenBoardAndDock - 4)),
    );

    const totalStackH = boardSide + gapBetweenBoardAndDock + dockH;
    const startY = Math.max(2, Math.floor((height - totalStackH) / 2));

    const boardRect: Rect = {
      x: Math.floor((width - boardSide) / 2),
      y: startY,
      w: boardSide,
      h: boardSide,
    };

    const boardPad = Math.max(7, Math.floor(boardSide * 0.025));
    const cellGap = Math.max(3, Math.floor(boardSide * 0.009));
    const innerBoard = boardSide - boardPad * 2;
    const cellSize = (innerBoard - cellGap * (GRID_SIZE - 1)) / GRID_SIZE;

    const dockRect: Rect = {
      x: boardRect.x,
      y: boardRect.y + boardRect.h + gapBetweenBoardAndDock,
      w: boardRect.w,
      h: dockH,
    };

    const dockPad = 8;
    const dividerGap = 10;
    const slotGap = 6;
    const innerDockW = dockRect.w - dockPad * 2;
    const holdW = Math.floor(innerDockW * 0.235);
    const trayTotalW = innerDockW - holdW - dividerGap;
    const singleTrayW = (trayTotalW - slotGap * 2) / 3;
    const slotH = dockRect.h - dockPad * 2;

    const traySlots: [Rect, Rect, Rect] = [
      { x: dockRect.x + dockPad, y: dockRect.y + dockPad, w: singleTrayW, h: slotH },
      {
        x: dockRect.x + dockPad + singleTrayW + slotGap,
        y: dockRect.y + dockPad,
        w: singleTrayW,
        h: slotH,
      },
      {
        x: dockRect.x + dockPad + (singleTrayW + slotGap) * 2,
        y: dockRect.y + dockPad,
        w: singleTrayW,
        h: slotH,
      },
    ];

    const holdRect: Rect = {
      x: dockRect.x + dockPad + trayTotalW + dividerGap,
      y: dockRect.y + dockPad,
      w: holdW,
      h: slotH,
    };

    // Scale small preview blocks so even a 5-cell or 3x3 piece fits comfortably in any slot
    const maxPreviewCell = Math.min((singleTrayW - 14) / 5, (slotH - 22) / 5);
    const trayBlockScale = Math.max(0.32, Math.min(0.56, maxPreviewCell / cellSize));

    return {
      width,
      height,
      boardRect,
      boardPad,
      cellSize,
      cellGap,
      dockRect,
      traySlots,
      holdRect,
      trayBlockScale,
    };
  }

  private getCanvasPoint(e: PointerEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }

  private hitTestBoardCell(px: number, py: number): { row: number; col: number } | null {
    const { boardRect, boardPad, cellSize, cellGap } = this.layout;
    const step = cellSize + cellGap;
    const lx = px - (boardRect.x + boardPad);
    const ly = py - (boardRect.y + boardPad);
    if (lx < -cellGap || ly < -cellGap || lx > GRID_SIZE * step || ly > GRID_SIZE * step) {
      return null;
    }
    const col = Math.max(0, Math.min(GRID_SIZE - 1, Math.floor(lx / step)));
    const row = Math.max(0, Math.min(GRID_SIZE - 1, Math.floor(ly / step)));
    return { row, col };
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
    const { boardRect, boardPad, cellSize, cellGap, holdRect } = this.layout;
    const step = cellSize + cellGap;

    const visualCenterX = drag.pointerX;
    const visualCenterY = drag.pointerY + drag.offsetY;

    // Check Hold drop zone for tray pieces (use raw pointer position for comfortable reach)
    if (drag.source.kind === 'tray' && pointInRect(drag.pointerX, drag.pointerY, holdRect)) {
      drag.hoverHold = true;
      drag.hoverRow = null;
      drag.hoverCol = null;
      drag.hoverValid = false;
      drag.wouldClearRows = [];
      drag.wouldClearCols = [];
      return;
    }
    drag.hoverHold = false;

    const pieceW = drag.piece.cols * step - cellGap;
    const pieceH = drag.piece.rows * step - cellGap;
    const topLeftX = visualCenterX - pieceW / 2;
    const topLeftY = visualCenterY - pieceH / 2;

    const originX = boardRect.x + boardPad;
    const originY = boardRect.y + boardPad;

    const col = Math.round((topLeftX - originX) / step);
    const row = Math.round((topLeftY - originY) / step);

    if (
      col >= -1 &&
      row >= -1 &&
      col <= GRID_SIZE &&
      row <= GRID_SIZE &&
      visualCenterX >= boardRect.x - cellSize &&
      visualCenterX <= boardRect.x + boardRect.w + cellSize &&
      visualCenterY >= boardRect.y - cellSize &&
      visualCenterY <= boardRect.y + boardRect.h + cellSize
    ) {
      const clampedRow = Math.max(0, Math.min(GRID_SIZE - drag.piece.rows, row));
      const clampedCol = Math.max(0, Math.min(GRID_SIZE - drag.piece.cols, col));
      const exactRow = row;
      const exactCol = col;
      const tryRow =
        exactRow >= 0 && exactRow <= GRID_SIZE - drag.piece.rows ? exactRow : clampedRow;
      const tryCol =
        exactCol >= 0 && exactCol <= GRID_SIZE - drag.piece.cols ? exactCol : clampedCol;

      // Only snap to clamped edge if within half a cell tolerance
      if (Math.abs(exactRow - tryRow) <= 1 && Math.abs(exactCol - tryCol) <= 1) {
        const preview = previewPlacement(this.state.board, drag.piece, tryRow, tryCol);
        drag.hoverRow = tryRow;
        drag.hoverCol = tryCol;
        drag.hoverValid = preview.valid;
        drag.wouldClearRows = preview.wouldClearRows;
        drag.wouldClearCols = preview.wouldClearCols;
        return;
      }
    }

    drag.hoverRow = null;
    drag.hoverCol = null;
    drag.hoverValid = false;
    drag.wouldClearRows = [];
    drag.wouldClearCols = [];
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (this.state.status !== 'playing') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const pt = this.getCanvasPoint(e);

    // Handle active power targeting first
    if (this.activePower === 'rotate') {
      const slot = this.hitTestSlot(pt.x, pt.y);
      if (slot) {
        const piece = slot.kind === 'tray' ? this.state.tray[slot.index] : this.state.hold;
        if (piece) {
          this.callbacks.onRotateTarget(slot);
        }
      }
      return;
    }

    if (this.activePower === 'pulse') {
      const cell = this.hitTestBoardCell(pt.x, pt.y);
      if (cell) {
        this.pulseHoverCell = cell;
        if (e.pointerType === 'mouse') {
          this.callbacks.onPulseTarget(cell.row, cell.col);
        }
      }
      return;
    }

    // Normal piece drag start
    const slot = this.hitTestSlot(pt.x, pt.y);
    if (!slot) return;
    const piece = slot.kind === 'tray' ? this.state.tray[slot.index] : this.state.hold;
    if (!piece) return;

    const isTouch = e.pointerType === 'touch' || e.pointerType === 'pen';
    const drag: DragState = {
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      source: slot,
      piece,
      pointerX: pt.x,
      pointerY: pt.y,
      offsetY: isTouch ? TOUCH_DRAG_OFFSET_Y : 0,
      visualScale: this.layout.trayBlockScale,
      targetScale: 1,
      grabColFrac: 0.5,
      grabRowFrac: 0.5,
      hoverRow: null,
      hoverCol: null,
      hoverValid: false,
      wouldClearRows: [],
      wouldClearCols: [],
      hoverHold: false,
    };

    this.drag = drag;
    this.updateDragProjection(drag);
    this.callbacks.onPickup();
    e.preventDefault();
  };

  private onPointerMove = (e: PointerEvent): void => {
    const pt = this.getCanvasPoint(e);

    if (this.activePower === 'pulse') {
      this.pulseHoverCell = this.hitTestBoardCell(pt.x, pt.y);
      return;
    }

    if (!this.drag || e.pointerId !== this.drag.pointerId) return;
    this.drag.pointerX = pt.x;
    this.drag.pointerY = pt.y;
    this.updateDragProjection(this.drag);
    e.preventDefault();
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (this.activePower === 'pulse' && e.pointerType !== 'mouse') {
      const pt = this.getCanvasPoint(e);
      const cell = this.hitTestBoardCell(pt.x, pt.y) ?? this.pulseHoverCell;
      if (cell) {
        this.callbacks.onPulseTarget(cell.row, cell.col);
      }
      this.pulseHoverCell = null;
      return;
    }

    if (!this.drag || e.pointerId !== this.drag.pointerId) return;
    const drag = this.drag;
    this.drag = null;

    if (drag.hoverHold && drag.source.kind === 'tray') {
      this.callbacks.onHold(drag.source.index);
      return;
    }

    if (drag.hoverValid && drag.hoverRow !== null && drag.hoverCol !== null) {
      this.callbacks.onPlace(drag.source, drag.hoverRow, drag.hoverCol);
      return;
    }

    if (drag.hoverRow !== null || drag.hoverCol !== null) {
      this.callbacks.onInvalidDrop();
    }
  };

  private onPointerCancel = (e: PointerEvent): void => {
    if (this.drag && e.pointerId === this.drag.pointerId) {
      this.drag = null;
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
    if (this.drag) {
      // Smoothly interpolate dragged piece from tray scale to 1.0 grid scale
      const lerpFactor = 1 - Math.exp(-22 * dt);
      this.drag.visualScale += (this.drag.targetScale - this.drag.visualScale) * lerpFactor;
    }

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    }

    if (this.holdPulseTimer > 0) {
      this.holdPulseTimer = Math.max(0, this.holdPulseTimer - dt);
    }

    if (this.rotateSpinSlot) {
      this.rotateSpinSlot.progress += dt / 0.24;
      if (this.rotateSpinSlot.progress >= 1) {
        this.rotateSpinSlot = null;
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += 320 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rotation += p.vRot * dt;
    }

    for (let i = this.flashCells.length - 1; i >= 0; i--) {
      this.flashCells[i].life -= dt;
      if (this.flashCells[i].life <= 0) this.flashCells.splice(i, 1);
    }

    for (let i = this.popCells.length - 1; i >= 0; i--) {
      this.popCells[i].life -= dt;
      if (this.popCells[i].life <= 0) this.popCells.splice(i, 1);
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      ft.y += ft.vy * dt;
      ft.vy *= Math.pow(0.28, dt);
    }
  }

  private render(): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.clearRect(0, 0, this.layout.width, this.layout.height);

    // Subtle micro screen-shake on 2+ line clears only
    if (this.shakeTimer > 0 && this.shakeDuration > 0) {
      const progress = this.shakeTimer / this.shakeDuration;
      const amp = this.shakeMagnitude * progress;
      const ox = (Math.random() - 0.5) * 2 * amp;
      const oy = (Math.random() - 0.5) * 2 * amp;
      ctx.translate(ox, oy);
    }

    this.drawBoard(ctx);
    this.drawDock(ctx);
    this.drawParticlesAndTexts(ctx);
    this.drawDraggedPiece(ctx);

    ctx.restore();
  }

  private drawBlock(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    size: number,
    style: BlockStyle,
    alpha = 1,
    withGlow = false,
  ): void {
    const radius = Math.max(3, size * 0.2);
    ctx.save();
    ctx.globalAlpha *= alpha;

    if (withGlow && this.theme.isDark) {
      ctx.shadowColor = style.glow;
      ctx.shadowBlur = Math.max(6, size * 0.24);
    } else if (!this.theme.isDark && alpha > 0.85) {
      ctx.shadowColor = this.theme.shadowColor;
      ctx.shadowBlur = Math.max(3, size * 0.14);
      ctx.shadowOffsetY = 2;
    }

    // Main gradient body
    const grad = ctx.createLinearGradient(x, y, x, y + size);
    grad.addColorStop(0, style.highlight);
    grad.addColorStop(0.28, style.base);
    grad.addColorStop(1, style.shade);
    roundRectPath(ctx, x, y, size, size, radius);
    ctx.fillStyle = grad;
    ctx.fill();

    // Remove shadow for internal bevel details
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    // Optional procedural wood-grain lines for Madeira theme
    if (this.theme.woodGrain && size >= 12) {
      ctx.save();
      roundRectPath(ctx, x + 1, y + 1, size - 2, size - 2, Math.max(2, radius - 1));
      ctx.clip();
      ctx.strokeStyle = 'rgba(42, 24, 12, 0.22)';
      ctx.lineWidth = 1;
      for (let line = 0.22; line <= 0.82; line += 0.22) {
        const ly = y + size * line;
        ctx.beginPath();
        ctx.moveTo(x, ly);
        ctx.bezierCurveTo(x + size * 0.35, ly - 1.5, x + size * 0.65, ly + 1.5, x + size, ly);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Top specular bevel strip
    const innerPad = Math.max(2, size * 0.11);
    const bevelH = Math.max(2, size * 0.18);
    roundRectPath(ctx, x + innerPad, y + innerPad * 0.8, size - innerPad * 2, bevelH, bevelH * 0.6);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.26)';
    ctx.fill();

    // Crisp bottom rim
    roundRectPath(ctx, x + 0.5, y + 0.5, size - 1, size - 1, radius);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.restore();
  }

  private drawBoard(ctx: CanvasRenderingContext2D): void {
    const { boardRect, boardPad, cellSize, cellGap } = this.layout;
    const step = cellSize + cellGap;

    // Board container
    ctx.save();
    ctx.shadowColor = this.theme.shadowColor;
    ctx.shadowBlur = this.theme.isDark ? 24 : 18;
    ctx.shadowOffsetY = this.theme.isDark ? 8 : 6;
    roundRectPath(ctx, boardRect.x, boardRect.y, boardRect.w, boardRect.h, 18);
    ctx.fillStyle = this.theme.boardBg;
    ctx.fill();
    ctx.restore();

    roundRectPath(ctx, boardRect.x, boardRect.y, boardRect.w, boardRect.h, 18);
    ctx.strokeStyle = this.theme.boardBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const clearRowSet = new Set<number>(this.drag?.wouldClearRows ?? []);
    const clearColSet = new Set<number>(this.drag?.wouldClearCols ?? []);
    const pulse = 0.55 + 0.45 * Math.sin(this.elapsed * 12);

    const pulseBounds =
      this.activePower === 'pulse' && this.pulseHoverCell
        ? getPulseArea(this.pulseHoverCell.row, this.pulseHoverCell.col)
        : null;

    // Empty cell grid & placed blocks
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const x = boardRect.x + boardPad + c * step;
        const y = boardRect.y + boardPad + r * step;

        const radius = Math.max(4, cellSize * 0.19);
        roundRectPath(ctx, x, y, cellSize, cellSize, radius);
        ctx.fillStyle = this.theme.cellEmpty;
        ctx.fill();
        ctx.strokeStyle = this.theme.cellEmptyBorder;
        ctx.lineWidth = 1;
        ctx.stroke();

        const colorId = this.state.board[r][c];
        if (colorId !== null) {
          const pop = this.popCells.find((p) => p.row === r && p.col === c);
          const popScale = pop
            ? 0.86 + 0.14 * (1 - pop.life / pop.maxLife) + Math.sin((1 - pop.life / pop.maxLife) * Math.PI) * 0.08
            : 1;
          const bSize = cellSize * popScale;
          const bx = x + (cellSize - bSize) / 2;
          const by = y + (cellSize - bSize) / 2;
          this.drawBlock(ctx, bx, by, bSize, this.theme.blocks[colorId], 1, true);
        }

        // Illuminate/pulse lines & columns that will be cleared by the current ghost preview
        if (this.drag?.hoverValid && (clearRowSet.has(r) || clearColSet.has(c))) {
          ctx.save();
          roundRectPath(ctx, x - 1, y - 1, cellSize + 2, cellSize + 2, radius);
          ctx.fillStyle = this.theme.clearHighlight;
          ctx.globalAlpha = 0.24 + pulse * 0.26;
          ctx.fill();
          ctx.globalAlpha = 0.72 + pulse * 0.28;
          ctx.strokeStyle = this.theme.clearHighlight;
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
        }

        // Pulse 3x3 target zone highlight
        if (
          pulseBounds &&
          r >= pulseBounds.rMin &&
          r <= pulseBounds.rMax &&
          c >= pulseBounds.cMin &&
          c <= pulseBounds.cMax
        ) {
          ctx.save();
          roundRectPath(ctx, x - 1, y - 1, cellSize + 2, cellSize + 2, radius);
          ctx.fillStyle = this.theme.pulseHighlight;
          ctx.globalAlpha = 0.22 + pulse * 0.18;
          ctx.fill();
          ctx.globalAlpha = 0.9;
          ctx.strokeStyle = this.theme.pulseHighlight;
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // Smart Ghost Preview blocks
    if (this.drag && this.drag.hoverValid && this.drag.hoverRow !== null && this.drag.hoverCol !== null) {
      const style = this.theme.blocks[this.drag.piece.color];
      for (const [dr, dc] of this.drag.piece.cells) {
        const r = this.drag.hoverRow + dr;
        const c = this.drag.hoverCol + dc;
        const x = boardRect.x + boardPad + c * step;
        const y = boardRect.y + boardPad + r * step;
        this.drawBlock(ctx, x, y, cellSize, style, 0.36, false);
        ctx.save();
        roundRectPath(ctx, x + 1, y + 1, cellSize - 2, cellSize - 2, Math.max(4, cellSize * 0.19));
        ctx.strokeStyle = style.highlight;
        ctx.lineWidth = 1.6;
        ctx.globalAlpha = 0.65;
        ctx.stroke();
        ctx.restore();
      }
    }

    // Subtle board pulse border when Pulse 3x3 power is armed
    if (this.activePower === 'pulse') {
      ctx.save();
      roundRectPath(ctx, boardRect.x - 1, boardRect.y - 1, boardRect.w + 2, boardRect.h + 2, 19);
      ctx.strokeStyle = this.theme.pulseHighlight;
      ctx.lineWidth = 2.2;
      ctx.globalAlpha = 0.55 + 0.45 * Math.sin(this.elapsed * 8);
      ctx.stroke();
      ctx.restore();
    }

    // Clear / Zen Relief flash cells
    for (const fc of this.flashCells) {
      const t = fc.life / fc.maxLife;
      const x = boardRect.x + boardPad + fc.col * step;
      const y = boardRect.y + boardPad + fc.row * step;
      ctx.save();
      ctx.globalAlpha = t * 0.9;
      roundRectPath(ctx, x, y, cellSize, cellSize, Math.max(4, cellSize * 0.19));
      ctx.fillStyle = fc.color;
      ctx.fill();
      ctx.restore();
    }
  }

  private drawPieceCenteredInRect(
    ctx: CanvasRenderingContext2D,
    piece: Piece,
    rect: Rect,
    blockSize: number,
    alpha = 1,
    spinAngle = 0,
  ): void {
    const gap = Math.max(2, blockSize * 0.12);
    const step = blockSize + gap;
    const totalW = piece.cols * step - gap;
    const totalH = piece.rows * step - gap;
    const cx = rect.x + rect.w / 2;
    const cy = rect.y + rect.h / 2;

    ctx.save();
    ctx.translate(cx, cy);
    if (spinAngle !== 0) ctx.rotate(spinAngle);
    ctx.translate(-totalW / 2, -totalH / 2);

    const style = this.theme.blocks[piece.color];
    for (const [r, c] of piece.cells) {
      this.drawBlock(ctx, c * step, r * step, blockSize, style, alpha, false);
    }
    ctx.restore();
  }

  private drawDock(ctx: CanvasRenderingContext2D): void {
    const { dockRect, traySlots, holdRect, cellSize, trayBlockScale } = this.layout;
    const previewBlockSize = Math.max(10, cellSize * trayBlockScale);
    const rotateArmed = this.activePower === 'rotate';
    const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 8);

    // Dock background container
    roundRectPath(ctx, dockRect.x, dockRect.y, dockRect.w, dockRect.h, 16);
    ctx.fillStyle = this.theme.dockBg;
    ctx.fill();
    ctx.strokeStyle = this.theme.dockBorder;
    ctx.lineWidth = 1;
    ctx.stroke();

    // 3 Tray Slots
    for (let i = 0; i < 3; i++) {
      const slot = traySlots[i];
      const piece = this.state.tray[i];
      const isDragged =
        this.drag?.source.kind === 'tray' && this.drag.source.index === i;

      if (rotateArmed && piece && !piece.symmetric) {
        ctx.save();
        roundRectPath(ctx, slot.x, slot.y, slot.w, slot.h, 12);
        ctx.fillStyle = this.theme.accent;
        ctx.globalAlpha = 0.08 + pulse * 0.08;
        ctx.fill();
        ctx.globalAlpha = 0.65 + pulse * 0.35;
        ctx.strokeStyle = this.theme.accent;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      }

      if (piece && !isDragged) {
        const spin =
          this.rotateSpinSlot &&
          this.rotateSpinSlot.source.kind === 'tray' &&
          this.rotateSpinSlot.source.index === i
            ? (1 - this.rotateSpinSlot.progress) * (-Math.PI / 2)
            : 0;
        const alpha = rotateArmed && piece.symmetric ? 0.35 : 1;
        this.drawPieceCenteredInRect(ctx, piece, slot, previewBlockSize, alpha, spin);

        if (rotateArmed && !piece.symmetric) {
          ctx.save();
          ctx.fillStyle = this.theme.accent;
          ctx.font = '700 13px Outfit, system-ui, sans-serif';
          ctx.textAlign = 'right';
          ctx.textBaseline = 'top';
          ctx.fillText('↻', slot.x + slot.w - 6, slot.y + 4);
          ctx.restore();
        }
      }
    }

    // Subtle divider between tray & hold
    const divX = holdRect.x - 5;
    ctx.save();
    ctx.strokeStyle = this.theme.dockBorder;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(divX, dockRect.y + 14);
    ctx.lineTo(divX, dockRect.y + dockRect.h - 14);
    ctx.stroke();
    ctx.restore();

    // Hold ("RESERVA") Slot
    const hoveringHold = Boolean(this.drag?.hoverHold);
    const holdDisabledForStore =
      this.state.holdUsedThisRound && this.drag?.source.kind === 'tray';

    ctx.save();
    roundRectPath(ctx, holdRect.x, holdRect.y, holdRect.w, holdRect.h, 12);
    ctx.fillStyle = this.theme.holdBg;
    ctx.fill();

    if (hoveringHold) {
      ctx.strokeStyle = holdDisabledForStore ? this.theme.danger : this.theme.accent;
      ctx.lineWidth = 2.2;
      ctx.fillStyle = holdDisabledForStore ? this.theme.danger : this.theme.accent;
      ctx.globalAlpha = 0.14;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();
    } else if (this.holdPulseTimer > 0) {
      ctx.strokeStyle = this.theme.accent;
      ctx.lineWidth = 2.2;
      ctx.stroke();
    } else if (rotateArmed && this.state.hold && !this.state.hold.symmetric) {
      ctx.strokeStyle = this.theme.accent;
      ctx.lineWidth = 1.6;
      ctx.stroke();
    } else {
      ctx.strokeStyle = this.theme.holdBorder;
      ctx.lineWidth = 1.3;
      if (!this.state.hold) ctx.setLineDash([4, 4]);
      ctx.stroke();
    }
    ctx.restore();

    // Hold header label
    ctx.save();
    ctx.font = '700 9px Outfit, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = hoveringHold
      ? holdDisabledForStore
        ? this.theme.danger
        : this.theme.accent
      : this.theme.textMuted;
    ctx.fillText('RESERVA', holdRect.x + holdRect.w / 2, holdRect.y + 5);
    ctx.restore();

    const holdContentRect: Rect = {
      x: holdRect.x,
      y: holdRect.y + 12,
      w: holdRect.w,
      h: holdRect.h - 22,
    };

    const isHoldDragged = this.drag?.source.kind === 'hold';
    if (this.state.hold && !isHoldDragged) {
      const spin =
        this.rotateSpinSlot && this.rotateSpinSlot.source.kind === 'hold'
          ? (1 - this.rotateSpinSlot.progress) * (-Math.PI / 2)
          : 0;
      const alpha = rotateArmed && this.state.hold.symmetric ? 0.35 : 1;
      this.drawPieceCenteredInRect(
        ctx,
        this.state.hold,
        holdContentRect,
        previewBlockSize * 0.92,
        alpha,
        spin,
      );
      if (rotateArmed && !this.state.hold.symmetric) {
        ctx.save();
        ctx.fillStyle = this.theme.accent;
        ctx.font = '700 12px Outfit, system-ui, sans-serif';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        ctx.fillText('↻', holdRect.x + holdRect.w - 5, holdRect.y + 14);
        ctx.restore();
      }
    } else if (!this.state.hold) {
      ctx.save();
      ctx.strokeStyle = this.theme.textMuted;
      ctx.globalAlpha = 0.28;
      ctx.lineWidth = 1.6;
      const cx = holdContentRect.x + holdContentRect.w / 2;
      const cy = holdContentRect.y + holdContentRect.h / 2;
      ctx.beginPath();
      ctx.moveTo(cx - 7, cy);
      ctx.lineTo(cx + 7, cy);
      ctx.moveTo(cx, cy - 7);
      ctx.lineTo(cx, cy + 7);
      ctx.stroke();
      ctx.restore();
    }

    // Hold footer state badge ("USADO" / "1x")
    ctx.save();
    ctx.font = '600 8.5px Outfit, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = this.state.holdUsedThisRound ? this.theme.danger : this.theme.textMuted;
    ctx.globalAlpha = this.state.holdUsedThisRound ? 0.85 : 0.65;
    ctx.fillText(
      this.state.holdUsedThisRound ? 'USADO' : '1x / rodada',
      holdRect.x + holdRect.w / 2,
      holdRect.y + holdRect.h - 4,
    );
    ctx.restore();
  }

  private drawParticlesAndTexts(ctx: CanvasRenderingContext2D): void {
    for (const p of this.particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;
      const half = p.size / 2;
      if (p.shape === 'square') {
        ctx.fillRect(-half, -half, p.size, p.size);
      } else if (p.shape === 'diamond') {
        ctx.beginPath();
        ctx.moveTo(0, -half * 1.15);
        ctx.lineTo(half * 1.15, 0);
        ctx.lineTo(0, half * 1.15);
        ctx.lineTo(-half * 1.15, 0);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(0, -half * 1.1);
        ctx.lineTo(half * 1.05, half * 0.9);
        ctx.lineTo(-half * 1.05, half * 0.9);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    for (const ft of this.floatingTexts) {
      const progress = 1 - ft.life / ft.maxLife;
      const alpha = progress < 0.7 ? 1 : Math.max(0, (1 - progress) / 0.3);
      const pop = progress < 0.14 ? 0.65 + (progress / 0.14) * 0.45 : 1.0;
      const fontSize = Math.round(19 * ft.scale * pop);

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${fontSize}px Outfit, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = this.theme.isDark ? 'rgba(8, 11, 16, 0.85)' : 'rgba(255, 255, 255, 0.92)';
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }

  private drawDraggedPiece(ctx: CanvasRenderingContext2D): void {
    if (!this.drag) return;
    const { cellSize, cellGap } = this.layout;
    const blockSize = cellSize * this.drag.visualScale;
    const gap = cellGap * this.drag.visualScale;
    const step = blockSize + gap;
    const pieceW = this.drag.piece.cols * step - gap;
    const pieceH = this.drag.piece.rows * step - gap;

    const cx = this.drag.pointerX;
    const cy = this.drag.pointerY + this.drag.offsetY;
    const startX = cx - pieceW / 2;
    const startY = cy - pieceH / 2;
    const style = this.theme.blocks[this.drag.piece.color];

    ctx.save();
    for (const [r, c] of this.drag.piece.cells) {
      const bx = startX + c * step;
      const by = startY + r * step;
      this.drawBlock(ctx, bx, by, blockSize, style, 0.95, true);
    }
    ctx.restore();
  }
}

export type { ColorId };
