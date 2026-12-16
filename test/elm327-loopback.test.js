import { obdScenarios } from './support/obdScenarios.js';
import { loopback } from '../sim/elm327/loopback.js';

// The ELM327 protocol layer against the simulated adapter, in-process.
// test/integration/elm327-serial.test.js runs the same scenarios over a pty.
obdScenarios('ELM327 protocol (in-process loopback)', async (opts) => loopback(opts));
