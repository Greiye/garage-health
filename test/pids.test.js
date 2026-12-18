import { describe, it, expect } from 'vitest';
import { PIDS, CHANNELS, evaluate } from '../src/obd/pids.js';

describe('PID decoders', () => {
  it('decodes standard mode 01 formulas into US units', () => {
    expect(PIDS['0C'].f([0x1a, 0xf8])).toBe(1726);           // RPM = (A*256+B)/4
    expect(PIDS['05'].f([130])).toBe(194);                   // 90 °C → 194 °F
    expect(PIDS['07'].f([128])).toBe(0);                     // fuel trim centre
    expect(PIDS['07'].f([153])).toBeCloseTo(19.53, 2);
    expect(PIDS['0D'].f([100])).toBeCloseTo(62.14, 2);       // km/h → mph
    expect(PIDS['42'].f([0x36, 0xb0])).toBeCloseTo(14.0, 2); // module voltage
  });
  it('every PID maps to a known channel', () => {
    for (const p of Object.values(PIDS)) expect(CHANNELS[p.ch], p.ch).toBeDefined();
  });
});

describe('evaluate', () => {
  it('returns only the most severe rule per channel', () => {
    const hits = evaluate({ coolant: 240, rpm: 800 });
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ sev: 'critical', code: 'obd:coolant:235' });
  });
  it('applies running-only voltage rules only while the engine runs', () => {
    expect(evaluate({ voltage: 12.4, rpm: 0 })).toEqual([]);
    expect(evaluate({ voltage: 12.4, rpm: 750 })[0].parts).toContain('alternator');
  });
  it('needs warm-up runtime before flagging a cold thermostat', () => {
    expect(evaluate({ coolant: 150, runtime: 60 })).toEqual([]);
    expect(evaluate({ coolant: 150, runtime: 1200 })[0].parts).toEqual(['thermostat']);
  });
  it('uses absolute value for fuel trims', () => {
    expect(evaluate({ ltft1: -14 })[0]).toMatchObject({ sev: 'warn' });
    expect(evaluate({ ltft2: 25 })[0]).toMatchObject({ sev: 'critical' });
    expect(evaluate({ ltft1: 5, ltft2: -5 })).toEqual([]);
  });
});
