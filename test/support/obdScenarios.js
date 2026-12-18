// Protocol-level scenarios for the app's ELM327 layer (src/obd/elm327.js,
// promptTransport.js, pids.js, dtc.js) against the simulated adapter.
// The same scenarios run twice:
//   - test/elm327-loopback.test.js: in-process byte stream (every unit run)
//   - test/integration/elm327-serial.test.js: over a socat pseudo-terminal pair
// `makeRig(simOptions)` returns { sim, transport, close }.

import { describe, it, expect, afterEach } from 'vitest';
import { Elm327, Poller } from '../../src/obd/elm327.js';
import { evaluate } from '../../src/obd/pids.js';
import { PROFILES } from '../../sim/elm327/profiles.js';

const C2F = (c) => c * 9 / 5 + 32;

export function obdScenarios(name, makeRig) {
  describe(name, () => {
    let rig;
    const open = async (opts = {}) => {
      rig = await makeRig(opts);
      const log = [];
      const elm = new Elm327(rig.transport, (l) => log.push(l));
      return { sim: rig.sim, elm, log };
    };
    const ready = async (opts) => {
      const r = await open(opts);
      await r.elm.init();
      return r;
    };
    afterEach(async () => { await rig?.close(); rig = null; });

    describe('init', () => {
      it('negotiates J1850 PWM on the 2001 Mustang and reads the PID bitmap', async () => {
        const { sim, elm } = await open();
        const info = await elm.init();
        expect(info.version).toBe('ELM327 v1.5');
        expect(info.protocol).toBe('AUTO, SAE J1850 PWM');
        expect(elm.isCan).toBe(false);
        expect(info.supported).toEqual(PROFILES.mustang2001.pids);
        // The app's init sequence, in order, and no extra PID ranges (bit 0x20 clear).
        expect(sim.log).toEqual(['ATZ', 'ATI', 'ATE0', 'ATL0', 'ATS1', 'ATH0', 'ATAT1', 'ATSP0', '0100', 'ATDP', 'ATDPN']);
      });

      it('walks the 0x20/0x40 PID ranges and detects CAN', async () => {
        const { sim, elm } = await open({ profile: 'can2012' });
        const info = await elm.init();
        expect(elm.isCan).toBe(true);
        expect(info.protocol).toBe('AUTO, ISO 15765-4 (CAN 11/500)');
        expect(sim.log).toContain('0120');
        expect(sim.log).toContain('0140');
        for (const pid of ['2F', '33', '42', '46', '5C']) expect(info.supported).toContain(pid);
      });

      it('fails with a clear message when the car does not answer (ignition off)', async () => {
        const { sim, elm } = await open();
        sim.ignition = false;
        await expect(elm.init()).rejects.toThrow(/couldn't talk to the car: SEARCHING\.\.\.\s+UNABLE TO CONNECT/);
      });
    });

    describe('live data (Mode 01)', () => {
      it('decodes every supported PID to app units', async () => {
        const { sim, elm } = await ready();
        const s = sim.state;
        const want = {
          '04': [s.loadPct, 0], '05': [C2F(s.coolantC), 1], '06': [s.stft1Pct, 0], '07': [s.ltft1Pct, 0],
          '08': [s.stft2Pct, 0], '09': [s.ltft2Pct, 0], '0B': [s.mapKpa, 5], '0C': [s.rpm, 5],
          '0D': [s.speedKph * 0.621371, 3], '0E': [s.timingDeg, 1], '0F': [C2F(s.iatC), 1], '10': [s.mafGs, 2],
          '11': [s.throttlePct, 0], '14': [s.o2B1S1V, 2], '15': [s.o2B1S2V, 2], '18': [s.o2B2S1V, 2], '19': [s.o2B2S2V, 2],
        };
        for (const [pid, [v, digits]] of Object.entries(want)) {
          expect(await elm.readPid(pid), `PID ${pid}`).toBeCloseTo(v, digits);
        }
        expect(await elm.readVoltage()).toBe(14.1);
      });

      it('follows changing vehicle state', async () => {
        const { sim, elm } = await ready();
        sim.set({ rpm: 3012.5, speedKph: 100, coolantC: 118 });
        expect(await elm.readPid('0C')).toBe(3012.5);
        expect(await elm.readPid('0D')).toBeCloseTo(62.137, 3);
        expect(await elm.readPid('05')).toBeCloseTo(244.4, 1);
      });

      it('returns null for a PID the PCM does not support', async () => {
        const { elm } = await ready();
        expect(await elm.readPid('2F')).toBeNull();
      });

      it('keeps overlapping requests in order (one command at a time)', async () => {
        const { sim, elm } = await ready();
        const pids = ['0C', '05', '0D', '10', '0C', '0F'];
        const vals = await Promise.all(pids.map((p) => elm.readPid(p)));
        expect(vals[0]).toBe(760);
        expect(vals[4]).toBe(760);
        expect(vals[1]).toBeCloseTo(194, 1);
        expect(vals[3]).toBeCloseTo(4.12, 2);
        expect(sim.log.slice(-6)).toEqual(pids.map((p) => '01' + p));
      });

      it('parses replies with spaces off, linefeeds on and headers on', async () => {
        const { elm } = await ready();
        await elm.cmd('ATS0');
        expect(await elm.readPid('0C')).toBe(760);
        await elm.cmd('ATL1');
        expect(await elm.readPid('10')).toBeCloseTo(4.12, 2);
        await elm.cmd('ATH1');
        expect(await elm.readPid('0C')).toBe(760);
      });

      it('feeds the poller and the live alert rules', async () => {
        const { sim, elm } = await ready();
        sim.set({ ltft1Pct: 25, coolantC: 115 });
        const sample = await new Promise((resolve) => {
          const p = new Poller(elm, ['0C', '05', '07', '0D'], (smp) => { p.stop(); resolve(smp); });
          p.start();
        });
        expect(sample.rpm).toBe(760);
        expect(sample.ltft1).toBeCloseTo(25, 0);
        expect(sample.voltage).toBe(14.1);
        const hits = evaluate(sample);
        expect(hits.find((h) => h.code === 'obd:ltft1:20')).toMatchObject({ sev: 'critical' });
        expect(hits.find((h) => h.code === 'obd:coolant:235')).toMatchObject({ sev: 'critical' });
      });
    });

    describe('trouble codes (Modes 03, 07, 04, 02)', () => {
      it('reads stored and pending codes on J1850', async () => {
        const { sim, elm } = await ready();
        sim.pending = ['P0300', 'P0171'];
        expect(await elm.readDtcs()).toEqual({ stored: ['P0171', 'P0174'], pending: ['P0300'] });
      });

      it('reads more than three codes across J1850 lines', async () => {
        const { sim, elm } = await ready();
        sim.dtcs = ['P0171', 'P0174', 'P0300', 'P0420', 'P1131'];
        expect((await elm.readDtcs()).stored).toEqual(['P0171', 'P0174', 'P0300', 'P0420', 'P1131']);
      });

      it('reassembles ISO-TP multi-frame codes on CAN', async () => {
        const { sim, elm } = await ready({ profile: 'can2012' });
        sim.dtcs = ['P0171', 'P0174', 'P0300', 'P0420', 'U0100'];
        expect((await elm.readDtcs()).stored).toEqual(['P0171', 'P0174', 'P0300', 'P0420', 'U0100']);
        sim.dtcs = [];
        expect((await elm.readDtcs()).stored).toEqual([]);
      });

      it('reads the freeze frame stored with the first code', async () => {
        const { elm } = await ready();
        const ff = await elm.readFreezeFrame();
        expect(ff.code).toBe('P0171');
        expect(ff.values.rpm).toBe(2140);
        expect(ff.values.speed).toBeCloseTo(72 * 0.621371, 3);
        expect(ff.values.coolant).toBeCloseTo(194, 1);
      });

      it('clears codes and the freeze frame', async () => {
        const { elm } = await ready();
        expect(await elm.clearDtcs()).toBe(true);
        expect(await elm.readDtcs()).toEqual({ stored: [], pending: [] });
        expect(await elm.readFreezeFrame()).toBeNull();
      });
    });

    describe('malformed replies', () => {
      it.each([
        ['truncated data', { kind: 'truncate' }],
        ['non-hex line noise', { kind: 'garble' }],
        ['NO DATA', { kind: 'raw', payload: 'NO DATA' }],
        ['CAN ERROR', { kind: 'raw', payload: 'CAN ERROR' }],
        ['BUS ERROR', { kind: 'raw', payload: 'BUS ERROR' }],
        ['<DATA ERROR', { kind: 'raw', payload: '41 0C 0B E0 <DATA ERROR' }],
        ['a reply for another PID', { kind: 'raw', payload: '41 0D 20' }],
        ['an empty reply', { kind: 'raw', payload: '' }],
        ['two unknown-command replies in a row', { kind: 'raw', payload: '?', times: 2 }],
      ])('010C with %s reads as no value, not a wrong one', async (_label, fault) => {
        const { sim, elm } = await ready();
        sim.inject({ match: '010C', ...fault });
        expect(await elm.readPid('0C')).toBeNull();
        // The link is still usable afterwards.
        expect(await elm.readPid('0C')).toBe(760);
      });

      it('retries once after STOPPED or "?"', async () => {
        const { sim, elm } = await ready();
        sim.inject({ match: '010C', kind: 'raw', payload: 'STOPPED' });
        expect(await elm.readPid('0C')).toBe(760);
        sim.inject({ match: '010C', kind: 'raw', payload: '?' });
        expect(await elm.readPid('0C')).toBe(760);
        expect(sim.log.filter((c) => c === '010C')).toHaveLength(4);
      });

      it('strips an echo from a clone that ignores ATE0', async () => {
        const { sim, elm } = await ready();
        sim.inject({ match: () => true, kind: 'echo', times: 3 });
        expect(await elm.readPid('0C')).toBe(760);
        expect(await elm.readVoltage()).toBe(14.1);
        expect((await elm.readDtcs()).stored).toEqual(['P0171', 'P0174']);
      });

      it('rejects a malformed voltage reading', async () => {
        const { sim, elm } = await ready();
        sim.inject({ match: 'ATRV', kind: 'raw', payload: '41 0C 0B E0' });
        expect(await elm.readVoltage()).toBeNull();
        sim.inject({ match: 'ATRV', kind: 'raw', payload: '?' , times: 2 });
        expect(await elm.readVoltage()).toBeNull();
        expect(await elm.readVoltage()).toBe(14.1);
      });

      it('ignores noise inside a trouble-code reply', async () => {
        const { sim, elm } = await ready();
        sim.inject({ match: '03', kind: 'raw', payload: '43 01 71 QQ 74 00 00\nNO DATA' });
        expect((await elm.readDtcs()).stored).toEqual(['P0171']);
      });

      it('assembles a reply that arrives one byte at a time', async () => {
        const { elm } = await ready({ chunkSize: 1 });
        expect(await elm.readPid('0C')).toBe(760);
        expect((await elm.readDtcs()).stored).toEqual(['P0171', 'P0174']);
      });
    });

    describe('timeouts', () => {
      const T = 250;

      it('times out when the adapter never answers, then recovers', async () => {
        const { sim, elm } = await ready();
        sim.inject({ match: '010C', kind: 'silent' });
        await expect(elm.cmd('010C', T)).rejects.toThrow('Timeout on 010C');
        expect(await elm.readPid('0C')).toBe(760);
      });

      it('times out when the reply has no prompt, then recovers', async () => {
        const { sim, elm } = await ready();
        sim.inject({ match: '0105', kind: 'noprompt' });
        await expect(elm.cmd('0105', T)).rejects.toThrow('Timeout on 0105');
        expect(await elm.readPid('05')).toBeCloseTo(194, 1);
      });

      it('a late reply to a timed-out command never becomes another reading', async () => {
        const { sim, elm } = await ready();
        // 010C answers after the host gave up; it lands while ATRV is still running.
        sim.inject({ match: '010C', kind: 'late', delayMs: T + 150 });
        sim.inject({ match: 'ATRV', kind: 'late', delayMs: 200 });
        await expect(elm.cmd('010C', T)).rejects.toThrow('Timeout on 010C');
        expect(await elm.readVoltage()).toBeNull(); // got "41 0C …", not 41 V
        await new Promise((r) => setTimeout(r, 150)); // let the orphaned ATRV reply drain
        expect(await elm.readVoltage()).toBe(14.1);
        expect(await elm.readPid('0D')).toBeCloseTo(0, 3);
      });

      it('the poller skips a PID that times out and keeps sampling', async () => {
        const { sim, elm } = await ready();
        elm.t.send = ((send) => (c, timeout) => send.call(elm.t, c, Math.min(timeout ?? T, T)))(elm.t.send);
        sim.inject({ match: '0105', kind: 'silent' });
        const sample = await new Promise((resolve) => {
          const p = new Poller(elm, ['0C', '05'], (smp) => { p.stop(); resolve(smp); });
          p.start();
        });
        expect(sample.rpm).toBe(760);
        expect(sample.coolant).toBeUndefined();
        expect(sample.voltage).toBe(14.1);
      });

      it('fails the pending command when the port closes', async () => {
        const { sim, elm } = await ready();
        sim.inject({ match: '010C', kind: 'silent' });
        const p = elm.cmd('010C', 2000);
        setTimeout(() => rig.transport.disconnect(), 50);
        await expect(p).rejects.toThrow('Port closed');
      });
    });
  });
}
