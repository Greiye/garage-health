import { describe, it, expect } from 'vitest';
import { parseObdCsv, detectSource, summarize, downsample } from '../src/obd/csvImport.js';

describe('parseObdCsv', () => {
  it('maps OBD Fusion style headers and converts units', () => {
    const csv = [
      'OBD Fusion log export',
      'Time (s),Engine RPM (RPM),Engine coolant temperature (°C),Vehicle speed (km/h),Mystery column',
      '0,800,90,0,1',
      '1,2400,91,100,2',
    ].join('\n');
    const r = parseObdCsv(csv, 'trip.csv');
    expect(r.source).toBe('obdfusion');
    expect(r.timeCol).toBe('Time (s)');
    expect(r.unmatched).toEqual(['Mystery column']);
    expect(r.rows[0]).toMatchObject({ t: 0, rpm: 800, coolant: 194 });
    expect(r.rows[1].speed).toBeCloseTo(62.14, 1);
  });
  it('detects Torque logs', () => {
    expect(detectSource('GPS Time, Device Time, Engine RPM(rpm)')).toBe('torque');
  });
});

describe('summarize / downsample', () => {
  it('computes min/avg/max per channel, ignoring time', () => {
    const s = summarize([{ t: 0, rpm: 800 }, { t: 1, rpm: 1200 }]);
    expect(s.rpm).toMatchObject({ min: 800, max: 1200, avg: 1000, n: 2 });
    expect(s.t).toBeUndefined();
  });
  it('caps row count', () => {
    const rows = Array.from({ length: 10000 }, (_, i) => ({ t: i }));
    expect(downsample(rows, 100)).toHaveLength(100);
    expect(downsample(rows.slice(0, 50), 100)).toHaveLength(50);
  });
});
