import { registerSW } from 'virtual:pwa-register';
import { SoundEngine } from './game/audio';
import { getTodayDateKey } from './game/daily';
import {
  canUseSecondChance,
  createInitialGameState,
  holdTrayPiece,
  placePiece,
  PULSE_ENERGY_COST,
  ROTATE_ENERGY_COST,
  usePulsePower,
  useRotatePower,
  useSecondChance,
} from './game/engine';
import { haptics, setHapticsEnabled } from './game/haptics';
import {
  checkMeritThemeUnlocks,
  getEffectiveDailyStreak,
  loadPersistedData,
  recordDailyVictory,
  savePersistedData,
  type PersistedData,
} from './game/storage';
import { ALL_THEMES_ORDER, applyTheme, THEME_UNLOCK_RULES, THEMES } from './game/themes';
import type { GameMode, GameState, PieceSource, PowerType, ThemeId } from './game/types';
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
let unlockToastTimer: number | null = null;
let gameOverModalTimer: number | null = null;
let restartArmedTimer: number | null = null;
let restartArmed = false;

// Rolling count-up score animation state (only runs while animating)
let displayedScore = persisted.sessions[persisted.activeMode].score;
let scoreAnimFrom = displayedScore;
let scoreAnimTo = displayedScore;
let scoreAnimStart = 0;
let scoreAnimRaf: number | null = null;

// Mid-game record celebration guard (fires once per surpassed best)
let recordCelebratedThisRun = false;
let recordRunBaseline = persisted.bestScores[persisted.activeMode];

const sound = new SoundEngine(persisted.soundEnabled);
setHapticsEnabled(persisted.vibrationEnabled);
let currentTheme = applyTheme(persisted.theme);

const warmAudioOnce = () => sound.unlock();
window.addEventListener('pointerdown', warmAudioOnce, { capture: true, passive: true, once: true });
window.addEventListener('touchstart', warmAudioOnce, { capture: true, passive: true, once: true });

// Ultra-clean top HUD refs
const scoreEl = requireEl<HTMLElement>('score-value');
const comboBadge = requireEl<HTMLElement>('combo-badge');
const streakPips = requireEl<HTMLElement>('streak-pips');
const pipEls = Array.from(streakPips.querySelectorAll('.pip'));
const recordPill = requireEl<HTMLElement>('record-pill');
const bestEl = requireEl<HTMLElement>('best-value');
const dailyChip = requireEl<HTMLElement>('daily-chip');
const dailyChipText = requireEl<HTMLElement>('daily-chip-text');
const btnMenu = requireEl<HTMLButtonElement>('btn-menu');

// Bottom tactical strip refs
const energyTrack = requireEl<HTMLElement>('energy-track');
const energyFill = requireEl<HTMLElement>('energy-fill');
const energyLabel = requireEl<HTMLElement>('energy-label');
const btnPowerRotate = requireEl<HTMLButtonElement>('btn-power-rotate');
const btnPowerPulse = requireEl<HTMLButtonElement>('btn-power-pulse');

const statusBanner = requireEl<HTMLElement>('status-banner');
const statusBannerText = requireEl<HTMLElement>('status-banner-text');
const btnCancelPower = requireEl<HTMLButtonElement>('btn-cancel-power');
const unlockToast = requireEl<HTMLElement>('unlock-toast');

// Unified Menu Modal refs
const modalMenu = requireEl<HTMLElement>('modal-menu');
const btnMenuClose = requireEl<HTMLButtonElement>('btn-menu-close');
const modeButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.mode-btn'));
const menuDailyBadge = requireEl<HTMLElement>('menu-daily-badge');
const btnToggleSound = requireEl<HTMLButtonElement>('btn-toggle-sound');
const prefSoundState = requireEl<HTMLElement>('pref-sound-state');
const btnToggleVibration = requireEl<HTMLButtonElement>('btn-toggle-vibration');
const prefVibrationState = requireEl<HTMLElement>('pref-vibration-state');
const themesList = requireEl<HTMLElement>('themes-list');
const stBestClassic = requireEl<HTMLElement>('st-best-classic');
const stMaxCombo = requireEl<HTMLElement>('st-max-combo');
const stTotalLines = requireEl<HTMLElement>('st-total-lines');
const stAllClears = requireEl<HTMLElement>('st-all-clears');
const stDailyStreak = requireEl<HTMLElement>('st-daily-streak');
const btnMenuRestart = requireEl<HTMLButtonElement>('btn-menu-restart');

