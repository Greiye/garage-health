import { describe, it, expect } from 'vitest';
import { levelFor, dotToDate, partHealth, worstLevel, monthsBetween } from '../src/data/health.js';

const ctx = (over = {}) => ({ odometer: 100000, today: '2026-12-01', lastService: new Map(), component: new Map(), flags: new Map(), ...over });

describe('levelFor', () => {
  it('maps fraction of life used to a colour level', () => {
    expect(levelFor(null)).toBe('unknown');
    expect(levelFor(0.2)).toBe('green');
    expect(levelFor(0.5)).toBe('yellow');
    expect(levelFor(0.85)).toBe('orange');
    expect(levelFor(1)).toBe('red');
  });
});

describe('dotToDate', () => {
  it('reads WWYY tire DOT codes', () => {
    expect(dotToDate('2321')).toBe('2021-06-04');
    expect(dotToDate('DOT 0119')).toBe('2019-01-01');
  });
  it('rejects bad weeks and formats', () => {
    expect(dotToDate('5921')).toBeNull();
    expect(dotToDate('123')).toBeNull();
    expect(dotToDate(null)).toBeNull();
  });
});

describe('partHealth', () => {
  const oil = { id: 1, im: 5000, mo: 6 };
  it('is red and blinks when the mileage interval is overdue', () => {
    const h = partHealth(oil, ctx({ lastService: new Map([[1, { date: '2026-10-01', miles: 94000 }]]) }));
    expect(h.level).toBe('red');
    expect(h.blink).toBe(true);
    expect(h.frac).toBeCloseTo(1.2, 5);
  });
  it('takes the worse of miles and months', () => {
    const h = partHealth(oil, ctx({ lastService: new Map([[1, { date: '2026-06-15', miles: 99000 }]]) }));
    expect(h.level).toBe('orange');
    expect(h.levelLabel).toBe('Service due soon');
  });
  it('reports unknown with no service history', () => {
    expect(partHealth(oil, ctx()).level).toBe('unknown');
  });
  it('scores measurements against nominal and limit', () => {
    const pads = { id: 2, measure: { label: 'Pad', unit: 'mm', nominal: 10, limit: 3 } };
    const comp = { measurements: [{ date: '2026-01-01', value: 9 }, { date: '2026-11-01', value: 4 }] };
    const h = partHealth(pads, ctx({ component: new Map([[2, comp]]) }));
    expect(h.frac).toBeCloseTo(6 / 7, 5);
    expect(h.level).toBe('orange');
  });
  it('lets a critical flag override a fresh service', () => {
    const h = partHealth(oil, ctx({
      lastService: new Map([[1, { date: '2026-11-30', miles: 99900 }]]),
      flags: new Map([[1, [{ severity: 'critical', source: 'obd', text: 'Oil temp over 270°F' }]]]),
    }));
    expect(h.level).toBe('red');
    expect(h.reasons[0].text).toMatch(/^OBD: Oil temp/);
  });
});

describe('helpers', () => {
  it('worstLevel picks the highest rank', () => {
    expect(worstLevel(['green', 'unknown', 'orange', 'yellow'])).toBe('orange');
    expect(worstLevel([])).toBe('unknown');
  });
  it('monthsBetween is about 12 for a year', () => {
    expect(monthsBetween('2025-01-01', '2026-01-01')).toBeCloseTo(12, 0);
  });
});
