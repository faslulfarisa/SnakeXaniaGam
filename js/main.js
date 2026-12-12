/**
 * Main application coordinator for SNAKE – Classic Arcade.
 * Handles screen navigation, UI bindings, responsive board sizing, modals, accessibility, and PWA lifecycle.
 */

import { AudioEngine } from './audio.js';
import { ControlsManager } from './controls.js';
import {
  DIFFICULTY_CONFIG,
  GAME_STATE,
  MODE_CONFIG,
  SnakeGame,
} from './game.js';
import { StorageManager } from './storage.js';

const THEME_META_COLORS = {
  neon: '#0B111B',
  retro: '#182315',
  light: '#F3F5F8',
};

const END_REASON_TEXT = {
  wall: 'Wall collision',
  self: 'Self-collision',
  obstacle: 'Obstacle collision',
  time: "Time's up!",
};

function formatClock(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatCountdown(ms) {
  const clamped = Math.max(0, ms);
  if (clamped <= 10000) {
    return `${(clamped / 1000).toFixed(1)}s`;
  }
  const totalSec = Math.ceil(clamped / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatDurationSummary(ms) {
  const totalSec = Math.floor(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h ${remMins}m`;
}

function formatDate(isoString) {
  try {
    const d = new Date(isoString);
    return d.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '—';
  }
}

class SnakeArcadeApp {
  constructor() {
    this.storage = new StorageManager();
    this.settings = this.storage.getSettings();
    this.audio = new AudioEngine({
      soundEnabled: this.settings.soundEnabled,
      musicEnabled: this.settings.musicEnabled,
    });

    this.selectedMode = this.settings.preferredMode;
    this.selectedDifficulty = this.settings.preferredDifficulty;
    this.scoresFilter = 'all';

    this.modalStack = [];
    this.confirmAction = null;
    this.toastTimer = null;
    this.deferredInstallPrompt = null;
    this.lastFocusedBeforeModal = null;

    // Cached HUD strings to prevent unnecessary DOM writes on 60fps loop
    this.hudCache = {
      score: null,
      best: null,
      level: null,
      timer: null,
      timerUrgent: null,
      bonusActive: null,
      bonusSec: null,
    };

    this.dom = this.queryDom();
    this.reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.coarsePointerQuery = window.matchMedia('(pointer: coarse)');
    this.vibrationSupported =
      typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

    this.game = new SnakeGame({
      canvas: this.dom.canvas,
      callbacks: {
        onStateChange: (state, snap) => this.handleGameStateChange(state, snap),
        onHudUpdate: (snap) => this.updateHud(snap),
        onStart: () => {
          this.audio.playStart();
          this.announce('Game started');
        },
        onEat: (snap, leveledUp) => {
          if (!leveledUp) {
            this.audio.playEat();
          }
          this.vibrate(14);
          this.pulseScoreValue();
          this.updateHud(snap);
        },
        onBonusEat: (snap) => {
          this.audio.playBonus();
          this.vibrate([18, 30, 18]);
          this.pulseScoreValue();
          this.showBoardToast('Golden Bonus +30!');
          this.announce(`Golden bonus eaten. Score ${snap.score}`);
        },
        onLevelUp: (level) => {
          this.audio.playLevelUp();
          this.vibrate([20, 40, 20]);
          this.showBoardToast(`Level ${level}`);
          this.announce(`Level ${level} reached`);
        },
        onGameOver: (reason, snap) => this.handleRunFinished(false, reason, snap),
        onVictory: (snap) => this.handleRunFinished(true, 'victory', snap),
      },
    });

    this.controls = new ControlsManager({
      boardElement: this.dom.boardFrame,
      dpadElement: this.dom.dpad,
      isGameplayActive: () =>
        this.game.state === GAME_STATE.READY ||
        this.game.state === GAME_STATE.RUNNING ||
        this.game.state === GAME_STATE.PAUSED,
      isModalOpen: () => this.modalStack.length > 0,
      onFirstInteraction: () => this.audio.unlock(),
      onDirection: (dir) => {
        if (this.game.state === GAME_STATE.READY || this.game.state === GAME_STATE.RUNNING) {
          this.game.queueDirection(dir);
        }
      },
      onPauseToggle: () => {
        if (this.game.state === GAME_STATE.READY) {
          this.game.startRunning();
        } else if (this.game.state === GAME_STATE.RUNNING) {
          this.audio.playClick();
          this.game.pause();
        } else if (this.game.state === GAME_STATE.PAUSED) {
          this.audio.playClick();
          this.game.resume();
        }
      },
      onEscape: () => this.handleEscapeKey(),
      onEnter: () => this.handleEnterKey(),
    });

    this.bindUIEvents();
    this.setupResponsiveSizing();
    this.setupConnectivityAndPWA();
    this.applyAllSettings();
    this.syncHomeSetupUI();
    this.showHomeScreen();
  }

  queryDom() {
    const byId = (id) => document.getElementById(id);
    return {
      srAnnouncer: byId('sr-announcer'),
      offlineBanner: byId('offline-banner'),
      metaThemeColor: byId('meta-theme-color'),

      // Screens
      screenHome: byId('screen-home'),
      screenGame: byId('screen-game'),

      // Home controls
      modeSelector: byId('mode-selector'),
      modeDescription: byId('mode-description'),
      homeBestDisplay: byId('home-best-display'),
      difficultySelector: byId('difficulty-selector'),
      difficultySpeedMeta: byId('difficulty-speed-meta'),
      btnPlay: byId('btn-play'),
      btnHomeScores: byId('btn-home-scores'),
      btnHomeSettings: byId('btn-home-settings'),
      btnHomeHelp: byId('btn-home-help'),
      btnInstallApp: byId('btn-install-app'),
      btnInstallLabel: byId('btn-install-label'),

      // Game Topbar
      btnBackHome: byId('btn-back-home'),
      hudModeMeta: byId('hud-mode-meta'),
      btnSoundToggle: byId('btn-sound-toggle'),
      iconSoundOn: byId('icon-sound-on'),
      iconSoundOff: byId('icon-sound-off'),
      btnGameSettings: byId('btn-game-settings'),
      btnFullscreen: byId('btn-fullscreen'),
      iconFsEnter: byId('icon-fs-enter'),
      iconFsExit: byId('icon-fs-exit'),

      // HUD
      hudScore: byId('hud-score'),
      hudBest: byId('hud-best'),
      hudLevel: byId('hud-level'),
      hudTimerCard: byId('hud-timer-card'),
      hudTimerLabel: byId('hud-timer-label'),
      hudTimer: byId('hud-timer'),
      bonusTrackWrap: byId('bonus-track-wrap'),
      bonusTimerText: byId('bonus-timer-text'),
      bonusFill: byId('bonus-fill'),

      // Board & Overlays
      boardStage: byId('board-stage'),
      boardFrame: byId('board-frame'),
      canvas: byId('game-canvas'),
      boardToast: byId('board-toast'),

      overlayReady: byId('overlay-ready'),
      btnReadyStart: byId('btn-ready-start'),

      overlayPause: byId('overlay-pause'),
      pauseMeta: byId('pause-meta'),
      btnResume: byId('btn-resume'),
      btnPauseRestart: byId('btn-pause-restart'),
      btnPauseHome: byId('btn-pause-home'),

      overlayGameover: byId('overlay-gameover'),
      gameoverReason: byId('gameover-reason'),
      gameoverNewhigh: byId('gameover-newhigh'),
      goScore: byId('go-score'),
      goBest: byId('go-best'),
      goLevel: byId('go-level'),
      goFood: byId('go-food'),
      goTime: byId('go-time'),
      btnPlayAgain: byId('btn-play-again'),
      btnGameoverHome: byId('btn-gameover-home'),

      overlayVictory: byId('overlay-victory'),
      victoryNewhigh: byId('victory-newhigh'),
      vicScore: byId('vic-score'),
      vicBest: byId('vic-best'),
      vicLevel: byId('vic-level'),
      vicFood: byId('vic-food'),
      vicTime: byId('vic-time'),
      btnVictoryAgain: byId('btn-victory-again'),
      btnVictoryHome: byId('btn-victory-home'),

      // Controls column
      btnPauseToggle: byId('btn-pause-toggle'),
      iconPause: byId('icon-pause'),
      iconResume: byId('icon-resume'),
      labelPauseToggle: byId('label-pause-toggle'),
      btnRestart: byId('btn-restart'),
      dpadWrapper: byId('dpad-wrapper'),
      dpad: byId('dpad'),
      controlsHint: byId('controls-hint'),

      // High Scores Modal
      modalScores: byId('modal-scores'),
      statGamesPlayed: byId('stat-games-played'),
      statAvgScore: byId('stat-avg-score'),
      statTotalFood: byId('stat-total-food'),
      statTotalTime: byId('stat-total-time'),
      scoresFilterBar: byId('scores-filter-bar'),
      scoresTable: byId('scores-table'),
      scoresTbody: byId('scores-tbody'),
      scoresEmpty: byId('scores-empty'),
      btnClearScores: byId('btn-clear-scores'),

      // Settings Modal
      modalSettings: byId('modal-settings'),
      settingsActiveNote: byId('settings-active-note'),
      toggleSound: byId('toggle-sound'),
      toggleMusic: byId('toggle-music'),
      toggleVibration: byId('toggle-vibration'),
      vibrationDesc: byId('vibration-desc'),
      themeSelector: byId('theme-selector'),
      toggleGrid: byId('toggle-grid'),
      mobileControlsSelector: byId('mobile-controls-selector'),
      btnResetStats: byId('btn-reset-stats'),

      // Help, Confirm, iOS Install Modals
      modalHelp: byId('modal-help'),
      modalConfirm: byId('modal-confirm'),
      confirmTitle: byId('confirm-title'),
      confirmMessage: byId('confirm-message'),
      btnConfirmCancel: byId('btn-confirm-cancel'),
      btnConfirmOk: byId('btn-confirm-ok'),
      modalIosInstall: byId('modal-ios-install'),
    };
  }

  bindUIEvents() {
    // Mode selector
    this.dom.modeSelector.addEventListener('click', (e) => {
      const btn = e.target instanceof Element ? e.target.closest('[data-mode]') : null;
      if (!(btn instanceof HTMLElement)) return;
      const mode = btn.dataset.mode;
      if (!mode || !MODE_CONFIG[mode]) return;
      this.audio.playClick();
      this.selectedMode = mode;
      this.settings = this.storage.updateSettings({ preferredMode: mode });
      this.syncHomeSetupUI();
    });

    // Difficulty selector
    this.dom.difficultySelector.addEventListener('click', (e) => {
      const btn = e.target instanceof Element ? e.target.closest('[data-difficulty]') : null;
      if (!(btn instanceof HTMLElement)) return;
      const difficulty = btn.dataset.difficulty;
      if (!difficulty || !DIFFICULTY_CONFIG[difficulty]) return;
      this.audio.playClick();
      this.selectedDifficulty = difficulty;
      this.settings = this.storage.updateSettings({ preferredDifficulty: difficulty });
      this.syncHomeSetupUI();
    });

    // Home primary & secondary buttons
    this.dom.btnPlay.addEventListener('click', () => {
      this.audio.unlock();
      this.startNewGame();
    });

    this.dom.btnHomeScores.addEventListener('click', () => {
      this.audio.playClick();
      this.openScoresModal();
    });

    this.dom.btnHomeSettings.addEventListener('click', () => {
      this.audio.playClick();
      this.openSettingsModal();
    });

    this.dom.btnHomeHelp.addEventListener('click', () => {
      this.audio.playClick();
      this.openModal(this.dom.modalHelp);
    });

    // Game topbar & action buttons
    this.dom.btnBackHome.addEventListener('click', () => {
      this.audio.playClick();
      this.showHomeScreen();
    });

    this.dom.btnSoundToggle.addEventListener('click', () => {
      const next = !this.settings.soundEnabled;
      this.settings = this.storage.updateSettings({ soundEnabled: next });
      this.audio.setSoundEnabled(next);
      this.syncAudioUI();
      if (next) this.audio.playClick();
    });

    this.dom.btnGameSettings.addEventListener('click', () => {
      this.audio.playClick();
      if (this.game.state === GAME_STATE.RUNNING) {
        this.game.pause();
      }
      this.openSettingsModal();
    });

    this.dom.btnPauseToggle.addEventListener('click', () => {
      this.audio.playClick();
      if (this.game.state === GAME_STATE.READY) {
        this.game.startRunning();
      } else if (this.game.state === GAME_STATE.RUNNING) {
        this.game.pause();
      } else if (this.game.state === GAME_STATE.PAUSED) {
        this.game.resume();
      }
    });

    this.dom.btnRestart.addEventListener('click', () => {
      this.audio.playClick();
      this.startNewGame();
    });

    // Board overlay buttons
    this.dom.btnReadyStart.addEventListener('click', () => {
      this.audio.unlock();
      this.game.startRunning();
    });

    this.dom.btnResume.addEventListener('click', () => {
      this.audio.playClick();
      this.game.resume();
    });

    this.dom.btnPauseRestart.addEventListener('click', () => {
      this.audio.playClick();
      this.startNewGame();
    });

    this.dom.btnPauseHome.addEventListener('click', () => {
      this.audio.playClick();
      this.showHomeScreen();
    });

    this.dom.btnPlayAgain.addEventListener('click', () => {
      this.audio.playClick();
      this.startNewGame();
    });

    this.dom.btnGameoverHome.addEventListener('click', () => {
      this.audio.playClick();
      this.showHomeScreen();
    });

    this.dom.btnVictoryAgain.addEventListener('click', () => {
      this.audio.playClick();
      this.startNewGame();
    });

    this.dom.btnVictoryHome.addEventListener('click', () => {
      this.audio.playClick();
      this.showHomeScreen();
    });

    // Fullscreen support
    if (document.fullscreenEnabled) {
      this.dom.btnFullscreen.hidden = false;
      this.dom.btnFullscreen.addEventListener('click', () => {
        this.audio.playClick();
        this.toggleFullscreen();
      });
      document.addEventListener('fullscreenchange', () => this.syncFullscreenUI());
    }

    // High Scores filter tabs & clear button
    this.dom.scoresFilterBar.addEventListener('click', (e) => {
      const btn = e.target instanceof Element ? e.target.closest('[data-filter]') : null;
      if (!(btn instanceof HTMLElement)) return;
      const filter = btn.dataset.filter || 'all';
      this.audio.playClick();
      this.scoresFilter = filter;
      this.renderScoresTable();
    });

    this.dom.btnClearScores.addEventListener('click', () => {
      this.audio.playClick();
      this.openConfirmDialog({
        title: 'Clear High Scores',
        message:
          'Remove all saved personal best records across every mode and difficulty? This cannot be undone.',
        confirmLabel: 'Clear Scores',
        onConfirm: () => {
          this.storage.clearHighScores();
          this.renderScoresTable();
          this.syncHomeSetupUI();
          this.announce('High scores cleared');
        },
      });
    });

    // Settings controls
    this.dom.toggleSound.addEventListener('change', () => {
      const enabled = this.dom.toggleSound.checked;
      this.settings = this.storage.updateSettings({ soundEnabled: enabled });
      this.audio.setSoundEnabled(enabled);
      this.syncAudioUI();
      if (enabled) this.audio.playClick();
    });

    this.dom.toggleMusic.addEventListener('change', () => {
      const enabled = this.dom.toggleMusic.checked;
      this.settings = this.storage.updateSettings({ musicEnabled: enabled });
      this.audio.setMusicEnabled(enabled);
      this.audio.setMusicActive(this.game.state === GAME_STATE.RUNNING);
      this.audio.playClick();
    });

    this.dom.toggleVibration.addEventListener('change', () => {
      const enabled = this.dom.toggleVibration.checked;
      this.settings = this.storage.updateSettings({ vibrationEnabled: enabled });
      this.audio.playClick();
      if (enabled) this.vibrate(15);
    });

    this.dom.themeSelector.addEventListener('click', (e) => {
      const btn = e.target instanceof Element ? e.target.closest('[data-theme-opt]') : null;
      if (!(btn instanceof HTMLElement)) return;
      const theme = btn.dataset.themeOpt;
      if (!theme) return;
      this.audio.playClick();
      this.settings = this.storage.updateSettings({ theme });
      this.applyTheme(theme);
      this.syncSettingsUI();
    });

    this.dom.toggleGrid.addEventListener('change', () => {
      const showGrid = this.dom.toggleGrid.checked;
      this.settings = this.storage.updateSettings({ showGrid });
      this.game.setPresentationOptions({ showGrid });
      this.audio.playClick();
    });

    this.dom.mobileControlsSelector.addEventListener('click', (e) => {
      const btn = e.target instanceof Element ? e.target.closest('[data-mobile-ctrl]') : null;
      if (!(btn instanceof HTMLElement)) return;
      const mobileControls = btn.dataset.mobileCtrl;
      if (!mobileControls) return;
      this.audio.playClick();
      this.settings = this.storage.updateSettings({ mobileControls });
      this.syncSettingsUI();
      this.updateDpadVisibility();
      this.scheduleBoardResize();
    });

    this.dom.btnResetStats.addEventListener('click', () => {
      this.audio.playClick();
      this.openConfirmDialog({
        title: 'Reset Statistics',
        message:
          'Reset games played, total food consumed, time played, and average score? Your high scores will be kept.',
        confirmLabel: 'Reset Stats',
        onConfirm: () => {
          this.storage.resetStats();
          this.renderScoresTable();
          this.announce('Statistics reset');
        },
      });
    });

    // Generic modal close buttons & backdrop clicks
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const modalId = btn.getAttribute('data-close-modal');
        const el = modalId ? document.getElementById(modalId) : null;
        if (el) {
          this.audio.playClick();
          this.closeModal(el);
        }
      });
    });

    [
      this.dom.modalScores,
      this.dom.modalSettings,
      this.dom.modalHelp,
      this.dom.modalConfirm,
      this.dom.modalIosInstall,
    ].forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) {
          this.audio.playClick();
          this.closeModal(backdrop);
        }
      });
    });

    // Confirmation dialog buttons
    this.dom.btnConfirmCancel.addEventListener('click', () => {
      this.audio.playClick();
      this.confirmAction = null;
      this.closeModal(this.dom.modalConfirm);
    });

    this.dom.btnConfirmOk.addEventListener('click', () => {
      this.audio.playClick();
      const fn = this.confirmAction;
      this.confirmAction = null;
      this.closeModal(this.dom.modalConfirm);
      if (fn) fn();
    });

    // Auto-pause when tab becomes hidden; NEVER auto-resume when tab returns
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        if (this.game.state === GAME_STATE.RUNNING) {
          this.game.pause();
          this.announce('Game paused while tab is hidden');
        }
        this.audio.setMusicActive(false);
      }
    });

    // React to OS reduced-motion or pointer changes live
    this.reducedMotionQuery.addEventListener('change', () => {
      this.game.setPresentationOptions({
        reducedMotion: this.reducedMotionQuery.matches,
      });
    });

    this.coarsePointerQuery.addEventListener('change', () => {
      this.updateDpadVisibility();
      this.scheduleBoardResize();
    });
  }

  /* ========================================================================
     Screen & Lifecycle Management
     ======================================================================== */

  showHomeScreen() {
    this.game.returnHome();
    this.audio.setMusicActive(false);
    document.body.classList.remove('playing-lock');
    this.dom.screenGame.hidden = true;
    this.dom.screenHome.hidden = false;
    this.syncHomeSetupUI();
    this.dom.btnPlay.focus({ preventScroll: true });
  }

  startNewGame() {
    this.dom.screenHome.hidden = true;
    this.dom.screenGame.hidden = false;
    document.body.classList.add('playing-lock');

    // Clear HUD cache so fresh values always paint
    this.hudCache = {
      score: null,
      best: null,
      level: null,
      timer: null,
      timerUrgent: null,
      bonusActive: null,
      bonusSec: null,
    };

    const modeLabel = MODE_CONFIG[this.selectedMode].label;
    const diffLabel = DIFFICULTY_CONFIG[this.selectedDifficulty].label;
    this.dom.hudModeMeta.textContent = `${modeLabel} · ${diffLabel}`;
    this.dom.hudTimerLabel.textContent =
      this.selectedMode === 'time_attack' ? 'Left' : 'Time';

    this.dom.boardFrame.classList.toggle('mode-endless', this.selectedMode === 'endless');
    this.dom.boardFrame.classList.remove('board-shake');

    this.updateDpadVisibility();
    this.game.prepareNewGame({
      mode: this.selectedMode,
      difficulty: this.selectedDifficulty,
    });
    this.scheduleBoardResize();
    this.announce(`Ready to play ${modeLabel} mode on ${diffLabel} difficulty`);
  }

  handleGameStateChange(state, snap) {
    this.dom.overlayReady.hidden = state !== GAME_STATE.READY;
    this.dom.overlayPause.hidden = state !== GAME_STATE.PAUSED;
    this.dom.overlayGameover.hidden = state !== GAME_STATE.GAME_OVER;
    this.dom.overlayVictory.hidden = state !== GAME_STATE.VICTORY;

    const isPaused = state === GAME_STATE.PAUSED;
    const isRunning = state === GAME_STATE.RUNNING;
    const canPauseOrResume = isRunning || isPaused || state === GAME_STATE.READY;

    this.dom.btnPauseToggle.disabled = !canPauseOrResume;
    this.dom.iconPause.hidden = !isRunning;
    this.dom.iconResume.hidden = isRunning;
    this.dom.labelPauseToggle.textContent = isRunning
      ? 'Pause'
      : isPaused
        ? 'Resume'
        : 'Start';

    if (isPaused) {
      this.dom.pauseMeta.textContent = `Score: ${snap.score} · Level ${snap.level}`;
      if (this.modalStack.length === 0) {
        this.dom.btnResume.focus({ preventScroll: true });
      }
    }

    this.audio.setMusicActive(isRunning && !document.hidden);
  }

  handleRunFinished(isVictory, reason, snap) {
    this.audio.setMusicActive(false);

    const { isNewHighScore, bestScore } = this.storage.recordRun({
      mode: snap.mode,
      difficulty: snap.difficulty,
      score: snap.score,
      level: snap.level,
      food: snap.foodConsumed,
      durationMs: snap.elapsedMs,
      victory: isVictory,
    });

    const formattedTime = formatClock(snap.elapsedMs);

    if (isVictory) {
      this.audio.playVictory();
      this.vibrate([30, 50, 30, 50, 60]);
      this.dom.victoryNewhigh.hidden = !isNewHighScore;
      this.dom.vicScore.textContent = String(snap.score);
      this.dom.vicBest.textContent = String(bestScore);
      this.dom.vicLevel.textContent = String(snap.level);
      this.dom.vicFood.textContent = String(snap.foodConsumed);
      this.dom.vicTime.textContent = formattedTime;
      this.dom.btnVictoryAgain.focus({ preventScroll: true });
      this.announce(
        `Victory! Board cleared with a score of ${snap.score}${isNewHighScore ? '. New high score!' : ''}`
      );
    } else {
      if (isNewHighScore) {
        this.audio.playNewHighScore();
        this.vibrate([25, 45, 25, 45, 40]);
      } else {
        this.audio.playGameOver();
        this.vibrate(45);
      }

      if (!this.reducedMotionQuery.matches && reason !== 'time') {
        this.dom.boardFrame.classList.remove('board-shake');
        void this.dom.boardFrame.offsetWidth;
        this.dom.boardFrame.classList.add('board-shake');
      }

      const reasonText = END_REASON_TEXT[reason] || 'Run ended';
      this.dom.gameoverReason.textContent = reasonText;
      this.dom.gameoverNewhigh.hidden = !isNewHighScore;
      this.dom.goScore.textContent = String(snap.score);
      this.dom.goBest.textContent = String(bestScore);
      this.dom.goLevel.textContent = String(snap.level);
      this.dom.goFood.textContent = String(snap.foodConsumed);
      this.dom.goTime.textContent = formattedTime;
      this.dom.btnPlayAgain.focus({ preventScroll: true });
      this.announce(
        `Game over. ${reasonText}. Final score ${snap.score}${isNewHighScore ? '. New high score!' : ''}`
      );
    }

    // Update live HUD best immediately
    this.hudCache.best = null;
    this.updateHud(snap);
  }

  updateHud(snap) {
    const savedBest = this.storage.getBestScore(snap.mode, snap.difficulty);
    const liveBest = Math.max(savedBest, snap.score);

    if (this.hudCache.score !== snap.score) {
      this.hudCache.score = snap.score;
      this.dom.hudScore.textContent = String(snap.score);
    }

    if (this.hudCache.best !== liveBest) {
      this.hudCache.best = liveBest;
      this.dom.hudBest.textContent = String(liveBest);
    }

    if (this.hudCache.level !== snap.level) {
      this.hudCache.level = snap.level;
      this.dom.hudLevel.textContent = String(snap.level);
    }

    const isTimeAttack = snap.mode === 'time_attack';
    const timerStr = isTimeAttack
      ? formatCountdown(snap.timeRemainingMs)
      : formatClock(snap.elapsedMs);
    const timerUrgent = isTimeAttack && snap.timeRemainingMs <= 10000;

    if (this.hudCache.timer !== timerStr) {
      this.hudCache.timer = timerStr;
      this.dom.hudTimer.textContent = timerStr;
    }

    if (this.hudCache.timerUrgent !== timerUrgent) {
      this.hudCache.timerUrgent = timerUrgent;
      this.dom.hudTimerCard.classList.toggle('timer-urgent', timerUrgent);
    }

    if (this.hudCache.bonusActive !== snap.bonusActive) {
      this.hudCache.bonusActive = snap.bonusActive;
      this.dom.bonusTrackWrap.classList.toggle('is-active', snap.bonusActive);
    }

    if (snap.bonusActive) {
      const ratio = Math.max(0, Math.min(1, snap.bonusTimeRemainingMs / snap.bonusDurationMs));
      this.dom.bonusFill.style.transform = `scaleX(${ratio.toFixed(3)})`;
      const secText = `${(snap.bonusTimeRemainingMs / 1000).toFixed(1)}s`;
      if (this.hudCache.bonusSec !== secText) {
        this.hudCache.bonusSec = secText;
        this.dom.bonusTimerText.textContent = secText;
      }
    }
  }

  pulseScoreValue() {
    if (this.reducedMotionQuery.matches) return;
    this.dom.hudScore.classList.remove('score-pop');
    void this.dom.hudScore.offsetWidth;
    this.dom.hudScore.classList.add('score-pop');
  }

  showBoardToast(message) {
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
    }
    this.dom.boardToast.textContent = message;
    this.dom.boardToast.classList.add('is-visible');
    this.toastTimer = window.setTimeout(() => {
      this.dom.boardToast.classList.remove('is-visible');
      this.toastTimer = null;
    }, 1500);
  }

  /* ========================================================================
     Keyboard Overlay Shortcuts
     ======================================================================== */

  handleEscapeKey() {
    if (this.modalStack.length > 0) {
      const top = this.modalStack[this.modalStack.length - 1];
      this.audio.playClick();
      this.closeModal(top);
      return;
    }
    if (this.game.state === GAME_STATE.RUNNING) {
      this.audio.playClick();
      this.game.pause();
    } else if (this.game.state === GAME_STATE.PAUSED) {
      this.audio.playClick();
      this.game.resume();
    }
  }

  handleEnterKey() {
    if (this.game.state === GAME_STATE.HOME) {
      this.audio.unlock();
      this.startNewGame();
      return true;
    }
    if (this.game.state === GAME_STATE.READY) {
      this.audio.unlock();
      this.game.startRunning();
      return true;
    }
    if (this.game.state === GAME_STATE.GAME_OVER || this.game.state === GAME_STATE.VICTORY) {
      this.audio.playClick();
      this.startNewGame();
      return true;
    }
    return false;
  }

  /* ========================================================================
     Settings, Themes & UI Synchronization
     ======================================================================== */

  applyAllSettings() {
    this.applyTheme(this.settings.theme);
    this.game.setPresentationOptions({
      theme: this.settings.theme,
      showGrid: this.settings.showGrid,
      reducedMotion: this.reducedMotionQuery.matches,
    });
    this.audio.setSoundEnabled(this.settings.soundEnabled);
    this.audio.setMusicEnabled(this.settings.musicEnabled);
    this.syncAudioUI();
    this.syncSettingsUI();
    this.updateDpadVisibility();
  }

  applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    if (this.dom.metaThemeColor) {
      this.dom.metaThemeColor.setAttribute(
        'content',
        THEME_META_COLORS[theme] || THEME_META_COLORS.neon
      );
    }
    // Wait one tick for CSS custom properties to resolve before re-reading palette
    this.game.setPresentationOptions({ theme });
  }

  syncHomeSetupUI() {
    this.dom.modeSelector.querySelectorAll('[data-mode]').forEach((btn) => {
      const isSelected = btn.getAttribute('data-mode') === this.selectedMode;
      btn.setAttribute('aria-checked', String(isSelected));
    });

    this.dom.difficultySelector.querySelectorAll('[data-difficulty]').forEach((btn) => {
      const isSelected = btn.getAttribute('data-difficulty') === this.selectedDifficulty;
      btn.setAttribute('aria-checked', String(isSelected));
    });

    this.dom.modeDescription.textContent = MODE_CONFIG[this.selectedMode].description;
    const speedMs = DIFFICULTY_CONFIG[this.selectedDifficulty].initialInterval;
    this.dom.difficultySpeedMeta.textContent = `${speedMs} ms / step`;

    const best = this.storage.getBestScore(this.selectedMode, this.selectedDifficulty);
    this.dom.homeBestDisplay.textContent = `Best: ${best}`;
  }

  syncAudioUI() {
    const on = this.settings.soundEnabled;
    this.dom.btnSoundToggle.setAttribute('aria-pressed', String(on));
    this.dom.iconSoundOn.hidden = !on;
    this.dom.iconSoundOff.hidden = on;
  }

  syncSettingsUI() {
    this.dom.toggleSound.checked = this.settings.soundEnabled;
    this.dom.toggleMusic.checked = this.settings.musicEnabled;
    this.dom.toggleGrid.checked = this.settings.showGrid;

    if (this.vibrationSupported) {
      this.dom.toggleVibration.disabled = false;
      this.dom.toggleVibration.checked = this.settings.vibrationEnabled;
      this.dom.vibrationDesc.textContent = 'Haptic feedback on mobile devices';
    } else {
      this.dom.toggleVibration.disabled = true;
      this.dom.toggleVibration.checked = false;
      this.dom.vibrationDesc.textContent = 'Not supported on this browser or device';
    }

    this.dom.themeSelector.querySelectorAll('[data-theme-opt]').forEach((btn) => {
      btn.setAttribute(
        'aria-checked',
        String(btn.getAttribute('data-theme-opt') === this.settings.theme)
      );
    });

    this.dom.mobileControlsSelector.querySelectorAll('[data-mobile-ctrl]').forEach((btn) => {
      btn.setAttribute(
        'aria-checked',
        String(btn.getAttribute('data-mobile-ctrl') === this.settings.mobileControls)
      );
    });
  }

  updateDpadVisibility() {
    const pref = this.settings.mobileControls;
    const isTouchOrSmall =
      this.coarsePointerQuery.matches ||
      'ontouchstart' in window ||
      window.innerWidth < 840;

    let showDpad = false;
    if (pref === 'always') showDpad = true;
    else if (pref === 'off') showDpad = false;
    else showDpad = isTouchOrSmall;

    this.dom.dpadWrapper.hidden = !showDpad;
    this.dom.controlsHint.hidden = isTouchOrSmall;
  }

  /* ========================================================================
     Modals & High Scores Rendering
     ======================================================================== */

  openModal(modalEl) {
    if (!modalEl || !modalEl.hidden) return;
    if (this.modalStack.length === 0) {
      this.lastFocusedBeforeModal =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    modalEl.hidden = false;
    this.modalStack.push(modalEl);

    const focusTarget = modalEl.querySelector('button, input, [tabindex="0"]');
    if (focusTarget instanceof HTMLElement) {
      focusTarget.focus({ preventScroll: true });
    }
  }

  closeModal(modalEl) {
    if (!modalEl || modalEl.hidden) return;
    modalEl.hidden = true;
    this.modalStack = this.modalStack.filter((m) => m !== modalEl);

    if (this.modalStack.length > 0) {
      const prev = this.modalStack[this.modalStack.length - 1];
      const focusTarget = prev.querySelector('button, input');
      if (focusTarget instanceof HTMLElement) {
        focusTarget.focus({ preventScroll: true });
      }
    } else if (this.lastFocusedBeforeModal) {
      this.lastFocusedBeforeModal.focus({ preventScroll: true });
      this.lastFocusedBeforeModal = null;
    }
  }

  openSettingsModal() {
    const isInGame = this.game.state !== GAME_STATE.HOME;
    this.dom.settingsActiveNote.hidden = !isInGame;
    this.syncSettingsUI();
    this.openModal(this.dom.modalSettings);
  }

  openScoresModal() {
    this.renderScoresTable();
    this.openModal(this.dom.modalScores);
  }

  renderScoresTable() {
    const stats = this.storage.getStats();
    this.dom.statGamesPlayed.textContent = String(stats.gamesPlayed);
    this.dom.statAvgScore.textContent = String(stats.averageScore);
    this.dom.statTotalFood.textContent = String(stats.totalFood);
    this.dom.statTotalTime.textContent = formatDurationSummary(stats.totalDurationMs);

    this.dom.scoresFilterBar.querySelectorAll('[data-filter]').forEach((tab) => {
      tab.setAttribute(
        'aria-selected',
        String(tab.getAttribute('data-filter') === this.scoresFilter)
      );
    });

    const entries = this.storage.getAllBestScores(this.scoresFilter);
    const tbody = this.dom.scoresTbody;
    tbody.textContent = '';

    if (entries.length === 0) {
      this.dom.scoresTable.hidden = true;
      this.dom.scoresEmpty.hidden = false;
    } else {
      this.dom.scoresTable.hidden = false;
      this.dom.scoresEmpty.hidden = true;

      for (const entry of entries) {
        const tr = document.createElement('tr');

        const tdMode = document.createElement('td');
        tdMode.textContent = MODE_CONFIG[entry.mode]?.label || entry.mode;

        const tdDiff = document.createElement('td');
        tdDiff.textContent = DIFFICULTY_CONFIG[entry.difficulty]?.label || entry.difficulty;

        const tdScore = document.createElement('td');
        tdScore.className = 'col-num';
        tdScore.textContent = String(entry.score);

        const tdLevel = document.createElement('td');
        tdLevel.className = 'col-num';
        tdLevel.textContent = String(entry.level);

        const tdDate = document.createElement('td');
        tdDate.className = 'col-date';
        tdDate.textContent = formatDate(entry.date);

        tr.append(tdMode, tdDiff, tdScore, tdLevel, tdDate);
        tbody.appendChild(tr);
      }
    }

    const totalSaved = this.storage.getAllBestScores('all').length;
    this.dom.btnClearScores.disabled = totalSaved === 0;
  }

  openConfirmDialog({ title, message, confirmLabel = 'Confirm', onConfirm }) {
    this.dom.confirmTitle.textContent = title;
    this.dom.confirmMessage.textContent = message;
    this.dom.btnConfirmOk.textContent = confirmLabel;
    this.confirmAction = onConfirm;
    this.openModal(this.dom.modalConfirm);
  }

  /* ========================================================================
     Responsive Square Board Sizing & Fullscreen
     ======================================================================== */

  setupResponsiveSizing() {
    const resizeBoard = () => this.measureAndResizeBoard();

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(resizeBoard);
      this.resizeObserver.observe(this.dom.boardStage);
    }

    window.addEventListener('resize', () => {
      this.updateDpadVisibility();
      this.scheduleBoardResize();
    });

    window.addEventListener('orientationchange', () => {
      this.updateDpadVisibility();
      window.setTimeout(() => this.measureAndResizeBoard(), 80);
    });
  }

  scheduleBoardResize() {
    window.requestAnimationFrame(() => this.measureAndResizeBoard());
  }

  measureAndResizeBoard() {
    if (this.dom.screenGame.hidden) return;
    const rect = this.dom.boardStage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    // Fit cleanly as a square with breathing room, max 560px so grid stays crisp
    const available = Math.floor(Math.min(rect.width, rect.height));
    const clamped = Math.max(200, Math.min(available, 560));

    // Snap down to multiple of 20 (GRID_SIZE) for crisp pixel-aligned grid cells
    const snapped = Math.max(200, Math.floor(clamped / 20) * 20);

    this.dom.boardFrame.style.width = `${snapped}px`;
    this.dom.boardFrame.style.height = `${snapped}px`;
    this.game.resize(snapped);
  }

  toggleFullscreen() {
    if (!document.fullscreenEnabled) return;
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  }

  syncFullscreenUI() {
    const isFs = Boolean(document.fullscreenElement);
    this.dom.iconFsEnter.hidden = isFs;
    this.dom.iconFsExit.hidden = !isFs;
    this.scheduleBoardResize();
  }

  /* ========================================================================
     PWA Installability, Service Worker & Offline Detection
     ======================================================================== */

  setupConnectivityAndPWA() {
    const syncOnlineStatus = () => {
      this.dom.offlineBanner.hidden = navigator.onLine;
    };
    window.addEventListener('online', syncOnlineStatus);
    window.addEventListener('offline', syncOnlineStatus);
    syncOnlineStatus();

    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean(/** @type {any} */ (window.navigator).standalone);

    const isIOS = /iphone|ipad|ipod/i.test(window.navigator.userAgent);

    if (!isStandalone && isIOS) {
      this.dom.btnInstallLabel.textContent = 'Install on iOS';
      this.dom.btnInstallApp.hidden = false;
    }

    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      this.deferredInstallPrompt = event;
      if (!isStandalone) {
        this.dom.btnInstallLabel.textContent = 'Install App';
        this.dom.btnInstallApp.hidden = false;
      }
    });

    window.addEventListener('appinstalled', () => {
      this.deferredInstallPrompt = null;
      this.dom.btnInstallApp.hidden = true;
      this.announce('App installed');
    });

    this.dom.btnInstallApp.addEventListener('click', async () => {
      this.audio.playClick();
      if (this.deferredInstallPrompt) {
        try {
          await this.deferredInstallPrompt.prompt();
          const choice = await this.deferredInstallPrompt.userChoice;
          if (choice && choice.outcome === 'accepted') {
            this.dom.btnInstallApp.hidden = true;
          }
        } catch {
          // Ignore rejected install prompt
        }
        this.deferredInstallPrompt = null;
      } else if (isIOS) {
        this.openModal(this.dom.modalIosInstall);
      }
    });

    // Register relative-path Service Worker (GitHub Pages subdirectory compatible)
    if (
      'serviceWorker' in navigator &&
      (window.location.protocol === 'https:' ||
        window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1')
    ) {
      window.addEventListener('load', () => {
        navigator.serviceWorker
          .register('./sw.js', { scope: './' })
          .catch(() => {
            // Silently ignore if service worker registration is blocked in sandboxed frames
          });
      });
    }
  }

  vibrate(pattern) {
    if (!this.vibrationSupported || !this.settings.vibrationEnabled) return;
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore restricted vibration calls
    }
  }

  announce(message) {
    if (!this.dom.srAnnouncer) return;
    this.dom.srAnnouncer.textContent = '';
    window.requestAnimationFrame(() => {
      this.dom.srAnnouncer.textContent = message;
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  new SnakeArcadeApp();
});
