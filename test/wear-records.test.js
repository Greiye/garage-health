import { describe, it, expect } from 'vitest';
import { fitLine, rateFromRows } from '../src/data/wear.js';
import { mpgSegments, mpgTrend, warrantyStatus, warrantyText } from '../src/data/records.js';

describe('fitLine', () => {
  it('fits an exact line', () => {
    const f = fitLine([{ x: 0, y: 10 }, { x: 10000, y: 8 }, { x: 20000, y: 6 }]);
    expect(f.slope).toBeCloseTo(-0.0002, 8);
    expect(f.at(35000)).toBeCloseTo(3, 6);
  });
  it('returns null when all x are equal', () => {
    expect(fitLine([{ x: 5, y: 1 }, { x: 5, y: 2 }])).toBeNull();
  });
});

describe('rateFromRows', () => {
  it('computes miles per day over the last year', () => {
    const r = rateFromRows([{ date: '2026-01-01', miles: 90000 }, { date: '2026-11-27', miles: 99960 }], '2026-12-01');
    expect(r.perDay).toBeCloseTo(9960 / 330, 6);
  });
  it('needs at least 14 days and increasing miles', () => {
    expect(rateFromRows([{ date: '2026-11-20', miles: 1 }, { date: '2026-11-25', miles: 500 }], '2026-12-01')).toBeNull();
    expect(rateFromRows([{ date: '2026-01-01', miles: 10 }], '2026-12-01')).toBeNull();
  });
});

describe('mpg', () => {
  const fills = [
    { date: '2026-01-01', miles: 1000, gallons: 12 },
    { date: '2026-01-08', miles: 1300, gallons: 5, full: false },
    { date: '2026-01-15', miles: 1500, gallons: 15 },
  ];
  it('counts partial fills toward the next full tank', () => {
    const [s] = mpgSegments(fills);
    expect(s).toMatchObject({ dist: 500, gallons: 20, mpg: 25 });
  });
  it('flags a drop of 15% or more as red', () => {
    const segs = [25, 25, 25, 20, 20, 20].map((mpg) => ({ mpg, dist: mpg * 10, gallons: 10 }));
    expect(mpgTrend(segs)).toMatchObject({ baseline: 25, recent: 20, level: 'red' });
    expect(mpgTrend(segs.slice(0, 4))).toBeNull();
  });
});

describe('warranty', () => {
  it('expires on whichever of time or miles runs out first', () => {
    const c = { installDate: '2025-01-01', installMiles: 80000, warrantyMonths: 24, warrantyMiles: 24000 };
    expect(warrantyStatus(c, 90000, '2026-12-10')).toMatchObject({ active: true, soon: true, daysLeft: 22, untilDate: '2027-01-01' });
    expect(warrantyStatus(c, 105000, '2026-12-01').active).toBe(false);
    expect(warrantyText(warrantyStatus(c, 105000, '2026-12-01'))).toMatch(/^Warranty expired/);
  });
  it('handles lifetime and missing warranties', () => {
    expect(warrantyStatus({ warrantyLifetime: true, vendor: 'NAPA' })).toMatchObject({ lifetime: true });
    expect(warrantyStatus({})).toBeNull();
  });
});
