/**
 * LocalStorage persistence layer for SNAKE – Classic Arcade
 * Versioned schema with strict validation and graceful fallback when storage is unavailable or corrupted.
 */

export const STORAGE_KEY = 'snake_arcade_state_v1';
export const SCHEMA_VERSION = 1;

export const VALID_MODES = ['classic', 'endless', 'challenge', 'time_attack'];
export const VALID_DIFFICULTIES = ['easy', 'normal', 'hard'];
export const VALID_THEMES = ['neon', 'retro', 'light'];
export const VALID_MOBILE_CONTROLS = ['auto', 'always', 'off'];

function createDefaultData() {
  return {
    version: SCHEMA_VERSION,
    settings: {
      theme: 'neon',
      preferredMode: 'classic',
      preferredDifficulty: 'normal',
      soundEnabled: true,
      musicEnabled: false,
      vibrationEnabled: true,
      showGrid: true,
      mobileControls: 'auto',
    },
    bestScores: {},
    stats: {
      gamesPlayed: 0,
      totalScore: 0,
      totalFood: 0,
      totalDurationMs: 0,
      victories: 0,
    },
  };
}

function clampNonNegativeInt(value, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : fallback;
}

function sanitizeData(raw) {
  const defaults = createDefaultData();
  if (!raw || typeof raw !== 'object') {
    return defaults;
  }

  const rawSettings = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  const settings = {
    theme: VALID_THEMES.includes(rawSettings.theme)
      ? rawSettings.theme
      : defaults.settings.theme,
    preferredMode: VALID_MODES.includes(rawSettings.preferredMode)
      ? rawSettings.preferredMode
      : defaults.settings.preferredMode,
    preferredDifficulty: VALID_DIFFICULTIES.includes(rawSettings.preferredDifficulty)
      ? rawSettings.preferredDifficulty
      : defaults.settings.preferredDifficulty,
    soundEnabled:
      typeof rawSettings.soundEnabled === 'boolean'
        ? rawSettings.soundEnabled
        : defaults.settings.soundEnabled,
    musicEnabled:
      typeof rawSettings.musicEnabled === 'boolean'
        ? rawSettings.musicEnabled
        : defaults.settings.musicEnabled,
    vibrationEnabled:
      typeof rawSettings.vibrationEnabled === 'boolean'
        ? rawSettings.vibrationEnabled
        : defaults.settings.vibrationEnabled,
    showGrid:
      typeof rawSettings.showGrid === 'boolean'
        ? rawSettings.showGrid
        : defaults.settings.showGrid,
    mobileControls: VALID_MOBILE_CONTROLS.includes(rawSettings.mobileControls)
      ? rawSettings.mobileControls
      : defaults.settings.mobileControls,
  };

  const bestScores = {};
  if (raw.bestScores && typeof raw.bestScores === 'object') {
    for (const [key, entry] of Object.entries(raw.bestScores)) {
      const [mode, difficulty] = key.split(':');
      if (
        !VALID_MODES.includes(mode) ||
        !VALID_DIFFICULTIES.includes(difficulty) ||
        !entry ||
        typeof entry !== 'object'
      ) {
        continue;
      }
      const score = clampNonNegativeInt(entry.score, -1);
      if (score < 0) continue;
      bestScores[key] = {
        mode,
        difficulty,
        score,
        level: Math.max(1, clampNonNegativeInt(entry.level, 1)),
        food: clampNonNegativeInt(entry.food, 0),
        durationMs: clampNonNegativeInt(entry.durationMs, 0),
        date: typeof entry.date === 'string' && !Number.isNaN(Date.parse(entry.date))
          ? entry.date
          : new Date().toISOString(),
      };
    }
  }

  const rawStats = raw.stats && typeof raw.stats === 'object' ? raw.stats : {};
  const stats = {
    gamesPlayed: clampNonNegativeInt(rawStats.gamesPlayed, 0),
    totalScore: clampNonNegativeInt(rawStats.totalScore, 0),
    totalFood: clampNonNegativeInt(rawStats.totalFood, 0),
    totalDurationMs: clampNonNegativeInt(rawStats.totalDurationMs, 0),
    victories: clampNonNegativeInt(rawStats.victories, 0),
  };

  return {
    version: SCHEMA_VERSION,
    settings,
    bestScores,
    stats,
  };
}

