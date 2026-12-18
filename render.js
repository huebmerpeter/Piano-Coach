// Zeichnet Notenzeilen, fallende Noten und die Klaviatur (Canvas)
import { LETTERS, keyAlts, noteLabel, midiName } from './song.js';

const BLACK = [1, 3, 6, 8, 10];
export const isBlack = m => BLACK.includes(((m % 12) + 12) % 12);
const HIT = '#22c55e', MISS = '#ef4444';

export function kbLayout(w, range, song) {
  let lo, hi;
  if (range === 'auto') {
    lo = Math.floor((song ? song.lo : 60) / 12) * 12; hi = Math.ceil(((song ? song.hi : 72) + 1) / 12) * 12;
    while (hi - lo < 48) { if (lo > 24) lo -= 12; if (hi - lo < 48 && hi < 108) hi += 12; if (lo <= 24 && hi >= 108) break; }
    lo = Math.max(21, lo); hi = Math.min(108, hi);
  } else { const r = { 49: [36, 84], 61: [36, 96], 76: [28, 103], 88: [21, 108] }[range] || [36, 96]; [lo, hi] = r; }
  while (isBlack(lo)) lo--; while (isBlack(hi)) hi++;
  const wi = {}; let n = 0;
  for (let m = lo; m <= hi; m++) if (!isBlack(m)) wi[m] = n++;
  const ww = w / n, bw = ww * 0.62;
  const x = m => isBlack(m) ? (wi[m - 1] + 1) * ww - bw / 2 : wi[m] * ww;
  return { lo, hi, ww, bw, x, wcount: n, wid: m => isBlack(m) ? bw : ww };
}

export class View {
  constructor(stage, kb) {
    this.stage = stage; this.kb = kb; this.sctx = stage.getContext('2d'); this.kctx = kb.getContext('2d');
    this.song = null; this.s = {}; this.dpr = 1; this.onKey = () => {}; this.theme = {};
    this.touch = new Map();
    new ResizeObserver(() => this.resize()).observe(stage.parentElement);
    new ResizeObserver(() => this.resize()).observe(kb);
    kb.addEventListener('pointerdown', e => this.ptr(e, 'down'));
    kb.addEventListener('pointermove', e => this.ptr(e, 'move'));
    for (const t of ['pointerup', 'pointercancel', 'pointerleave']) kb.addEventListener(t, e => this.ptr(e, 'up'));
    this.refreshTheme();
  }
  refreshTheme() {
    const cs = getComputedStyle(document.documentElement), g = n => cs.getPropertyValue(n).trim();
    this.theme = { bg: g('--stage') || '#12121a', line: g('--staff') || '#8b8ba7', text: g('--text') || '#fff', dim: g('--dim') || '#999', accent: g('--accent') || '#7c5cff', key: g('--key') || '#f5f5f7', keyb: g('--keyb') || '#1b1b24' };
  }
  setSettings(s) { this.s = s; this.layoutKb(); }
  resize() {
    this.dpr = Math.min(3, window.devicePixelRatio || 1);
    for (const c of [this.stage, this.kb]) {
      const r = c.getBoundingClientRect(); c.width = Math.max(1, Math.round(r.width * this.dpr)); c.height = Math.max(1, Math.round(r.height * this.dpr));
    }
    this.W = this.stage.getBoundingClientRect().width; this.H = this.stage.getBoundingClientRect().height;
    this.KW = this.kb.getBoundingClientRect().width; this.KH = this.kb.getBoundingClientRect().height;
    this.layoutKb(); this.dirty = true;
  }
  layoutKb() { if (this.KW) this.L = kbLayout(this.KW, this.s.keyboardRange || 'auto', this.song); }
  setSong(song) {
    this.song = song; this.layoutKb();
    if (!song) return;
    const ka = keyAlts(song.fifths), mem = { R: new Map(), L: new Map() }; let lastBar = -1;
    this.groups = []; const gm = new Map();
    for (const e of song.events) {
      if (e.bar !== lastBar) { mem.R.clear(); mem.L.clear(); lastBar = e.bar; }
      const k = e.step + ',' + e.oct, base = mem[e.hand].has(k) ? mem[e.hand].get(k) : ka[e.step];
      e.acc = e.alt !== base ? e.alt : null; mem[e.hand].set(k, e.alt);
      const gk = e.start + '|' + e.hand; let g = gm.get(gk);
      if (!g) { g = { start: e.start, hand: e.hand, evs: [] }; gm.set(gk, g); this.groups.push(g); }
      g.evs.push(e); e.g = g;
    }
    for (const g of this.groups) {
      g.evs.sort((a, b) => (a.oct * 7 + a.step) - (b.oct * 7 + b.step));
      let prev = null;
      for (const e of g.evs) { const d = e.oct * 7 + e.step; e.shift = prev !== null && d - prev === 1 && !g.evs.find(x => x.i === e.i - 1)?.shift ? 1 : 0; prev = d; }
      g.dmin = g.evs[0].oct * 7 + g.evs[0].step; g.dmax = g.evs[g.evs.length - 1].oct * 7 + g.evs[g.evs.length - 1].step;
    }
    this.starts = song.events.map(e => e.start);
    let mg = 4; const lastS = { R: -1, L: -1 };
    for (const e of song.events) { const d = e.start - lastS[e.hand]; if (lastS[e.hand] >= 0 && d > 0.12) mg = Math.min(mg, d); lastS[e.hand] = e.start; }
    song.minGap = Math.max(0.125, mg);
    this.dirty = true;
  }
  firstIdx(beat) { let a = 0, b = this.starts.length; while (a < b) { const m = (a + b) >> 1; if (this.starts[m] < beat) a = m + 1; else b = m; } return a; }