// Game Over Modal refs
const modalGameOver = requireEl<HTMLElement>('modal-gameover');
const goSubtitle = requireEl<HTMLElement>('gameover-subtitle');
const goScore = requireEl<HTMLElement>('go-score');
const goBest = requireEl<HTMLElement>('go-best');
const goLines = requireEl<HTMLElement>('go-lines');
const goMaxCombo = requireEl<HTMLElement>('go-max-combo');
const btnGoSurvive = requireEl<HTMLButtonElement>('btn-go-survive');
const btnGoShare = requireEl<HTMLButtonElement>('btn-go-share');
const btnGoZen = requireEl<HTMLButtonElement>('btn-go-zen');
const btnGoRetry = requireEl<HTMLButtonElement>('btn-go-retry');

// Daily Victory Modal refs
const modalDailyWin = requireEl<HTMLElement>('modal-daily-win');
const dwSubtitle = requireEl<HTMLElement>('daily-win-subtitle');
const dwStreak = requireEl<HTMLElement>('dw-streak');
const dwScore = requireEl<HTMLElement>('dw-score');
const btnDwShare = requireEl<HTMLButtonElement>('btn-dw-share');
const btnDwClassic = requireEl<HTMLButtonElement>('btn-dw-classic');
const btnDwClose = requireEl<HTMLButtonElement>('btn-dw-close');

const canvas = requireEl<HTMLCanvasElement>('game-canvas');

const MODE_LABELS: Record<GameMode, string> = {
  classic: 'Clássico',
  zen: 'Zen',
  daily: 'Diário',
};

const prevHud = {
  score: -1,
  best: -1,
  combo: -1,
  comboMovesLeft: -1,
  energy: -1,
  rotateReady: false,
  pulseReady: false,
  energyInit: false,
  dailyKey: '',
  status: '',
};

function getState(): GameState {
  return persisted.sessions[persisted.activeMode];
}

function clearPendingGameOverTimer(): void {
  if (gameOverModalTimer !== null) {
    window.clearTimeout(gameOverModalTimer);
    gameOverModalTimer = null;
  }
}

function formatDaysLabel(days: number): string {
  return days === 1 ? '1 dia' : `${days} dias`;
}

function animateScoreTo(target: number, instant = false): void {
  if (scoreAnimRaf !== null) {
    cancelAnimationFrame(scoreAnimRaf);
    scoreAnimRaf = null;
  }
  if (instant || target <= displayedScore) {
    displayedScore = target;
    scoreEl.textContent = target.toLocaleString('pt-BR');
    return;
  }
  scoreAnimFrom = displayedScore;
  scoreAnimTo = target;
  scoreAnimStart = performance.now();
  const duration = 220;
  const tick = (now: number) => {
    const t = Math.min(1, (now - scoreAnimStart) / duration);
    const ease = 1 - (1 - t) * (1 - t) * (1 - t);
    displayedScore = Math.round(scoreAnimFrom + (scoreAnimTo - scoreAnimFrom) * ease);
    scoreEl.textContent = displayedScore.toLocaleString('pt-BR');
    if (t < 1) {
      scoreAnimRaf = requestAnimationFrame(tick);
    } else {
      scoreAnimRaf = null;
    }
  };
  scoreAnimRaf = requestAnimationFrame(tick);
}

function triggerRecordCelebration(): void {
  sound.playNewRecord();
  haptics.record();
  recordPill.classList.remove('record-celebrate');
  void recordPill.offsetWidth;
  recordPill.classList.add('record-celebrate');
  showUnlockToast('👑 Novo Recorde!');
}

function showUnlockToast(message: string): void {
  if (unlockToastTimer !== null) {
    window.clearTimeout(unlockToastTimer);
    unlockToastTimer = null;
  }
  unlockToast.textContent = message;
  unlockToast.classList.remove('hidden');
  unlockToastTimer = window.setTimeout(() => {
    unlockToastTimer = null;
    unlockToast.classList.add('hidden');
  }, 3000);
}

