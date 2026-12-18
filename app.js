import { Synth } from './audio.js';
import { MidiIn } from './midi.js';
import { Practice } from './practice.js';
import { View } from './render.js';
import { SCHEMA, DEFAULTS, loadSettings, saveSettings, listSongs, putSong, delSong, uid, DEMOS } from './store.js';
import { parseNoteText, parseMidiFile, parseMusicXML, songToText, songSummary, midiName } from './song.js';

const $ = id => document.getElementById(id);
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v !== false && v !== null && v !== undefined) e.setAttribute(k, v === true ? '' : v); }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
};
const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

let S = loadSettings();
const synth = new Synth(), midi = new MidiIn();
let currentRec = null, currentSong = null, animUntil = 0, lastPos = -1, lastInfo = 0, lastPlayState = '';
const best = lsGet('piano.best', {});
const vs = { pos: 0, active: null, status: null, down: null, flash: null, expect: null };

const practice = new Practice(synth, {
  change() { animUntil = performance.now() + 700; updateControls(); updateWake(); },
  finish(res) { animUntil = performance.now() + 700; updateControls(); if (res) showResults(res); else toast('Fertig'); },
});
const view = new View($('stage'), $('kb'));
vs.active = practice.active; vs.down = practice.down; vs.flash = practice.flash; vs.expect = practice.expect;

// ---------------------------------------------------------------- Einstellungen anwenden
function applySettings(key) {
  const r = document.documentElement;
  let theme = S.theme; if (theme === 'auto') theme = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  r.dataset.theme = theme; r.style.setProperty('--accent', S.accent);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', theme === 'light' ? '#f1f1f7' : theme === 'amoled' ? '#000000' : '#0b0b12');
  synth.set({ instrument: S.instrument, volume: S.volume, reverb: S.reverb, brightness: S.brightness, attack: S.attack, release: S.release, decay: S.decay, detune: S.detune, transpose: S.transpose, sustainPedal: S.sustainPedal, maxPoly: S.maxPoly, velocityMode: S.velocityMode, fixedVelocity: S.fixedVelocity, velocityCurve: S.velocityCurve });
  synth.metroVol = S.metroVol;
  midi.channel = S.midiChannel; midi.deviceId = lsGet('piano.device', 'all');
  practice.setSettings(S);
  if (['mode', 'hands', 'accompany'].includes(key)) { if (practice.state === 'playing' || practice.state === 'paused') practice.stop(); practice.prepare(); }
  if (key === 'tempoPct' && practice.state === 'playing' && S.mode !== 'wait') { practice.pause(); practice.resume(); }
  requestAnimationFrame(() => { view.refreshTheme(); view.setSettings(S); view.dirty = true; });
  animUntil = performance.now() + 400;
  if (!$('player').hidden) updateControls();
}

function buildSettings() {
  const root = $('settings'); root.replaceChildren();
  for (const sec of SCHEMA) {
    const box = h('div', { class: 'set-sec' }, h('h3', {}, sec.sec));
    for (const it of sec.items) {
      let ctl;
      const commit = v => { S[it.k] = v; saveSettings(S); applySettings(it.k); };
      if (it.t === 'select') ctl = h('select', { onchange: e => commit(e.target.value) }, it.o.map(([v, l]) => h('option', { value: v, selected: String(S[it.k]) === String(v) }, l)));
      else if (it.t === 'range') {
        const out = h('output', {}, it.f(+S[it.k]));
        ctl = h('div', { class: 'rng' }, h('input', { type: 'range', min: it.min, max: it.max, step: it.step, value: S[it.k], oninput: e => { out.textContent = it.f(+e.target.value); commit(+e.target.value); } }), out);
      } else if (it.t === 'toggle') ctl = h('span', { class: 'switch' }, h('input', { type: 'checkbox', checked: !!S[it.k], onchange: e => commit(e.target.checked) }), h('i'));
      else ctl = h('input', { type: 'color', value: S[it.k], oninput: e => commit(e.target.value) });
      box.append(h('div', { class: 'set' }, h('label', {}, it.l, it.sub ? h('small', {}, it.sub) : null), ctl));
    }
    root.append(box);
  }
}

