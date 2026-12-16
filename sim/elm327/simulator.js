// A software ELM327 v1.5 attached to a simulated vehicle.
//
// It is transport-agnostic: feed it the bytes the host writes with
// `input(text)`, and it emits the adapter's output through `onOutput(text)`.
// `serial.js` wires it to a pseudo-terminal so the app talks to it over a
// real serial device; `loopback.js` wires it straight to a transport for
// fast in-process tests.
//
// What it models (ELM327 datasheet behaviour that the app depends on):
//   - CR-terminated commands, spaces/case ignored, LF ignored, bare CR repeats
//     the last command, ">" prompt after every reply
//   - AT settings: echo (E), linefeeds (L), spaces (S), headers (H), adaptive
//     timing (AT), protocol select/describe (SP, TP, DP, DPN, PC), reset (Z,
//     WS, D), ID (I, @1), voltage (RV), plus accepted no-op settings; unknown → "?"
//   - Auto protocol search: "SEARCHING..." on the first request, "UNABLE TO
//     CONNECT" when the ignition is off or the forced protocol is wrong
//   - Mode 01 (live data + support bitmaps), 02 (freeze frame 00), 03/07
//     (stored/pending codes, J1850 lines or CAN with count byte and ISO-TP
//     multi-frame), 04 (clear codes)
//   - Interrupting a running command with new input → "STOPPED"
//   - Fault injection (see inject()) for malformed, missing and late replies

import { ENCODERS, supportBitmap, encodeDtc, hex } from './encode.js';
import { PROFILES, protocolName } from './profiles.js';

const VERSION = 'ELM327 v1.5';

// Settings that real adapters accept and that don't change what we model.
const NOOP_AT = /^(AT(M[01]|CAF[01]|CFC[01]|AL|NL|R[01]|IB(10|48|96)|SH[0-9A-F]{3,6}|CRA[0-9A-F]{0,8}|ST[0-9A-F]{2}|BI|LP|CV\d{4}|V[01]|FE|D[01]|JE|JS|KW[01]?|SW[0-9A-F]{2}|SS|PB[0-9A-F]{4}))$/;

export class Elm327Simulator {
  /**
   * @param {object} opts
   * @param {string|object} [opts.profile='mustang2001'] name from PROFILES or a profile object
   * @param {number} [opts.latencyMs=2] delay before each reply (vehicle bus time)
   * @param {number} [opts.chunkSize=0] split output into chunks of this many chars (0 = whole)
   * @param {(text: string) => void} [opts.onOutput]
   */
  constructor({ profile = 'mustang2001', latencyMs = 2, chunkSize = 0, onOutput = () => {} } = {}) {
    const p = typeof profile === 'string' ? PROFILES[profile] : profile;
    if (!p) throw new Error(`Unknown profile ${profile}`);
    this.profile = p;
    this.state = { ...p.state };
    this.pids = [...p.pids];
    this.dtcs = [...p.dtcs];
    this.pending = [...p.pending];
    this.freeze = this.dtcs.length ? { code: this.dtcs[0], state: { ...this.state, rpm: 2140, loadPct: 41, speedKph: 72 } } : null;
    this.batteryV = p.batteryV;
    this.ignition = true;
    this.latencyMs = latencyMs;
    this.chunkSize = chunkSize;
    this.onOutput = onOutput;
    this.faults = [];
    this.log = []; // commands as received, for assertions
    this.inbuf = '';
    this.busy = null; // { cmd, timer, aborted }
    this.last = '';
    this.timers = new Set();
    this.reset();
  }

  reset() {
    this.echo = true;
    this.linefeeds = false;
    this.spaces = true;
    this.headers = false;
    this.adaptive = 1;
    this.forced = 0; // 0 = auto
    this.connected = 0; // protocol in use once a search succeeded
  }

  /** Change live vehicle data, e.g. sim.set({ rpm: 3000, coolantC: 112 }). */
  set(patch) { Object.assign(this.state, patch); }

  /**
   * Queue a fault for commands matching `match` (string, RegExp or predicate
   * on the normalised command, e.g. "010C").
   * kinds:
   *   raw       reply with `payload` instead of the real answer
   *   silent    swallow the command: no reply, no prompt (host times out)
   *   noprompt  real reply but never print ">" (host times out)
   *   late      real reply after `delayMs` (arrives after the host gave up)
   *   garble    real reply with some hex digits replaced by noise
   *   truncate  real reply with the last data byte cut off
   *   echo      echo the command even though echo is off (common clone bug)
   * `times` (default 1) limits how many commands the fault applies to.
   */
  inject(fault) {
    this.faults.push({ times: 1, ...fault });
    return this;
  }

  clearFaults() { this.faults = []; }

  close() {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    if (this.busy?.timer) clearTimeout(this.busy.timer);
    this.busy = null;
  }

  // ---------- input side ----------