function handleMeritUnlocks(
  state: GameState,
  opts?: { allClear?: boolean; dailyWon?: boolean },
): void {
  const newlyUnlocked = checkMeritThemeUnlocks(persisted, state, opts);
  if (newlyUnlocked.length > 0) {
    savePersistedData(persisted);
    const names = newlyUnlocked.map((id) => THEMES[id].label).join(' • ');
    showUnlockToast(`✦ Tema desbloqueado: ${names}`);
  }
}

function buildShareText(state: GameState): string {
  const modeLabel = MODE_LABELS[state.mode];
  const header =
    state.mode === 'daily' && state.dailyDate
      ? `💎 PRISMA — Diário ${state.dailyDate}`
      : `💎 PRISMA — ${modeLabel}`;
  const lines = [
    header,
    `🏆 ${state.score.toLocaleString('pt-BR')} pts`,
    `🔥 Combo Máx: x${state.maxCombo} | 🧱 ${state.linesClearedTotal} linhas`,
  ];
  if (state.mode === 'daily') {
    const streak = getEffectiveDailyStreak(persisted.daily);
    if (state.status === 'victory') {
      lines.push(`✅ Desafio concluído (${formatDaysLabel(streak)} seguidos)`);
    } else if (state.dailyObjective) {
      lines.push(`🎯 ${state.dailyObjective.label}: ${state.dailyObjective.current}/${state.dailyObjective.target}`);
    }
  }
  const shareUrl =
    typeof window !== 'undefined' &&
    window.location.protocol.startsWith('http') &&
    !window.location.hostname.includes('localhost') &&
    window.location.hostname !== '127.0.0.1'
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://fetozzini.github.io/prisma/';
  lines.push(shareUrl);
  return lines.join('\n');
}

async function copyShareResult(button: HTMLButtonElement): Promise<void> {
  const text = buildShareText(getState());
  let copied = false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      copied = true;
    }
  } catch {
    copied = false;
  }
  if (!copied) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    document.body.removeChild(ta);
  }
  const orig = button.textContent ?? '📋 Copiar Resultado';
  button.textContent = copied ? '✓ Resultado copiado!' : 'Erro ao copiar';
  button.classList.toggle('copied', copied);
  window.setTimeout(() => {
    button.textContent = orig;
    button.classList.remove('copied');
  }, 1900);
}

function openGameOverModal(state: GameState): void {
  goSubtitle.textContent =
    state.mode === 'daily'
      ? 'Sem encaixes disponíveis no Desafio Diário.'
      : 'Sem encaixes disponíveis nesta rodada.';
  goScore.textContent = state.score.toLocaleString('pt-BR');
  goBest.textContent = persisted.bestScores[state.mode].toLocaleString('pt-BR');
  goLines.textContent = state.linesClearedTotal.toLocaleString('pt-BR');
  goMaxCombo.textContent = `x${state.maxCombo}`;
  btnGoSurvive.classList.toggle('hidden', !canUseSecondChance(state));
  modalGameOver.classList.remove('hidden');
}

function scheduleGameOverModal(): void {
  clearPendingGameOverTimer();
  view.triggerGameOverCascade();
  gameOverModalTimer = window.setTimeout(() => {
    gameOverModalTimer = null;
    const current = getState();
    if (current.status === 'gameover') {
      openGameOverModal(current);
    }
  }, 430);
}

function openDailyVictoryModal(state: GameState): void {
  const streak = getEffectiveDailyStreak(persisted.daily);
  dwSubtitle.textContent = state.dailyObjective
    ? `${state.dailyObjective.label} — concluído!`
    : 'Objetivo do dia alcançado!';
  dwStreak.textContent = formatDaysLabel(streak);
  dwScore.textContent = state.score.toLocaleString('pt-BR');
  modalDailyWin.classList.remove('hidden');
}

function setState(next: GameState, delayGameOver = false): void {
  const prev = persisted.sessions[persisted.activeMode];
  const mode = persisted.activeMode;
  persisted.sessions[mode] = next;

  const beatRecordMidGame =
    mode !== 'zen' &&
    recordRunBaseline > 0 &&
    !recordCelebratedThisRun &&
    next.score > recordRunBaseline;

  if (next.score > persisted.bestScores[mode]) {
    persisted.bestScores[mode] = next.score;
  }
  if (beatRecordMidGame) {
    recordCelebratedThisRun = true;
    triggerRecordCelebration();
  }
  if (next.maxCombo > persisted.stats.maxComboEver) {
    persisted.stats.maxComboEver = next.maxCombo;
  }
  savePersistedData(persisted);
  view.setState(next);
  syncHUD(next, delayGameOver && prev.status !== 'gameover' && next.status === 'gameover');
}

