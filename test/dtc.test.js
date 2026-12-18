import { describe, it, expect } from 'vitest';
import { decodeDtc, parseDtcResponse, describeDtc, partsForDtc, dtcSeverity } from '../src/obd/dtc.js';

describe('decodeDtc', () => {
  it('decodes the two high bits into the system letter', () => {
    expect(decodeDtc('0171')).toBe('P0171');
    expect(decodeDtc('4123')).toBe('C0123');
    expect(decodeDtc('8100')).toBe('B0100');
    expect(decodeDtc('C001')).toBe('U0001');
    expect(decodeDtc('1300')).toBe('P1300');
  });
  it('rejects padding and malformed input', () => {
    expect(decodeDtc('0000')).toBeNull();
    expect(decodeDtc('01G1')).toBeNull();
    expect(decodeDtc('017')).toBeNull();
  });
});

describe('parseDtcResponse', () => {
  it('parses a J1850 mode 03 line with padding zeros', () => {
    expect(parseDtcResponse('43 01 71 03 00 00 00\r\n>')).toEqual(['P0171', 'P0300']);
  });
  it('skips the CAN count byte and dedupes across ECUs', () => {
    const raw = '43 02 01 71 03 01\r43 01 01 71\r';
    expect(parseDtcResponse(raw, '43', true)).toEqual(['P0171', 'P0301']);
  });
  it('reassembles ISO-TP multi-frame CAN replies and stops at the count byte', () => {
    const raw = '00C\r0: 43 05 01 71 01 74\r1: 03 00 04 20 04 42 00\r';
    expect(parseDtcResponse(raw, '43', true)).toEqual(['P0171', 'P0174', 'P0300', 'P0420', 'P0442']);
  });
  it('ignores NO DATA / SEARCHING noise and other modes', () => {
    expect(parseDtcResponse('SEARCHING...\rNO DATA\r41 0C 1A F8')).toEqual([]);
  });
  it('reads pending codes (mode 07 → 47)', () => {
    expect(parseDtcResponse('47 04 20 00 00', '47')).toEqual(['P0420']);
  });
});

describe('describeDtc / partsForDtc / dtcSeverity', () => {
  it('builds a generic description for unknown codes', () => {
    expect(describeDtc('P0399')).toMatch(/Powertrain generic code, ignition\/misfire/);
    expect(describeDtc('B1999')).toMatch(/Body manufacturer-specific/);
  });
  it('maps codes to parts', () => {
    expect(partsForDtc('P0563')).toEqual(['alternator', 'battery']);
    expect(partsForDtc('Z9999')).toEqual([]);
  });
  it('treats misfires as critical', () => {
    expect(dtcSeverity('P0301')).toBe('critical');
    expect(dtcSeverity('P1000')).toBe('watch');
    expect(dtcSeverity('P0171')).toBe('warn');
  });
});