  input(text) {
    for (const ch of text) {
      if (ch === '\n' || ch === '\0') continue;
      if (this.busy) {
        // Any character while a command runs aborts it (datasheet "STOPPED").
        this.abort();
      }
      if (ch === '\r') {
        const line = this.inbuf;
        this.inbuf = '';
        this.command(line);
      } else {
        this.inbuf += ch;
      }
    }
  }

  abort() {
    const b = this.busy;
    if (!b) return;
    clearTimeout(b.timer);
    this.timers.delete(b.timer);
    this.busy = null;
    this.emit('STOPPED' + this.eol() + this.eol() + '>');
  }

  command(raw) {
    const echoText = raw;
    let cmd = raw.replace(/\s/g, '').toUpperCase();
    if (!cmd) cmd = this.last; // bare CR repeats the previous command
    if (!cmd) { this.emit('>'); return; }
    this.last = cmd;
    this.log.push(cmd);
    this.onCommand?.(cmd);

    const fault = this.takeFault(cmd);
    const echo = this.echo || fault?.kind === 'echo' ? echoText + '\r' : '';
    if (fault?.kind === 'silent') return;

    const delay = cmd === 'ATZ' ? Math.max(this.latencyMs, 5) : this.latencyMs;
    const run = () => {
      this.busy = null;
      let body = fault?.kind === 'raw' ? fault.payload : this.respond(cmd);
      if (fault?.kind === 'garble') body = garble(body);
      if (fault?.kind === 'truncate') body = body.replace(/\s*[0-9A-F]{2}\s*$/i, '');
      const lines = body.split('\n').map((l) => l + this.eol()).join('');
      const out = echo + lines + this.eol() + (fault?.kind === 'noprompt' ? '' : '>');
      if (fault?.kind === 'late') {
        const t = setTimeout(() => { this.timers.delete(t); this.emit(out); }, fault.delayMs ?? 500);
        this.timers.add(t);
      } else {
        this.emit(out);
      }
    };
    // While "processing", new input aborts the command.
    const timer = setTimeout(() => { this.timers.delete(timer); run(); }, delay);
    this.timers.add(timer);
    this.busy = { cmd, timer };
  }

  takeFault(cmd) {
    const i = this.faults.findIndex((f) =>
      typeof f.match === 'function' ? f.match(cmd) : f.match instanceof RegExp ? f.match.test(cmd) : f.match == null || f.match === cmd);
    if (i === -1) return null;
    const f = this.faults[i];
    if (--f.times <= 0) this.faults.splice(i, 1);
    return f;
  }

  // ---------- output side ----------

  eol() { return this.linefeeds ? '\r\n' : '\r'; }

  emit(text) {
    if (!this.chunkSize) { this.onOutput(text); return; }
    for (let i = 0; i < text.length; i += this.chunkSize) this.onOutput(text.slice(i, i + this.chunkSize));
  }

  bytes(arr) {
    const parts = arr.map(hex);
    return this.spaces ? parts.join(' ') + ' ' : parts.join('');
  }

  // ---------- command handling ----------

  respond(cmd) {
    if (cmd.startsWith('AT')) return this.at(cmd);
    if (!/^[0-9A-F]+$/.test(cmd) || cmd.length % 2) return '?';
    return this.obd(cmd);
  }

  at(c) {
    let m;
    if (c === 'ATZ') { this.reset(); return '\n' + VERSION; } // ATZ prints a blank line first
    if (c === 'ATWS') { this.reset(); return VERSION; }
    if (c === 'ATD') { this.reset(); return 'OK'; }
    if (c === 'ATI') return VERSION;
    if (c === 'AT@1') return 'OBDII to RS232 Interpreter (simulated)';
    if (c === 'ATRV') return (this.ignition ? this.batteryV : 12.4).toFixed(1) + 'V';
    if ((m = c.match(/^ATE([01])$/))) { this.echo = m[1] === '1'; return 'OK'; }
    if ((m = c.match(/^ATL([01])$/))) { this.linefeeds = m[1] === '1'; return 'OK'; }
    if ((m = c.match(/^ATS([01])$/))) { this.spaces = m[1] === '1'; return 'OK'; }
    if ((m = c.match(/^ATH([01])$/))) { this.headers = m[1] === '1'; return 'OK'; }
    if ((m = c.match(/^ATAT([012])$/))) { this.adaptive = +m[1]; return 'OK'; }
    if ((m = c.match(/^AT(?:SP|TP)A?([0-9A-C])$/))) { this.forced = parseInt(m[1], 16); this.connected = 0; return 'OK'; }
    if (c === 'ATPC') { this.connected = 0; return 'OK'; }
    if (c === 'ATDP') {
      if (this.connected) return (this.forced ? '' : 'AUTO, ') + protocolName(this.connected);
      return this.forced ? protocolName(this.forced) : 'AUTO';
    }
    if (c === 'ATDPN') {
      const n = this.connected || this.forced;
      return (this.forced ? '' : 'A') + n.toString(16).toUpperCase();
    }
    if (NOOP_AT.test(c)) return 'OK';
    return '?';
  }

