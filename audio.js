// Synthesizer auf Basis Web Audio (kein Download nötig, funktioniert offline)
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);

export class Synth {
  constructor() {
    this.ctx = null; this.voices = new Map(); this.sustained = new Set(); this.pedal = false;
    this.s = { instrument: 'piano', volume: 0.8, reverb: 0.25, brightness: 0.6, release: 1, attack: 0.004, transpose: 0, velocityMode: 'dynamic', fixedVelocity: 90, velocityCurve: 1, maxPoly: 32, detune: 0, sustainPedal: true, decay: 1 };
    this.metroVol = 0.5;
  }
  ensure() {
    if (!this.ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      this.ctx = new C({ latencyHint: 'interactive' });
      const c = this.ctx;
      this.master = c.createGain();
      this.comp = c.createDynamicsCompressor();
      this.comp.threshold.value = -14; this.comp.ratio.value = 4; this.comp.attack.value = 0.003; this.comp.release.value = 0.2;
      this.dry = c.createGain(); this.wet = c.createGain();
      this.conv = c.createConvolver(); this.conv.buffer = this.impulse(2.2);
      this.bus = c.createGain();
      this.bus.connect(this.dry); this.bus.connect(this.conv); this.conv.connect(this.wet);
      this.dry.connect(this.comp); this.wet.connect(this.comp);
      this.comp.connect(this.master); this.master.connect(c.destination);
      this.apply();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }
  impulse(sec) {
    const c = this.ctx, n = Math.floor(c.sampleRate * sec), b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2.6); }
    return b;
  }
  set(opts) { Object.assign(this.s, opts); this.apply(); }
  apply() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, s = this.s;
    this.master.gain.setTargetAtTime(Math.pow(s.volume, 1.6), t, 0.02);
    this.wet.gain.setTargetAtTime(s.reverb * 0.9, t, 0.05);
    this.dry.gain.setTargetAtTime(1 - s.reverb * 0.3, t, 0.05);
  }
  get running() { return this.ctx && this.ctx.state === 'running'; }

  velGain(vel) {
    const s = this.s; const v = s.velocityMode === 'fixed' ? s.fixedVelocity : vel;
    return 0.12 + 0.88 * Math.pow(Math.max(1, Math.min(127, v)) / 127, s.velocityCurve);
  }

  // Ton starten. when = AudioContext-Zeit, dur (Sek.) optional -> automatisch loslassen
  noteOn(midi, vel = 90, when = null, dur = null, key = null) {
    const c = this.ensure(); const t = Math.max(when ?? c.currentTime, c.currentTime);
    const k = key ?? midi;
    if (this.voices.has(k)) this.release(k, t, true);
    if (this.voices.size >= this.s.maxPoly) { const first = this.voices.keys().next().value; this.release(first, t, true); }
    const v = this.build(midi + this.s.transpose, this.velGain(vel), t);
    this.voices.set(k, v);
    if (dur !== null) { v.timer = setTimeout(() => this.release(k, t + dur), Math.max(0, (t + dur - c.currentTime) * 1000 - 40)); v.timed = true; }
    return v;
  }
  noteOff(midi, key = null) {
    const k = key ?? midi; const v = this.voices.get(k); if (!v || v.timed) return;
    if (this.pedal && this.s.sustainPedal) { this.sustained.add(k); return; }
    this.release(k);
  }
  release(k, when, fast = false) {
    const v = this.voices.get(k); if (!v || !this.ctx) return;
    this.voices.delete(k); this.sustained.delete(k); clearTimeout(v.timer);
    const t = Math.max(when ?? this.ctx.currentTime, this.ctx.currentTime);
    v.stop(t, fast ? 0.04 : v.rel * this.s.release);
  }
  setPedal(on) {
    this.pedal = on;
    if (!on) for (const k of [...this.sustained]) this.release(k);
  }
  allOff() { for (const k of [...this.voices.keys()]) this.release(k); this.sustained.clear(); }

  click(when, accent) {
    const c = this.ensure(), o = c.createOscillator(), g = c.createGain();
    o.type = 'square'; o.frequency.value = accent ? 1500 : 1000;
    const t = Math.max(when, c.currentTime), a = this.metroVol * (accent ? 0.5 : 0.32);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + 0.001); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    o.connect(g); g.connect(this.comp); o.start(t); o.stop(t + 0.06);
  }

  build(midi, gain, t) {
    const c = this.ctx, s = this.s, f = mtof(midi) * Math.pow(2, s.detune / 1200);
    const out = c.createGain(), lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    const bright = s.brightness; // 0..1
    lp.frequency.value = Math.min(18000, (500 + bright * 14000) * (0.6 + gain) + f);
    lp.Q.value = 0.4;
    lp.connect(out); out.connect(this.bus);
    const nodes = []; const A = Math.max(0.001, s.attack);
    const env = (g, peak, a, decay, sus) => { // exp. Hüllkurve
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + a);
      if (decay) g.gain.exponentialRampToValueAtTime(Math.max(peak * sus, 0.0002), t + a + decay);
    };
    const osc = (type, freq, peak, a, decay, sus, detune = 0) => {
      const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = freq; o.detune.value = detune;
      env(g, peak, a, decay, sus); o.connect(g); g.connect(lp); o.start(t); nodes.push(o); return { o, g };
    };
    let rel = 0.35; const inst = s.instrument; const pitchK = Math.max(0.35, 1 - (midi - 21) / 110);
    const base = gain * 0.32;
    if (inst === 'piano') {
      const dec = (4 + 8 * pitchK) * s.decay;
      osc('triangle', f, base * 0.9, A, dec, 0.02);
      osc('sine', f * 2, base * 0.5, A, dec * 0.6, 0.01);
      osc('sine', f * 3, base * 0.3 * gain, A, dec * 0.35, 0.005);
      osc('sine', f * 4.01, base * 0.18 * gain, A, dec * 0.22, 0.004);
      osc('sine', f * 1.002, base * 0.4, A, dec * 1.1, 0.02, 4);
      // Hammer-Geräusch
      const nb = c.createBuffer(1, 2048, c.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
      const n = c.createBufferSource(), ng = c.createGain(), nf = c.createBiquadFilter(); n.buffer = nb; nf.type = 'bandpass'; nf.frequency.value = Math.min(8000, f * 3); ng.gain.value = base * 0.5 * gain;
      n.connect(nf); nf.connect(ng); ng.connect(lp); n.start(t); nodes.push(n);
      rel = 0.28 + 0.4 * (1 - pitchK);
    } else if (inst === 'epiano') {
      const car = c.createOscillator(), mod = c.createOscillator(), mg = c.createGain(), cg = c.createGain();
      car.type = 'sine'; mod.type = 'sine'; car.frequency.value = f; mod.frequency.value = f * 1;
      mg.gain.setValueAtTime(f * (1.2 + 2.6 * gain), t); mg.gain.exponentialRampToValueAtTime(f * 0.25, t + 0.9);
      mod.connect(mg); mg.connect(car.frequency);
      env(cg, base * 1.3, A, 3.5 * s.decay, 0.08); car.connect(cg); cg.connect(lp);
      const tine = osc('sine', f * 7.0, base * 0.12 * gain, A, 0.25, 0.0005);
      car.start(t); mod.start(t); nodes.push(car, mod); rel = 0.3;
    } else if (inst === 'organ') {
      [[0.5, 0.4], [1, 1], [2, 0.7], [3, 0.35], [4, 0.3], [6, 0.15]].forEach(([r, a]) => osc('sine', f * r, base * 0.5 * a, Math.max(A, 0.008), 0, 1));
      rel = 0.08;
    } else if (inst === 'strings') {
      osc('sawtooth', f, base * 0.35, Math.max(A, 0.25), 0, 1, -7); osc('sawtooth', f, base * 0.35, Math.max(A, 0.25), 0, 1, 7); osc('sawtooth', f * 2, base * 0.12, Math.max(A, 0.3), 0, 1, 3);
      rel = 0.7;
    } else if (inst === 'bell') {
      [[1, 1, 4], [2.76, 0.5, 2.4], [5.4, 0.3, 1.4], [8.93, 0.15, 0.8]].forEach(([r, a, d]) => osc('sine', f * r, base * 0.8 * a, 0.002, d * s.decay, 0.001));
      rel = 1.2;
    } else if (inst === 'harp') {
      osc('triangle', f, base, 0.002, 2.2 * s.decay, 0.003); osc('sine', f * 2, base * 0.4, 0.002, 1.2 * s.decay, 0.002); osc('sine', f * 3, base * 0.15, 0.002, 0.6, 0.001);
      rel = 0.5;
    } else { // synth
      const o1 = osc('sawtooth', f, base * 0.5, A, 0.4, 0.55, -6), o2 = osc('square', f * 1.003, base * 0.3, A, 0.4, 0.55, 6);
      lp.frequency.setValueAtTime(Math.min(16000, f * 10), t); lp.frequency.exponentialRampToValueAtTime(Math.max(300, f * 2.2 + 400 + bright * 3000), t + 0.5);
      rel = 0.25;
    }
    return {
      rel,
      stop: (when, r) => {
        const tt = Math.max(when, c.currentTime); const rr = Math.max(0.03, r);
        try {
          out.gain.cancelScheduledValues(tt); out.gain.setValueAtTime(out.gain.value || 1, tt);
          out.gain.setTargetAtTime(0.0001, tt, rr / 4);
        } catch (e) {}
        nodes.forEach(n => { try { n.stop(tt + rr * 2 + 0.1); } catch (e) {} });
        setTimeout(() => { try { out.disconnect(); lp.disconnect(); } catch (e) {} }, (tt - c.currentTime + rr * 2 + 0.3) * 1000);
      },
    };
  }
}
export const INSTRUMENTS = [['piano', 'Klavier'], ['epiano', 'E-Piano'], ['organ', 'Orgel'], ['strings', 'Streicher'], ['bell', 'Glocken'], ['harp', 'Harfe'], ['synth', 'Synth']];
