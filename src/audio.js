// Âm thanh tổng hợp 100% bằng Web Audio API.
export class Sound {
  constructor() { this.ctx = null; this.muted = false; this.master = null; this.last = {}; }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    this.ctx = new AC(); this.master = this.ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.8;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 0.5; const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
  }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 0.8; }
  _tone(freq, dur, vol, type = 'sine', slide = 0) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, c.currentTime);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), c.currentTime + dur);
    g.gain.setValueAtTime(vol, c.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
    o.connect(g); g.connect(this.master); o.start(); o.stop(c.currentTime + dur + 0.02);
  }
  _noise(dur, vol, freq, q = 1, type = 'bandpass') {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(vol, c.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(); s.stop(c.currentTime + dur + 0.02);
  }
  _throttle(key, ms) { const n = performance.now(); if (this.last[key] && n - this.last[key] < ms) return false; this.last[key] = n; return true; }
  play(ev) {
    if (!this.ctx || this.muted) return;
    switch (ev.type) {
      case 'cuehit': { const v = 0.25 + 0.6 * Math.min(1, ev.power); this._noise(0.05, v, 2400, 2); this._tone(180 + 120 * ev.power, 0.08, v * 0.7, 'triangle', 0.5); break; }
      case 'ball': { if (!this._throttle('b' + ev.a, 25)) return; const v = Math.min(1, ev.speed / 5) * 0.8 + 0.08;
        const f = 2400 + Math.random() * 600; this._tone(f, 0.07, v * 0.5, 'sine', 0.7); this._noise(0.03, v * 0.5, 4500, 3); break; }
      case 'cushion': { if (!this._throttle('c' + ev.id, 40)) return; const v = Math.min(1, ev.speed / 4) * 0.8 + 0.05;
        this._tone(120, 0.12, v, 'sine', 0.6); this._noise(0.06, v * 0.4, 700, 1); break; }
      case 'pocket': { const v = 0.5; this._tone(110, 0.25, v, 'sine', 0.5); this._noise(0.35, 0.25, 500, 1.5); setTimeout(() => this.ctx && this._tone(90, 0.2, 0.3, 'sine', 0.7), 160); break; }
      case 'bounce': { this._tone(260, 0.05, 0.3, 'triangle', 0.6); break; }
      case 'ui': this._tone(660, 0.06, 0.15, 'sine'); break;
      case 'win': [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this._tone(f, 0.3, 0.2, 'triangle'), i * 120)); break;
      case 'foul': this._tone(160, 0.35, 0.25, 'sawtooth', 0.6); break;
    }
  }
}
