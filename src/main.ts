import { registerSW } from 'virtual:pwa-register';
import { SoundEngine } from './game/audio';
import { getTodayDateKey } from './game/daily';
import {
  canUseSecondChance,
  createInitialGameState,
  holdTrayPiece,
  placePiece,
  usePulsePower,
  useRotatePower,
  useSecondChance,
} from './game/engine';
import { haptics } from './game/haptics';
import {
  checkMeritThemeUnlocks,
  getEffectiveDailyStreak,
  loadPersistedData,
  recordDailyVictory,
  savePersistedData,
  type PersistedData,
} from './game/storage';
import {
  ALL_THEMES_ORDER,
  applyTheme,
  getNextThemeId,
  THEME_UNLOCK_RULES,
  THEMES,
} from './game/themes';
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

const sound = new SoundEngine(persisted.soundEnabled);
let currentTheme = applyTheme(persisted.theme);

const warmAudioOnce = () => sound.unlock();
window.addEventListener('pointerdown', warmAudioOnce, { capture: true, passive: true, once: true });
window.addEventListener('touchstart', warmAudioOnce, { capture: true, passive: true, once: true });

const btnMode = requireEl<HTMLButtonElement>('btn-mode');
const btnTheme = requireEl<HTMLButtonElement>('btn-theme');
const btnStats = requireEl<HTMLButtonElement>('btn-stats');
const btnSound = requireEl<HTMLButtonElement>('btn-sound');
const iconSoundOn = requireEl<SVGElement>('icon-sound-on');
const iconSoundOff = requireEl<SVGElement>('icon-sound-off');
const btnRestart = requireEl<HTMLButtonElement>('btn-restart');

const scoreEl = requireEl<HTMLElement>('score-value');
const bestEl = requireEl<HTMLElement>('best-value');
const comboBadge = requireEl<HTMLElement>('combo-badge');
const streakPips = requireEl<HTMLElement>('streak-pips');
const pipEls = Array.from(streakPips.querySelectorAll('.pip'));

const energyTrack = requireEl<HTMLElement>('energy-track');
const energyFill = requireEl<HTMLElement>('energy-fill');
const energyLabel = requireEl<HTMLElement>('energy-label');
const btnPowerRotate = requireEl<HTMLButtonElement>('btn-power-rotate');
const btnPowerPulse = requireEl<HTMLButtonElement>('btn-power-pulse');

const dailyGoalBar = requireEl<HTMLElement>('daily-goal-bar');
const dailyGoalLabel = requireEl<HTMLElement>('daily-goal-label');
const dailyGoalProgress = requireEl<HTMLElement>('daily-goal-progress');

const statusBanner = requireEl<HTMLElement>('status-banner');
const statusBannerText = requireEl<HTMLElement>('status-banner-text');
const btnCancelPower = requireEl<HTMLButtonElement>('btn-cancel-power');
const unlockToast = requireEl<HTMLElement>('unlock-toast');

const modalGameOver = requireEl<HTMLElement>('modal-gameover');
const goSubtitle = requireEl<HTMLElement>('gameover-subtitle');
const goScore = requireEl<HTMLElement>('go-score');
const goBest = requireEl<HTMLElement>('go-best');
const goLines = requireEl<HTMLElement>('go-lines');
const goMaxCombo = requireEl<HTMLElement>('go-max-combo');
const btnGoSurvive = requireEl<HTMLButtonElement>('btn-go-survive');
const btnGoZen = requireEl<HTMLButtonElement>('btn-go-zen');
const btnGoRetry = requireEl<HTMLButtonElement>('btn-go-retry');

const modalDailyWin = requireEl<HTMLElement>('modal-daily-win');
const dwSubtitle = requireEl<HTMLElement>('daily-win-subtitle');
const dwStreak = requireEl<HTMLElement>('dw-streak');
const dwScore = requireEl<HTMLElement>('dw-score');
const btnDwClassic = requireEl<HTMLButtonElement>('btn-dw-classic');
const btnDwClose = requireEl<HTMLButtonElement>('btn-dw-close');

