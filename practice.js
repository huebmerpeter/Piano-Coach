// Übungslogik: Warten-Modus, Tempo-Modus (Bewertung), Zuhören
const r3 = x => Math.round(x * 1000) / 1000;

export class Practice {
  constructor(synth, cb) {
    this.synth = synth; this.cb = cb; this.song = null; this.s = {};
    this.down = new Set(); this.flash = new Map(); this.expect = new Map(); this.active = new Set();
    this.status = new Uint8Array(0); this.pos = 0; this.dispPos = 0; this.running = false; this.state = 'idle';
    this.loop = { on: false, a: 1, b: 1 };
    this.resetStats();
  }
  resetStats() { this.stats = { hits: 0, missed: 0, wrong: 0, errs: [], steps: 0, clean: 0, streak: 0, best: 0 }; }
  setSettings(s) { this.s = s; }
  load(song) {
    this.stop(); this.song = song; this.status = new Uint8Array(song ? song.events.length : 0);
    this.pos = this.dispPos = 0; this.state = 'idle'; this.loop = { on: false, a: 1, b: song ? Math.max(1, song.bars.length - song.measureOffset) : 1 };
    this.prepare();
  }
  barBeat(n) { // n = angezeigte Taktnummer (1-basiert)
    const S = this.song, i = Math.max(0, Math.min(S.bars.length - 1, n - 1 + S.measureOffset)); return S.bars[i];
  }
  barEnd(n) { const S = this.song, i = n + S.measureOffset; return i >= S.bars.length ? S.total : S.bars[i]; }
  prepare() {
    const S = this.song; if (!S) return;
    const h = this.s.hands || 'both', mode = this.s.mode;
    this.req = mode === 'listen' ? [] : S.events.filter(e => h === 'both' || e.hand === h);
    this.auto = mode === 'listen' ? S.events.slice() : (this.s.accompany && h !== 'both' ? S.events.filter(e => e.hand !== h) : []);
    // Schritte (Warten)
    this.steps = []; const m = new Map();
    for (const e of this.req) { const k = r3(e.start); let st = m.get(k); if (!st) { st = { start: k, evs: [] }; m.set(k, st); this.steps.push(st); } st.evs.push(e); }
    this.steps.sort((a, b) => a.start - b.start);
  }
  get bpm() { return this.song.tempo * (this.s.tempoPct || 100) / 100; }
  get spb() { return 60000 / this.bpm; }

  start(fromBar = 1) {
    if (!this.song) return;
    this.synth.ensure(); this.stopAudio(); this.prepare(); this.resetStats();
    this.status.fill(0); this.active.clear(); this.expect.clear(); this.pressed = new Map();
    const from = this.barBeat(fromBar), mode = this.s.mode, S = this.song;
    this.finished = false; this.running = true; this.state = 'playing';
    if (mode === 'wait') {
      this.step = Math.max(0, this.steps.findIndex(x => x.start >= from - 1e-6)); if (this.step < 0) this.step = 0;
      this.stepWrong = false; this.setStep();
      this.pos = this.steps.length ? this.steps[this.step].start : 0;
    } else {
      const countBeats = (+this.s.countIn || 0) * S.barLen;
      this.base = from - countBeats; this.t0 = performance.now(); this.pos = this.base;
      this.nextAuto = this.auto.findIndex(e => e.start >= from - 1e-6); if (this.nextAuto < 0) this.nextAuto = this.auto.length;
      this.missPtr = Math.max(0, this.req.findIndex(e => e.start >= from - 1e-6)); if (this.req.findIndex(e => e.start >= from - 1e-6) < 0) this.missPtr = this.req.length;
      const pulse = 4 / S.den; this.nextClick = Math.ceil(this.base / pulse - 1e-6) * pulse;
      this.fromBeat = from;
    }
    this.cb.change();
  }
  setStep() {
    const st = this.steps[this.step]; this.active.clear(); this.expect.clear(); this.pressed.clear();
    if (!st) return; for (const e of st.evs) { this.active.add(e.i); this.expect.set(e.midi, e.hand); }
  }
  pause() { if (this.state !== 'playing') return; this.running = false; this.state = 'paused'; this.stopAudio(); this.cb.change(); }
  resume() {
    if (this.state !== 'paused') return; this.state = 'playing'; this.running = true;
    if (this.s.mode !== 'wait') { this.t0 = performance.now(); this.base = this.pos; const pulse = 4 / this.song.den; this.nextClick = Math.ceil(this.pos / pulse - 1e-6) * pulse; this.nextAuto = this.auto.findIndex(e => e.start >= this.pos - 1e-6); if (this.nextAuto < 0) this.nextAuto = this.auto.length; }
    this.cb.change();
  }
  stop() { this.running = false; this.state = 'idle'; this.stopAudio(); this.active.clear(); this.expect.clear(); this.cb && this.cb.change(); }
  stopAudio() { this.synth.allOff(); }

