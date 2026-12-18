import { describe, it, expect } from 'vitest';
import { Screen, cleanRows, sustain, HOLD_S } from '../src/obd/filter.js';

describe('Screen', () => {
  it('rejects out-of-range and physically impossible jumps', () => {
    const s = new Screen();
    expect(s.accept('coolant', 190, 0)).toBe(190);
    expect(s.accept('coolant', 300, 1)).toBeNull();        // above sensor max
    expect(s.accept('coolant', 230, 2)).toBeNull();        // 40 °F in 2 s > 5 °F/s
    expect(s.accept('coolant', 195, 3)).toBe(195);
    expect(s.rejected.coolant).toBe(2);
  });
  it('treats a long gap as a fresh reading', () => {
    const s = new Screen();
    s.accept('voltage', 12.6, 0);
    expect(s.accept('voltage', 14.2, 30)).toBe(14.2);
  });
  it('passes through channels it has no limits for', () => {
    expect(new Screen().accept('rpm', 99999, 0)).toBe(99999);
  });
});

describe('cleanRows', () => {
  it('nulls spikes without mutating input', () => {
    const rows = [{ t: 0, ltft1: 2 }, { t: 1, ltft1: 28 }, { t: 2, ltft1: 3 }];
    const { rows: out, rejected } = cleanRows(rows);
    expect(out.map((r) => r.ltft1)).toEqual([2, null, 3]);
    expect(rejected.ltft1).toBe(1);
    expect(rows[1].ltft1).toBe(28);
  });
});

describe('sustain', () => {
  it('only emits alerts that held for the channel hold time', () => {
    const state = new Map();
    const hit = { code: 'obd:coolant:222' };
    expect(sustain(state, [hit], 0)).toEqual([]);
    expect(sustain(state, [hit], HOLD_S.coolant - 1)).toEqual([]);
    expect(sustain(state, [hit], HOLD_S.coolant)).toEqual([hit]);
  });
  it('resets when the condition clears', () => {
    const state = new Map();
    const hit = { code: 'obd:voltage:12.8' };
    sustain(state, [hit], 0);
    sustain(state, [], 3);
    expect(state.size).toBe(0);
    expect(sustain(state, [hit], 6)).toEqual([]);
  });
});