const modalStats = requireEl<HTMLElement>('modal-stats');
const btnStatsClose = requireEl<HTMLButtonElement>('btn-stats-close');
const stBestClassic = requireEl<HTMLElement>('st-best-classic');
const stMaxCombo = requireEl<HTMLElement>('st-max-combo');
const stTotalLines = requireEl<HTMLElement>('st-total-lines');
const stAllClears = requireEl<HTMLElement>('st-all-clears');
const stDailyStreak = requireEl<HTMLElement>('st-daily-streak');
const themesList = requireEl<HTMLElement>('themes-list');

const modalRestart = requireEl<HTMLElement>('modal-restart');
const btnRestartCancel = requireEl<HTMLButtonElement>('btn-restart-cancel');
const btnRestartConfirm = requireEl<HTMLButtonElement>('btn-restart-confirm');

const canvas = requireEl<HTMLCanvasElement>('game-canvas');

const MODE_LABELS: Record<GameMode, string> = {
  classic: 'Clássico',
  zen: 'Zen',
  daily: 'Diário',
};

const MODE_ORDER: readonly GameMode[] = ['classic', 'zen', 'daily'];

const prevHud = {
  score: -1,
  best: -1,
  combo: -1,
  comboMovesLeft: -1,
  energy: -1,
  energyReady: false,
  energyInit: false,
  mode: '',
  theme: '',
  sound: null as boolean | null,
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
  }, 3200);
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
  persisted.sessions[persisted.activeMode] = next;
  if (next.score > persisted.bestScores[persisted.activeMode]) {
    persisted.bestScores[persisted.activeMode] = next.score;
  }
  if (next.maxCombo > persisted.stats.maxComboEver) {
    persisted.stats.maxComboEver = next.maxCombo;
  }
  savePersistedData(persisted);
  view.setState(next);
  syncHUD(next, delayGameOver && prev.status !== 'gameover' && next.status === 'gameover');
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

function syncHUD(state: GameState, delayGameOver = false): void {
  if (prevHud.mode !== state.mode) {
    prevHud.mode = state.mode;
    btnMode.textContent = MODE_LABELS[state.mode];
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

  if (prevHud.combo !== state.combo || prevHud.comboMovesLeft !== state.comboMovesLeft) {
    prevHud.combo = state.combo;
    prevHud.comboMovesLeft = state.comboMovesLeft;
    if (state.combo >= 2) {
      comboBadge.textContent = `x${state.combo}`;
      comboBadge.classList.remove('hidden');
    } else {
      comboBadge.classList.add('hidden');
    }
    if (state.combo > 0 && state.comboMovesLeft > 0) {
      streakPips.classList.remove('hidden');
      for (let i = 0; i < pipEls.length; i++) {
        pipEls[i].classList.toggle('active', i < state.comboMovesLeft);
      }
    } else {
      streakPips.classList.add('hidden');
    }
  }

  const dailyKey =
    state.mode === 'daily' && state.dailyObjective
      ? `${state.dailyObjective.label}|${state.dailyObjective.current}|${state.dailyObjective.target}|${state.status}`
      : '';
  if (prevHud.dailyKey !== dailyKey) {
    prevHud.dailyKey = dailyKey;
    if (state.mode === 'daily' && state.dailyObjective) {
      dailyGoalBar.classList.remove('hidden');
      const done =
        state.status === 'victory' ||
        persisted.daily.lastCompletedDate === getTodayDateKey();
      dailyGoalBar.classList.toggle('completed', done);
      dailyGoalLabel.textContent = done
        ? `✓ ${state.dailyObjective.label}`
        : state.dailyObjective.label;
      dailyGoalProgress.textContent = done
        ? 'Concluído'
        : `${state.dailyObjective.current}/${state.dailyObjective.target}`;
    } else {
      dailyGoalBar.classList.add('hidden');
    }
  }

  const energy = Math.round(state.energy);
  const energyReady = energy >= 100 && state.status === 'playing';

  if (prevHud.energy !== energy || !prevHud.energyInit) {
    prevHud.energy = energy;
    energyFill.style.width = `${energy}%`;
    energyTrack.setAttribute('aria-valuenow', String(energy));
    if (!energyReady) energyLabel.textContent = `${energy}%`;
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

function renderThemesList(): void {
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
        renderThemesList();
      });
    }

    themesList.appendChild(btn);
  }
}

