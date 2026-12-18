import { describe, it, expect } from 'vitest';
import { PRESETS, buildPartList } from '../src/data/templates.js';
import { buildInspection, buildTests, measureStatus, evaluateTest } from '../src/data/inspection.js';
import { buildCatalog } from '../src/data/catalog.js';

const mustang = PRESETS.find((p) => p.id === 'mustang-2001-v6-manual');

describe('vehicle templates', () => {
  it('every preset builds a part list with unique keys', () => {
    for (const p of PRESETS) {
      const parts = buildPartList(p.options);
      const keys = parts.map((x) => x.key);
      expect(parts.length, p.id).toBeGreaterThan(50);
      expect(new Set(keys).size, `duplicate part key in ${p.id}`).toBe(keys.length);
    }
  });
  it('Mustang inspection has 200+ points and 39 tests that reference real parts', () => {
    const keys = new Set(buildPartList(mustang.options).map((x) => x.key));
    const ins = buildInspection(mustang.options);
    const tests = buildTests(mustang.options);
    expect(ins.length).toBeGreaterThanOrEqual(200);
    expect(tests.length).toBe(39);
    expect(new Set(ins.map((i) => i.id)).size).toBe(ins.length);
    // Checklist items must point at parts this car has.
    const missing = ins.flatMap((x) => x.parts).filter((k) => !keys.has(k));
    expect([...new Set(missing)]).toEqual([]);
    // Tests may list alternatives (strut or shock); at least one must exist.
    for (const t of tests) if (t.parts.length) expect(t.parts.some((k) => keys.has(k)), t.id).toBe(true);
  });
  it('catalog builds for every preset', () => {
    for (const p of PRESETS) expect(buildCatalog(p.options).length, p.id).toBeGreaterThan(20);
  });
});

describe('measurement scoring', () => {
  const pad = { nominal: 10, limit: 3 };
  const volts = { nominal: 12.6, limit: 15.5 }; // higher is worse
  it('works for lower- and higher-is-worse limits', () => {
    expect(measureStatus(pad, 9)).toBe('pass');
    expect(measureStatus(pad, 4)).toBe('watch');
    expect(measureStatus(pad, 2)).toBe('fail');
    expect(measureStatus(volts, 15.6)).toBe('fail');
    expect(measureStatus(pad, '')).toBeNull();
  });
  it('evaluateTest keeps the worst status and worst measurement', () => {
    const t = { readings: [{ id: 'c', label: 'Compression', unit: 'psi', nominal: 170, limit: 120, apply: 'engine', labels: ['1', '2', '3'] }] };
    const r = evaluateTest(t, { c: [165, 160, 125] });
    expect(r.status).toBe('watch');
    expect(r.measures).toEqual([{ part: 'engine', value: 125, label: 'Compression' }]);
  });
});
