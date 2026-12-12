/**
 * Web Audio API sound effects & original chiptune background music engine.
 * Lazily unlocks AudioContext on first user interaction and degrades gracefully when unavailable.
 */

const MELODY_NOTES = [
  261.63, 329.63, 392.0, 523.25,
  440.0, 392.0, 329.63, 293.66,
  261.63, 293.66, 329.63, 392.0,
  329.63, 293.66, 261.63, 0,
];

const BASS_NOTES = [
  130.81, 0, 130.81, 0,
  110.0, 0, 110.0, 0,
  146.83, 0, 146.83, 0,
  98.0, 0, 130.81, 0,
];

export class AudioEngine {
  constructor({ soundEnabled = true, musicEnabled = false } = {}) {
    this.soundEnabled = Boolean(soundEnabled);
    this.musicEnabled = Boolean(musicEnabled);
    this.ctx = null;
    this.masterGain = null;
    this.musicGain = null;
    this.musicTimer = null;
    this.musicStep = 0;
    this.musicShouldPlay = false;
    this.supported =
      typeof window !== 'undefined' &&
      Boolean(window.AudioContext || window.webkitAudioContext);
  }

  unlock() {
    if (!this.supported) return false;
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.7;
        this.masterGain.connect(this.ctx.destination);

        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = 0.16;
        this.musicGain.connect(this.masterGain);
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (this.musicEnabled && this.musicShouldPlay && !this.musicTimer) {
        this.startMusicLoop();
      }
      return true;
    } catch {
      this.supported = false;
      return false;
    }
  }

  setSoundEnabled(enabled) {
    this.soundEnabled = Boolean(enabled);
  }

  setMusicEnabled(enabled) {
    this.musicEnabled = Boolean(enabled);
    if (!this.musicEnabled) {
      this.stopMusicLoop();
    } else if (this.musicShouldPlay) {
      this.unlock();
      this.startMusicLoop();
    }
  }

  setMusicActive(active) {
    this.musicShouldPlay = Boolean(active);
    if (this.musicShouldPlay && this.musicEnabled) {
      this.startMusicLoop();
    } else {
      this.stopMusicLoop();
    }
  }

  scheduleTone({
    freq,
    endFreq = null,
    startOffset = 0,
    duration = 0.1,
    type = 'sine',
    volume = 0.16,
    target = null,
  }) {
    if (!this.ctx || !this.masterGain) return;
    if (this.ctx.state !== 'running') return;

    try {
      const now = this.ctx.currentTime + startOffset;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      }

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.015, duration * 0.3));
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(gain);
      gain.connect(target || this.masterGain);

      osc.start(now);
      osc.stop(now + duration + 0.01);
    } catch {
      // Safely ignore audio scheduling errors on restricted devices
    }
  }

  playClick() {
    if (!this.soundEnabled) return;
    if (!this.unlock()) return;
    this.scheduleTone({
      freq: 520,
      endFreq: 680,
      duration: 0.045,
      type: 'triangle',
      volume: 0.09,
    });
  }

  playStart() {
    if (!this.soundEnabled) return;
    if (!this.unlock()) return;
    const notes = [330, 440, 554.37, 659.25];
    notes.forEach((freq, i) => {
      this.scheduleTone({
        freq,
        startOffset: i * 0.055,
        duration: 0.09,
        type: 'square',
        volume: 0.08,
      });
    });
  }

  playEat() {
    if (!this.soundEnabled) return;
    if (!this.unlock()) return;
    this.scheduleTone({
      freq: 460,
      endFreq: 690,
      duration: 0.075,
      type: 'triangle',
      volume: 0.16,
    });
    this.scheduleTone({
      freq: 690,
      endFreq: 880,
      startOffset: 0.055,
      duration: 0.075,
      type: 'sine',
      volume: 0.13,
    });
  }

  playBonus() {
    if (!this.soundEnabled) return;
    if (!this.unlock()) return;
    const notes = [587.33, 739.99, 880, 1174.66];
    notes.forEach((freq, i) => {
      this.scheduleTone({
        freq,
        startOffset: i * 0.055,
        duration: 0.12,
        type: 'triangle',
        volume: 0.15,
      });
    });
  }

  playLevelUp() {
    if (!this.soundEnabled) return;
    if (!this.unlock()) return;
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((freq, i) => {
      this.scheduleTone({
        freq,
        startOffset: i * 0.07,
        duration: 0.14,
        type: 'square',
        volume: 0.09,
      });
    });
  }

  playGameOver() {
    if (!this.soundEnabled) return;
    if (!this.unlock()) return;
    const notes = [
      { freq: 349.23, endFreq: 311.13, offset: 0, duration: 0.14 },
      { freq: 293.66, endFreq: 246.94, offset: 0.13, duration: 0.16 },
      { freq: 220.0, endFreq: 146.83, offset: 0.28, duration: 0.28 },
    ];
    notes.forEach((n) => {
      this.scheduleTone({
        freq: n.freq,
        endFreq: n.endFreq,
        startOffset: n.offset,
        duration: n.duration,
        type: 'sawtooth',
        volume: 0.1,
      });
    });
  }

  playNewHighScore() {
    if (!this.soundEnabled) return;
    if (!this.unlock()) return;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((freq, i) => {
      this.scheduleTone({
        freq,
        startOffset: i * 0.075,
        duration: i === notes.length - 1 ? 0.3 : 0.12,
        type: 'triangle',
        volume: 0.14,
      });
    });
  }

  playVictory() {
    if (!this.soundEnabled) return;
    if (!this.unlock()) return;
    const notes = [523.25, 659.25, 783.99, 1046.5, 987.77, 1046.5];
    notes.forEach((freq, i) => {
      this.scheduleTone({
        freq,
        startOffset: i * 0.09,
        duration: i === notes.length - 1 ? 0.36 : 0.14,
        type: 'square',
        volume: 0.1,
      });
    });
  }

  startMusicLoop() {
    if (!this.musicEnabled || !this.musicShouldPlay || this.musicTimer) return;
    if (!this.ctx || this.ctx.state !== 'running') return;

    const stepMs = 240;
    this.musicTimer = window.setInterval(() => {
      if (!this.musicEnabled || !this.musicShouldPlay || !this.ctx || this.ctx.state !== 'running') {
        this.stopMusicLoop();
        return;
      }
      const idx = this.musicStep % MELODY_NOTES.length;
      const melodyFreq = MELODY_NOTES[idx];
      const bassFreq = BASS_NOTES[idx];

      if (melodyFreq > 0) {
        this.scheduleTone({
          freq: melodyFreq,
          duration: 0.14,
          type: 'triangle',
          volume: 0.18,
          target: this.musicGain,
        });
      }
      if (bassFreq > 0) {
        this.scheduleTone({
          freq: bassFreq,
          duration: 0.18,
          type: 'sine',
          volume: 0.22,
          target: this.musicGain,
        });
      }
      this.musicStep = (this.musicStep + 1) % MELODY_NOTES.length;
    }, stepMs);
  }

  stopMusicLoop() {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  destroy() {
    this.stopMusicLoop();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
