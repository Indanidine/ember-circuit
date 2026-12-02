// Sound, synthesized live with WebAudio: an engine hum that follows
// speed, countdown beeps and a finish fanfare. No audio files, no network.

import { AUDIO } from './config.js';

export class Sound {
  constructor() {
    this.ctx = null;
    this.engineOsc = null;
    this.engineOsc2 = null;
    this.engineGain = null;
    this.muted = false;
    this.started = false;
  }

  // Call from a user gesture; browsers block audio before one.
  ensure() {
    if (this.started) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc2 = this.ctx.createOscillator();
      this.engineOsc2.type = 'square';
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 900;
      this.engineOsc.connect(filter);
      this.engineOsc2.connect(filter);
      filter.connect(this.engineGain);
      this.engineGain.connect(this.ctx.destination);
      this.engineOsc.frequency.value = AUDIO.engineBase;
      this.engineOsc2.frequency.value = AUDIO.engineBase * 0.5;
      this.engineOsc.start();
      this.engineOsc2.start();
      this.started = true;
    } catch {
      this.ctx = null;
    }
  }

  setEngine(speedFrac, throttle) {
    if (!this.started || this.muted) return;
    const t = this.ctx.currentTime;
    const freq = AUDIO.engineBase + (AUDIO.engineTop - AUDIO.engineBase) * speedFrac;
    this.engineOsc.frequency.setTargetAtTime(freq, t, 0.06);
    this.engineOsc2.frequency.setTargetAtTime(freq * 0.5 + 3, t, 0.06);
    const vol = 0.028 + 0.05 * speedFrac * (0.4 + 0.6 * throttle);
    this.engineGain.gain.setTargetAtTime(vol, t, 0.1);
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.engineGain && this.ctx) {
      this.engineGain.gain.setTargetAtTime(muted ? 0 : 0.04, this.ctx.currentTime, 0.05);
    }
  }

  beep(freq, dur = 0.12) {
    if (!this.started || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.12, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur);
  }

  fanfare() {
    if (!this.started || this.muted) return;
    const notes = [523, 659, 784, 1047];
    notes.forEach((freq, i) => {
      setTimeout(() => this.beep(freq, 0.22), i * 130);
    });
  }
}
