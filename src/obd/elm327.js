import { Capacitor, registerPlugin } from '@capacitor/core';
import { PIDS } from './pids.js';
import { parseDtcResponse, decodeDtc } from './dtc.js';
import { dueOnCycle } from './budget.js';
import { PromptTransport } from './promptTransport.js';

// PIDs read from the freeze frame (load, coolant, trims, MAP, rpm, speed, timing, IAT, MAF, throttle).
export const FF_PIDS = ['04', '05', '06', '07', '08', '09', '0B', '0C', '0D', '0E', '0F', '10', '11'];

// Native Bluetooth Classic bridge: android/app/src/main/java/com/mike/garagehealth/ObdSerialPlugin.java
const ObdSerial = registerPlugin('ObdSerial');

// ---------- Transports ----------
// Android: Bluetooth Classic SPP via the app's own ObdSerial plugin — the same
// kind of link OBD Fusion / OBDroid use with ELM327 adapters.
export class BluetoothTransport extends PromptTransport {
  constructor() {
    super();
    this.address = null;
  }
  static available() {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  }
  plugin() { return ObdSerial; }
  /** Adapters already paired in Android Bluetooth settings. */
  async listPaired() {
    const { devices } = await ObdSerial.listPaired();
    return devices || [];
  }
  async connect(address) {
    address = normalizeMac(address);
    if (!address) throw new Error('Enter the adapter address as 6 pairs, e.g. 11:33:77:54:00:34');
    this.listener = await ObdSerial.addListener('data', ({ value }) => this.onData(value));
    this.dropListener = await ObdSerial.addListener('disconnected', () => { this.address = null; this.fail(new Error('Adapter disconnected')); this.onDrop?.(); });
    try {
      await ObdSerial.connect({ address });
    } catch (e) {
      await this.removeListeners();
      throw e;
    }
    this.address = address;
  }
  async send(cmd, timeout = 4000) {
    // While the native poll loop owns the link, commands go through it so they never overlap.
    if (this.nativeMode) return (await ObdSerial.exec({ cmd, timeout })).value;
    return super.send(cmd, timeout);
  }
  async write(text) {
    await ObdSerial.write({ value: text });
  }
  async removeListeners() {
    try { await this.listener?.remove(); } catch {}
    try { await this.dropListener?.remove(); } catch {}
    this.listener = this.dropListener = null;
  }
  async disconnect() {
    this.onDrop = null;
    await this.removeListeners();
    try { await ObdSerial.disconnect(); } catch {}
    this.nativeMode = false;
    this.address = null;
  }
}

// Keep the screen on (dashboard mode). Uses the Wake Lock API where it exists,
// and the native window flag in the Android app.
let wakeLock = null;
export async function setKeepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator) { wakeLock = await navigator.wakeLock.request('screen'); return; }
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; return; }
  } catch {}
  if (BluetoothTransport.available()) { try { await ObdSerial.keepAwake({ on }); } catch {} }
}

// Accepts 11:33:77:54:00:34, 11-33-77-54-00-34, 113377540034 (any case).
export function normalizeMac(s) {
  const hex = String(s || '').replace(/[^0-9a-f]/gi, '').toUpperCase();
  return hex.length === 12 ? hex.match(/../g).join(':') : null;
}

// PC (Chrome/Edge): Web Serial. Works with USB ELM327 adapters, and with
// Bluetooth Classic adapters once paired in Windows (they appear as a COM port).
export class WebSerialTransport extends PromptTransport {
  static available() { return typeof navigator !== 'undefined' && 'serial' in navigator; }
  async connect(baudRate = 38400) {
    this.port = await navigator.serial.requestPort();
    await this.port.open({ baudRate });
    this.address = 'serial';
    this.buffer = '';
    this.reader = this.port.readable.getReader();
    this.writer = this.port.writable.getWriter();
    const dec = new TextDecoder();
    (async () => {
      try {
        while (true) {
          const { value, done } = await this.reader.read();
          if (done) break;
          this.onData(dec.decode(value));
        }
      } catch {}
    })();
  }
  async write(text) {
    await this.writer.write(new TextEncoder().encode(text));
  }
  async disconnect() {
    try { await this.reader?.cancel(); this.reader?.releaseLock(); } catch {}
    try { this.writer?.releaseLock(); } catch {}
    try { await this.port?.close(); } catch {}
    this.address = null;
  }
}