// ---------------------------------------------------------------- Navigation
function go(v, push = true) {
  const app = $('app'); app.className = 'v-' + v;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.go === v));
  if (v === 'play') { requestAnimationFrame(() => { view.resize(); }); if (push) history.pushState({ v: 'play' }, ''); }
  if (v !== 'play' && (practice.state === 'playing')) practice.pause();
  if (v === 'dev') renderDevices();
  if (v === 'lib') renderLibrary();
  if (v === 'set') buildSettings();
}
document.addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) go(b.dataset.go); });
addEventListener('popstate', () => { if ($('app').className === 'v-play') go('lib', false); });

function toast(msg, ms = 2200) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, ms); }
function sheet(title, body, buttons = [], opts = {}) {
  const root = $('sheetRoot'), close = () => { back.remove(); opts.onclose?.(); };
  const back = h('div', { class: 'back', onclick: e => { if (e.target === back) close(); } },
    h('div', { class: 'sheet' + (opts.cls ? ' ' + opts.cls : '') }, h('header', {}, h('b', {}, title), h('button', { class: 'ibtn sm', onclick: close }, '✕')),
      h('div', { class: 'body' }, body), buttons.length ? h('footer', {}, buttons.map(b => h('button', { class: 'btn ' + (b.cls || ''), onclick: async () => { if (!b.fn || (await b.fn()) !== false) close(); } }, b.label))) : null));
  root.append(back); return { close, el: back };
}
const ask = (title, text, ok = 'OK') => new Promise(res => { let done = false; sheet(title, h('p', {}, text), [{ label: 'Abbrechen', fn: () => { done = true; res(false); } }, { label: ok, cls: 'primary', fn: () => { done = true; res(true); } }], { onclose: () => { if (!done) res(false); } }); });

// ---------------------------------------------------------------- MIDI / Eingabe
function handleNote(on, note, vel, ts, src) {
  synth.ensure();
  const eff = note + (S.octaveShift || 0) * 12; if (eff < 0 || eff > 127) return;
  if (!ts || Math.abs(ts - performance.now()) > 2000) ts = performance.now();
  if (on) {
    if (S.localSound) synth.noteOn(eff, vel, null, null, 'u' + eff);
    practice.press(true, eff, vel, ts);
    $('lastNote').textContent = midiName(eff, S.noteNames === 'none' ? 'de' : S.noteNames) + '  ·  ' + vel;
    if (src === 'midi') logMidi(`Note an  ${midiName(eff, 'intl')} (${note}) · Anschlag ${vel}`);
  } else { synth.noteOff(eff, 'u' + eff); practice.press(false, eff); }
  animUntil = performance.now() + 700;
}
function logMidi(s) { const m = $('monitor'); m.textContent = (s + '\n' + m.textContent).split('\n').slice(0, 10).join('\n'); }
midi.onNote = handleNote;
midi.onPedal = (on, panic) => { if (panic) { synth.allOff(); return; } synth.setPedal(on); logMidi('Pedal ' + (on ? 'gedrückt' : 'losgelassen')); };
midi.onRaw = m => { if ((m.st & 0xf0) !== 0x90 && (m.st & 0xf0) !== 0x80) logMidi(`MIDI 0x${m.st.toString(16)} ${m.d1 ?? ''} ${m.d2 ?? ''} · ${m.dev}`); };
midi.onState = () => { renderChip(); if ($('app').className === 'v-dev') renderDevices(); };
view.onKey = (m, on) => handleNote(on, m, 85, performance.now(), 'touch');

