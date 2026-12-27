import { registerSW } from 'virtual:pwa-register';
import { SoundEngine } from './game/audio';
import {
  createInitialGameState,
  holdTrayPiece,
  placePiece,
  usePulsePower,
  useRotatePower,
} from './game/engine';
import { haptics } from './game/haptics';
import { loadPersistedData, savePersistedData, type PersistedData } from './game/storage';
import { applyTheme, getNextThemeId, THEMES } from './game/themes';
import type { GameMode, GameState, PieceSource, PowerType } from './game/types';
import './style.css';
import { PrismaCanvasView } from './ui/canvasView';

function requireEl<T extends Element>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing required element #${id}`);
  return el as unknown as T;
}

const persisted: PersistedData = loadPersistedData();
let activePower: PowerType | null = null;
let bannerTimer: number | null = null;

const sound = new SoundEngine(persisted.soundEnabled);
let currentTheme = applyTheme(persisted.theme);

// Wake Web Audio pipeline immediately on very first user touch anywhere
const warmAudioOnce = () => sound.unlock();
window.addEventListener('pointerdown', warmAudioOnce, { capture: true, passive: true, once: true });
window.addEventListener('touchstart', warmAudioOnce, { capture: true, passive: true, once: true });

const btnMode = requireEl<HTMLButtonElement>('btn-mode');
const btnTheme = requireEl<HTMLButtonElement>('btn-theme');
const btnSound = requireEl<HTMLButtonElement>('btn-sound');
const iconSoundOn = requireEl<SVGElement>('icon-sound-on');
const iconSoundOff = requireEl<SVGElement>('icon-sound-off');
const btnRestart = requireEl<HTMLButtonElement>('btn-restart');

const scoreEl = requireEl<HTMLElement>('score-value');
const bestEl = requireEl<HTMLElement>('best-value');
const comboBadge = requireEl<HTMLElement>('combo-badge');

const energyTrack = requireEl<HTMLElement>('energy-track');
const energyFill = requireEl<HTMLElement>('energy-fill');
const energyLabel = requireEl<HTMLElement>('energy-label');
const btnPowerRotate = requireEl<HTMLButtonElement>('btn-power-rotate');
const btnPowerPulse = requireEl<HTMLButtonElement>('btn-power-pulse');

const statusBanner = requireEl<HTMLElement>('status-banner');
const statusBannerText = requireEl<HTMLElement>('status-banner-text');
const btnCancelPower = requireEl<HTMLButtonElement>('btn-cancel-power');

const modalGameOver = requireEl<HTMLElement>('modal-gameover');
const goScore = requireEl<HTMLElement>('go-score');
const goBest = requireEl<HTMLElement>('go-best');
const goLines = requireEl<HTMLElement>('go-lines');
const goMaxCombo = requireEl<HTMLElement>('go-max-combo');
const btnGoZen = requireEl<HTMLButtonElement>('btn-go-zen');
const btnGoRetry = requireEl<HTMLButtonElement>('btn-go-retry');

const modalRestart = requireEl<HTMLElement>('modal-restart');
const btnRestartCancel = requireEl<HTMLButtonElement>('btn-restart-cancel');
const btnRestartConfirm = requireEl<HTMLButtonElement>('btn-restart-confirm');

const canvas = requireEl<HTMLCanvasElement>('game-canvas');

// Memoized HUD snapshot so DOM nodes are only mutated when their value changes
const prevHud = {
  score: -1,
  best: -1,
  combo: -1,
  energy: -1,
  energyReady: false,
  energyInit: false,
  mode: '',
  theme: '',
  sound: null as boolean | null,
  gameover: null as boolean | null,
};

function getState(): GameState {
  return persisted.sessions[persisted.activeMode];
}

function setState(next: GameState): void {
  persisted.sessions[persisted.activeMode] = next;
  if (next.score > persisted.bestScores[persisted.activeMode]) {
    persisted.bestScores[persisted.activeMode] = next.score;
  }
  savePersistedData(persisted);
  view.setState(next);
  syncHUD(next);
}