  // Eingabe vom Klavier / Touch
  press(on, midi, vel, ts) {
    if (!on) { this.down.delete(midi); return; }
    this.down.add(midi);
    if (!this.running || !this.song) return;
    if (this.s.mode === 'wait') this.pressWait(midi, ts);
    else if (this.s.mode === 'tempo') this.pressTempo(midi, ts);
  }
  mark(midi, ok) { this.flash.set(midi, { c: ok ? '#22c55e' : '#ef4444', t: performance.now() }); }
  wrong(midi) {
    this.stats.wrong++; this.stats.streak = 0; this.mark(midi, false);
    if (this.s.haptics && navigator.vibrate) try { navigator.vibrate(25); } catch (e) {}
  }
  pressWait(midi, ts) {
    const st = this.steps[this.step]; if (!st) return;
    const ev = st.evs.find(e => e.midi === midi);
    if (!ev) { this.wrong(midi); this.stepWrong = true; this.cb.change(); return; }
    this.pressed.set(midi, performance.now()); this.status[ev.i] = 1; this.mark(midi, true);
    this.checkStep();
  }
  checkStep() {
    const st = this.steps[this.step], win = this.s.chordWindow || 600, now = performance.now();
    for (const [m, t] of this.pressed) if (now - t > win) { this.pressed.delete(m); st.evs.forEach(e => { if (e.midi === m) this.status[e.i] = 0; }); }
    if (!st.evs.every(e => this.pressed.has(e.midi))) return;
    this.stats.hits += st.evs.length; this.stats.steps++; this.stats.streak++; this.stats.best = Math.max(this.stats.best, this.stats.streak);
    if (!this.stepWrong) this.stats.clean++;
    this.stepWrong = false;
    let next = this.step + 1;
    if (this.loop.on) {
      const end = this.barEnd(this.loop.b), startB = this.barBeat(this.loop.a);
      if (next >= this.steps.length || this.steps[next].start >= end - 1e-6) {
        next = this.steps.findIndex(x => x.start >= startB - 1e-6); if (next < 0) next = 0;
        for (const e of this.song.events) if (e.start >= startB - 1e-6 && e.start < end - 1e-6) this.status[e.i] = 0;
      }
    }
    if (next >= this.steps.length) { this.step = this.steps.length - 1; return this.finish(); }
    this.step = next; this.setStep(); this.cb.change();
  }
  pressTempo(midi, ts) {
    const spb = this.spb, tol = (this.s.tolerance || 200), tb = tol / spb;
    const eb = (ts - this.t0 - (this.s.latencyMs || 0)) / spb + this.base;
    let best = null, bd = 1e9;
    let i = this.req.findIndex(e => e.start >= eb - tb); if (i < 0) i = this.req.length;
    for (; i < this.req.length && this.req[i].start <= eb + tb; i++) {
      const e = this.req[i]; if (e.midi !== midi || this.status[e.i] !== 0) continue;
      const d = Math.abs(e.start - eb); if (d < bd) { bd = d; best = e; }
    }
    if (best) {
      this.status[best.i] = 1; this.stats.hits++; this.stats.streak++; this.stats.best = Math.max(this.stats.best, this.stats.streak);
      this.stats.errs.push((eb - best.start) * spb); this.mark(midi, true); this.lastJudge = { t: performance.now(), ms: (eb - best.start) * spb };
    } else this.wrong(midi);
    this.cb.change();
  }