function renderChip() {
  const c = midi.connected, chip = $('chip'), dot = chip.querySelector('.dot');
  dot.className = 'dot' + (c.length ? ' on-dot' : midi.error ? ' warn-dot' : '');
  $('chipText').textContent = c.length ? c.map(i => i.name).join(', ') : (midi.access ? 'Kein Piano gefunden' : 'Nicht verbunden');
}
function renderDevices() {
  const c = midi.connected, dev = $('devDot');
  dev.className = 'dot big' + (c.length ? ' on-dot' : midi.error ? ' warn-dot' : '');
  $('devTitle').textContent = c.length ? 'Verbunden' : midi.access ? 'Kein Gerät erkannt' : 'Nicht verbunden';
  $('devSub').textContent = c.length ? c.map(i => i.name).join(', ') : midi.access ? 'USB-Kabel prüfen und Piano einschalten.' : 'E-Piano per USB-C/OTG anschließen und „MIDI verbinden“ tippen.';
  const er = $('devErr'); er.hidden = !midi.error; er.textContent = midi.error;
  $('btnConnect').textContent = midi.access ? 'Neu suchen' : 'MIDI verbinden';
  const list = $('devList'), cur = lsGet('piano.device', 'all');
  if (!midi.inputs.length) { list.replaceChildren(h('p', { class: 'dim' }, 'Noch keine Geräte gefunden.')); return; }
  const opt = (id, name, sub) => h('label', {}, h('input', { type: 'radio', name: 'dev', checked: cur === id, onchange: () => { lsSet('piano.device', id); midi.deviceId = id; } }), h('div', {}, h('b', {}, name), sub ? h('small', { class: 'dim', style: 'display:block' }, sub) : null));
  list.replaceChildren(opt('all', 'Alle Geräte'), ...midi.inputs.map(i => opt(i.id, i.name || 'MIDI-Gerät', [i.manufacturer, i.state === 'connected' ? 'verbunden' : 'getrennt'].filter(Boolean).join(' · '))));
}
$('btnConnect').onclick = async () => { synth.ensure(); await midi.init(); renderChip(); renderDevices(); if (midi.connected.length) toast('Piano verbunden'); };
$('btnSound').onclick = () => { synth.ensure(); const t = synth.ctx.currentTime; [60, 64, 67, 72].forEach((m, i) => synth.noteOn(m, 90, t + i * 0.18, 0.5, 't' + m)); };
$('btnPanic').onclick = () => { synth.allOff(); synth.setPedal(false); };
(async () => {
  if (!midi.supported) { midi.error = 'Dieser Browser unterstützt kein Web MIDI. Bitte Chrome auf Android verwenden.'; renderChip(); return; }
  if (S.autoConnect) { try { const p = await navigator.permissions.query({ name: 'midi' }); if (p.state === 'granted') { await midi.init(); renderChip(); } } catch (e) {} }
})();
addEventListener('pointerdown', () => synth.ensure(), { capture: true });
// Computertastatur zum Testen
const KEYMAP = 'awsedftgyhujkolp'; const held = new Set();
addEventListener('keydown', e => { if (e.repeat || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return; const i = KEYMAP.indexOf(e.key.toLowerCase()); if (i >= 0 && !held.has(i)) { held.add(i); handleNote(true, 60 + i, 90, performance.now(), 'key'); } });
addEventListener('keyup', e => { const i = KEYMAP.indexOf(e.key.toLowerCase()); if (i >= 0) { held.delete(i); handleNote(false, 60 + i, 0, 0, 'key'); } });

// ---------------------------------------------------------------- Bibliothek
let userSongs = [];
const urls = new Map();
const imgUrl = b => { if (!urls.has(b)) urls.set(b, URL.createObjectURL(b)); return urls.get(b); };
async function renderLibrary() {
  userSongs = (await listSongs()).sort((a, b) => b.created - a.created);
  const all = [...userSongs, ...DEMOS], box = $('songs'); box.replaceChildren();
  for (const rec of all) {
    const { song } = parseNoteText(rec.text || ''), b = best[rec.id];
    const thumb = h('div', { class: 'thumb' }, rec.images?.length ? h('img', { src: imgUrl(rec.images[0]), alt: '' }) : '♪');
    const stars = b ? h('div', { class: 'stars' }, '★'.repeat(b.stars), h('span', { class: 'off' }, '★'.repeat(3 - b.stars)), h('small', { style: 'display:inline;margin-left:8px;letter-spacing:0' }, Math.round(b.acc * 100) + ' %')) : null;
    box.append(h('div', { class: 'song', onclick: () => openSong(rec) }, thumb,
      h('div', { class: 'meta' }, h('b', {}, rec.title, rec.demo ? h('span', { class: 'tag' }, 'Beispiel') : null), h('small', {}, song.events.length ? songSummary(song) : 'Keine Noten'), rec.images?.length ? h('small', {}, rec.images.length + ' Screenshot' + (rec.images.length > 1 ? 's' : '')) : null, stars),
      h('button', { class: 'more', 'aria-label': 'Mehr', onclick: e => { e.stopPropagation(); songMenu(rec); } }, '⋯')));
  }
}
function songMenu(rec) {
  const s = sheet(rec.title, h('div', { class: 'row', style: 'flex-direction:column' },
    h('button', { class: 'btn', onclick: () => { s.close(); openEditor(rec.demo ? { ...rec, id: null, title: rec.title + ' (Kopie)', demo: false } : rec); } }, rec.demo ? 'Als Kopie bearbeiten' : 'Bearbeiten'),
    h('button', { class: 'btn', onclick: async () => { s.close(); await putSong({ ...rec, demo: undefined, id: uid(), title: rec.title + ' (Kopie)', created: Date.now() }); renderLibrary(); } }, 'Duplizieren'),
    rec.demo ? null : h('button', { class: 'btn danger', onclick: async () => { s.close(); if (await ask('Lied löschen?', `„${rec.title}“ wird endgültig gelöscht.`, 'Löschen')) { await delSong(rec.id); renderLibrary(); } } }, 'Löschen')));
}
$('addSong').onclick = () => openEditor(null);

const FORMAT_HELP = `title: Mein Lied
tempo: 100        (Schläge pro Minute)
time: 4/4
key: G            (z. B. C, G, F, Am, Bb, F#m)
RH: G4/4 A4 B4 C5 | D5/2 D5/2 |      (rechte Hand, Violinschlüssel)
LH: [G2 D3]/1 | G2/2 D3/2 |          (linke Hand, Bassschlüssel)

Ton:    Name + Oktave, C4 = eingestrichenes C. C#4 = Cis, Bb3 = B (b-Vorzeichen), B = H.
Dauer:  /1 ganz  /2 halb  /4 Viertel  /8 Achtel  /16 Sechzehntel. Punkt = punktiert (/4.). Ohne Angabe gilt die letzte Dauer.
Akkord: [C3 E3 G3]/2
Pause:  r/4
Bogen:  C4/2~ C4/4   (Haltebogen mit ~)
Takt:   | (jeder Takt muss genau die Länge der Taktart haben, die App prüft das)
Hinweis: Vorzeichen der Tonart und Taktvorzeichen immer ausschreiben (in G-Dur: F#4).`;
const CLAUDE_PROMPT = `Wandle die angehängten Notenblatt-Screenshots in meinen Notentext um (die Bilder gehören der Reihe nach zu einem Stück).

Format:
title: <Titel>
tempo: <BPM>
time: <z. B. 4/4>
key: <z. B. G oder Am>
RH: <rechte Hand, Violinschlüssel>
LH: <linke Hand, Bassschlüssel>

Regeln:
- Ton = Name + Oktave (C4 = eingestrichenes C), # = Kreuz, b = B-Vorzeichen (C#4, Bb3). B = deutsches H.
- Dauer nach "/": 1 ganz, 2 halb, 4 Viertel, 8 Achtel, 16 Sechzehntel; Punkt für punktiert (/4.). Ohne Angabe gilt die vorige Dauer.
- Akkord in eckigen Klammern: [C3 E3 G3]/2. Pause: r/4. Haltebogen: C4/2~ C4/4.
- Taktstriche als | setzen. Jeder Takt muss exakt die Länge der Taktart haben, bitte nachrechnen.
- Vorzeichen der Tonart und vorgezeichnete Versetzungszeichen immer in den Tonnamen ausschreiben (in G-Dur ist jedes F ein F#4, außer bei Auflösungszeichen). Versetzungszeichen gelten bis zum Taktende, also in den folgenden Tönen derselben Stufe im Takt mitschreiben.
- Mehrere Zeilen je Hand sind erlaubt, sie werden aneinandergehängt.
- Triolen und Verzierungen bitte vereinfachen und in "Unsicher" nennen.

Ausgabe: nur der Notentext in einem Codeblock, danach eine kurze Liste unsicherer Stellen.`;

function openEditor(rec) {
  const st = { id: rec?.id || null, title: rec?.title || '', text: rec?.text || '', images: [...(rec?.images || [])], created: rec?.created };
  const title = h('input', { type: 'text', placeholder: 'Titel', value: st.title, oninput: e => st.title = e.target.value });
  const ta = h('textarea', { spellcheck: 'false', placeholder: 'title: …\ntempo: 100\ntime: 4/4\nkey: C\nRH: C4/4 D4 E4 F4 |\nLH: C3/1 |', oninput: e => { st.text = e.target.value; check(); } }, st.text);
  const check = (() => { let t; const el = h('div', { class: 'check' }); const run = () => { const { song, warnings } = parseNoteText(st.text || ''); if (!st.text.trim()) { el.className = 'check'; el.textContent = 'Noch kein Notentext.'; return; } el.className = 'check ' + (warnings.length ? 'bad' : 'ok'); el.replaceChildren(song.events.length ? songSummary(song) : 'Keine Noten erkannt', warnings.length ? h('ul', {}, warnings.map(w => h('li', {}, w))) : (song.events.length ? ' ✓ Takte stimmen' : '')); }; const f = () => { clearTimeout(t); t = setTimeout(run, 250); }; f.el = el; f.now = run; return f; })();
  const shots = h('div', { class: 'shots' });
  const drawShots = () => {
    shots.replaceChildren(...st.images.map((b, i) => h('div', { class: 'shot' }, h('img', { src: imgUrl(b), alt: '' }), h('span', {}, i + 1),
      h('div', {}, h('button', { onclick: () => { if (i > 0) { [st.images[i - 1], st.images[i]] = [st.images[i], st.images[i - 1]]; drawShots(); } } }, '◀'), h('button', { onclick: () => { st.images.splice(i, 1); drawShots(); } }, '✕'), h('button', { onclick: () => { if (i < st.images.length - 1) { [st.images[i + 1], st.images[i]] = [st.images[i], st.images[i + 1]]; drawShots(); } } }, '▶')))),
      h('label', { class: 'add-shot' }, '+ Screenshots', h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: e => { st.images.push(...e.target.files); drawShots(); } })));
  };
  drawShots();
  const pick = (accept, fn) => { const i = h('input', { type: 'file', accept }); i.onchange = async () => { const f = i.files[0]; if (!f) return; try { await fn(f); } catch (e) { toast('Import fehlgeschlagen: ' + e.message, 4000); } }; i.click(); };
  const setFromSong = (song) => { st.text = songToText(song); if (!st.title.trim()) { st.title = song.title; title.value = song.title; } ta.value = st.text; check.now(); toast('Importiert – bitte prüfen'); };
  const body = [
    h('label', {}, h('small', { class: 'dim' }, 'Titel'), title),
    h('div', {}, h('small', { class: 'dim' }, 'Screenshots vom Notenblatt (Reihenfolge = Seiten)'), shots),
    h('div', { class: 'row' },
      h('button', { class: 'btn sm', onclick: async () => { try { await navigator.clipboard.writeText(CLAUDE_PROMPT); toast('Prompt kopiert – in Claude einfügen und die Screenshots anhängen', 4200); } catch (e) { ta.value = CLAUDE_PROMPT; toast('Kopieren nicht erlaubt – Text siehe unten'); } } }, '✨ Prompt für Claude kopieren'),
      h('button', { class: 'btn sm', onclick: () => pick('.mid,.midi,audio/midi', async f => setFromSong(parseMidiFile(await f.arrayBuffer()))) }, 'MIDI-Datei'),
      h('button', { class: 'btn sm', onclick: () => pick('.xml,.musicxml', async f => setFromSong(parseMusicXML(await f.text()))) }, 'MusicXML')),
    h('label', {}, h('small', { class: 'dim' }, 'Notentext (hier die Antwort von Claude einfügen)'), ta), check.el,
    h('details', {}, h('summary', { class: 'dim' }, 'Format-Hilfe'), h('pre', { class: 'small dim', style: 'white-space:pre-wrap' }, FORMAT_HELP)),
  ];
  const sh = sheet(rec ? 'Lied bearbeiten' : 'Neues Lied', body, [
    { label: 'Abbrechen' },
    { label: 'Speichern', cls: 'primary', fn: async () => {
      const { song } = parseNoteText(st.text);
      if (!song.events.length) { toast('Bitte zuerst Noten eingeben'); return false; }
      const t = st.title.trim() || song.title;
      await putSong({ id: st.id || uid(), title: t, text: st.text, images: st.images, created: st.created || Date.now() });
      renderLibrary(); toast('Gespeichert');
    } }]);
  check.now();
}

