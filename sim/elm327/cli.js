#!/usr/bin/env node
// Run the simulated ELM327 on a serial device so any OBD-II app or a
// terminal (screen, minicom, picocom) can talk to it.
//
//   node sim/elm327/cli.js                       # creates a pty pair with socat, prints the host path
//   node sim/elm327/cli.js --port /dev/pts/7     # attach to an existing tty
//   node sim/elm327/cli.js --profile can2012 --latency 40
//
// Try it: screen <host path> 38400, then type ATZ, ATSP0, 0100, 010C, 03.

import { Elm327Simulator } from './simulator.js';
import { PROFILES } from './profiles.js';
import { attachSimulator, createVirtualSerialPair, hasSocat } from './serial.js';

function arg(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : def;
}

const profile = arg('profile', 'mustang2001');
if (!PROFILES[profile]) {
  console.error(`Unknown profile "${profile}". Choose one of: ${Object.keys(PROFILES).join(', ')}`);
  process.exit(2);
}
const sim = new Elm327Simulator({ profile, latencyMs: +arg('latency', 30) });
sim.onCommand = (c) => process.stdout.write(`< ${c}\n`);

let pair = null;
let port = arg('port');
if (!port) {
  if (!hasSocat()) {
    console.error('socat not found. Install it (apt install socat / brew install socat) or pass --port <tty>.');
    process.exit(2);
  }
  pair = await createVirtualSerialPair();
  port = pair.device;
}
const link = attachSimulator(sim, port);
console.log(`Simulated ${PROFILES[profile].name} on ${port}`);
if (pair) console.log(`Connect your app or terminal to: ${pair.host}`);

const stop = async () => { link.close(); await pair?.close(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