function showTransientBanner(message: string, ms = 1400): void {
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
    statusBannerText.textContent = 'Toque em uma peça para girar 90° (ou fora p/ cancelar)';
    btnCancelPower.classList.remove('hidden');
    statusBanner.classList.remove('hidden');
  } else if (activePower === 'pulse') {
    statusBannerText.textContent = 'Toque no grid p/ Pulso 3x3 (ou fora p/ cancelar)';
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
  const rotateAllowed = state.energy >= ROTATE_ENERGY_COST && state.status === 'playing';
  const pulseAllowed = state.energy >= PULSE_ENERGY_COST && state.status === 'playing';
  btnPowerRotate.classList.toggle('active', power === 'rotate' && rotateAllowed);
  btnPowerRotate.setAttribute('aria-pressed', String(power === 'rotate' && rotateAllowed));
  btnPowerPulse.classList.toggle('active', power === 'pulse' && pulseAllowed);
  btnPowerPulse.setAttribute('aria-pressed', String(power === 'pulse' && pulseAllowed));
  syncPowerBanner();
}

function syncHUD(state: GameState, delayGameOver = false): void {
  if (prevHud.score !== state.score) {
    const isInitial = prevHud.score === -1;
    prevHud.score = state.score;
    animateScoreTo(state.score, isInitial);
  }

  const best = persisted.bestScores[state.mode];
  if (prevHud.best !== best) {
    prevHud.best = best;
    bestEl.textContent = best.toLocaleString('pt-BR');
  }

  if (prevHud.combo !== state.combo || prevHud.comboMovesLeft !== state.comboMovesLeft) {
    prevHud.combo = state.combo;
    prevHud.comboMovesLeft = state.comboMovesLeft;
    if (state.combo >= 2) {
      comboBadge.textContent = `x${state.combo}`;
      comboBadge.classList.remove('hidden');
    } else {
      comboBadge.classList.add('hidden');
    }
    const activeCount = state.combo > 0 ? state.comboMovesLeft : 0;
    for (let i = 0; i < pipEls.length; i++) {
      pipEls[i].classList.toggle('active', i < activeCount);
    }
  }

  const dailyKey =
    state.mode === 'daily' && state.dailyObjective
      ? `${state.dailyObjective.current}|${state.dailyObjective.target}|${state.status}|${persisted.daily.lastCompletedDate === getTodayDateKey()}`
      : '';
  if (prevHud.dailyKey !== dailyKey) {
    prevHud.dailyKey = dailyKey;
    if (state.mode === 'daily' && state.dailyObjective) {
      const done =
        state.status === 'victory' ||
        persisted.daily.lastCompletedDate === getTodayDateKey();
      dailyChip.classList.remove('hidden');
      dailyChip.classList.toggle('completed', done);
      dailyChipText.textContent = done
        ? '✓ Diário'
        : `🎯 ${state.dailyObjective.current}/${state.dailyObjective.target}`;
    } else {
      dailyChip.classList.add('hidden');
    }
  }

  const energy = Math.round(state.energy);
  const rotateReady = energy >= ROTATE_ENERGY_COST && state.status === 'playing';
  const pulseReady = energy >= PULSE_ENERGY_COST && state.status === 'playing';

  if (prevHud.energy !== energy || !prevHud.energyInit) {
    prevHud.energy = energy;
    energyFill.style.width = `${energy}%`;
    energyTrack.setAttribute('aria-valuenow', String(energy));
    energyLabel.textContent = pulseReady ? 'MÁX ✦' : `${energy}%`;
  }

  if (
    prevHud.rotateReady !== rotateReady ||
    prevHud.pulseReady !== pulseReady ||
    !prevHud.energyInit
  ) {
    prevHud.rotateReady = rotateReady;
    prevHud.pulseReady = pulseReady;
    energyTrack.classList.toggle('ready', pulseReady);
    energyLabel.textContent = pulseReady ? 'MÁX ✦' : `${energy}%`;
    btnPowerRotate.disabled = !rotateReady;
    btnPowerRotate.classList.toggle('ready', rotateReady);
    btnPowerPulse.disabled = !pulseReady;
    btnPowerPulse.classList.toggle('ready', pulseReady);

    if (activePower === 'rotate' && !rotateReady) setActivePower(null);
    if (activePower === 'pulse' && !pulseReady) setActivePower(null);
  }
  prevHud.energyInit = true;

  if (prevHud.status !== state.status) {
    prevHud.status = state.status;
    if (state.status === 'gameover' && (state.mode === 'classic' || state.mode === 'daily')) {
      modalDailyWin.classList.add('hidden');
      if (delayGameOver) {
        scheduleGameOverModal();
      } else {
        view.triggerGameOverCascade();
        openGameOverModal(state);
      }
    } else {
      clearPendingGameOverTimer();
      modalGameOver.classList.add('hidden');
      if (state.status === 'victory' && state.mode === 'daily') {
        openDailyVictoryModal(state);
      } else {
        modalDailyWin.classList.add('hidden');
      }
    }
  }
}

