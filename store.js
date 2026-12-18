// Einstellungen (localStorage) + Lieder (IndexedDB)
import { INSTRUMENTS } from './audio.js';

export const SCHEMA = [
  { sec: 'Klang', items: [
    { k: 'instrument', t: 'select', l: 'Instrument', o: INSTRUMENTS, d: 'piano' },
    { k: 'volume', t: 'range', l: 'Lautstärke', min: 0, max: 1, step: 0.01, d: 0.8, f: v => Math.round(v * 100) + ' %' },
    { k: 'reverb', t: 'range', l: 'Hall', min: 0, max: 1, step: 0.01, d: 0.25, f: v => Math.round(v * 100) + ' %' },
    { k: 'brightness', t: 'range', l: 'Helligkeit (Klangfarbe)', min: 0, max: 1, step: 0.01, d: 0.6, f: v => Math.round(v * 100) + ' %' },
    { k: 'attack', t: 'range', l: 'Einschwingzeit', min: 0.001, max: 0.5, step: 0.001, d: 0.004, f: v => Math.round(v * 1000) + ' ms' },
    { k: 'decay', t: 'range', l: 'Ausklingdauer', min: 0.3, max: 3, step: 0.05, d: 1, f: v => '×' + v.toFixed(2) },
    { k: 'release', t: 'range', l: 'Nachklang beim Loslassen', min: 0.2, max: 4, step: 0.05, d: 1, f: v => '×' + v.toFixed(2) },
    { k: 'detune', t: 'range', l: 'Stimmung fein (Cent)', min: -50, max: 50, step: 1, d: 0, f: v => v + ' ct' },
    { k: 'transpose', t: 'range', l: 'Klang transponieren', min: -12, max: 12, step: 1, d: 0, f: v => (v > 0 ? '+' : '') + v + ' Halbtöne' },
    { k: 'sustainPedal', t: 'toggle', l: 'Sustain-Pedal verwenden', d: true },
    { k: 'maxPoly', t: 'range', l: 'Maximale Stimmen', min: 8, max: 64, step: 1, d: 32, f: v => v },
    { k: 'localSound', t: 'toggle', l: 'Klang des Handys aktiv', sub: 'Aus = nur das E-Piano selbst klingt (kein doppelter Ton)', d: true },
  ]},
  { sec: 'Anschlag (Velocity)', items: [
    { k: 'velocityMode', t: 'select', l: 'Anschlagdynamik', o: [['dynamic', 'Dynamisch'], ['fixed', 'Fest']], d: 'dynamic' },
    { k: 'fixedVelocity', t: 'range', l: 'Fester Anschlag', min: 20, max: 127, step: 1, d: 90, f: v => v },
    { k: 'velocityCurve', t: 'range', l: 'Anschlagkurve', sub: '<1 empfindlicher, >1 härter', min: 0.4, max: 2.2, step: 0.05, d: 1, f: v => v.toFixed(2) },
  ]},
  { sec: 'MIDI-Eingang', items: [
    { k: 'midiChannel', t: 'select', l: 'MIDI-Kanal', o: [['all', 'Alle'], ...Array.from({ length: 16 }, (_, i) => [String(i + 1), 'Kanal ' + (i + 1)])], d: 'all' },
    { k: 'octaveShift', t: 'range', l: 'Eingabe-Oktavversatz', min: -3, max: 3, step: 1, d: 0, f: v => (v > 0 ? '+' : '') + v },
    { k: 'latencyMs', t: 'range', l: 'Latenz-Ausgleich (Bewertung)', sub: 'Verschiebt die Zeitbewertung im Tempo-Modus', min: -150, max: 250, step: 5, d: 0, f: v => v + ' ms' },
    { k: 'autoConnect', t: 'toggle', l: 'Beim Start automatisch verbinden', d: true },
  ]},
  { sec: 'Üben', items: [
    { k: 'mode', t: 'select', l: 'Modus', o: [['wait', 'Warten (lernen)'], ['tempo', 'Im Tempo (Bewertung)'], ['listen', 'Zuhören']], d: 'wait' },
    { k: 'hands', t: 'select', l: 'Hände', o: [['both', 'Beide'], ['R', 'Nur rechts'], ['L', 'Nur links']], d: 'both' },
    { k: 'accompany', t: 'toggle', l: 'Andere Hand automatisch abspielen', sub: 'Im Tempo-/Zuhör-Modus', d: true },
    { k: 'tempoPct', t: 'range', l: 'Tempo', min: 25, max: 150, step: 5, d: 100, f: v => v + ' %' },
    { k: 'countIn', t: 'select', l: 'Vorzähler', o: [['0', 'Aus'], ['1', '1 Takt'], ['2', '2 Takte']], d: '1' },
    { k: 'metronome', t: 'toggle', l: 'Metronom', d: false },
    { k: 'metroVol', t: 'range', l: 'Metronom-Lautstärke', min: 0, max: 1, step: 0.05, d: 0.5, f: v => Math.round(v * 100) + ' %' },
    { k: 'tolerance', t: 'range', l: 'Zeit-Toleranz (Tempo-Modus)', min: 60, max: 400, step: 10, d: 200, f: v => '±' + v + ' ms' },
    { k: 'chordWindow', t: 'range', l: 'Akkord-Zeitfenster (Warten)', min: 100, max: 1500, step: 50, d: 600, f: v => v + ' ms' },
    { k: 'haptics', t: 'toggle', l: 'Vibration bei Fehlern', d: true },
    { k: 'wakeLock', t: 'toggle', l: 'Bildschirm anlassen beim Üben', d: true },
  ]},
  { sec: 'Darstellung', items: [
    { k: 'theme', t: 'select', l: 'Design', o: [['dark', 'Dunkel'], ['amoled', 'AMOLED-Schwarz'], ['light', 'Hell'], ['auto', 'System']], d: 'dark' },
    { k: 'accent', t: 'color', l: 'Akzentfarbe', d: '#7c5cff' },
    { k: 'colorR', t: 'color', l: 'Farbe rechte Hand', d: '#38bdf8' },
    { k: 'colorL', t: 'color', l: 'Farbe linke Hand', d: '#f472b6' },
    { k: 'view', t: 'select', l: 'Ansicht', o: [['staff', 'Notenzeilen'], ['falling', 'Fallende Noten'], ['split', 'Beides']], d: 'staff' },
    { k: 'noteNames', t: 'select', l: 'Notennamen', o: [['de', 'Deutsch (C D E … H)'], ['intl', 'International (B)'], ['solfege', 'Do Re Mi'], ['none', 'Keine']], d: 'de' },
    { k: 'showNoteNames', t: 'toggle', l: 'Notennamen an den Noten', d: true },
    { k: 'zoom', t: 'range', l: 'Notenzoom', min: 0.7, max: 1.8, step: 0.05, d: 1, f: v => Math.round(v * 100) + ' %' },
    { k: 'fallSpeed', t: 'range', l: 'Fallgeschwindigkeit', min: 0.5, max: 2.5, step: 0.05, d: 1, f: v => '×' + v.toFixed(2) },
    { k: 'keyboardRange', t: 'select', l: 'Tastaturbereich', o: [['auto', 'Automatisch (zum Lied)'], ['49', '49 Tasten'], ['61', '61 Tasten'], ['76', '76 Tasten'], ['88', '88 Tasten']], d: 'auto' },
    { k: 'showKeyboard', t: 'toggle', l: 'Tastatur anzeigen', d: true },
    { k: 'keyLabels', t: 'toggle', l: 'Tastenbeschriftung', d: true },
    { k: 'showMeasureNo', t: 'toggle', l: 'Taktnummern', d: true },
    { k: 'reduceMotion', t: 'toggle', l: 'Weniger Animationen', d: false },
  ]},
];
export const DEFAULTS = Object.fromEntries(SCHEMA.flatMap(s => s.items.map(i => [i.k, i.d])));