export class StorageManager {
  constructor(storageKey = STORAGE_KEY) {
    this.storageKey = storageKey;
    this.storageAvailable = this.checkAvailability();
    this.data = this.load();
  }

  checkAvailability() {
    try {
      const testKey = '__snake_storage_probe__';
      window.localStorage.setItem(testKey, '1');
      window.localStorage.removeItem(testKey);
      return true;
    } catch {
      return false;
    }
  }

  load() {
    if (!this.storageAvailable) {
      return createDefaultData();
    }
    try {
      const rawText = window.localStorage.getItem(this.storageKey);
      if (!rawText) {
        return createDefaultData();
      }
      const parsed = JSON.parse(rawText);
      const clean = sanitizeData(parsed);
      return clean;
    } catch {
      // Corrupted JSON or unexpected error: reset cleanly without throwing
      const fallback = createDefaultData();
      this.save(fallback);
      return fallback;
    }
  }

  save(dataToWrite = this.data) {
    this.data = dataToWrite;
    if (!this.storageAvailable) return false;
    try {
      window.localStorage.setItem(this.storageKey, JSON.stringify(this.data));
      return true;
    } catch {
      return false;
    }
  }

  getSettings() {
    return { ...this.data.settings };
  }

  updateSettings(partial) {
    const merged = {
      ...this.data,
      settings: {
        ...this.data.settings,
        ...partial,
      },
    };
    this.data = sanitizeData(merged);
    this.save();
    return this.getSettings();
  }

  static scoreKey(mode, difficulty) {
    return `${mode}:${difficulty}`;
  }

  getBestScore(mode, difficulty) {
    const key = StorageManager.scoreKey(mode, difficulty);
    const entry = this.data.bestScores[key];
    return entry ? entry.score : 0;
  }

  getAllBestScores(filterMode = 'all') {
    const entries = Object.values(this.data.bestScores).filter((entry) =>
      filterMode === 'all' ? true : entry.mode === filterMode
    );
    return entries.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return Date.parse(b.date) - Date.parse(a.date);
    });
  }

  recordRun({ mode, difficulty, score, level, food, durationMs, victory = false }) {
    const safeScore = clampNonNegativeInt(score, 0);
    const safeLevel = Math.max(1, clampNonNegativeInt(level, 1));
    const safeFood = clampNonNegativeInt(food, 0);
    const safeDuration = clampNonNegativeInt(durationMs, 0);

    // Update lifetime statistics
    this.data.stats.gamesPlayed += 1;
    this.data.stats.totalScore += safeScore;
    this.data.stats.totalFood += safeFood;
    this.data.stats.totalDurationMs += safeDuration;
    if (victory) {
      this.data.stats.victories += 1;
    }

    // Check high score per mode + difficulty combination
    const key = StorageManager.scoreKey(mode, difficulty);
    const existing = this.data.bestScores[key];
    let isNewHighScore = false;

    if (safeScore > 0 && (!existing || safeScore > existing.score)) {
      isNewHighScore = true;
      this.data.bestScores[key] = {
        mode,
        difficulty,
        score: safeScore,
        level: safeLevel,
        food: safeFood,
        durationMs: safeDuration,
        date: new Date().toISOString(),
      };
    }

    this.save();

    return {
      isNewHighScore,
      bestScore: this.getBestScore(mode, difficulty),
    };
  }

  getStats() {
    const { gamesPlayed, totalScore, totalFood, totalDurationMs, victories } =
      this.data.stats;
    const averageScore =
      gamesPlayed > 0 ? Math.round(totalScore / gamesPlayed) : 0;
    return {
      gamesPlayed,
      totalScore,
      averageScore,
      totalFood,
      totalDurationMs,
      victories,
    };
  }

  clearHighScores() {
    this.data.bestScores = {};
    this.save();
  }

  resetStats() {
    this.data.stats = {
      gamesPlayed: 0,
      totalScore: 0,
      totalFood: 0,
      totalDurationMs: 0,
      victories: 0,
    };
    this.save();
  }
}