// ---------------------------------------------------------------- Player
function openSong(rec) {
  const { song, warnings } = parseNoteText(rec.text || '');
  if (!song.events.length) { toast('Dieses Lied enthält keine Noten'); openEditor(rec.demo ? null : rec); return; }
  practice.stop(); currentRec = rec; currentSong = song;
  practice.setSettings(S); practice.load(song); view.setSong(song); vs.status = practice.status;
  $('player').hidden = false; $('empty').hidden = true;
  $('pTitle').textContent = rec.title; $('pSub').textContent = `${song.num}/${song.den} · ${song.tempo} BPM · ${song.bars.length - song.measureOffset} Takte`;
  $('startBar').value = 1; $('startBar').max = song.bars.length - song.measureOffset;
  buildControls(); updateControls(); go('play'); view.dirty = true;
  if (warnings.length) toast('Hinweis: ' + warnings[0], 3500);
}
function seg(el, opts, key, after) {
  el.replaceChildren(...opts.map(([v, l]) => h('button', { class: String(S[key]) === String(v) ? 'on' : '', onclick: () => { S[key] = v; saveSettings(S); applySettings(key); seg(el, opts, key, after); after?.(); } }, l)));
}
function buildControls() {
  seg($('segMode'), [['wait', 'Warten'], ['tempo', 'Tempo'], ['listen', 'Hören']], 'mode');
  seg($('segHands'), [['both', 'Beide'], ['R', 'Rechts'], ['L', 'Links']], 'hands');
}
function updateControls() {
  if ($('player').hidden) return;
  $('tVal').textContent = S.tempoPct + ' %';
  $('bMetro').classList.toggle('on', !!S.metronome); $('bLoop').classList.toggle('on', practice.loop.on);
  $('bLoop').textContent = practice.loop.on ? `Schleife ${practice.loop.a}–${practice.loop.b}` : 'Schleife';
  const playing = practice.state === 'playing';
  $('bPlay').textContent = playing ? (S.mode === 'wait' ? '■' : '❚❚') : '▶';
  $('bMetro').style.display = S.mode === 'wait' ? 'none' : '';
  $('tDown').parentElement.style.display = S.mode === 'wait' ? 'none' : '';
  document.querySelectorAll('#segMode button').forEach((b, i) => b.classList.toggle('on', ['wait', 'tempo', 'listen'][i] === S.mode));
  document.querySelectorAll('#segHands button').forEach((b, i) => b.classList.toggle('on', ['both', 'R', 'L'][i] === S.hands));
}
$('pBack').onclick = () => { practice.stop(); history.length > 1 ? history.back() : go('lib'); };
$('bPlay').onclick = () => {
  const bar = Math.max(1, Math.min(+$('startBar').value || 1, currentSong.bars.length - currentSong.measureOffset));
  if (practice.state === 'playing') S.mode === 'wait' ? practice.stop() : practice.pause();
  else if (practice.state === 'paused') practice.resume();
  else practice.start(bar);
};
$('bRestart').onclick = () => practice.start(Math.max(1, +$('startBar').value || 1));
const setTempo = d => { S.tempoPct = Math.max(25, Math.min(150, S.tempoPct + d)); saveSettings(S); applySettings('tempoPct'); updateControls(); };
$('tDown').onclick = () => setTempo(-5); $('tUp').onclick = () => setTempo(5);
$('bMetro').onclick = () => { S.metronome = !S.metronome; saveSettings(S); applySettings('metronome'); updateControls(); };
$('bLoop').onclick = () => {
  const n = currentSong.bars.length - currentSong.measureOffset, L = practice.loop;
  const a = h('input', { type: 'number', min: 1, max: n, value: L.a }), b = h('input', { type: 'number', min: 1, max: n, value: L.b });
  sheet('Abschnitt wiederholen', h('div', { class: 'row', style: 'align-items:center' }, 'Takt', a, 'bis', b), [
    { label: 'Aus', fn: () => { L.on = false; updateControls(); } },
    { label: 'Schleife an', cls: 'primary', fn: () => { const x = Math.max(1, Math.min(n, +a.value || 1)), y = Math.max(x, Math.min(n, +b.value || n)); Object.assign(L, { on: true, a: x, b: y }); $('startBar').value = x; updateControls(); } }]);
};
$('pSheet').onclick = () => {
  const imgs = currentRec?.images || [];
  sheet('Original-Notenblatt', imgs.length ? h('div', { class: 'viewer' }, imgs.map(b => h('img', { src: imgUrl(b), alt: 'Notenblatt' }))) : h('p', { class: 'dim' }, 'Zu diesem Lied gibt es keine Screenshots. Du kannst welche über „Bearbeiten“ hinzufügen.'), []);
};
$('pCfg').onclick = () => go('set');
function showResults(r) {
  const star = '★'.repeat(r.stars) + '☆'.repeat(3 - r.stars), pct = Math.round(r.acc * 100);
  const grid = r.mode === 'wait'
    ? [[r.hits, 'richtig'], [r.wrong, 'falsch'], [`${r.clean ?? 0}/${r.steps ?? 0}`, 'fehlerfrei']]
    : [[r.hits, 'getroffen'], [r.missed, 'verpasst'], [r.wrong, 'falsch']];
  const extra = r.mode === 'tempo' && r.hits ? h('p', { class: 'dim' }, `Zeitabweichung Ø ${r.avg > 0 ? '+' : ''}${Math.round(r.avg)} ms (${r.avg > 15 ? 'eher zu spät' : r.avg < -15 ? 'eher zu früh' : 'sehr gleichmäßig'}), Streuung ±${Math.round(r.spread)} ms`) : null;
  const msg = r.stars === 3 ? 'Stark! Bereit für mehr Tempo.' : r.stars === 2 ? 'Gut – noch ein Durchgang macht es sicher.' : r.stars === 1 ? 'Guter Start. Übe schwere Stellen mit der Schleife.' : 'Langsamer und Hand für Hand üben hilft.';
  const prev = best[currentRec.id]; if (!prev || r.acc > prev.acc) { best[currentRec.id] = { acc: r.acc, stars: r.stars, mode: r.mode, date: r.date }; lsSet('piano.best', best); }
  sheet('Ergebnis', h('div', { class: 'res' }, h('div', { class: 'big' }, pct + ' %'), h('div', { class: 'stars' }, star), h('p', {}, msg), h('div', { class: 'grid' }, grid.map(([v, l]) => h('div', {}, h('b', {}, v), h('small', {}, l)))), extra, r.best ? h('p', { class: 'dim small' }, 'Längste Serie: ' + r.best) : null),
    [{ label: 'Schließen' }, { label: 'Nochmal', cls: 'primary', fn: () => practice.start(Math.max(1, +$('startBar').value || 1)) }]);
}

