// Serial plumbing for Node: open a tty (a pseudo-terminal from socat, or a
// real USB/Bluetooth COM port), attach the simulator to one end, and give the
// app a transport on the other end. The transport reuses the app's own
// PromptTransport framing, so tests over the pty run the same code that
// talks to a real adapter.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import tty from 'node:tty';
import { spawn, spawnSync } from 'node:child_process';
import { PromptTransport } from '../../src/obd/promptTransport.js';

/** Open a tty device for raw, non-blocking reads and writes. */
export function openTty(file) {
  const fd = fs.openSync(file, fs.constants.O_RDWR | fs.constants.O_NOCTTY | fs.constants.O_NONBLOCK);
  const rx = new tty.ReadStream(fd);
  try { rx.setRawMode(true); } catch { /* socat already set raw */ }
  const tx = new tty.WriteStream(fd);
  let closed = false;
  return {
    fd,
    onData(fn) { rx.on('data', (b) => fn(b.toString('latin1'))); },
    onClose(fn) { rx.on('close', fn); rx.on('error', fn); },
    write(text) {
      return new Promise((resolve, reject) => {
        if (closed) { reject(new Error('Port closed')); return; }
        tx.write(Buffer.from(text, 'latin1'), (err) => (err ? reject(err) : resolve()));
      });
    },
    close() {
      if (closed) return;
      closed = true;
      rx.destroy();
      tx.destroy();
    },
  };
}

/** Run the simulator on a serial device path (the "car side" of the link). */
export function attachSimulator(sim, file) {
  const port = openTty(file);
  sim.onOutput = (text) => { port.write(text).catch(() => {}); };
  port.onData((text) => sim.input(text));
  return { close() { sim.close(); port.close(); } };
}

/** The app's ELM327 framing over a Node serial device (the "host side"). */
export class NodeSerialTransport extends PromptTransport {
  constructor(file) {
    super();
    this.file = file;
    this.address = null;
  }
  async connect() {
    this.port = openTty(this.file);
    this.port.onData((t) => this.onData(t));
    this.port.onClose(() => this.fail(new Error('Port closed')));
    this.address = this.file;
  }
  async write(text) { await this.port.write(text); }
  async disconnect() {
    this.port?.close();
    this.fail(new Error('Port closed'));
    this.address = null;
  }
}

export function hasSocat() {
  return spawnSync('socat', ['-V'], { stdio: 'ignore' }).status === 0;
}

/**
 * Create a connected pair of pseudo-terminals with socat:
 *   socat pty,raw,echo=0,link=<dir>/elm327 pty,raw,echo=0,link=<dir>/host
 * Bytes written to one come out of the other, exactly like a null-modem cable.
 */
export async function createVirtualSerialPair({ dir = fs.mkdtempSync(path.join(os.tmpdir(), 'elm327-')), timeoutMs = 5000 } = {}) {
  const device = path.join(dir, 'elm327');
  const host = path.join(dir, 'host');
  const proc = spawn('socat', [`pty,raw,echo=0,link=${device}`, `pty,raw,echo=0,link=${host}`], { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  proc.stderr.on('data', (d) => { stderr += d; });
  const t0 = Date.now();
  while (!(fs.existsSync(device) && fs.existsSync(host))) {
    if (proc.exitCode != null) throw new Error(`socat exited: ${stderr.trim()}`);
    if (Date.now() - t0 > timeoutMs) { proc.kill(); throw new Error('socat did not create the ptys in time'); }
    await new Promise((r) => setTimeout(r, 20));
  }
  return {
    device,
    host,
    async close() {
      if (proc.exitCode == null) {
        const gone = new Promise((r) => proc.once('exit', r));
        proc.kill('SIGTERM');
        await gone;
      }
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
