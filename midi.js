// Web MIDI: USB-Klaviere (class compliant) über OTG-Kabel
export class MidiIn {
  constructor() {
    this.access = null; this.inputs = []; this.supported = !!navigator.requestMIDIAccess;
    this.deviceId = 'all'; this.channel = 'all';
    this.onNote = () => {}; this.onPedal = () => {}; this.onState = () => {}; this.onRaw = () => {};
    this.error = '';
  }
  async init() {
    if (!this.supported) { this.error = 'Dieser Browser unterstützt kein Web MIDI. Bitte Chrome auf Android verwenden.'; this.onState(); return false; }
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
      this.access.onstatechange = () => this.refresh();
      this.error = ''; this.refresh(); return true;
    } catch (e) {
      this.error = 'MIDI-Zugriff wurde verweigert oder ist hier nicht erlaubt (' + (e.name || e) + ').'; this.onState(); return false;
    }
  }
  refresh() {
    if (!this.access) return;
    this.inputs = [...this.access.inputs.values()];
    for (const i of this.inputs) i.onmidimessage = m => this.handle(m, i);
    this.onState();
  }
  get connected() { return this.inputs.filter(i => i.state === 'connected'); }
  handle(msg, input) {
    const d = msg.data; if (!d || !d.length) return;
    if (this.deviceId !== 'all' && input.id !== this.deviceId) return;
    const st = d[0], hi = st & 0xf0, ch = (st & 15) + 1;
    if (st >= 0xf8) return; // Clock/Active Sensing ignorieren
    this.onRaw({ st, d1: d[1], d2: d[2], ch, dev: input.name, t: msg.timeStamp });
    if (this.channel !== 'all' && ch !== +this.channel) return;
    if (hi === 0x90 && d[2] > 0) this.onNote(true, d[1], d[2], msg.timeStamp, 'midi');
    else if (hi === 0x80 || (hi === 0x90 && d[2] === 0)) this.onNote(false, d[1], 0, msg.timeStamp, 'midi');
    else if (hi === 0xb0 && d[1] === 64) this.onPedal(d[2] >= 64);
    else if (hi === 0xb0 && (d[1] === 123 || d[1] === 120)) this.onPedal(false, true);
  }
}