// ---------------------------------------------------------------- Frame-Loop
function barOf(pos) { const S_ = currentSong; let i = 0; while (i + 1 < S_.bars.length && S_.bars[i + 1] <= pos + 1e-6) i++; return i + 1 - S_.measureOffset; }
function frame() {
  requestAnimationFrame(frame);
  if ($('app').className !== 'v-play' || $('player').hidden || !currentSong) return;
  const now = performance.now();
  practice.tick(now);
  const moving = practice.running || Math.abs(practice.dispPos - lastPos) > 1e-4 || now < animUntil || view.dirty;
  if (moving) {
    vs.pos = practice.dispPos; vs.status = practice.status; lastPos = practice.dispPos; view.dirty = false;
    view.render(vs);
  }
  if (now - lastInfo > 90) { lastInfo = now; updateInfo(now); }
}
function updateInfo(now) {
  const p = practice, st = p.stats, cs = currentSong; let a = '', b = '';
  if (p.state === 'idle' || p.state === 'done') { a = 'Bereit – tippe ▶'; b = S.mode === 'listen' ? '' : `Modus: ${S.mode === 'wait' ? 'Warten' : 'Tempo'}`; }
  else if (S.mode === 'wait') {
    const names = [...p.expect.keys()].sort((x, y) => x - y).map(m => midiName(m, S.noteNames === 'none' ? 'de' : S.noteNames)); a = names.length ? names.join(' ') : '–';
    b = `<span class="g">✓ ${st.hits}</span> · <span class="r">✗ ${st.wrong}</span> · Serie <b>${st.streak}</b> · Takt <b>${barOf(Math.max(0, p.pos))}</b>`;
  } else {
    if (p.pos < -0.02) { a = 'Vorzähler ' + Math.max(1, Math.ceil(-p.pos / (4 / cs.den) - 1e-6)); }
    else if (p.lastJudge && now - p.lastJudge.t < 900) { const ms = p.lastJudge.ms; a = Math.abs(ms) < 50 ? 'Perfekt' : Math.abs(ms) < 110 ? 'Gut' : ms > 0 ? 'Etwas spät' : 'Etwas früh'; a += ` ${ms > 0 ? '+' : ''}${Math.round(ms)} ms`; }
    else a = 'Takt ' + barOf(Math.max(0, p.pos));
    b = S.mode === 'tempo' ? `<span class="g">✓ ${st.hits}</span> · verpasst <span class="r">${st.missed}</span> · falsch <span class="r">${st.wrong}</span>` : `Takt <b>${barOf(Math.max(0, p.pos))}</b>/${cs.bars.length - cs.measureOffset}`;
  }
  if ($('now').textContent !== a) $('now').textContent = a;
  if ($('live').innerHTML !== b) $('live').innerHTML = b;
}
requestAnimationFrame(frame);

