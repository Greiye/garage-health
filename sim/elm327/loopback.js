// In-process link between the app's PromptTransport framing and the
// simulator: no serial port, but the same byte stream (asynchronous,
// optionally chunked). Used by the unit suite so every run exercises the
// protocol layer, and the pty integration suite repeats it over a real tty.

import { PromptTransport } from '../../src/obd/promptTransport.js';
import { Elm327Simulator } from './simulator.js';

export class LoopbackTransport extends PromptTransport {
  constructor(sim) {
    super();
    this.sim = sim;
    this.closed = false;
    sim.onOutput = (text) => { if (!this.closed) queueMicrotask(() => this.onData(text)); };
    this.address = 'loopback';
  }
  async connect() {}
  async write(text) {
    if (this.closed) throw new Error('Port closed');
    setTimeout(() => this.sim.input(text), 0);
  }
  async disconnect() {
    this.closed = true;
    this.sim.close();
    this.fail(new Error('Port closed'));
  }
}

/** Convenience: a simulator plus a connected loopback transport. */
export function loopback(opts = {}) {
  const sim = new Elm327Simulator(opts);
  const transport = new LoopbackTransport(sim);
  return { sim, transport, close: () => transport.disconnect() };
}