function showTransientBanner(message: string, ms = 1600): void {
  if (bannerTimer !== null) {
    window.clearTimeout(bannerTimer);
    bannerTimer = null;
  }
  statusBannerText.textContent = message;
  btnCancelPower.classList.add('hidden');
  statusBanner.classList.add('transient');
  statusBanner.classList.remove('hidden');
  bannerTimer = window.setTimeout(() => {
    bannerTimer = null;
    if (activePower) {
      syncPowerBanner();
    } else {
      statusBanner.classList.add('hidden');
    }
  }, ms);
}

function syncPowerBanner(): void {
  if (bannerTimer !== null) {
    window.clearTimeout(bannerTimer);
    bannerTimer = null;
  }
  statusBanner.classList.remove('transient');
  if (activePower === 'rotate') {
    statusBannerText.textContent = 'Toque em uma peça para girar 90°';
    btnCancelPower.classList.remove('hidden');
    statusBanner.classList.remove('hidden');
  } else if (activePower === 'pulse') {
    statusBannerText.textContent = 'Toque no tabuleiro para limpar 3x3';
    btnCancelPower.classList.remove('hidden');
    statusBanner.classList.remove('hidden');
  } else {
    statusBanner.classList.add('hidden');
  }
}

function setActivePower(power: PowerType | null): void {
  activePower = power;
  view.setActivePower(power);
  const state = getState();
  const ready = state.energy >= 100 && state.status === 'playing';
  btnPowerRotate.classList.toggle('active', power === 'rotate' && ready);
  btnPowerRotate.setAttribute('aria-pressed', String(power === 'rotate' && ready));
  btnPowerPulse.classList.toggle('active', power === 'pulse' && ready);
  btnPowerPulse.setAttribute('aria-pressed', String(power === 'pulse' && ready));
  syncPowerBanner();
}

function syncHUD(state: GameState): void {
  if (prevHud.mode !== state.mode) {
    prevHud.mode = state.mode;
    btnMode.textContent = state.mode === 'classic' ? 'Clássico' : 'Zen';
  }

  if (prevHud.theme !== currentTheme.id) {
    prevHud.theme = currentTheme.id;
    btnTheme.textContent = currentTheme.shortLabel;
  }

  if (prevHud.sound !== persisted.soundEnabled) {
    prevHud.sound = persisted.soundEnabled;
    btnSound.setAttribute('aria-pressed', String(persisted.soundEnabled));
    iconSoundOn.classList.toggle('hidden', !persisted.soundEnabled);
    iconSoundOff.classList.toggle('hidden', persisted.soundEnabled);
  }

  if (prevHud.score !== state.score) {
    prevHud.score = state.score;
    scoreEl.textContent = state.score.toLocaleString('pt-BR');
  }

  const best = persisted.bestScores[state.mode];
  if (prevHud.best !== best) {
    prevHud.best = best;
    bestEl.textContent = best.toLocaleString('pt-BR');
  }

  if (prevHud.combo !== state.combo) {
    prevHud.combo = state.combo;
    if (state.combo >= 2) {
      comboBadge.textContent = `x${state.combo}`;
      comboBadge.classList.remove('hidden');
    } else {
      comboBadge.classList.add('hidden');
    }
  }

  const energy = Math.round(state.energy);
  const energyReady = energy >= 100 && state.status === 'playing';

  if (prevHud.energy !== energy || !prevHud.energyInit) {
    prevHud.energy = energy;
    energyFill.style.width = `${energy}%`;
    energyTrack.setAttribute('aria-valuenow', String(energy));
  }

  if (prevHud.energyReady !== energyReady || !prevHud.energyInit) {
    prevHud.energyReady = energyReady;
    energyTrack.classList.toggle('ready', energyReady);
    energyLabel.textContent = energyReady ? 'PRONTO ✦' : `${energy}%`;
    btnPowerRotate.disabled = !energyReady;
    btnPowerRotate.classList.toggle('ready', energyReady);
    btnPowerPulse.disabled = !energyReady;
    btnPowerPulse.classList.toggle('ready', energyReady);

    if (!energyReady && activePower !== null) {
      activePower = null;
      view.setActivePower(null);
      btnPowerRotate.classList.remove('active');
      btnPowerPulse.classList.remove('active');
      btnPowerRotate.setAttribute('aria-pressed', 'false');
      btnPowerPulse.setAttribute('aria-pressed', 'false');
      syncPowerBanner();
    }
  } else if (prevHud.energy !== energy && !energyReady) {
    energyLabel.textContent = `${energy}%`;
  }
  if (!energyReady && energyLabel.textContent !== `${energy}%`) {
    energyLabel.textContent = `${energy}%`;
  }
  prevHud.energyInit = true;

  const isGameOver = state.status === 'gameover' && state.mode === 'classic';
  if (prevHud.gameover !== isGameOver) {
    prevHud.gameover = isGameOver;
    if (isGameOver) {
      goScore.textContent = state.score.toLocaleString('pt-BR');
      goBest.textContent = persisted.bestScores.classic.toLocaleString('pt-BR');
      goLines.textContent = state.linesClearedTotal.toLocaleString('pt-BR');
      goMaxCombo.textContent = `x${state.maxCombo}`;
      modalGameOver.classList.remove('hidden');
    } else {
      modalGameOver.classList.add('hidden');
    }
  }
}