function resetRestartArm(): void {
  restartArmed = false;
  if (restartArmedTimer !== null) {
    window.clearTimeout(restartArmedTimer);
    restartArmedTimer = null;
  }
  btnMenuRestart.textContent = 'Reiniciar partida';
  btnMenuRestart.classList.remove('armed');
}

function renderMenuContents(): void {
  for (const btn of modeButtons) {
    const m = btn.dataset.mode as GameMode;
    btn.classList.toggle('active', m === persisted.activeMode);
  }
  menuDailyBadge.classList.toggle(
    'hidden',
    persisted.daily.lastCompletedDate !== getTodayDateKey(),
  );

  btnToggleSound.setAttribute('aria-pressed', String(persisted.soundEnabled));
  prefSoundState.textContent = persisted.soundEnabled ? 'Ligado' : 'Desligado';

  btnToggleVibration.setAttribute('aria-pressed', String(persisted.vibrationEnabled));
  prefVibrationState.textContent = persisted.vibrationEnabled ? 'Ligada' : 'Desligada';

  stBestClassic.textContent = persisted.bestScores.classic.toLocaleString('pt-BR');
  stMaxCombo.textContent = `x${persisted.stats.maxComboEver}`;
  stTotalLines.textContent = persisted.stats.totalLinesCleared.toLocaleString('pt-BR');
  stAllClears.textContent = persisted.stats.totalAllClears.toLocaleString('pt-BR');
  stDailyStreak.textContent = formatDaysLabel(getEffectiveDailyStreak(persisted.daily));

  themesList.innerHTML = '';
  for (const id of ALL_THEMES_ORDER) {
    const t = THEMES[id];
    const unlocked = persisted.unlockedThemes.includes(id);
    const active = persisted.theme === id;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `theme-chip${active ? ' active' : ''}${unlocked ? '' : ' locked'}`;
    btn.disabled = !unlocked;

    const top = document.createElement('div');
    top.className = 'theme-chip-top';
    const nameSpan = document.createElement('span');
    nameSpan.textContent = unlocked ? `${active ? '✓ ' : ''}${t.label}` : `🔒 ${t.label}`;
    top.appendChild(nameSpan);

    const swatches = document.createElement('span');
    swatches.className = 'theme-swatches';
    for (let c = 0; c < 3; c++) {
      const sw = document.createElement('span');
      sw.className = 'theme-swatch';
      sw.style.backgroundColor = t.blocks[c as 0 | 1 | 2].base;
      swatches.appendChild(sw);
    }
    top.appendChild(swatches);
    btn.appendChild(top);

    const rule = THEME_UNLOCK_RULES[id];
    if (!unlocked && rule) {
      const ruleEl = document.createElement('span');
      ruleEl.className = 'theme-chip-rule';
      ruleEl.textContent = rule;
      btn.appendChild(ruleEl);
    }

    if (unlocked) {
      btn.addEventListener('click', () => {
        selectTheme(id);
        renderMenuContents();
      });
    }

    themesList.appendChild(btn);
  }
}

function openMenuModal(): void {
  sound.unlock();
  setActivePower(null);
  resetRestartArm();
  renderMenuContents();
  modalMenu.classList.remove('hidden');
}

function closeMenuModal(): void {
  resetRestartArm();
  modalMenu.classList.add('hidden');
}