function openStatsModal(): void {
  sound.unlock();
  stBestClassic.textContent = persisted.bestScores.classic.toLocaleString('pt-BR');
  stMaxCombo.textContent = `x${persisted.stats.maxComboEver}`;
  stTotalLines.textContent = persisted.stats.totalLinesCleared.toLocaleString('pt-BR');
  stAllClears.textContent = persisted.stats.totalAllClears.toLocaleString('pt-BR');
  stDailyStreak.textContent = formatDaysLabel(getEffectiveDailyStreak(persisted.daily));
  renderThemesList();
  modalStats.classList.remove('hidden');
}

function selectTheme(themeId: ThemeId): void {
  if (!persisted.unlockedThemes.includes(themeId)) return;
  persisted.theme = themeId;
  currentTheme = applyTheme(themeId);
  view.setTheme(currentTheme);
  savePersistedData(persisted);
  syncHUD(getState());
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
    if (linesCleared > 0) {
      persisted.stats.totalLinesCleared += linesCleared;
    }
    if (res.allClear) {
      persisted.stats.totalAllClears += 1;
    }
    if (res.gemsCleared > 0) {
      persisted.stats.totalGemsCollected += res.gemsCleared;
    }
    if (res.dailyJustCompleted) {
      recordDailyVictory(persisted);
    }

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

    if (res.gemsCleared > 0) {
      sound.playGemCollect();
    }

    if (res.powerJustBecameReady) {
      sound.playPowerReady();
    }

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
        showTransientBanner('Reserva usada nesta rodada.');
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
  savePersistedData(persisted);
  view.clearGameOverCascade();
  prevHud.status = '';
  prevHud.dailyKey = '__force__';
  view.setState(getState());
  syncHUD(getState());
  showTransientBanner(`Modo ${MODE_LABELS[nextMode]}`, 1200);
}

function restartCurrentMode(): void {
  sound.unlock();
  setActivePower(null);
  clearPendingGameOverTimer();
  modalRestart.classList.add('hidden');
  modalGameOver.classList.add('hidden');
  modalDailyWin.classList.add('hidden');
  view.clearGameOverCascade();
  persisted.stats.gamesPlayed += 1;
  prevHud.status = '';
  prevHud.dailyKey = '__force__';
  const fresh = createInitialGameState(persisted.activeMode);
  setState(fresh);
  sound.playPickup();
}

btnMode.addEventListener('click', () => {
  const idx = MODE_ORDER.indexOf(persisted.activeMode);
  switchMode(MODE_ORDER[(idx + 1) % MODE_ORDER.length]);
});

btnTheme.addEventListener('click', () => {
  sound.unlock();
  const nextThemeId = getNextThemeId(persisted.theme, persisted.unlockedThemes);
  selectTheme(nextThemeId);
  showTransientBanner(THEMES[nextThemeId].label, 1100);
});

btnStats.addEventListener('click', openStatsModal);
btnStatsClose.addEventListener('click', () => modalStats.classList.add('hidden'));
modalStats.addEventListener('click', (e) => {
  if (e.target === modalStats) modalStats.classList.add('hidden');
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

btnRestartCancel.addEventListener('click', () => modalRestart.classList.add('hidden'));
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

btnCancelPower.addEventListener('click', () => setActivePower(null));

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
    modalRestart.classList.add('hidden');
    modalStats.classList.add('hidden');
  }
});

// Initial paint
syncHUD(getState());

// Register PWA service worker
registerSW({ immediate: true });
