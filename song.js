// Song-Modell, Notentext-Parser, MIDI- und MusicXML-Import
export const STEP_BASE = [0, 2, 4, 5, 7, 9, 11];
export const LETTERS = 'CDEFGAB';
const STD = [4, 3, 2, 1.5, 1, 0.75, 0.5, 0.375, 0.25, 0.1875, 0.125];

export const midiOf = (step, alt, oct) => STEP_BASE[step] + alt + 12 * (oct + 1);

export function spellMidi(m, fifths = 0) {
  const pc = ((m % 12) + 12) % 12, oct = Math.floor(m / 12) - 1;
  const sharps = [[0,0],[0,1],[1,0],[1,1],[2,0],[3,0],[3,1],[4,0],[4,1],[5,0],[5,1],[6,0]];
  const flats = [[0,0],[1,-1],[1,0],[2,-1],[2,0],[3,0],[4,-1],[4,0],[5,-1],[5,0],[6,-1],[6,0]];
  const [step, alt] = (fifths < 0 ? flats : sharps)[pc];
  return { step, alt, oct };
}

const MAJ = { C:0, G:1, D:2, A:3, E:4, B:5, 'F#':6, 'C#':7, F:-1, Bb:-2, Eb:-3, Ab:-4, Db:-5, Gb:-6, Cb:-7 };
const MIN = { A:0, E:1, B:2, 'F#':3, 'C#':4, 'G#':5, 'D#':6, 'A#':7, D:-1, G:-2, C:-3, F:-4, Bb:-5, Eb:-6, Ab:-7 };
export function parseKey(s) {
  s = String(s || 'C').trim();
  const m = s.match(/^([A-Ha-h])([#b♯♭]?)\s*(.*)$/);
  if (!m) return 0;
  let L = m[1].toUpperCase(); if (L === 'H') L = 'B';
  const acc = m[2] === '♯' ? '#' : m[2] === '♭' ? 'b' : m[2];
  const name = L + acc, mode = m[3].toLowerCase();
  const minor = /^(m|min|moll|minor)$/.test(mode);
  const v = (minor ? MIN : MAJ)[name];
  return v === undefined ? 0 : v;
}
// Vorzeichen pro Stufe (C..B) aus Tonart
export function keyAlts(fifths) {
  const a = [0,0,0,0,0,0,0];
  const sh = [3,0,4,1,5,2,6], fl = [6,2,5,1,4,0,3];
  if (fifths > 0) for (let i = 0; i < fifths; i++) a[sh[i]] = 1;
  if (fifths < 0) for (let i = 0; i < -fifths; i++) a[fl[i]] = -1;
  return a;
}

function parsePitch(s) {
  const m = String(s).match(/^([A-Ha-h])([#b♯♭]{0,2})(-?\d)$/);
  if (!m) return null;
  let L = m[1].toUpperCase(); if (L === 'H') L = 'B';
  const step = LETTERS.indexOf(L);
  let alt = 0;
  for (const c of m[2]) alt += (c === '#' || c === '♯') ? 1 : -1;
  const oct = parseInt(m[3], 10);
  return { step, alt, oct, midi: midiOf(step, alt, oct) };
}

function parseSuffix(suf, defDur) {
  const m = suf.match(/^(?:\/(\d+))?(\.*)(t?)(~?)$/);
  if (!m) return null;
  let dur = defDur;
  if (m[1]) {
    const n = parseInt(m[1], 10);
    if (![1,2,4,8,16,32,64].includes(n)) return null;
    dur = 4 / n;
    dur *= 2 - Math.pow(2, -m[2].length);
    if (m[3]) dur *= 2 / 3;
  } else if (m[2]) {
    return null;
  }
  return { dur, tie: !!m[4], explicit: !!m[1] };
}

function parseHand(tokens, hand, warnings) {
  let cursor = 0, def = 1;
  const events = [], barPos = [], tie = {};
  for (const tok of tokens) {
    if (tok === '|') { barPos.push(cursor); continue; }
    if (/^[rRzZ]/.test(tok)) {
      const p = parseSuffix(tok.slice(1), def);
      if (!p) { warnings.push(`Unbekannte Pause "${tok}" (${hand})`); continue; }
      if (p.explicit) def = p.dur;
      cursor += p.dur; continue;
    }
    let names = [], suffix = '';
    if (tok[0] === '[') {
      const end = tok.indexOf(']');
      if (end < 0) { warnings.push(`Akkord nicht geschlossen: "${tok}"`); continue; }
      names = tok.slice(1, end).trim().split(/\s+/);
      suffix = tok.slice(end + 1);
    } else {
      const m = tok.match(/^([A-Ha-h][#b♯♭]{0,2}-?\d)(.*)$/);
      if (!m) { warnings.push(`Unbekanntes Zeichen "${tok}" (${hand})`); continue; }
      names = [m[1]]; suffix = m[2];
    }
    const p = parseSuffix(suffix, def);
    if (!p) { warnings.push(`Ungültige Dauer in "${tok}" (${hand})`); continue; }
    if (p.explicit) def = p.dur;
    for (const n of names) {
      const pt = parsePitch(n);
      if (!pt) { warnings.push(`Ungültiger Ton "${n}" (${hand})`); continue; }
      const open = tie[pt.midi];
      if (open && Math.abs(open.start + open.dur - cursor) < 1e-6) {
        open.dur += p.dur;
        if (!p.tie) delete tie[pt.midi];
        continue;
      }
      const ev = { start: cursor, dur: p.dur, midi: pt.midi, step: pt.step, alt: pt.alt, oct: pt.oct, hand };
      events.push(ev);
      if (p.tie) tie[pt.midi] = ev;
    }
    cursor += p.dur;
  }
  return { events, barPos, end: cursor };
}

export function parseNoteText(text) {
  const warnings = [];
  const meta = { title: '', tempo: 100, num: 4, den: 4, key: 'C' };
  const tracks = { R: [], L: [] };
  let cur = null;
  const R_ = /^(rh|r|rechts|right|treble|violin)$/i, L_ = /^(lh|l|links|left|bass|bassschluessel)$/i;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('//') || line.startsWith(';')) continue;
    const h = line.match(/^([A-Za-zÄÖÜäöü_]+)\s*:\s*(.*)$/);
    let body = line;
    if (h) {
      const k = h[1].toLowerCase(), v = h[2].trim();
      if (['title', 'titel'].includes(k)) { meta.title = v; continue; }
      if (['tempo', 'bpm'].includes(k)) { meta.tempo = Math.max(20, Math.min(300, parseFloat(v) || 100)); continue; }
      if (['time', 'takt', 'meter'].includes(k)) {
        const t = v.match(/^(\d+)\s*\/\s*(\d+)/);
        if (t) { meta.num = +t[1]; meta.den = +t[2]; } else warnings.push(`Taktart nicht lesbar: "${v}"`);
        continue;
      }
      if (['key', 'tonart', 'ton'].includes(k)) { meta.key = v; continue; }
      if (R_.test(h[1])) { cur = 'R'; body = h[2]; }
      else if (L_.test(h[1])) { cur = 'L'; body = h[2]; }
    }
    if (!cur) { warnings.push(`Zeile ohne Hand (RH:/LH:) ignoriert: "${line.slice(0, 30)}"`); continue; }
    tracks[cur].push(body);
  }
  const rx = /\[[^\]]*\][^\s|]*|\||[^\s|]+/g;
  const res = {};
  for (const hnd of ['R', 'L']) {
    const toks = tracks[hnd].join(' ').match(rx) || [];
    res[hnd] = parseHand(toks, hnd, warnings);
  }
  const song = {
    title: meta.title || 'Ohne Titel', tempo: meta.tempo, num: meta.num, den: meta.den,
    fifths: parseKey(meta.key), keyName: meta.key,
    events: [...res.R.events, ...res.L.events], barsGiven: [...res.R.barPos, ...res.L.barPos],
  };
  const barLen = song.num * 4 / song.den;
  // Taktsummen prüfen
  for (const hnd of ['R', 'L']) {
    const bp = [0, ...res[hnd].barPos];
    const last = res[hnd].end;
    if (bp.length > 1) {
      for (let i = 1; i < bp.length; i++) {
        const d = bp[i] - bp[i - 1];
        if (Math.abs(d - barLen) > 1e-3 && !(i === 1 && d < barLen)) {
          warnings.push(`Takt ${i - (bp[1] < barLen - 1e-3 ? 1 : 0) + 1}: ${hnd === 'R' ? 'rechte' : 'linke'} Hand hat ${fmtBeats(d)} statt ${fmtBeats(barLen)} Schläge`);
        }
      }
      const lastD = last - bp[bp.length - 1];
      if (lastD > barLen + 1e-3) warnings.push(`Letzter Takt (${hnd === 'R' ? 'rechte' : 'linke'} Hand) ist zu lang`);
    }
  }
  if (res.R.events.length && res.L.events.length && Math.abs(res.R.end - res.L.end) > 1e-3 && res.R.barPos.length && res.L.barPos.length)
    warnings.push(`Rechte (${fmtBeats(res.R.end)}) und linke Hand (${fmtBeats(res.L.end)}) enden nicht gleichzeitig`);
  if (!song.events.length) warnings.push('Keine Noten gefunden');
  return { song: finalizeSong(song), warnings: [...new Set(warnings)].slice(0, 30) };
}
const fmtBeats = b => `${Math.round(b * 100) / 100}`;

export function finalizeSong(song) {
  const ev = song.events;
  ev.sort((a, b) => a.start - b.start || a.midi - b.midi);
  for (const e of ev) { e.start = Math.round(e.start * 1000) / 1000; e.dur = Math.max(0.0625, Math.round(e.dur * 1000) / 1000); }
  song.barLen = song.num * 4 / song.den;
  const total = ev.reduce((m, e) => Math.max(m, e.start + e.dur), 0);
  song.total = total;
  // Takte
  let bars = (song.barsGiven || []).map(x => Math.round(x * 1000) / 1000).filter(x => x > 1e-3 && x < total - 1e-3);
  bars = [0, ...new Set(bars)].sort((a, b) => a - b);
  if (bars.length < 2) { bars = []; for (let b = 0; b < total - 1e-6; b += song.barLen) bars.push(Math.round(b * 1000) / 1000); }
  song.bars = bars;
  song.measureOffset = bars.length > 1 && bars[1] - bars[0] < song.barLen - 1e-3 ? 1 : 0;
  let bi = 0;
  ev.forEach((e, i) => {
    e.i = i;
    while (bi + 1 < bars.length && bars[bi + 1] <= e.start + 1e-6) bi++;
    e.bar = bi;
    e.disp = STD.reduce((p, c) => Math.abs(c - e.dur) < Math.abs(p - e.dur) ? c : p, 1);
  });
  // Pausen je Hand
  song.rests = [];
  for (const hand of ['R', 'L']) {
    const he = ev.filter(e => e.hand === hand);
    if (!he.length) continue;
    const covered = [];
    for (const e of he) {
      const last = covered[covered.length - 1];
      if (last && e.start <= last[1] + 1e-6) last[1] = Math.max(last[1], e.start + e.dur);
      else covered.push([e.start, e.start + e.dur]);
    }
    const gaps = []; let p = 0;
    for (const [s, e] of covered) { if (s - p > 1e-3) gaps.push([p, s]); p = e; }
    for (let [a, b] of gaps) {
      while (a < b - 1e-3) {
        const nb = bars.find(x => x > a + 1e-3);
        const lim = Math.min(b, nb === undefined ? b : nb);
        const full = Math.abs(a - (bars.filter(x => x <= a + 1e-3).pop() ?? 0)) < 1e-3 && Math.abs(lim - a - song.barLen) < 1e-3;
        if (full) { song.rests.push({ start: a, dur: song.barLen, disp: 'bar', hand }); a = lim; continue; }
        const d = STD.find(x => x <= lim - a + 1e-3);
        if (!d) break;
        song.rests.push({ start: a, dur: d, disp: d, hand }); a += d;
      }
    }
  }
  song.lo = ev.length ? Math.min(...ev.map(e => e.midi)) : 60;
  song.hi = ev.length ? Math.max(...ev.map(e => e.midi)) : 72;
  return song;
}

// ---------- MIDI-Datei ----------
export function parseMidiFile(buf, split = 60) {
  const dv = new DataView(buf); let p = 0;
  const str = n => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(dv.getUint8(p++)); return s; };
  if (str(4) !== 'MThd') throw new Error('Keine MIDI-Datei');
  p += 4; p += 2; const nt = dv.getUint16(p); p += 2; const div = dv.getUint16(p); p += 2;
  if (div & 0x8000) throw new Error('SMPTE-Zeitbasis wird nicht unterstützt');
  const tracks = []; let tempo = null, num = 4, den = 4, fifths = 0, name = '';
  for (let t = 0; t < nt; t++) {
    if (p >= dv.byteLength) break;
    const id = str(4), len = dv.getUint32(p); p += 4; const end = p + len;
    if (id !== 'MTrk') { p = end; continue; }
    let tick = 0, run = 0; const open = {}, notes = [];
    const vlq = () => { let v = 0, b; do { b = dv.getUint8(p++); v = (v << 7) | (b & 0x7f); } while (b & 0x80); return v; };
    while (p < end) {
      tick += vlq();
      let st = dv.getUint8(p);
      if (st < 0x80) st = run; else { p++; if (st < 0xf0) run = st; }
      if (st === 0xff) {
        const type = dv.getUint8(p++), l = vlq();
        if (type === 0x51 && tempo === null) tempo = 60e6 / ((dv.getUint8(p) << 16) | (dv.getUint8(p + 1) << 8) | dv.getUint8(p + 2));
        if (type === 0x58 && tick === 0) { num = dv.getUint8(p); den = 1 << dv.getUint8(p + 1); }
        if (type === 0x59 && tick === 0) { fifths = dv.getInt8(p); }
        if (type === 0x03 && !name) { let s = ''; for (let i = 0; i < l; i++) s += String.fromCharCode(dv.getUint8(p + i)); name = s.trim(); }
        p += l;
      } else if (st === 0xf0 || st === 0xf7) { p += vlq(); }
      else {
        const hi = st & 0xf0, ch = st & 15;
        if (hi === 0x90 || hi === 0x80) {
          const n = dv.getUint8(p++), v = dv.getUint8(p++);
          const k = ch * 128 + n;
          if (hi === 0x90 && v > 0) { open[k] = tick; }
          else if (open[k] !== undefined) { if (ch !== 9) notes.push({ start: open[k] / div, dur: (tick - open[k]) / div, midi: n }); delete open[k]; }
        } else if (hi === 0xc0 || hi === 0xd0) p += 1; else p += 2;
      }
    }
    p = end;
    if (notes.length) tracks.push(notes);
  }
  if (!tracks.length) throw new Error('Keine Noten in der MIDI-Datei');
  const events = [];
  const avg = tr => tr.reduce((s, n) => s + n.midi, 0) / tr.length;
  if (tracks.length === 2) {
    const [hi, lo] = avg(tracks[0]) >= avg(tracks[1]) ? [tracks[0], tracks[1]] : [tracks[1], tracks[0]];
    hi.forEach(n => events.push({ ...n, hand: 'R' })); lo.forEach(n => events.push({ ...n, hand: 'L' }));
  } else tracks.flat().forEach(n => events.push({ ...n, hand: n.midi >= split ? 'R' : 'L' }));
  for (const e of events) Object.assign(e, spellMidi(e.midi, fifths));
  return finalizeSong({ title: name || 'MIDI-Import', tempo: Math.round(tempo || 100), num, den, fifths, keyName: '', events });
}

// ---------- MusicXML (unkomprimiert) ----------
export function parseMusicXML(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('XML nicht lesbar (komprimierte .mxl bitte als .musicxml exportieren)');
  if (!doc.querySelector('score-partwise')) throw new Error('Nur "score-partwise" MusicXML wird unterstützt');
  const q = (n, s) => n.querySelector(s)?.textContent?.trim();
  const title = q(doc, 'work-title') || q(doc, 'movement-title') || 'MusicXML-Import';
  let tempo = null, num = 4, den = 4, fifths = 0, gotAttr = false;
  const events = [], barStarts = new Set(); const staffSeen = new Set();
  const parts = [...doc.querySelectorAll('part')];
  parts.forEach((part, pi) => {
    let div = 1, mStart = 0; const tie = {};
    for (const m of part.querySelectorAll(':scope > measure')) {
      let pos = mStart, maxPos = mStart, lastStart = mStart;
      if (pi === 0) barStarts.add(Math.round(mStart * 1000) / 1000);
      for (const n of m.children) {
        const tag = n.tagName;
        if (tag === 'attributes') {
          const d = q(n, 'divisions'); if (d) div = +d;
          if (!gotAttr) {
            const k = q(n, 'key > fifths'); if (k !== undefined) fifths = +k;
            const b = q(n, 'time > beats'), bt = q(n, 'time > beat-type'); if (b && bt) { num = +b; den = +bt; }
            if (k !== undefined || b) gotAttr = true;
          }
        } else if (tag === 'direction') {
          const s = n.querySelector('sound[tempo]'); if (s && tempo === null) tempo = parseFloat(s.getAttribute('tempo'));
        } else if (tag === 'sound' && n.getAttribute('tempo') && tempo === null) tempo = parseFloat(n.getAttribute('tempo'));
        else if (tag === 'backup') pos -= +q(n, 'duration') / div;
        else if (tag === 'forward') { pos += +q(n, 'duration') / div; maxPos = Math.max(maxPos, pos); }
        else if (tag === 'note') {
          if (n.querySelector('grace')) continue;
          const dur = +(q(n, 'duration') || 0) / div, isChord = !!n.querySelector('chord');
          const start = isChord ? lastStart : pos;
          if (!isChord) lastStart = pos;
          if (!n.querySelector('rest')) {
            const stp = q(n, 'pitch > step'), oc = q(n, 'pitch > octave');
            if (stp && oc !== undefined) {
              const step = LETTERS.indexOf(stp), alt = Math.round(+(q(n, 'pitch > alter') || 0)), oct = +oc;
              const midi = midiOf(step, alt, oct);
              const staff = +(q(n, 'staff') || 0);
              staffSeen.add(pi * 10 + staff);
              const tstop = n.querySelector('tie[type="stop"]'), tstart = n.querySelector('tie[type="start"]');
              const open = tie[midi];
              if (tstop && open && Math.abs(open.start + open.dur - start) < 1e-3) {
                open.dur += dur; if (!tstart) delete tie[midi];
              } else {
                const ev = { start, dur, midi, step, alt, oct, staff, part: pi };
                events.push(ev); if (tstart) tie[midi] = ev;
              }
            }
          }
          if (!isChord) pos += dur;
          maxPos = Math.max(maxPos, pos);
        }
      }
      mStart = maxPos;
    }
  });
  if (!events.length) throw new Error('Keine Noten gefunden');
  const multiStaff = new Set(events.map(e => e.staff)).size > 1 || new Set(events.map(e => e.part)).size > 1;
  for (const e of events) {
    e.hand = multiStaff ? ((e.staff || (e.part + 1)) === 1 ? 'R' : 'L') : (e.midi >= 60 ? 'R' : 'L');
    if (new Set(events.map(x => x.part)).size > 1 && new Set(events.map(x => x.staff)).size <= 1) e.hand = e.part === 0 ? 'R' : 'L';
  }
  return finalizeSong({ title, tempo: Math.round(tempo || 100), num, den, fifths, keyName: '', events, barsGiven: [...barStarts] });
}

// ---------- Hilfsfunktionen ----------
const DE = ['C','Cis','D','Es','E','F','Fis','G','As','A','B','H'];
export function noteLabel(e, mode) {
  if (mode === 'none') return '';
  const L = LETTERS[e.step], a = e.alt;
  if (mode === 'intl') return L + (a > 0 ? '#'.repeat(a) : 'b'.repeat(-a));
  if (mode === 'solfege') return ['Do','Re','Mi','Fa','Sol','La','Si'][e.step] + (a > 0 ? '#'.repeat(a) : 'b'.repeat(-a));
  // deutsch
  let n = L === 'B' ? 'H' : L;
  if (a > 0) return n + 'is'.repeat(a);
  if (a < 0) {
    if (L === 'B') return a === -1 ? 'B' : 'Heses';
    if (L === 'E') return a === -1 ? 'Es' : 'Eses';
    if (L === 'A') return a === -1 ? 'As' : 'Ases';
    return n + 'es'.repeat(-a);
  }
  return n;
}
export function midiName(m, mode = 'de') {
  const sp = spellMidi(m, 0);
  return noteLabel(sp, mode) + (mode === 'none' ? '' : sp.oct);
}
export function songSummary(s) {
  const ev = s.events, r = ev.filter(e => e.hand === 'R').length, l = ev.length - r;
  const bars = s.bars.length - s.measureOffset;
  return `${ev.length} Noten (rechts ${r}, links ${l}) · ${bars} Takte · ${s.num}/${s.den} · ${s.tempo} BPM`;
}
const FIFTH_NAMES = ['Cb','Gb','Db','Ab','Eb','Bb','F','C','G','D','A','E','B','F#','C#'];
export function songToText(s) {
  // Rückgabe als Notentext (für importierte MIDI/MusicXML-Lieder, danach editierbar)
  const STDL = [[4,'1'],[3,'2.'],[2,'2'],[1.5,'4.'],[1,'4'],[0.75,'8.'],[0.5,'8'],[0.375,'16.'],[0.25,'16'],[0.1875,'32.'],[0.125,'32']];
  const nearest = d => STDL.reduce((p, c) => Math.abs(c[0] - d) < Math.abs(p[0] - d) ? c : p);
  const restSeq = gap => { const out = []; let g = gap; while (g > 0.06) { const c = STDL.find(x => x[0] <= g + 1e-3); if (!c) break; out.push('r/' + c[1]); g -= c[0]; } return out; };
  let out = `title: ${s.title}\ntempo: ${s.tempo}\ntime: ${s.num}/${s.den}\nkey: ${s.keyName || FIFTH_NAMES[Math.max(-7, Math.min(7, s.fifths)) + 7]}\n`;
  for (const hand of ['R', 'L']) {
    const he = s.events.filter(e => e.hand === hand); if (!he.length) continue;
    const groups = new Map(); he.forEach(e => { const k = e.start; (groups.get(k) || groups.set(k, []).get(k)).push(e); });
    let cur = 0, bi = 1; const line = [];
    for (const [st, g] of [...groups].sort((a, b) => a[0] - b[0])) {
      // Pausen + Taktstriche bis zum Notenbeginn
      while (cur < st - 0.06) {
        const nextBar = bi < s.bars.length ? s.bars[bi] : Infinity;
        const target = nextBar <= st + 1e-3 ? nextBar : st;
        if (target - cur > 0.06) line.push(...restSeq(target - cur)); cur = target;
        if (Math.abs(cur - nextBar) < 1e-3) { line.push('|'); bi++; } else break;
      }
      while (bi < s.bars.length && Math.abs(s.bars[bi] - cur) < 1e-3) { line.push('|'); bi++; }
      const names = g.map(e => LETTERS[e.step] + (e.alt > 0 ? '#'.repeat(e.alt) : 'b'.repeat(-e.alt)) + e.oct);
      const d = Math.min(...g.map(e => e.dur)), n = nearest(d);
      line.push((names.length > 1 ? `[${names.join(' ')}]` : names[0]) + '/' + n[1]);
      cur = st + n[0];
      while (bi < s.bars.length && s.bars[bi] < cur - 1e-3) bi++;
    }
    while (bi < s.bars.length && Math.abs(s.bars[bi] - cur) < 1e-3) { line.push('|'); bi++; }
    out += (hand === 'R' ? 'RH: ' : 'LH: ') + line.join(' ') + ' |\n';
  }
  return out;
}