// PC/Android Chrome: Web Bluetooth for BLE (4.0+) ELM327 adapters such as
// OBDLink CX or Vgate iCar Pro BLE. Classic adapters use WebSerialTransport.
const BLE_PROFILES = [
  { service: 0xfff0, notify: 0xfff1, write: 0xfff2 },
  { service: 0xffe0, notify: 0xffe1, write: 0xffe1 },
  { service: 0x18f0, notify: 0x2af0, write: 0x2af1 },
  { service: 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', notify: 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f', write: 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f' },
];
export class WebBleTransport extends WebSerialTransport {
  static available() { return typeof navigator !== 'undefined' && 'bluetooth' in navigator; }
  async connect() {
    this.device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BLE_PROFILES.map((p) => p.service) });
    const gatt = await this.device.gatt.connect();
    for (const p of BLE_PROFILES) {
      try {
        const svc = await gatt.getPrimaryService(p.service);
        this.rx = await svc.getCharacteristic(p.notify);
        this.tx = await svc.getCharacteristic(p.write);
        break;
      } catch {}
    }
    if (!this.rx) throw new Error('This Bluetooth device does not look like a BLE OBD adapter. Classic adapters: pair in Windows and use Connect adapter (COM/USB).');
    this.buffer = '';
    const dec = new TextDecoder();
    this.rx.addEventListener('characteristicvaluechanged', (e) => this.onData(dec.decode(e.target.value)));
    await this.rx.startNotifications();
    this.address = this.device.id;
  }
  async write(text) {
    const bytes = new TextEncoder().encode(text);
    if (this.tx.properties.writeWithoutResponse) await this.tx.writeValueWithoutResponse(bytes);
    else await this.tx.writeValue(bytes);
  }
  async disconnect() {
    try { await this.rx?.stopNotifications(); } catch {}
    try { this.device?.gatt.disconnect(); } catch {}
    this.address = null;
  }
}

// Browser demo: a simulated 2001-era Ford PCM on J1850 PWM so the whole OBD
// screen can be tried on a PC without an adapter.
export class DemoTransport {
  constructor() { this.t0 = Date.now(); this.dtcs = ['P0171', 'P0174']; }
  static available() { return true; }
  async scan() { return [{ name: 'Demo ELM327 (simulated)', address: 'DEMO' }]; }
  async connect() { this.address = 'DEMO'; }
  async disconnect() { this.address = null; }
  async send(cmd) {
    // A real ELM327 can't take overlapping commands; fail loudly if we try.
    if (this.busy) throw new Error(`Overlapping command ${cmd} while ${this.busy} is running`);
    this.busy = cmd;
    try { return await this.reply(cmd); } finally { this.busy = null; }
  }
  async reply(cmd) {
    // About 8 requests per second, like a basic ELM327 on J1850 PWM.
    await new Promise((r) => setTimeout(r, 95 + Math.random() * 40));
    const c = cmd.toUpperCase().replace(/\s/g, '');
    const t = (Date.now() - this.t0) / 1000;
    const hx = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).toUpperCase().padStart(2, '0');
    if (c === 'ATZ' || c === 'ATI') return 'ELM327 v1.5';
    if (c === 'ATRV') return (14.1 + Math.sin(t / 3) * 0.15).toFixed(1) + 'V';
    if (c === 'ATDPN') return 'A1';
    if (c === 'ATDP') return 'AUTO, SAE J1850 PWM';
    if (c.startsWith('AT')) return 'OK';
    if (c === '0100') return '41 00 1F BF 99 83';
    if (c === '0120') return '41 20 00 00 00 00';
    if (c === '03') return '43 ' + this.dtcs.map((d) => d.slice(1).match(/../g).join(' ')).join(' ') + ' 00 00';
    if (c === '07') return 'NO DATA';
    if (c === '04') { this.dtcs = []; return '44'; }
    // Mode 02 freeze frame (frame 00): the DTC that stored it, then PIDs as captured.
    if (c === '020200') return this.dtcs.length ? `42 02 00 ${this.dtcs[0].slice(1).match(/../g).join(' ')}` : '42 02 00 00 00';
    if (/^02[0-9A-F]{2}00$/.test(c)) { if (!this.dtcs.length) return 'NO DATA'; const r = await this.reply('01' + c.slice(2, 4)); return r.startsWith('41') ? r.replace(/^41 (..)/, '42 $1 00') : r; }
    const rpm = 760 + Math.max(0, Math.sin(t / 6)) * 2200 + Math.random() * 30;
    const warm = Math.min(1, t / 60);
    const map = {
      '0104': hx(55 + Math.sin(t / 6) * 30), '0105': hx(40 + 40 + warm * 50 + Math.sin(t / 20) * 2), '0106': hx(128 + Math.sin(t) * 6),
      '0107': hx(128 + 18), '0108': hx(128 + Math.cos(t) * 6), '0109': hx(128 + 17), '010C': hx((rpm * 4) / 256) + ' ' + hx((rpm * 4) % 256),
      '010D': hx(Math.max(0, Math.sin(t / 6)) * 90), '010E': hx((18 + Math.sin(t) * 6 + 64) * 2), '010F': hx(40 + 28),
      '0110': hx(Math.floor((rpm / 100 * 100) / 256)) + ' ' + hx((rpm / 100 * 100) % 256), '0111': hx(30 + Math.max(0, Math.sin(t / 6)) * 120),
      '0114': hx((0.45 + Math.sin(t * 3) * 0.4) * 200) + ' FF', '0115': hx(0.7 * 200) + ' FF', '0118': hx((0.45 + Math.cos(t * 3) * 0.4) * 200) + ' FF', '0119': hx(0.68 * 200) + ' FF',
    };
    const k = c.slice(0, 4);
    return map[k] ? `41 ${k.slice(2)} ${map[k]}` : 'NO DATA';
  }
}

