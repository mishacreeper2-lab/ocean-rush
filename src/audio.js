// Звук, синтезований у WebAudio: мотор, вода, вітер, дощ, грім, «пшшш» банки, сигнал воріт, ембієнт-музика.
export class Audio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.musicOn = true;
  }

  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);

    // реверб
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._impulse(2.8, 2.2);
    this.revGain = ctx.createGain(); this.revGain.gain.value = 0.35;
    this.reverb.connect(this.revGain).connect(this.master);

    this.noiseBuf = this._noise(3);
    this.brownBuf = this._brown(4);

    // мотор: два пилкоподібні осцилятори + шум, через фільтр і вейвшейпер
    this.engGain = ctx.createGain(); this.engGain.gain.value = 0;
    const shaper = ctx.createWaveShaper(); shaper.curve = this._curve(18);
    this.engFilter = ctx.createBiquadFilter(); this.engFilter.type = 'lowpass'; this.engFilter.frequency.value = 600; this.engFilter.Q.value = 2;
    this.o1 = ctx.createOscillator(); this.o1.type = 'sawtooth';
    this.o2 = ctx.createOscillator(); this.o2.type = 'square';
    this.o3 = ctx.createOscillator(); this.o3.type = 'sawtooth';
    const g1 = ctx.createGain(); g1.gain.value = 0.5;
    const g2 = ctx.createGain(); g2.gain.value = 0.22;
    const g3 = ctx.createGain(); g3.gain.value = 0.25;
    this.o1.connect(g1).connect(shaper); this.o2.connect(g2).connect(shaper); this.o3.connect(g3).connect(shaper);
    shaper.connect(this.engFilter).connect(this.engGain).connect(this.master);
    this.o1.start(); this.o2.start(); this.o3.start();
    // вой прискорення
    this.whine = ctx.createOscillator(); this.whine.type = 'triangle';
    this.whineGain = ctx.createGain(); this.whineGain.gain.value = 0;
    this.whine.connect(this.whineGain).connect(this.master); this.whine.start();

    // шум води під корпусом
    this.water = this._loop(this.noiseBuf);
    this.waterF = ctx.createBiquadFilter(); this.waterF.type = 'bandpass'; this.waterF.frequency.value = 900; this.waterF.Q.value = 0.6;
    this.waterG = ctx.createGain(); this.waterG.gain.value = 0;
    this.water.connect(this.waterF).connect(this.waterG).connect(this.master);

    // океан (хвилі)
    this.ocean = this._loop(this.brownBuf);
    this.oceanF = ctx.createBiquadFilter(); this.oceanF.type = 'lowpass'; this.oceanF.frequency.value = 500;
    this.oceanG = ctx.createGain(); this.oceanG.gain.value = 0.25;
    this.ocean.connect(this.oceanF).connect(this.oceanG).connect(this.master);

    // вітер / дощ
    this.wind = this._loop(this.noiseBuf, 1.3);
    this.windF = ctx.createBiquadFilter(); this.windF.type = 'bandpass'; this.windF.frequency.value = 500; this.windF.Q.value = 1.5;
    this.windG = ctx.createGain(); this.windG.gain.value = 0;
    this.wind.connect(this.windF).connect(this.windG).connect(this.master);
    this.rain = this._loop(this.noiseBuf, 0.7);
    this.rainF = ctx.createBiquadFilter(); this.rainF.type = 'highpass'; this.rainF.frequency.value = 2500;
    this.rainG = ctx.createGain(); this.rainG.gain.value = 0;
    this.rain.connect(this.rainF).connect(this.rainG).connect(this.master);

    // музика
    this.musicG = ctx.createGain(); this.musicG.gain.value = this.musicOn ? 0.16 : 0;
    this.musicG.connect(this.master);
    this.musicG.connect(this.reverb);
    this._nextChord = ctx.currentTime + 0.5;
    this._chordIdx = 0;
    this._t = 0;
  }

  _noise(sec) {
    const b = this.ctx.createBuffer(1, this.ctx.sampleRate * sec, this.ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  _brown(sec) {
    const b = this.ctx.createBuffer(1, this.ctx.sampleRate * sec, this.ctx.sampleRate);
    const d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
    return b;
  }
  _impulse(sec, decay) {
    const len = this.ctx.sampleRate * sec;
    const b = this.ctx.createBuffer(2, len, this.ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay); }
    return b;
  }
  _curve(k) {
    const n = 1024, c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / n) * 2 - 1; c[i] = ((1 + k) * x) / (1 + k * Math.abs(x)); }
    return c;
  }
  _loop(buf, rate = 1) {
    const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.start();
    return s;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }
  setMusic(on) {
    this.musicOn = on;
    if (this.musicG) this.musicG.gain.setTargetAtTime(on ? 0.16 : 0, this.ctx.currentTime, 0.3);
  }

  update(dt, s) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const sp = Math.min(1.4, s.speed / 30);
    const thr = Math.max(0, s.throttle);
    const rpm = 38 + sp * 70 + thr * 22 + (s.boost ? 25 : 0) + (s.air ? 30 : 0);
    this.o1.frequency.setTargetAtTime(rpm, t, 0.08);
    this.o2.frequency.setTargetAtTime(rpm * 0.5, t, 0.08);
    this.o3.frequency.setTargetAtTime(rpm * 1.007, t, 0.08);
    this.engFilter.frequency.setTargetAtTime(380 + sp * 900 + thr * 700 + (s.boost ? 900 : 0), t, 0.1);
    const eg = s.active ? 0.13 + thr * 0.12 + sp * 0.05 : 0.0;
    this.engGain.gain.setTargetAtTime(eg, t, 0.15);
    this.whine.frequency.setTargetAtTime(500 + sp * 900, t, 0.2);
    this.whineGain.gain.setTargetAtTime(s.boost && s.active ? 0.03 : 0, t, 0.2);
    const wg = s.active && !s.air ? Math.min(0.5, sp * 0.45) : 0;
    this.waterG.gain.setTargetAtTime(wg, t, 0.1);
    this.waterF.frequency.setTargetAtTime(500 + sp * 1200, t, 0.2);
    this._t += dt;
    const swell = 0.18 + 0.12 * Math.sin(this._t * 0.4) + s.sea * 0.15;
    this.oceanG.gain.setTargetAtTime(swell, t, 0.5);
    this.windG.gain.setTargetAtTime(0.02 + sp * 0.06 + s.storm * 0.22, t, 0.4);
    this.windF.frequency.setTargetAtTime(400 + sp * 500 + Math.sin(this._t * 0.7) * 120, t, 0.3);
    this.rainG.gain.setTargetAtTime(s.rain * 0.22, t, 0.6);

    // ембієнт-акорди
    if (this.musicOn && t > this._nextChord) this._playChord(t, s.night);
  }

  _playChord(t, night) {
    const day = [[57, 64, 69, 72, 76], [53, 60, 65, 69, 72], [48, 55, 64, 67, 71], [55, 62, 67, 71, 74]];
    const nightCh = [[50, 57, 62, 65, 69], [46, 53, 58, 62, 65], [48, 55, 60, 63, 67], [45, 52, 57, 60, 64]];
    const set = night > 0.5 ? nightCh : day;
    const ch = set[this._chordIdx++ % set.length];
    const dur = 7.5;
    this._nextChord = t + dur - 0.5;
    ch.forEach((n, i) => {
      const f = 440 * Math.pow(2, (n - 69) / 12);
      for (const det of [-4, 4]) {
        const o = this.ctx.createOscillator();
        o.type = i === 0 ? 'triangle' : 'sine';
        o.frequency.value = f; o.detune.value = det;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.06 / (1 + i * 0.3), t + 2.5);
        g.gain.linearRampToValueAtTime(0.0, t + dur + 1.5);
        const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
        o.connect(lp).connect(g).connect(this.musicG);
        o.start(t); o.stop(t + dur + 2);
      }
    });
    // легкі «краплі» арпеджіо
    for (let k = 0; k < 4; k++) {
      const n = ch[(k * 2 + 1) % ch.length] + 12;
      const tt = t + 1 + k * 1.6 + Math.random() * 0.3;
      this._bell(440 * Math.pow(2, (n - 69) / 12), tt, 0.035, this.musicG);
    }
  }

  _bell(f, t, vol, dest) {
    const o = this.ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
    const o2 = this.ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 2.76;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
    const g2 = this.ctx.createGain(); g2.gain.value = 0.25;
    o.connect(g); o2.connect(g2).connect(g);
    g.connect(dest || this.master); g.connect(this.reverb);
    o.start(t); o2.start(t); o.stop(t + 2.3); o2.stop(t + 2.3);
  }

  _burst(t, dur, vol, type, freq, q = 1, rate = 1) {
    const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf; s.playbackRate.value = rate;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random() * 2); s.stop(t + dur + 0.05);
    return { f, g };
  }

  splash(power = 1) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const p = Math.min(1.5, power);
    this._burst(t, 0.5 + p * 0.5, 0.25 * p, 'lowpass', 1600, 0.7);
    this._burst(t, 0.25 + p * 0.2, 0.12 * p, 'bandpass', 3000, 0.8);
    const o = this.ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.3);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.25 * p, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.4);
  }

  crash() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this._burst(t, 0.6, 0.45, 'lowpass', 700, 1);
    this._burst(t, 0.3, 0.2, 'bandpass', 2200, 2);
    const o = this.ctx.createOscillator(); o.type = 'square';
    o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(30, t + 0.3);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.45);
  }

  // «пшшш» відкритої банки + дзвіночок
  can(gold) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const b = this._burst(t, 0.45, 0.22, 'highpass', 3500, 0.5);
    b.f.frequency.setValueAtTime(6000, t); b.f.frequency.exponentialRampToValueAtTime(2500, t + 0.4);
    const notes = gold ? [76, 81, 84, 88] : [79, 84];
    notes.forEach((n, i) => this._bell(440 * Math.pow(2, (n - 69) / 12), t + 0.04 + i * 0.07, 0.12));
  }

  gate(combo) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const base = 72 + Math.min(combo, 6) * 2;
    [0, 4, 7, 12].forEach((d, i) => this._bell(440 * Math.pow(2, (base + d - 69) / 12), t + i * 0.06, 0.12));
  }

  tick(urgent) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(); o.type = 'square'; o.frequency.value = urgent ? 1100 : 880;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.05, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.1);
  }

  countdown(go) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = go ? 1320 : 660;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.18, t); g.gain.exponentialRampToValueAtTime(0.0001, t + (go ? 0.8 : 0.3));
    o.connect(g).connect(this.master); g.connect(this.reverb); o.start(t); o.stop(t + 0.9);
  }

  thunder(delay, dist) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const v = 0.5 * Math.min(1, 900 / dist);
    const s = this.ctx.createBufferSource(); s.buffer = this.brownBuf;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 260;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.08);
    g.gain.linearRampToValueAtTime(v * 0.5, t + 0.6);
    g.gain.linearRampToValueAtTime(v * 0.8, t + 1.0);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 4.5);
    s.connect(f).connect(g).connect(this.master); g.connect(this.reverb);
    s.start(t); s.stop(t + 4.6);
    this._burst(t, 0.4, v * 0.4, 'bandpass', 900, 0.5);
  }

  gameOver() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [67, 64, 60, 55].forEach((n, i) => this._bell(440 * Math.pow(2, (n - 69) / 12), t + i * 0.22, 0.12));
  }
  stage() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [60, 67, 72, 76, 79].forEach((n, i) => this._bell(440 * Math.pow(2, (n - 69) / 12), t + i * 0.09, 0.1));
  }
}