function selectTheme(themeId: ThemeId): void {
  if (!persisted.unlockedThemes.includes(themeId)) return;
  persisted.theme = themeId;
  currentTheme = applyTheme(themeId);
  view.setTheme(currentTheme);
  savePersistedData(persisted);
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

    const linesCleared = res.clearedRows.length + res.clearedCols.length;
    if (linesCleared > 0) persisted.stats.totalLinesCleared += linesCleared;
    if (res.allClear) persisted.stats.totalAllClears += 1;
    if (res.gemsCleared > 0) persisted.stats.totalGemsCollected += res.gemsCleared;
    if (res.dailyJustCompleted) recordDailyVictory(persisted);

    setState(res.state, true);
    view.triggerPlacementPop(res.placedCells);

    if (linesCleared > 0) {
      sound.playClear(linesCleared, res.state.combo);
      haptics.clear(linesCleared);
      view.triggerClearFX(
        res.clearedCells,
        linesCleared,
        res.state.combo,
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

    if (res.gemsCleared > 0) sound.playGemCollect();
    if (res.powerJustBecameReady && !res.dailyJustCompleted) sound.playPowerReady();

    if (res.zenReliefTriggered) {
      sound.playZenRelief();
      haptics.zen();
      view.triggerClearFX(res.zenReliefCells, 0, 0, ['BRISA ZEN ✦'], 0, 'zen');
    }

    handleMeritUnlocks(res.state, {
      allClear: res.allClear,
      dailyWon: res.dailyJustCompleted,
    });

    if (res.dailyJustCompleted) {
      sound.playDailyComplete();
      haptics.power();
    } else if (res.state.status === 'gameover') {
      sound.playGameOverCascade();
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
        showTransientBanner('Reserva já usada nesta rodada.');
        view.triggerHoldPulse();
      }
      return;
    }

    setState(res.state, true);
    sound.playHold();
    haptics.hold();
    view.triggerHoldPulse();

    if (res.zenReliefTriggered) {
      sound.playZenRelief();
      haptics.zen();
      view.triggerClearFX(res.zenReliefCells, 0, 0, ['BRISA ZEN ✦'], 0, 'zen');
    }

    if (res.state.status === 'gameover') {
      sound.playGameOverCascade();
      haptics.gameOver();
    }
  },

  onInvalidDrop: () => {
    sound.unlock();
    sound.playInvalid();
    haptics.invalid();
  },

  onBlockedPiece: () => {
    sound.unlock();
    sound.playInvalid();
    haptics.invalid();
  },

  onCleanCancel: () => {
    // Silent elastic snap back when returned to dock/outside grid
  },

  onCancelPower: () => {
    setActivePower(null);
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
    setState(res.state, true);
    sound.playRotate();
    haptics.power();
    view.triggerRotateSpin(target);
    view.triggerCenterCallout('GIRADO!', currentTheme.accent);

    if (res.zenReliefTriggered) {
      sound.playZenRelief();
      haptics.zen();
      view.triggerClearFX(res.zenReliefCells, 0, 0, ['BRISA ZEN ✦'], 0, 'zen');
    }

    if (res.state.status === 'gameover') {
      sound.playGameOverCascade();
      haptics.gameOver();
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
    setState(res.state, true);
    sound.playPulse();
    haptics.power();
    view.triggerClearFX(
      res.clearedCells,
      2,
      res.state.combo,
      res.callouts.filter((c) => !c.includes('ZEN')),
      res.pointsEarned,
      'pulse',
    );

    if (res.zenReliefTriggered) {
      sound.playZenRelief();
      haptics.zen();
      view.triggerClearFX(res.zenReliefCells, 0, 0, ['BRISA ZEN ✦'], 0, 'zen');
    }

    if (res.state.status === 'gameover') {
      sound.playGameOverCascade();
      haptics.gameOver();
    }
  },
});

function switchMode(nextMode: GameMode): void {
  sound.unlock();
  setActivePower(null);
  clearPendingGameOverTimer();
  persisted.activeMode = nextMode;
  if (nextMode === 'daily') {
    const todayKey = getTodayDateKey();
    if (persisted.sessions.daily.dailyDate !== todayKey) {
      persisted.sessions.daily = createInitialGameState('daily');
    }
  }
  recordRunBaseline = persisted.bestScores[nextMode];
  recordCelebratedThisRun = false;
  savePersistedData(persisted);
  view.clearGameOverCascade();
  prevHud.status = '';
  prevHud.dailyKey = '__force__';
  prevHud.score = -1;
  view.setState(getState());
  syncHUD(getState());
  showTransientBanner(`Modo ${MODE_LABELS[nextMode]}`, 1200);
}