export function loadSettings() {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('piano.settings') || '{}') }; } catch (e) { return { ...DEFAULTS }; }
}
export function saveSettings(s) { try { localStorage.setItem('piano.settings', JSON.stringify(s)); } catch (e) {} }

// --- IndexedDB ---
let dbp;
function db() {
  return dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('piano-app', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('songs', { keyPath: 'id' });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
}
const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('songs', mode); const out = fn(t.objectStore('songs')); t.oncomplete = () => res(out.result); t.onerror = () => rej(t.error); }); };
export const listSongs = () => tx('readonly', s => s.getAll()).catch(() => []);
export const putSong = song => tx('readwrite', s => s.put(song));
export const delSong = id => tx('readwrite', s => s.delete(id));
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export const DEMOS = [
  { id: 'demo-ode', title: 'Ode an die Freude (leicht)', demo: true, text:
`title: Ode an die Freude
tempo: 96
time: 4/4
key: C
RH: E4/4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | E4/4. D4/8 D4/2 | E4/4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | D4/4. C4/8 C4/2 |
LH: C3/1 | C3/1 | C3/2 G2/2 | G2/1 | C3/1 | C3/1 | C3/2 G2/2 | G2/2 C3/2 |` },
  { id: 'demo-scale', title: 'C-Dur-Tonleiter (Start)', demo: true, text:
`title: C-Dur-Tonleiter
tempo: 80
time: 4/4
key: C
RH: C4/4 D4 E4 F4 | G4 A4 B4 C5 | C5 B4 A4 G4 | F4/4 E4 D4 C4 |
LH: C3/1 | C3/1 | G2/1 | C3/1 |` },
  { id: 'demo-elise', title: 'Für Elise (Anfang)', demo: true, text:
`title: Für Elise (Anfang)
tempo: 72
time: 3/8
key: Am
RH: E5/16 D#5 | E5 D#5 E5 B4 D5 C5 | A4/8 r/16 C4/16 E4 A4 | B4/8 r/16 E4/16 G#4 B4 | C5/4. |
LH: r/8 | r/4. | A2/8 E3 A3 | E2/8 E3 G#3 | A2/4. |` },
];
