import { describe, it, expect } from 'vitest';
import { obdScenarios } from '../support/obdScenarios.js';
import { Elm327Simulator } from '../../sim/elm327/simulator.js';
import { attachSimulator, createVirtualSerialPair, hasSocat, NodeSerialTransport } from '../../sim/elm327/serial.js';

// The ELM327 protocol layer against the simulated adapter over a real serial
// device: socat creates a pair of pseudo-terminals (a virtual null-modem
// cable), the simulator owns one end and the app's framing reads the other
// through the kernel tty layer. CI sets REQUIRE_SERIAL=1 so a missing socat
// fails the job instead of skipping it.

const available = hasSocat();
if (!available && process.env.REQUIRE_SERIAL) throw new Error('socat is required for the serial integration tests');

async function serialRig(opts) {
  const pair = await createVirtualSerialPair();
  const sim = new Elm327Simulator(opts);
  const device = attachSimulator(sim, pair.device);
  const transport = new NodeSerialTransport(pair.host);
  await transport.connect();
  return {
    sim,
    transport,
    async close() {
      await transport.disconnect();
      device.close();
      await pair.close();
    },
  };
}

describe.skipIf(!available)('virtual serial port', () => {
  it('carries raw bytes both ways through the pty pair', async () => {
    const rig = await serialRig();
    try {
      const reply = await rig.transport.send('ATI', 2000);
      expect(reply).toBe('ATI\rELM327 v1.5\r\r'); // echo is on until the host sends ATE0
    } finally {
      await rig.close();
    }
  });

  obdScenarios('ELM327 protocol (socat pty)', serialRig);
});