const view = new PrismaCanvasView(canvas, getState(), currentTheme, {
  onPickup: () => {
    sound.unlock();
    sound.playPickup();
    haptics.pickup();
  },

  onPlace: (source: PieceSource, row: number, col: number) => {
    sound.unlock();
    const res = placePiece(getState(), source, row, col);
    if (!res.placed) {
      sound.playInvalid();
      haptics.invalid();
      return;
    }

    setState(res.state);
    view.triggerPlacementPop(res.placedCells);

    const linesCleared = res.clearedRows.length + res.clearedCols.length;
    if (linesCleared > 0) {
      sound.playClear(linesCleared, res.state.combo);
      haptics.clear(linesCleared);
      view.triggerClearFX(
        res.clearedCells,
        linesCleared,
        res.callouts.filter((c) => !c.includes('ZEN')),
        res.pointsEarned,
        'clear',
        res.clearedRows,
        res.clearedCols,
      );
    } else {
      sound.playPlace();
      haptics.place();
    }

    if (res.powerJustBecameReady) {
      sound.playPowerReady();
    }

    if (res.zenReliefTriggered) {
      sound.playZenRelief();
      haptics.zen();
      view.triggerClearFX(res.zenReliefCells, 0, ['BRISA ZEN ✦'], 0, 'zen');
    }

    if (res.state.status === 'gameover') {
      sound.playGameOver();
      haptics.gameOver();
    }
  },

  onHold: (trayIndex: number) => {
    sound.unlock();
    const res = holdTrayPiece(getState(), trayIndex);
    if (!res.changed) {
      sound.playInvalid();
      haptics.invalid();
      if (res.rejectedReason === 'already_used') {
        showTransientBanner('Reserva usada nesta rodada.');
        view.triggerHoldPulse();
      }
      return;
    }

    setState(res.state);
    sound.playHold();
    haptics.hold();
    view.triggerHoldPulse();

    if (res.zenReliefTriggered) {
      sound.playZenRelief();
      haptics.zen();
      view.triggerClearFX(res.zenReliefCells, 0, ['BRISA ZEN ✦'], 0, 'zen');
    }

    if (res.state.status === 'gameover') {
      sound.playGameOver();
      haptics.gameOver();
    }
  },

  onInvalidDrop: () => {
    sound.unlock();
    sound.playInvalid();
    haptics.invalid();
  },

  onRotateTarget: (target: PieceSource) => {
    sound.unlock();
    const res = useRotatePower(getState(), target);
    if (!res.rotated) {
      sound.playInvalid();
      haptics.invalid();
      if (res.reason === 'symmetric') {
        showTransientBanner('Peça simétrica (energia preservada).');
      }
      return;
    }

    setActivePower(null);
    setState(res.state);
    sound.playRotate();
    haptics.power();
    view.triggerRotateSpin(target);
    view.triggerCenterCallout('GIRADO!', currentTheme.accent);

    if (res.zenReliefTriggered) {
      sound.playZenRelief();
      haptics.zen();
      view.triggerClearFX(res.zenReliefCells, 0, ['BRISA ZEN ✦'], 0, 'zen');
    }
  },

  onPulseTarget: (row: number, col: number) => {
    sound.unlock();
    const res = usePulsePower(getState(), row, col);
    if (!res.activated) {
      sound.playInvalid();
      haptics.invalid();
      return;
    }

    setActivePower(null);
    setState(res.state);
    sound.playPulse();
    haptics.power();
    view.triggerClearFX(
      res.clearedCells,
      2,
      res.callouts.filter((c) => !c.includes('ZEN')),
      res.pointsEarned,
      'pulse',
    );

    if (res.zenReliefTriggered) {
      sound.playZenRelief();
      haptics.zen();
      view.triggerClearFX(res.zenReliefCells, 0, ['BRISA ZEN ✦'], 0, 'zen');
    }
  },
});