  render(st) {
    this.st = st;
    const g = this.sctx, d = this.dpr; g.setTransform(d, 0, 0, d, 0, 0);
    g.fillStyle = this.theme.bg; g.fillRect(0, 0, this.W, this.H);
    if (this.song) {
      const v = this.s.view || 'staff';
      if (v === 'staff') this.drawStaff(g, 0, 0, this.W, this.H);
      else if (v === 'falling') this.drawFalling(g, 0, 0, this.W, this.H);
      else { const h1 = Math.round(this.H * 0.52); this.drawStaff(g, 0, 0, this.W, h1); this.drawFalling(g, 0, h1, this.W, this.H - h1); g.fillStyle = this.theme.line; g.globalAlpha = .4; g.fillRect(0, h1, this.W, 1); g.globalAlpha = 1; }
    }
    this.drawKeys();
  }
  color(e, st) {
    const base = e.hand === 'R' ? this.s.colorR : this.s.colorL, s = st.status[e.i];
    if (s === 1) return HIT; if (s === 2) return MISS; return base;
  }

  // ------------------------------------------------------------------ Notenzeilen
  drawStaff(g, X, Y, W, H) {
    const st = this.st, S = this.song, th = this.theme, zoom = this.s.zoom || 1;
    const ls = Math.max(5, Math.min(17 * zoom, H / 17.5));
    const cy = Y + H / 2, tTop = cy - 7 * ls, tBot = tTop + 4 * ls, bTop = tBot + 6 * ls, bBot = bTop + 4 * ls;
    const ka = S.fifths, nAcc = Math.abs(ka);
    const leftW = ls * (3.6 + nAcc * 0.95 + 2.4);
    const px0 = Math.max(leftW + 16, W * 0.3), bw = Math.max(92 * zoom * (ls / 11) * 0.9, ls * 3.3 / (S.minGap || 0.5));
    const bx = b => X + px0 + (b - st.pos) * bw;
    const yT = d => tBot - (d - 30) * ls / 2, yB = d => bBot - (d - 18) * ls / 2;
    g.save(); g.beginPath(); g.rect(X, Y, W, H); g.clip();
    // Zeilen
    g.strokeStyle = th.line; g.lineWidth = Math.max(1, ls * 0.09); g.globalAlpha = .75;
    for (const [top] of [[tTop], [bTop]]) for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(X, top + i * ls); g.lineTo(X + W, top + i * ls); g.stroke(); }
    g.beginPath(); g.moveTo(X + 4, tTop); g.lineTo(X + 4, bBot); g.stroke(); g.globalAlpha = 1;
    // Taktstriche + Nummern
    const lo = st.pos - px0 / bw - 1, hi = st.pos + (W - px0) / bw + 1;
    S.bars.forEach((b, i) => {
      if (b < lo || b > hi) return; const x = bx(b);
      if (i > 0) { g.globalAlpha = .55; g.beginPath(); g.moveTo(x, tTop); g.lineTo(x, bBot); g.stroke(); g.globalAlpha = 1; }
      if (this.s.showMeasureNo && i >= S.measureOffset) { g.fillStyle = th.dim; g.font = `${ls * 0.85}px system-ui`; g.textAlign = 'left'; g.fillText(String(i + 1 - S.measureOffset), x + 3, tTop - ls * 1.2); }
    });
    // Pausen
    for (const r of S.rests) {
      if (r.start + r.dur < lo || r.start > hi) continue;
      const mid = r.hand === 'R' ? tTop + 2 * ls : bTop + 2 * ls, x = r.disp === 'bar' ? bx(r.start + r.dur / 2) : bx(r.start) + ls * 0.5;
      g.fillStyle = th.dim; g.strokeStyle = th.dim; g.globalAlpha = .8; this.rest(g, r.disp, x, mid, ls); g.globalAlpha = 1;
    }
    // Noten
    const nm = this.s.noteNames, showN = this.s.showNoteNames && nm !== 'none';
    const rx = ls * 0.62, ry = ls * 0.46;
    let i = Math.max(0, this.firstIdx(lo) - 12);
    for (; i < S.events.length; i++) {
      const e = S.events[i]; if (e.start > hi) break;
      const x0 = bx(e.start), x = x0 + (e.shift ? rx * 1.8 : 0), dd = e.oct * 7 + e.step;
      if (x < X - 30 || x > X + W + 30) continue;
      const treble = e.hand === 'R', y = treble ? yT(dd) : yB(dd);
      const col = this.color(e, st), active = st.active.has(e.i);
      // Hilfslinien
      g.strokeStyle = th.line; g.lineWidth = Math.max(1, ls * 0.09); g.globalAlpha = .8;
      const ledger = yy => { g.beginPath(); g.moveTo(x - rx * 1.6, yy); g.lineTo(x + rx * 1.6, yy); g.stroke(); };
      if (treble) { for (let q = 28; q >= dd; q -= 2) ledger(yT(q)); for (let q = 40; q <= dd; q += 2) ledger(yT(q)); }
      else { for (let q = 16; q >= dd; q -= 2) ledger(yB(q)); for (let q = 28; q <= dd; q += 2) ledger(yB(q)); }
      g.globalAlpha = 1;
      if (active) { g.fillStyle = col; g.globalAlpha = .22; g.beginPath(); g.arc(x, y, ls * 1.35, 0, 7); g.fill(); g.globalAlpha = 1; }
      // Notenkopf
      const hollow = e.disp >= 2;
      g.save(); g.translate(x, y); g.rotate(-0.35); g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, 7);
      if (hollow) { g.strokeStyle = col; g.lineWidth = ls * 0.2; g.stroke(); } else { g.fillStyle = col; g.fill(); }
      g.restore();
      // Hals (einmal pro Akkord)
      if (e.disp < 4 && e === e.g.evs[0]) {
        const mid = treble ? 34 : 22, up = (e.g.dmin + e.g.dmax) / 2 < mid;
        const yA = treble ? yT(e.g.dmin) : yB(e.g.dmin), yZ = treble ? yT(e.g.dmax) : yB(e.g.dmax), len = ls * 3.3;
        g.strokeStyle = col; g.lineWidth = Math.max(1.2, ls * 0.12); g.beginPath();
        const sx = up ? x + rx - 0.5 : x - rx + 0.5;
        if (up) { g.moveTo(sx, yA); g.lineTo(sx, yZ - len); } else { g.moveTo(sx, yZ); g.lineTo(sx, yA + len); }
        g.stroke();
        const fl = e.disp <= 0.1875 + 1e-6 ? 3 : e.disp <= 0.375 + 1e-6 ? 2 : e.disp <= 0.75 + 1e-6 ? 1 : 0;
        const ftip = up ? yZ - len : yA + len, dir = up ? 1 : -1;
        g.lineWidth = ls * 0.2; g.lineCap = 'round';
        for (let f = 0; f < fl; f++) {
          const fy = ftip + dir * f * ls * 0.62;
          g.beginPath(); g.moveTo(sx, fy); g.bezierCurveTo(sx + ls * .1, fy + dir * ls * .55, sx + ls * 1.05, fy + dir * ls * .7, sx + ls * .75, fy + dir * ls * 1.55); g.stroke();
        }
        g.lineCap = 'butt';
      }
      // Punkt
      if ([3, 1.5, 0.75, 0.375, 0.1875].some(v => Math.abs(v - e.disp) < 1e-6)) { g.fillStyle = col; g.beginPath(); g.arc(x + rx + ls * 0.55, y - (this.onLine(e, treble) ? ls * 0.5 : 0), ls * 0.14, 0, 7); g.fill(); }
      // Vorzeichen
      if (e.acc !== null) { g.fillStyle = col; g.strokeStyle = col; this.accidental(g, e.acc, x - rx - ls * 1.3, y, ls); }
      // Name
      if (showN) { g.fillStyle = active ? th.text : th.dim; g.font = `${active ? '700 ' : '600 '}${Math.max(8, ls * 0.8)}px system-ui`; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(noteLabel(e, nm), x + rx + ls * 0.9, y + ls * 1.05); g.textBaseline = 'alphabetic'; }
      if (st.status[e.i] === 3) { g.strokeStyle = MISS; g.lineWidth = 2; g.beginPath(); g.arc(x, y, ls * 1.1, 0, 7); g.stroke(); }
    }
    // Hintergrund links + Schlüssel
    const grad = g.createLinearGradient(X + leftW - 4, 0, X + leftW + 18, 0); grad.addColorStop(0, th.bg); grad.addColorStop(1, th.bg + '00');
    g.fillStyle = th.bg; g.fillRect(X, Y, leftW - 4, H); g.fillStyle = grad; g.fillRect(X + leftW - 4, Y, 22, H);
    g.strokeStyle = th.line; g.lineWidth = Math.max(1, ls * 0.09); g.globalAlpha = .75;
    for (const top of [tTop, bTop]) for (let q = 0; q < 5; q++) { g.beginPath(); g.moveTo(X, top + q * ls); g.lineTo(X + leftW - 4, top + q * ls); g.stroke(); }
    g.beginPath(); g.moveTo(X + 4, tTop); g.lineTo(X + 4, bBot); g.stroke(); g.globalAlpha = 1;
    g.strokeStyle = th.text; g.fillStyle = th.text;
    this.gClef(g, X + ls * 1.4, tBot - ls, ls); this.fClef(g, X + ls * 1.4, bTop + ls, ls);
    // Vorzeichen der Tonart
    const sh = [38, 35, 39, 36, 33, 37, 34], fl = [34, 37, 33, 36, 32, 35, 31]; // Treble-Positionen
    const shB = [24, 21, 25, 22, 19, 23, 20], flB = [20, 23, 19, 22, 18, 21, 17];
    for (let q = 0; q < nAcc; q++) {
      const x = X + ls * 3.7 + q * ls * 0.95;
      this.accidental(g, ka > 0 ? 1 : -1, x, yT((ka > 0 ? sh : fl)[q]), ls);
      this.accidental(g, ka > 0 ? 1 : -1, x, yB((ka > 0 ? shB : flB)[q]), ls);
    }
    // Taktart
    g.font = `800 ${ls * 2.1}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle';
    const tx = X + ls * (3.7 + nAcc * 0.95 + 1);
    for (const top of [tTop, bTop]) { g.fillText(String(S.num), tx, top + ls); g.fillText(String(S.den), tx, top + 3 * ls); }
    g.textBaseline = 'alphabetic';
    // Abspiellinie
    g.strokeStyle = th.accent; g.lineWidth = 2; g.globalAlpha = .85; g.beginPath(); g.moveTo(X + px0, tTop - ls * 2.2); g.lineTo(X + px0, bBot + ls * 2); g.stroke(); g.globalAlpha = 1;
    g.restore();
  }
  onLine(e, treble) { const dd = e.oct * 7 + e.step; const rel = treble ? dd - 30 : dd - 18; return rel >= 0 && rel <= 8 && rel % 2 === 0; }

  rest(g, disp, x, mid, ls) {
    const lw = ls * 0.2; g.lineWidth = lw;
    if (disp === 'bar' || disp === 4) { g.fillRect(x - ls * 0.6, mid - ls, ls * 1.2, ls * 0.5); return; }
    if (disp === 2 || disp === 3) { g.fillRect(x - ls * 0.6, mid - ls * 0.5, ls * 1.2, ls * 0.5); if (disp === 3) { g.beginPath(); g.arc(x + ls * 1.1, mid - ls * 0.6, ls * .14, 0, 7); g.fill(); } return; }
    if (disp === 1 || disp === 1.5) {
      g.beginPath(); g.moveTo(x - ls * .25, mid - ls * 1.4); g.lineTo(x + ls * .3, mid - ls * .6); g.lineTo(x - ls * .3, mid + ls * .1); g.lineTo(x + ls * .3, mid + ls * .8); g.bezierCurveTo(x - ls * .4, mid + ls * .7, x - ls * .4, mid + ls * 1.5, x + ls * .15, mid + ls * 1.6);
      g.stroke(); if (disp === 1.5) { g.beginPath(); g.arc(x + ls * 1, mid - ls * .6, ls * .14, 0, 7); g.fill(); } return;
    }
    const n = disp <= 0.1875 + 1e-6 ? 3 : disp <= 0.375 + 1e-6 ? 2 : 1;
    g.beginPath(); g.moveTo(x + ls * .45, mid - ls * 0.7); g.lineTo(x - ls * .25, mid + ls * (0.5 + (n - 1) * 0.5)); g.stroke();
    for (let q = 0; q < n; q++) { g.beginPath(); g.arc(x - ls * .1 + q * -ls * .18 + ls * .45 - ls * .4, mid - ls * .6 + q * ls * .5 + ls * .35, ls * .2, 0, 7); g.fill(); }
  }
  accidental(g, a, x, y, ls) {
    g.lineWidth = Math.max(1, ls * 0.13); g.lineCap = 'round';
    if (a === 1 || a === 2) {
      g.beginPath(); g.moveTo(x - ls * .18, y - ls * 1.05); g.lineTo(x - ls * .18, y + ls * 1.05); g.moveTo(x + ls * .18, y - ls * .95); g.lineTo(x + ls * .18, y + ls * 1.15); g.stroke();
      g.lineWidth = ls * .3; g.beginPath(); g.moveTo(x - ls * .45, y - ls * .22); g.lineTo(x + ls * .45, y - ls * .5); g.moveTo(x - ls * .45, y + ls * .5); g.lineTo(x + ls * .45, y + ls * .22); g.stroke();
    } else if (a < 0) {
      g.beginPath(); g.moveTo(x - ls * .2, y - ls * 1.6); g.lineTo(x - ls * .2, y + ls * .5); g.bezierCurveTo(x + ls * .6, y + ls * .1, x + ls * .6, y - ls * .8, x - ls * .2, y - ls * .15); g.stroke();
    } else {
      g.beginPath(); g.moveTo(x - ls * .25, y - ls * 1.2); g.lineTo(x - ls * .25, y + ls * .5); g.lineTo(x + ls * .3, y + ls * .35); g.moveTo(x + ls * .3, y + ls * 1.2); g.lineTo(x + ls * .3, y - ls * .5); g.lineTo(x - ls * .25, y - ls * .35); g.stroke();
    }
    g.lineCap = 'butt';
  }
  gClef(g, x, y, u) { // y = G-Linie
    g.save(); g.translate(x, y); g.scale(u, -u); g.lineWidth = 0.2; g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(-0.55, -1.55);
    g.bezierCurveTo(-0.55, -2.5, 0.65, -2.55, 0.5, -1.55);       // Haken unten
    g.bezierCurveTo(0.35, -0.2, 0.6, 1.6, 0.35, 2.6);              // Hauptlinie hoch
    g.bezierCurveTo(0.2, 3.5, -0.2, 3.7, -0.4, 3.0);               // oben Bogen
    g.bezierCurveTo(-0.6, 2.2, -0.1, 1.4, 0.3, 0.8);               // zurück nach unten
    g.bezierCurveTo(0.9, 0.0, 0.7, -0.9, 0.0, -0.9);               // Schleife unten rechts
    g.bezierCurveTo(-0.75, -0.9, -0.85, 0.2, -0.3, 0.55);          // links hoch
    g.bezierCurveTo(0.1, 0.8, 0.5, 0.4, 0.3, 0.05);                // Spirale innen
    g.bezierCurveTo(0.2, -0.2, -0.2, -0.1, -0.1, 0.2);
    g.stroke(); g.beginPath(); g.arc(-0.12, 0.12, 0.17, 0, 7); g.fill(); g.restore();
  }
  fClef(g, x, y, u) { // y = F-Linie
    g.save(); g.translate(x, y); g.scale(u, -u); g.lineWidth = 0.22; g.lineCap = 'round';
    g.beginPath(); g.moveTo(-0.7, 0.05); g.bezierCurveTo(-0.5, 0.75, 0.9, 0.95, 1.0, -0.1); g.bezierCurveTo(1.0, -1.1, 0.2, -2.0, -0.8, -2.5); g.stroke();
    g.beginPath(); g.arc(-0.65, 0.05, 0.3, 0, 7); g.fill();
    g.beginPath(); g.arc(1.65, 0.55, 0.17, 0, 7); g.arc(1.65, -0.45, 0.17, 0, 7); g.fill(); g.restore();
  }

  // ------------------------------------------------------------------ Fallende Noten
  drawFalling(g, X, Y, W, H) {
    const st = this.st, S = this.song, th = this.theme, L = this.L; if (!L) return;
    const hitY = Y + H - 3, pxb = (H / 5.5) * (this.s.fallSpeed || 1), visB = H / pxb + 0.5;
    g.save(); g.beginPath(); g.rect(X, Y, W, H); g.clip();
    // Spuren
    for (let m = L.lo; m <= L.hi; m++) if (!isBlack(m) && m % 12 === 0) { g.fillStyle = th.line; g.globalAlpha = .13; g.fillRect(L.x(m), Y, 1, H); g.globalAlpha = 1; }
    S.bars.forEach((b, i) => { if (b < st.pos - 0.2 || b > st.pos + visB) return; const y = hitY - (b - st.pos) * pxb; g.fillStyle = th.line; g.globalAlpha = .3; g.fillRect(0, y, W, 1); g.globalAlpha = 1; if (this.s.showMeasureNo && i >= S.measureOffset) { g.fillStyle = th.dim; g.font = '10px system-ui'; g.textAlign = 'left'; g.fillText(String(i + 1 - S.measureOffset), 3, y - 3); } });
    let i = Math.max(0, this.firstIdx(st.pos - 16) - 4);
    for (; i < S.events.length; i++) {
      const e = S.events[i]; if (e.start > st.pos + visB) break; if (e.start + e.dur < st.pos - 0.3) continue;
      const w = L.wid(e.midi) * 0.9, x = L.x(e.midi) + (L.wid(e.midi) - w) / 2;
      const yb = hitY - (e.start - st.pos) * pxb, yt = hitY - (e.start + e.dur - st.pos) * pxb, h = Math.max(6, yb - yt - 2);
      const col = this.color(e, st), active = st.active.has(e.i);
      g.fillStyle = col; g.globalAlpha = st.status[e.i] === 2 ? .35 : active ? 1 : .82;
      g.beginPath(); g.roundRect(x, yb - h - 1, w, h, Math.min(6, w / 3)); g.fill();
      if (active) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); }
      g.globalAlpha = 1;
      if (w > 15 && h > 12 && this.s.showNoteNames && this.s.noteNames !== 'none') { g.fillStyle = '#0b0b10'; g.font = `700 ${Math.min(12, w * .55)}px system-ui`; g.textAlign = 'center'; g.fillText(noteLabel(e, this.s.noteNames), x + w / 2, yb - 5); }
    }
    g.fillStyle = th.accent; g.fillRect(0, hitY, W, 3);
    g.restore();
  }

  // ------------------------------------------------------------------ Klaviatur
  drawKeys() {
    const g = this.kctx, d = this.dpr, L = this.L, th = this.theme; if (!L) return;
    g.setTransform(d, 0, 0, d, 0, 0); const W = this.KW, H = this.KH, st = this.st || { down: new Set(), flash: new Map(), expect: new Map() };
    g.fillStyle = th.bg; g.fillRect(0, 0, W, H);
    const fill = (m, base) => {
      const f = st.flash.get(m), ex = st.expect.get(m);
      if (st.down.has(m)) return th.accent;
      if (f && performance.now() - f.t < 450) return f.c;
      if (ex) return ex === 'R' ? this.s.colorR : this.s.colorL;
      return base;
    };
    const lab = this.s.keyLabels, nm = this.s.noteNames === 'none' ? 'de' : (this.s.noteNames || 'de');
    for (let m = L.lo; m <= L.hi; m++) if (!isBlack(m)) {
      const x = L.x(m); const c = fill(m, th.key), act = c !== th.key;
      g.fillStyle = c; g.beginPath(); g.roundRect(x + 0.5, 0, L.ww - 1, H - 1, [0, 0, 5, 5]); g.fill();
      if (lab && (L.ww > 14)) { g.fillStyle = act ? '#0b0b10' : '#6b6b80'; g.font = `600 ${Math.min(11, L.ww * .42)}px system-ui`; g.textAlign = 'center'; g.fillText(m % 12 === 0 || L.ww > 22 ? midiName(m, nm) : midiName(m, nm).replace(/\d/, ''), x + L.ww / 2, H - 7); }
    }
    for (let m = L.lo; m <= L.hi; m++) if (isBlack(m)) {
      const x = L.x(m), c = fill(m, th.keyb), bh = H * 0.62;
      g.fillStyle = c; g.beginPath(); g.roundRect(x, 0, L.bw, bh, [0, 0, 4, 4]); g.fill();
      g.strokeStyle = '#00000055'; g.lineWidth = 1; g.stroke();
    }
  }
  // Touch-Spiel
  keyAt(x, y) {
    const L = this.L; if (!L) return null; const bh = this.KH * 0.62;
    if (y <= bh) for (let m = L.lo; m <= L.hi; m++) if (isBlack(m) && x >= L.x(m) && x <= L.x(m) + L.bw) return m;
    for (let m = L.lo; m <= L.hi; m++) if (!isBlack(m) && x >= L.x(m) && x < L.x(m) + L.ww) return m;
    return null;
  }
  ptr(e, type) {
    const r = this.kb.getBoundingClientRect(), m = this.keyAt(e.clientX - r.left, e.clientY - r.top), prev = this.touch.get(e.pointerId);
    if (type === 'down') { this.kb.setPointerCapture?.(e.pointerId); if (m !== null) { this.touch.set(e.pointerId, m); this.onKey(m, true); } }
    else if (type === 'move') { if (prev !== undefined && m !== prev) { this.onKey(prev, false); if (m !== null) { this.touch.set(e.pointerId, m); this.onKey(m, true); } else this.touch.delete(e.pointerId); } }
    else if (prev !== undefined) { this.touch.delete(e.pointerId); this.onKey(prev, false); }
    e.preventDefault();
  }
}
