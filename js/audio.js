/* ==========================================================================
   js/audio.js — Lightweight Web Audio API Sound Effects Engine
   Zero external audio files required; safe autoplay unlock & mute persistence
   ========================================================================== */
(function (global) {
  'use strict';

  const IPLHC = (global.IPLHC = global.IPLHC || {});
  const MUTE_KEY = 'iplhc_muted_v1';

  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
      try {
        this.muted = localStorage.getItem(MUTE_KEY) === '1';
      } catch (_) {}
    }

    ensureContext() {
      if (this.muted) return null;
      if (!this.ctx) {
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    toggleMute() {
      this.muted = !this.muted;
      try {
        localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
      } catch (_) {}
      if (!this.muted) {
        this.playClick();
      }
      return this.muted;
    }

    _noiseBuffer(ctx, duration) {
      const len = Math.max(1, Math.floor(ctx.sampleRate * duration));
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      return buffer;
    }

    _playTone(ctx, freqStart, freqEnd, duration, type, volume, delay) {
      const t = ctx.currentTime + (delay || 0);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freqStart, t);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + duration);
      }
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(volume || 0.14, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + duration + 0.02);
    }

    _playCrowdRoar(ctx, duration, volume, filterFreq, delay) {
      const t = ctx.currentTime + (delay || 0);
      const src = ctx.createBufferSource();
      src.buffer = this._noiseBuffer(ctx, duration);

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(filterFreq || 850, t);
      filter.Q.setValueAtTime(0.75, t);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(volume || 0.16, t + 0.08);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(t);
      src.stop(t + duration + 0.04);
    }

    playClick() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      this._playTone(ctx, 520, 680, 0.06, 'triangle', 0.08);
    }

    playLock() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      this._playTone(ctx, 420, 640, 0.07, 'sine', 0.09);
      this._playTone(ctx, 640, 880, 0.08, 'sine', 0.06, 0.05);
    }

    playTickUrgent() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      this._playTone(ctx, 880, 740, 0.07, 'square', 0.045);
    }

    playCoinFlip() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      for (let i = 0; i < 6; i++) {
        this._playTone(ctx, 900 + i * 110, 1200 + i * 60, 0.05, 'sine', 0.06, i * 0.08);
      }
      this._playTone(ctx, 1180, 920, 0.28, 'triangle', 0.12, 0.95);
    }

    playBatCrack(strength) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const vol = 0.16 + (strength || 0.5) * 0.14;
      // Sharp wooden transient
      const src = ctx.createBufferSource();
      src.buffer = this._noiseBuffer(ctx, 0.055);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1400 + (strength || 0.5) * 600, ctx.currentTime);
      bp.Q.setValueAtTime(2.5, ctx.currentTime);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(vol, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.055);
      src.connect(bp);
      bp.connect(gain);
      gain.connect(ctx.destination);
      src.start();
      this._playTone(ctx, 320, 140, 0.06, 'triangle', vol * 0.8);
    }

    playDot() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      // Soft leather glove thud
      this._playTone(ctx, 180, 95, 0.09, 'sine', 0.11, 0.12);
    }

    playRuns(runs) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      this.playBatCrack(0.45 + runs * 0.08);
      this._playCrowdRoar(ctx, 0.55, 0.08, 700, 0.1);
      this._playTone(ctx, 440, 587, 0.12, 'triangle', 0.07, 0.12);
    }

    playFour() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      this.playBatCrack(0.85);
      this._playCrowdRoar(ctx, 1.35, 0.18, 950, 0.14);
      // Crisp boundary chime
      const notes = [523.25, 659.25, 783.99];
      notes.forEach((n, idx) => {
        this._playTone(ctx, n, n, 0.22, 'triangle', 0.1, 0.18 + idx * 0.07);
      });
    }

    playSix() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      this.playBatCrack(1.0);
      this._playCrowdRoar(ctx, 2.0, 0.24, 1100, 0.15);
      // Stadium fanfare chord
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, idx) => {
        this._playTone(ctx, n, n * 1.01, 0.36, 'sawtooth', 0.055, 0.22 + idx * 0.06);
      });
    }

    playWicket() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      // Stump shatter: multiple clattering wooden pops
      [0, 0.035, 0.075, 0.13].forEach((delay, idx) => {
        const src = ctx.createBufferSource();
        src.buffer = this._noiseBuffer(ctx, 0.07);
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(1600 - idx * 240, ctx.currentTime + delay);
        filter.Q.setValueAtTime(3.0, ctx.currentTime + delay);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.24 - idx * 0.04, ctx.currentTime + delay);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + delay + 0.07);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        src.start(ctx.currentTime + delay);
      });
      this._playTone(ctx, 320, 110, 0.42, 'sawtooth', 0.08, 0.05);
      this._playCrowdRoar(ctx, 1.4, 0.2, 650, 0.16);
    }

    playChampion() {
      const ctx = this.ensureContext();
      if (!ctx) return;
      this._playCrowdRoar(ctx, 2.8, 0.2, 1050, 0);
      const melody = [523.25, 659.25, 783.99, 1046.5, 987.77, 1046.5];
      melody.forEach((n, i) => {
        this._playTone(ctx, n, n, 0.35, 'triangle', 0.12, 0.1 + i * 0.14);
      });
    }
  }

  IPLHC.Audio = new AudioEngine();
})(window);