function switchMode(nextMode: GameMode): void {
  sound.unlock();
  setActivePower(null);
  persisted.activeMode = nextMode;
  savePersistedData(persisted);
  view.setState(getState());
  syncHUD(getState());
  showTransientBanner(`Modo ${nextMode === 'classic' ? 'Clássico' : 'Zen'}`, 1200);
}

function restartCurrentMode(): void {
  sound.unlock();
  setActivePower(null);
  modalRestart.classList.add('hidden');
  modalGameOver.classList.add('hidden');
  const fresh = createInitialGameState(persisted.activeMode);
  setState(fresh);
  sound.playPickup();
}

btnMode.addEventListener('click', () => {
  switchMode(persisted.activeMode === 'classic' ? 'zen' : 'classic');
});

btnTheme.addEventListener('click', () => {
  sound.unlock();
  const nextThemeId = getNextThemeId(persisted.theme);
  persisted.theme = nextThemeId;
  currentTheme = applyTheme(nextThemeId);
  view.setTheme(currentTheme);
  savePersistedData(persisted);
  syncHUD(getState());
  showTransientBanner(THEMES[nextThemeId].label, 1100);
});

btnSound.addEventListener('click', () => {
  sound.unlock();
  persisted.soundEnabled = !persisted.soundEnabled;
  sound.setEnabled(persisted.soundEnabled);
  savePersistedData(persisted);
  syncHUD(getState());
  if (persisted.soundEnabled) sound.playPickup();
});

btnRestart.addEventListener('click', () => {
  sound.unlock();
  const state = getState();
  if (state.score === 0 && state.linesClearedTotal === 0) {
    restartCurrentMode();
    return;
  }
  modalRestart.classList.remove('hidden');
});

btnRestartCancel.addEventListener('click', () => {
  modalRestart.classList.add('hidden');
});

btnRestartConfirm.addEventListener('click', restartCurrentMode);

btnPowerRotate.addEventListener('click', () => {
  sound.unlock();
  if (getState().energy < 100) return;
  setActivePower(activePower === 'rotate' ? null : 'rotate');
});

btnPowerPulse.addEventListener('click', () => {
  sound.unlock();
  if (getState().energy < 100) return;
  setActivePower(activePower === 'pulse' ? null : 'pulse');
});

btnCancelPower.addEventListener('click', () => {
  setActivePower(null);
});

btnGoRetry.addEventListener('click', restartCurrentMode);
btnGoZen.addEventListener('click', () => {
  modalGameOver.classList.add('hidden');
  switchMode('zen');
});

window.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    savePersistedData(persisted);
  }
});
window.addEventListener('pagehide', () => savePersistedData(persisted));

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (activePower) setActivePower(null);
    modalRestart.classList.add('hidden');
  }
});

// Initial paint
syncHUD(getState());

// Register PWA service worker
registerSW({ immediate: true });