  // Wird pro Frame aufgerufen
  tick(now) {
    if (!this.running || !this.song) { this.dispPos += (this.pos - this.dispPos) * 0.3; return; }
    if (this.s.mode === 'wait') {
      this.checkStepStale(now);
      const tgt = this.steps[this.step]?.start ?? 0;
      this.pos = tgt; this.dispPos = this.s.reduceMotion ? tgt : this.dispPos + (tgt - this.dispPos) * 0.22;
      if (Math.abs(tgt - this.dispPos) < 0.002) this.dispPos = tgt;
      return;
    }
    const S = this.song, spb = this.spb;
    let pos = (now - this.t0) / spb + this.base;
    // Schleife
    if (this.loop.on) {
      const end = this.barEnd(this.loop.b), a = this.barBeat(this.loop.a);
      if (pos >= end) {
        this.t0 += (end - a) * spb; pos = (now - this.t0) / spb + this.base;
        for (const e of S.events) if (e.start >= a - 1e-6 && e.start < end - 1e-6) this.status[e.i] = 0;
        this.nextAuto = this.auto.findIndex(e => e.start >= a - 1e-6); if (this.nextAuto < 0) this.nextAuto = this.auto.length;
        this.missPtr = this.req.findIndex(e => e.start >= a - 1e-6); if (this.missPtr < 0) this.missPtr = this.req.length;
        this.stopAudio(); this.nextClick = Math.ceil(a / (4 / S.den) - 1e-6) * (4 / S.den);
      }
    }
    this.pos = this.dispPos = pos;
    // Audio einplanen
    const ctx = this.synth.ensure(), look = 0.16;
    const toAudio = b => ctx.currentTime + ((this.t0 + (b - this.base) * spb) - performance.now()) / 1000;
    while (this.nextAuto < this.auto.length) {
      const e = this.auto[this.nextAuto], at = toAudio(e.start); if (at > ctx.currentTime + look) break;
      if (at >= ctx.currentTime - 0.05) this.synth.noteOn(e.midi, 72, at, e.dur * spb / 1000 * 0.96, 'a' + e.i);
      this.nextAuto++;
    }
    if (this.s.metronome) {
      const pulse = 4 / S.den, ref = S.measureOffset ? S.bars[1] : 0;
      while (toAudio(this.nextClick) <= ctx.currentTime + look) {
        const at = toAudio(this.nextClick); const rel = ((this.nextClick - ref) % S.barLen + S.barLen) % S.barLen;
        if (at >= ctx.currentTime - 0.02) this.synth.click(at, rel < 1e-3 || S.barLen - rel < 1e-3);
        this.nextClick += pulse;
      }
    } else { const pulse = 4 / S.den; while (this.nextClick < pos) this.nextClick += pulse; }
    // Verpasste Noten
    if (this.s.mode === 'tempo') {
      const tb = (this.s.tolerance || 200) / spb;
      while (this.missPtr < this.req.length && this.req[this.missPtr].start + tb < pos) {
        const e = this.req[this.missPtr++]; if (this.status[e.i] === 0) { this.status[e.i] = 2; this.stats.missed++; this.stats.streak = 0; }
      }
    }
    // Ende
    if (pos > S.total + 0.4 && !this.loop.on) this.finish();
  }
  checkStepStale(now) {
    const st = this.steps[this.step]; if (!st || !this.pressed.size) return; const win = this.s.chordWindow || 600;
    for (const [m, t] of this.pressed) if (now - t > win) { this.pressed.delete(m); st.evs.forEach(e => { if (e.midi === m) this.status[e.i] = 0; }); }
  }
  results() {
    const s = this.stats, mode = this.s.mode;
    let acc, detail;
    if (mode === 'wait') { acc = s.hits + s.wrong ? s.hits / (s.hits + s.wrong) : 0; detail = { clean: s.clean, steps: s.steps }; }
    else { acc = s.hits + s.missed + s.wrong ? s.hits / (s.hits + s.missed + s.wrong) : 0; }
    const errs = s.errs, avg = errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : 0;
    const spread = errs.length ? Math.sqrt(errs.reduce((a, b) => a + (b - avg) ** 2, 0) / errs.length) : 0;
    const stars = acc >= 0.97 ? 3 : acc >= 0.85 ? 2 : acc >= 0.6 ? 1 : 0;
    return { mode, acc, hits: s.hits, missed: s.missed, wrong: s.wrong, avg, spread, stars, best: s.best, ...detail, tempoPct: this.s.tempoPct, hands: this.s.hands, date: Date.now() };
  }
  finish() {
    if (this.finished) return; this.finished = true; this.running = false; this.state = 'done'; this.active.clear(); this.expect.clear();
    setTimeout(() => this.stopAudio(), 600);
    this.cb.finish(this.s.mode === 'listen' ? null : this.results());
  }
}
