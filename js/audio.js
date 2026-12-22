// Procedural Web Audio engine for SUNSET APEX
(function (global) {
  'use strict';

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.muted = false;
      this.unlocked = false;

      // Continuous nodes
      this.engineOsc1 = null;
      this.engineOsc2 = null;
      this.engineFilter = null;
      this.engineGain = null;

      this.screechFilter = null;
      this.screechGain = null;

      this.windFilter = null;
      this.windGain = null;

      this.noiseBuffer = null;
      this.lastShiftPop = 0;
    }

    init() {
      if (this.unlocked) {
        if (this.ctx && this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {});
        }
        return;
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.42;
      this.master.connect(this.ctx.destination);

      // Shared white noise buffer (2s)
      const len = this.ctx.sampleRate * 2;
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Engine synth (sawtooth + sub triangle -> lowpass -> gain)
      this.engineOsc1 = this.ctx.createOscillator();
      this.engineOsc2 = this.ctx.createOscillator();
      this.engineOsc1.type = 'sawtooth';
      this.engineOsc2.type = 'triangle';
      this.engineOsc1.frequency.value = 65;
      this.engineOsc2.frequency.value = 32.5;

      const oscMix1 = this.ctx.createGain();
      const oscMix2 = this.ctx.createGain();
      oscMix1.gain.value = 0.55;
      oscMix2.gain.value = 0.45;

      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 360;
      this.engineFilter.Q.value = 2.6;

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;

      this.engineOsc1.connect(oscMix1);
      this.engineOsc2.connect(oscMix2);
      oscMix1.connect(this.engineFilter);
      oscMix2.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.master);

      this.engineOsc1.start();
      this.engineOsc2.start();

      // Tire screech / gravel noise loop
      const screechSrc = this.ctx.createBufferSource();
      screechSrc.buffer = this.noiseBuffer;
      screechSrc.loop = true;

      this.screechFilter = this.ctx.createBiquadFilter();
      this.screechFilter.type = 'bandpass';
      this.screechFilter.frequency.value = 1350;
      this.screechFilter.Q.value = 5.0;

      this.screechGain = this.ctx.createGain();
      this.screechGain.gain.value = 0;

      screechSrc.connect(this.screechFilter);
      this.screechFilter.connect(this.screechGain);
      this.screechGain.connect(this.master);
      screechSrc.start();

      // Slipstream / wind noise loop
      const windSrc = this.ctx.createBufferSource();
      windSrc.buffer = this.noiseBuffer;
      windSrc.loop = true;

      this.windFilter = this.ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 480;
      this.windFilter.Q.value = 0.9;

      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0;

      windSrc.connect(this.windFilter);
      this.windFilter.connect(this.windGain);
      this.windGain.connect(this.master);
      windSrc.start();

      this.unlocked = true;
    }

    setMuted(muted) {
      this.muted = muted;
      if (this.master && this.ctx) {
        this.master.gain.setTargetAtTime(muted ? 0 : 0.42, this.ctx.currentTime, 0.04);
      }
    }

    toggleMute() {
      this.setMuted(!this.muted);
      return this.muted;
    }

    updateVehicle(active, rpm, throttle, speedRatio, slip, offTrack, drafting, boosting, enginePitch = 1) {
      if (!this.unlocked || !this.ctx) return;
      const now = this.ctx.currentTime;

      if (!active || this.muted) {
        this.engineGain.gain.setTargetAtTime(0, now, 0.08);
        this.screechGain.gain.setTargetAtTime(0, now, 0.06);
        this.windGain.gain.setTargetAtTime(0, now, 0.08);
        return;
      }

      // Engine pitch & timbre
      const boostPitch = boosting ? 1.18 : 1.0;
      const baseFreq = (58 + rpm * 155) * enginePitch * boostPitch;
      this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.035);
      this.engineOsc2.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.035);
      this.engineFilter.frequency.setTargetAtTime(280 + rpm * 850 + throttle * 420 + (boosting ? 500 : 0), now, 0.05);
      this.engineGain.gain.setTargetAtTime(0.08 + throttle * 0.11 + (boosting ? 0.05 : 0), now, 0.05);

      // Tire screech vs gravel rumble
      const screechAmt = Math.min(1, Math.max(0, slip));
      if (offTrack && speedRatio > 0.12) {
        this.screechFilter.frequency.setTargetAtTime(420 + speedRatio * 220, now, 0.05);
        this.screechFilter.Q.setTargetAtTime(1.1, now, 0.05);
        this.screechGain.gain.setTargetAtTime(Math.min(0.22, speedRatio * 0.2), now, 0.05);
      } else if (screechAmt > 0.12) {
        this.screechFilter.frequency.setTargetAtTime(1250 + screechAmt * 420, now, 0.05);
        this.screechFilter.Q.setTargetAtTime(6.0, now, 0.05);
        this.screechGain.gain.setTargetAtTime(screechAmt * 0.14, now, 0.04);
      } else {
        this.screechGain.gain.setTargetAtTime(0, now, 0.06);
      }

      // Wind & slipstream rush
      const windLevel = Math.max(0, (speedRatio - 0.35) * 0.11) + (drafting ? 0.13 : 0) + (boosting ? 0.14 : 0);
      this.windFilter.frequency.setTargetAtTime(drafting ? 780 : boosting ? 950 : 360 + speedRatio * 340, now, 0.07);
      this.windGain.gain.setTargetAtTime(Math.min(0.28, windLevel), now, 0.07);
    }

    playGearShift() {
      if (!this.unlocked || this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      if (now - this.lastShiftPop < 0.2) return;
      this.lastShiftPop = now;

      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 260;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.18, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      src.connect(f);
      f.connect(g);
      g.connect(this.master);
      src.start(now);
      src.stop(now + 0.07);
    }

    playTurbo(tier = 1) {
      if (!this.unlocked || this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;

      // Whoosh sweep
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 2.0;
      filter.frequency.setValueAtTime(380, now);
      filter.frequency.exponentialRampToValueAtTime(1600 + tier * 500, now + 0.18);
      filter.frequency.exponentialRampToValueAtTime(420, now + 0.45);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.01, now);
      gain.gain.linearRampToValueAtTime(0.22 + tier * 0.06, now + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      src.start(now);
      src.stop(now + 0.5);

      // Synth ignition chirp
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      const base = 240 + tier * 110;
      osc.frequency.setValueAtTime(base, now);
      osc.frequency.exponentialRampToValueAtTime(base * 2.1, now + 0.16);
      const og = this.ctx.createGain();
      og.gain.setValueAtTime(0.14, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.connect(og);
      og.connect(this.master);
      osc.start(now);
      osc.stop(now + 0.25);
    }

    playApex() {
      if (!this.unlocked || this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const notes = [587.33, 880, 1174.66]; // D5 - A5 - D6 sparkle
      notes.forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const g = this.ctx.createGain();
        const t = now + i * 0.04;
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.12, t + 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
        osc.connect(g);
        g.connect(this.master);
        osc.start(t);
        osc.stop(t + 0.3);
      });
    }

    playImpact(intensity = 0.5, isWall = false) {
      if (!this.unlocked || this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const vol = Math.min(0.45, Math.max(0.05, intensity * 0.38));

      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(isWall ? 130 : 175, now);
      osc.frequency.exponentialRampToValueAtTime(42, now + 0.12);
      const og = this.ctx.createGain();
      og.gain.setValueAtTime(vol, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(og);
      og.connect(this.master);
      osc.start(now);
      osc.stop(now + 0.16);

      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = isWall ? 800 : 1600;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(vol * 0.55, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      src.connect(f);
      f.connect(ng);
      ng.connect(this.master);
      src.start(now);
      src.stop(now + 0.1);
    }

    playCountdown(isGo = false) {
      if (!this.unlocked || this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      osc.type = isGo ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(isGo ? 784 : 392, now);
      if (isGo) osc.frequency.exponentialRampToValueAtTime(1046.5, now + 0.22);

      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = isGo ? 2400 : 1400;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(isGo ? 0.22 : 0.18, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.45 : 0.22));
      osc.connect(f);
      f.connect(g);
      g.connect(this.master);
      osc.start(now);
      osc.stop(now + (isGo ? 0.48 : 0.24));
    }

    playLap(isFinalLap = false) {
      if (!this.unlocked || this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const seq = isFinalLap ? [523.25, 659.25, 783.99, 1046.5] : [440, 554.37, 659.25];
      seq.forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        const g = this.ctx.createGain();
        const t = now + i * 0.08;
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.16, t + 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
        osc.connect(g);
        g.connect(this.master);
        osc.start(t);
        osc.stop(t + 0.36);
      });
    }

    playFinish(won = false) {
      if (!this.unlocked || this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const seq = won
        ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
        : [392, 493.88, 587.33, 783.99];
      seq.forEach((freq, i) => {
        const osc = this.ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        const g = this.ctx.createGain();
        const t = now + i * 0.095;
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.18, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
        osc.connect(g);
        g.connect(this.master);
        osc.start(t);
        osc.stop(t + 0.7);
      });
    }
  }

  global.SoundEngine = SoundEngine;
})(window);