  /** Try to open the bus. Returns a prefix line ("SEARCHING...") or an error. */
  link() {
    if (this.connected) return { ok: true, prefix: '' };
    const want = this.profile.protocol;
    const searching = this.forced === 0;
    if (!this.ignition || (this.forced && this.forced !== want)) {
      const bus = this.forced >= 3 && this.forced <= 5 ? 'BUS INIT: ...ERROR' : 'UNABLE TO CONNECT';
      return { ok: false, text: (searching ? 'SEARCHING...\n' : '') + bus };
    }
    this.connected = want;
    return { ok: true, prefix: searching ? 'SEARCHING...\n' : '' };
  }

  isCan() { return this.connected >= 6; }

  obd(c) {
    const l = this.link();
    if (!l.ok) return l.text;
    return l.prefix + this.obdData(c);
  }

  obdData(c) {
    const mode = c.slice(0, 2);
    if (mode === '01' && c.length >= 4) return this.mode01(c.slice(2, 4));
    if (mode === '02' && c.length >= 6) return this.mode02(c.slice(2, 4), c.slice(4, 6));
    if (c === '03') return this.codes(0x43, this.dtcs);
    if (c === '07') return this.codes(0x47, this.pending);
    if (c === '04') { this.dtcs = []; this.pending = []; this.freeze = null; return this.frame([0x44]); }
    return 'NO DATA';
  }

  mode01(pid) {
    if (/^[02468AC]0$/.test(pid)) {
      const n = parseInt(pid, 16);
      // A range the previous bitmap didn't advertise answers NO DATA.
      if (n > 0 && !this.pids.some((p) => parseInt(p, 16) > n)) return 'NO DATA';
      return this.frame([0x41, n, ...supportBitmap(pid, this.pids)]);
    }
    if (!this.pids.includes(pid) || !ENCODERS[pid]) return 'NO DATA';
    return this.frame([0x41, parseInt(pid, 16), ...ENCODERS[pid](this.state)]);
  }

  mode02(pid, frameNo) {
    if (frameNo !== '00' || !this.freeze) return 'NO DATA';
    if (pid === '02') return this.frame([0x42, 0x02, 0x00, ...encodeDtc(this.freeze.code)]);
    if (!this.pids.includes(pid) || !ENCODERS[pid]) return 'NO DATA';
    return this.frame([0x42, parseInt(pid, 16), 0x00, ...ENCODERS[pid](this.freeze.state)]);
  }

  codes(svc, list) {
    const data = list.flatMap(encodeDtc);
    if (this.isCan()) {
      const payload = [svc, list.length, ...data];
      if (payload.length <= 7) return this.frame(payload);
      // ISO-TP multi-frame as the ELM327 prints it with CAF on, headers off:
      // byte count, then "0:" with 6 bytes and "1:".. with 7 bytes each.
      const lines = [payload.length.toString(16).toUpperCase().padStart(3, '0')];
      lines.push('0: ' + this.bytes(payload.slice(0, 6)).trimEnd());
      for (let i = 6, n = 1; i < payload.length; i += 7, n++) {
        const chunk = payload.slice(i, i + 7);
        while (chunk.length < 7) chunk.push(0);
        lines.push(`${(n % 16).toString(16).toUpperCase()}: ` + this.bytes(chunk).trimEnd());
      }
      return lines.join('\n');
    }
    // J1850 / ISO: one "43" line per 3 codes, padded with 00 00.
    if (!list.length) return this.frame([svc, 0, 0, 0, 0, 0, 0]);
    const lines = [];
    for (let i = 0; i < data.length; i += 6) {
      const chunk = data.slice(i, i + 6);
      while (chunk.length < 6) chunk.push(0);
      lines.push(this.frame([svc, ...chunk]));
    }
    return lines.join('\n');
  }

  /** Format one ECU message, adding a header when ATH1. */
  frame(payload) {
    if (!this.headers) return this.bytes(payload);
    if (this.isCan()) return '7E8 ' + this.bytes([payload.length, ...payload]);
    // J1850 PWM response header: priority 41/48, target 6B, source 10 (PCM), then a checksum byte.
    const msg = [0x41, 0x6b, 0x10, ...payload];
    return this.bytes([...msg, crc8j1850(msg)]);
  }
}

// SAE J1850 CRC-8 (poly 0x1D, init 0xFF, final XOR 0xFF).
export function crc8j1850(bytes) {
  let crc = 0xff;
  for (const b of bytes) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = crc & 0x80 ? ((crc << 1) ^ 0x1d) & 0xff : (crc << 1) & 0xff;
  }
  return crc ^ 0xff;
}

// Replace every third hex digit after the first two bytes with a non-hex
// character, the way line noise on a cheap clone looks.
function garble(text) {
  let n = 0;
  return text.replace(/[0-9A-F]/g, (d) => (++n > 4 && n % 3 === 0 ? 'Q' : d));
}
