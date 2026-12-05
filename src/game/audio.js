export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.chargeOsc = null;
    this.chargeGain = null;
    this.noiseBuffer = null;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    }
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return false;
    try {
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.2;
      this.master.connect(this.ctx.destination);
      return true;
    } catch {
      this.ctx = null;
      return false;
    }
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) {
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(muted ? 0 : 0.2, t, 0.03);
    }
    if (muted) this.stopCharge();
  }

  tone({
    freq = 440,
    endFreq = null,
    duration = 0.2,
    type = 'sine',
    gain = 0.06,
    delay = 0,
    attack = 0.008,
  } = {}) {
    if (!this.ensure() || this.muted) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (endFreq != null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + duration + 0.03);
  }

  noise({ duration = 0.3, gain = 0.08, filterFreq = 900, delay = 0 } = {}) {
    if (!this.ensure() || this.muted) return;
    const ctx = this.ctx;
    if (!this.noiseBuffer) {
      const len = Math.floor(ctx.sampleRate * 1.2);
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
      this.noiseBuffer = buffer;
    }
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, t0);
    filter.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t0);
    src.stop(t0 + duration + 0.02);
  }

  click() {
    this.tone({ freq: 640, endFreq: 820, duration: 0.07, type: 'triangle', gain: 0.028 });
  }

  select() {
    this.tone({ freq: 420, endFreq: 760, duration: 0.18, type: 'sine', gain: 0.04 });
    this.tone({ freq: 980, endFreq: 1320, duration: 0.2, type: 'triangle', gain: 0.022, delay: 0.04 });
  }

  lock() {
    this.tone({ freq: 220, endFreq: 190, duration: 0.16, type: 'square', gain: 0.022 });
    this.tone({ freq: 440, duration: 0.08, type: 'square', gain: 0.012, delay: 0.09 });
  }

  alarm() {
    this.tone({ freq: 820, endFreq: 820, duration: 0.1, type: 'square', gain: 0.035 });
    this.tone({ freq: 620, endFreq: 620, duration: 0.12, type: 'square', gain: 0.03, delay: 0.14 });
    this.tone({ freq: 820, endFreq: 820, duration: 0.1, type: 'square', gain: 0.026, delay: 0.3 });
  }

  beginCharge() {
    if (!this.ensure() || this.muted || this.chargeOsc) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1400;
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(75, t0);
    osc.frequency.exponentialRampToValueAtTime(280, t0 + 3);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.022, t0 + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.045, t0 + 2.9);
    osc.connect(filter).connect(gain).connect(this.master);
    osc.start(t0);
    this.chargeOsc = osc;
    this.chargeGain = gain;
  }

  stopCharge() {
    if (!this.ctx || !this.chargeOsc) return;
    const t = this.ctx.currentTime;
    try {
      this.chargeGain.gain.cancelScheduledValues(t);
      this.chargeGain.gain.setTargetAtTime(0.0001, t, 0.025);
      this.chargeOsc.stop(t + 0.08);
    } catch {
      /* already stopped */
    }
    this.chargeOsc = null;
    this.chargeGain = null;
  }

  laser() {
    this.stopCharge();
    this.noise({ duration: 0.32, gain: 0.11, filterFreq: 1800 });
    this.tone({ freq: 1450, endFreq: 120, duration: 0.34, type: 'sawtooth', gain: 0.055 });
    this.tone({ freq: 290, endFreq: 58, duration: 0.4, type: 'sine', gain: 0.09 });
  }

  impact() {
    this.noise({ duration: 0.5, gain: 0.12, filterFreq: 480 });
    this.tone({ freq: 105, endFreq: 34, duration: 0.55, type: 'sine', gain: 0.12 });
    this.tone({ freq: 260, endFreq: 70, duration: 0.4, type: 'square', gain: 0.03 });
  }

  hitPlayer() {
    this.impact();
    this.alarm();
  }

  error() {
    this.stopCharge();
    this.tone({ freq: 220, endFreq: 105, duration: 0.22, type: 'square', gain: 0.035 });
  }

  capture() {
    this.tone({ freq: 520, endFreq: 660, duration: 0.15, type: 'sine', gain: 0.05 });
    this.tone({ freq: 780, endFreq: 1040, duration: 0.22, type: 'triangle', gain: 0.035, delay: 0.08 });
    this.tone({ freq: 1560, duration: 0.24, type: 'sine', gain: 0.02, delay: 0.16 });
  }

  counter() {
    this.stopCharge();
    this.noise({ duration: 0.32, gain: 0.1, filterFreq: 2600 });
    this.tone({ freq: 1320, endFreq: 2640, duration: 0.2, type: 'sine', gain: 0.045 });
    this.tone({ freq: 660, endFreq: 1320, duration: 0.35, type: 'triangle', gain: 0.035, delay: 0.04 });
  }

  victory() {
    const notes = [392, 523.25, 659.25, 783.99];
    notes.forEach((freq, index) => {
      this.tone({
        freq,
        duration: 0.7,
        type: 'sine',
        gain: 0.045,
        delay: index * 0.16,
      });
      this.tone({
        freq: freq / 2,
        duration: 0.8,
        type: 'triangle',
        gain: 0.025,
        delay: index * 0.16,
      });
    });
  }
}