function restartCurrentMode(): void {
  sound.unlock();
  setActivePower(null);
  clearPendingGameOverTimer();
  closeMenuModal();
  modalGameOver.classList.add('hidden');
  modalDailyWin.classList.add('hidden');
  view.clearGameOverCascade();
  persisted.stats.gamesPlayed += 1;
  recordRunBaseline = persisted.bestScores[persisted.activeMode];
  recordCelebratedThisRun = false;
  prevHud.status = '';
  prevHud.dailyKey = '__force__';
  prevHud.score = -1;
  const fresh = createInitialGameState(persisted.activeMode);
  setState(fresh);
  sound.playPickup();
}

// Menu controls
btnMenu.addEventListener('click', openMenuModal);
btnMenuClose.addEventListener('click', closeMenuModal);
modalMenu.addEventListener('click', (e) => {
  if (e.target === modalMenu) closeMenuModal();
});

for (const btn of modeButtons) {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.mode as GameMode;
    switchMode(mode);
    renderMenuContents();
    closeMenuModal();
  });
}

btnToggleSound.addEventListener('click', () => {
  sound.unlock();
  persisted.soundEnabled = !persisted.soundEnabled;
  sound.setEnabled(persisted.soundEnabled);
  savePersistedData(persisted);
  renderMenuContents();
  if (persisted.soundEnabled) sound.playPickup();
});

btnToggleVibration.addEventListener('click', () => {
  persisted.vibrationEnabled = !persisted.vibrationEnabled;
  setHapticsEnabled(persisted.vibrationEnabled);
  savePersistedData(persisted);
  renderMenuContents();
  if (persisted.vibrationEnabled) haptics.pickup();
});

btnMenuRestart.addEventListener('click', () => {
  sound.unlock();
  const state = getState();
  if (state.score === 0 && state.linesClearedTotal === 0) {
    restartCurrentMode();
    return;
  }
  if (!restartArmed) {
    restartArmed = true;
    btnMenuRestart.textContent = 'Toque novamente para confirmar';
    btnMenuRestart.classList.add('armed');
    restartArmedTimer = window.setTimeout(resetRestartArm, 3000);
    return;
  }
  restartCurrentMode();
});

// Power buttons (tap again to cancel cleanly without spending energy)
btnPowerRotate.addEventListener('click', () => {
  sound.unlock();
  if (getState().energy < ROTATE_ENERGY_COST) return;
  setActivePower(activePower === 'rotate' ? null : 'rotate');
});

btnPowerPulse.addEventListener('click', () => {
  sound.unlock();
  if (getState().energy < PULSE_ENERGY_COST) return;
  setActivePower(activePower === 'pulse' ? null : 'pulse');
});

btnCancelPower.addEventListener('click', () => setActivePower(null));

// Game Over & Daily Victory controls
btnGoSurvive.addEventListener('click', () => {
  sound.unlock();
  const res = useSecondChance(getState());
  if (!res.activated) return;
  clearPendingGameOverTimer();
  modalGameOver.classList.add('hidden');
  view.clearGameOverCascade();
  prevHud.status = '';
  setState(res.state);
  sound.playSecondChance();
  haptics.power();
  view.triggerClearFX(res.clearedCells, 3, res.state.combo, res.callouts, 0, 'revive');
});

btnGoShare.addEventListener('click', () => void copyShareResult(btnGoShare));
btnDwShare.addEventListener('click', () => void copyShareResult(btnDwShare));

btnGoRetry.addEventListener('click', restartCurrentMode);
btnGoZen.addEventListener('click', () => {
  modalGameOver.classList.add('hidden');
  switchMode('zen');
});

btnDwClose.addEventListener('click', () => modalDailyWin.classList.add('hidden'));
btnDwClassic.addEventListener('click', () => {
  modalDailyWin.classList.add('hidden');
  switchMode('classic');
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
    closeMenuModal();
  }
});

// Initial paint
syncHUD(getState());

// Register PWA service worker
registerSW({ immediate: true });