// ---------------------------------------------------------------- Sonstiges
let wake = null;
async function updateWake() {
  try {
    if (practice.state === 'playing' && S.wakeLock && navigator.wakeLock && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => wake = null); }
    else if ((practice.state !== 'playing' || !S.wakeLock) && wake) { await wake.release(); wake = null; }
  } catch (e) { wake = null; }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (practice.state === 'playing' && S.mode !== 'wait') practice.pause(); synth.allOff(); } });
$('resetSet').onclick = async () => { if (await ask('Einstellungen zurücksetzen?', 'Alle Optionen gehen auf die Standardwerte zurück. Lieder bleiben erhalten.', 'Zurücksetzen')) { S = { ...DEFAULTS }; saveSettings(S); applySettings(); buildSettings(); buildControls(); } };
$('exportAll').onclick = async () => {
  const data = { app: 'piano-coach', v: 1, songs: (await listSongs()).map(s => ({ title: s.title, text: s.text })), settings: S };
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' })), download: 'piano-coach-sicherung.json' }); document.body.append(a); a.click(); a.remove();
};
$('importAll').onclick = () => { const i = h('input', { type: 'file', accept: 'application/json,.json' }); i.onchange = async () => { try { const d = JSON.parse(await i.files[0].text()); for (const s of d.songs || []) await putSong({ id: uid(), title: s.title, text: s.text, images: [], created: Date.now() }); if (d.settings) { S = { ...DEFAULTS, ...d.settings }; saveSettings(S); applySettings(); buildSettings(); } toast('Wiederhergestellt'); } catch (e) { toast('Datei nicht lesbar'); } }; i.click(); };

if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
applySettings(); buildSettings(); go('lib', false); renderChip();
matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', () => S.theme === 'auto' && applySettings());