// ---------- ELM327 protocol ----------
// Data bytes after `prefix` (e.g. "410C") on the first reply line that
// carries it. A line the adapter flagged (<DATA ERROR, BUS ERROR…) or one with
// non-hex noise is skipped, so a damaged reply reads as "no value" instead of
// a wrong one.
export function replyBytes(resp, prefix) {
  for (const line of String(resp).split(/[\r\n]+/)) {
    if (/ERROR|STOPPED/i.test(line)) continue;
    const h = line.replace(/\s/g, '').toUpperCase();
    const i = h.indexOf(prefix);
    if (i === -1) continue;
    const data = h.slice(i + prefix.length);
    if (!/^[0-9A-F]*$/.test(data)) continue;
    return data.match(/../g)?.map((x) => parseInt(x, 16)) || [];
  }
  return null;
}

// ATRV answers like "14.1V" (some clones: "14.1 V", "14V"). Anything else,
// such as a stray OBD reply, is not a voltage.
export function parseVoltage(resp) {
  const m = String(resp).trim().match(/^(\d{1,2}(?:\.\d+)?)\s*V$/i);
  return m ? parseFloat(m[1]) : null;
}

export class Elm327 {
  constructor(transport, log = () => {}) {
    this.t = transport;
    this.log = log;
    this.supported = new Set();
    this.protocol = '';
    this.isCan = false;
    this.queue = Promise.resolve();
  }
  // The ELM327 handles one command at a time: sending a second one while the
  // first is running aborts it ("STOPPED") and confuses the reply routing.
  // Every command goes through this queue so live polling, code reads and
  // init never overlap.
  cmd(c, timeout) {
    const run = this.queue.then(() => this.exec(c, timeout));
    this.queue = run.catch(() => {});
    return run;
  }
  async exec(c, timeout, retry = true) {
    let r;
    try {
      r = await this.t.send(c, timeout);
    } catch (e) {
      this.log(`> ${c}\n(${e.message || e})`);
      throw e;
    }
    const clean = r.replace(new RegExp('^' + c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*', 'i'), '').trim();
    this.log(`> ${c}\n${clean}`);
    if (retry && /^(STOPPED|\?)$/i.test(clean)) return this.exec(c, timeout, false);
    return clean;
  }
  async init() {
    await this.cmd('ATZ', 6000).catch(() => {});
    this.version = await this.cmd('ATI').catch(() => '');
    for (const c of ['ATE0', 'ATL0', 'ATS1', 'ATH0', 'ATAT1', 'ATSP0']) await this.cmd(c);
    // First request makes the adapter search protocols (J1850 PWM on 1996-2003 Fords).
    const r = await this.cmd('0100', 15000);
    if (/UNABLE|ERROR|NO DATA/i.test(r)) throw new Error(`Adapter couldn't talk to the car: ${r}. Ignition on? Older Fords need an adapter with J1850 PWM support.`);
    this.protocol = await this.cmd('ATDP').catch(() => '');
    const dpn = await this.cmd('ATDPN').catch(() => '');
    this.isCan = /[6-9]$/.test(dpn.replace(/^A/, ''));
    this.parseSupported('00', r);
    for (const base of ['20', '40']) {
      if (!this.supported.has(base)) break;
      this.parseSupported(base, await this.cmd('01' + base).catch(() => ''));
    }
    return { version: this.version, protocol: this.protocol, supported: [...this.supported] };
  }
  parseSupported(base, resp) {
    const bytes = this.dataBytes(resp, base);
    if (!bytes || bytes.length < 4) return;
    const start = parseInt(base, 16);
    bytes.slice(0, 4).forEach((b, i) => {
      for (let bit = 0; bit < 8; bit++) {
        if (b & (0x80 >> bit)) this.supported.add((start + i * 8 + bit + 1).toString(16).toUpperCase().padStart(2, '0'));
      }
    });
  }
  // Extract data bytes following "41 XX" from possibly multi-ECU output.
  dataBytes(resp, pid) {
    return replyBytes(resp, '41' + pid);
  }
  async readPid(pid) {
    return this.decodePid(pid, await this.cmd('01' + pid));
  }
  decodePid(pid, r) {
    const def = PIDS[pid];
    const bytes = this.dataBytes(r || '', pid);
    if (!bytes || bytes.length < def.bytes) return null;
    const v = def.f(bytes);
    return Number.isFinite(v) ? v : null;
  }
  async readVoltage() {
    return this.decodeVoltage(await this.cmd('ATRV'));
  }
  decodeVoltage(r) {
    return parseVoltage(String(r || '').replace(/^\s*ATRV\s*/i, ''));
  }
  async readDtcs() {
    const stored = parseDtcResponse(await this.cmd('03', 8000), '43', this.isCan);
    const pending = parseDtcResponse(await this.cmd('07', 8000).catch(() => ''), '47', this.isCan);
    return { stored, pending: pending.filter((c) => !stored.includes(c)) };
  }
  // Mode 02 freeze frame 00: the conditions the PCM saved when it stored a code.
  // Returns { code, values: { channel: value } } or null when nothing is stored.
  async readFreezeFrame(pids = FF_PIDS) {
    const r = await this.cmd('020200', 5000).catch(() => '');
    const b = this.frameBytes(r, '02');
    if (!b || b.length < 2 || (b[0] === 0 && b[1] === 0)) return null;
    const code = decodeDtc(b.slice(0, 2).map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase());
    const values = {};
    for (const pid of pids) {
      if (this.supported.size && !this.supported.has(pid)) continue;
      const def = PIDS[pid];
      const fb = this.frameBytes(await this.cmd(`02${pid}00`, 3000).catch(() => ''), pid);
      if (fb && fb.length >= def.bytes) values[def.ch] = def.f(fb);
    }
    return { code, values, at: new Date().toISOString() };
  }
  // Data bytes following "42 PID 00" (mode 02 reply, frame 00).
  frameBytes(resp, pid) {
    return replyBytes(resp, '42' + pid + '00');
  }
  async clearDtcs() {
    const r = await this.cmd('04', 8000);
    return /44|OK/.test(r.replace(/\s/g, ''));
  }
}

// Poll loop: reads the chosen PIDs (that the car supports) plus adapter
// voltage, and emits one sample object per pass. Slow channels (coolant, trims,
// voltage...) are read once every SLOW_EVERY passes so fast ones update more
// often (src/obd/budget.js). rps is the adapter's measured requests per second.
export class Poller {
  // rateMs: minimum time per full cycle (0 = as fast as the adapter answers).
  constructor(elm, pids, onSample, { rateMs = 0, voltage = true } = {}) {
    this.elm = elm;
    this.onSample = onSample;
    this.rateMs = rateMs;
    this.voltage = voltage;
    this.running = false;
    this.hz = 0;
    this.rps = 0;
    this.setPids(pids);
  }
  setPids(pids) { this.pids = [...new Set(pids)].filter((p) => this.elm.supported.has(p)); }
  setRate(ms) { this.rateMs = ms; this.wake?.(); }
  sleep(ms) { return new Promise((r) => { const t = setTimeout(r, ms); this.wake = () => { clearTimeout(t); r(); }; }); }
  items() {
    return [...this.pids.map((pid) => ({ pid, ch: PIDS[pid].ch })), ...(this.voltage ? [{ pid: 'ATRV', ch: 'voltage' }] : [])];
  }
  async start() {
    this.running = true;
    this.done = new Promise((r) => { this.finish = r; });
    let n = 0, reqs = 0, busyMs = 0;
    while (this.running) {
      const t0 = Date.now();
      const sample = { t: t0 };
      for (const it of dueOnCycle(this.items(), n)) {
        if (!this.running) break;
        const q0 = Date.now();
        try {
          const v = it.pid === 'ATRV' ? await this.elm.readVoltage() : await this.elm.readPid(it.pid);
          if (v != null) sample[it.ch] = v;
        } catch (e) { /* skip one slow PID */ }
        reqs++; busyMs += Date.now() - q0;
      }
      n++;
      // Requests per second over a sliding window of about 20 s.
      if (busyMs > 20000) { reqs /= 2; busyMs /= 2; }
      this.rps = busyMs ? (reqs * 1000) / busyMs : 0;
      this.onSample(sample);
      const left = this.rateMs - (Date.now() - t0);
      if (left > 0 && this.running) await this.sleep(left);
      const dt = Date.now() - t0;
      this.hz = dt ? 1000 / dt : 0;
    }
    this.finish();
  }
  // Resolves once the loop has stopped and no poll request is in flight.
  stop() { this.running = false; this.wake?.(); return this.done || Promise.resolve(); }
}

// Native poll loop (Android, Bluetooth Classic). Same interface and same samples
// as Poller, but the request/reply loop runs on a native thread, so it keeps
// going at full rate while the WebView is throttled behind Spotify or Maps.
// Raw replies are buffered natively; this drains them whenever JS gets to run
// and decodes them with the same PID formulas. Falls back to Poller on error.
export class NativePoller {
  constructor(elm, pids, onSample, { rateMs = 0 } = {}) {
    this.elm = elm;
    this.onSample = onSample;
    this.rateMs = rateMs;
    this.running = false;
    this.hz = 0;
    this.native = true;
    this.setPids(pids);
  }
  static available(transport) { return transport instanceof BluetoothTransport; }
  setPids(pids) {
    this.pids = [...new Set(pids)].filter((p) => this.elm.supported.has(p));
    if (this.fallback) return this.fallback.setPids(pids);
    if (this.running) ObdSerial.updatePoll({ pids: this.pids }).catch(() => {});
  }
  setRate(ms) {
    this.rateMs = ms;
    if (this.fallback) return this.fallback.setRate(ms);
    if (this.running) ObdSerial.updatePoll({ rateMs: ms }).catch(() => {});
  }
  async start() {
    this.running = true;
    try {
      // Switch inside the command queue, so no web-side command is mid-reply when the native loop takes the link.
      await this.inQueue(async () => {
        this.elm.t.nativeMode = true;
        await ObdSerial.startPoll({ pids: this.pids, rateMs: this.rateMs });
      });
    } catch (e) {
      this.elm.t.nativeMode = false;
      this.native = false;
      this.elm.log(`(native poll unavailable: ${e.message || e}; using the in-app loop)`);
      this.fallback = new Poller(this.elm, this.pids, this.onSample, { rateMs: this.rateMs });
      Object.defineProperty(this, 'hz', { get: () => this.fallback.hz, configurable: true });
      return this.fallback.start();
    }
    this.timer = setInterval(() => this.flush(), 200);
  }
  inQueue(fn) {
    const run = this.elm.queue.then(fn);
    this.elm.queue = run.catch(() => {});
    return run;
  }
  // Pull everything the native loop recorded since last time and emit it in order.
  // Only the last sample of a batch is marked live, so a big catch-up batch after
  // the app comes back to the front doesn't redraw the gauges thousands of times.
  flush() {
    if (this.fallback || !this.native) return Promise.resolve();
    if (this.flushing) return this.flushing;
    this.flushing = (async () => {
      try {
        const { samples = [], hz, dropped } = await ObdSerial.drainPoll();
        if (hz != null) this.hz = hz;
        if (dropped) this.elm.log(`(native buffer full: ${dropped} oldest samples dropped)`);
        for (let i = 0; i < samples.length; i++) {
          const raw = samples[i];
          const s = { t: raw.t };
          for (const [pid, reply] of Object.entries(raw.r || {})) {
            if (!PIDS[pid]) continue;
            try { const v = this.elm.decodePid(pid, reply); if (v != null) s[PIDS[pid].ch] = v; } catch {}
          }
          if (raw.v != null) { const v = this.elm.decodeVoltage(raw.v); if (v != null) s.voltage = v; }
          await this.onSample(s, { batch: i < samples.length - 1 });
        }
      } catch {} finally { this.flushing = null; }
    })();
    return this.flushing;
  }
  async stop() {
    if (this.fallback) return this.fallback.stop();
    this.running = false;
    clearInterval(this.timer);
    await this.inQueue(async () => {
      try { await ObdSerial.stopPoll(); } catch {}
      this.elm.t.nativeMode = false;
    }).catch(() => {});
    await this.flush();
  }
}

// Background recording: a foreground service keeps the recording alive with another app in front.
// Native Android only; on web these do nothing.
export const RecordingService = {
  start(text) { if (Capacitor.isNativePlatform()) ObdSerial.startRecording({ text }).catch(() => {}); },
  stop() { if (Capacitor.isNativePlatform()) ObdSerial.stopRecording().catch(() => {}); },
  onStop(fn) { if (Capacitor.isNativePlatform()) ObdSerial.addListener('recordStop', fn); },
};
