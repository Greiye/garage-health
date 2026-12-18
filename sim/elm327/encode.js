// Inverse of src/obd/pids.js: turns an engineering value into the raw
// Mode 01 data bytes a PCM would send. The simulator stores vehicle state in
// SAE units (°C, km/h, kPa) the way the bus carries it, and the app's
// decoders convert to °F / mph, so a round trip checks the real conversion.

const clamp = (n, lo = 0, hi = 255) => Math.max(lo, Math.min(hi, Math.round(n)));
const u8 = (n) => [clamp(n)];
const u16 = (n) => { const v = clamp(n, 0, 0xffff); return [v >> 8, v & 0xff]; };

// state key → [pid, encoder]
export const ENCODERS = {
  '04': (s) => u8((s.loadPct * 255) / 100),
  '05': (s) => u8(s.coolantC + 40),
  '06': (s) => u8((s.stft1Pct * 128) / 100 + 128),
  '07': (s) => u8((s.ltft1Pct * 128) / 100 + 128),
  '08': (s) => u8((s.stft2Pct * 128) / 100 + 128),
  '09': (s) => u8((s.ltft2Pct * 128) / 100 + 128),
  '0B': (s) => u8(s.mapKpa),
  '0C': (s) => u16(s.rpm * 4),
  '0D': (s) => u8(s.speedKph),
  '0E': (s) => u8((s.timingDeg + 64) * 2),
  '0F': (s) => u8(s.iatC + 40),
  '10': (s) => u16(s.mafGs * 100),
  '11': (s) => u8((s.throttlePct * 255) / 100),
  '14': (s) => [clamp(s.o2B1S1V * 200), 0xff],
  '15': (s) => [clamp(s.o2B1S2V * 200), 0xff],
  '18': (s) => [clamp(s.o2B2S1V * 200), 0xff],
  '19': (s) => [clamp(s.o2B2S2V * 200), 0xff],
  '1F': (s) => u16(s.runtimeS),
  '2F': (s) => u8((s.fuelPct * 255) / 100),
  '33': (s) => u8(s.baroKpa),
  '42': (s) => u16(s.moduleV * 1000),
  '46': (s) => u8(s.ambientC + 40),
  '5C': (s) => u8(s.oilC + 40),
};

/** Mode 01 PID 00/20/40… support bitmap for a set of PIDs (hex strings). */
export function supportBitmap(base, pids) {
  const start = parseInt(base, 16);
  const bytes = [0, 0, 0, 0];
  const nums = pids.map((p) => parseInt(p, 16));
  for (const n of nums) {
    const off = n - start - 1;
    if (off >= 0 && off < 32) bytes[off >> 3] |= 0x80 >> (off & 7);
  }
  // Bit 32 says "the next range has supported PIDs".
  if (nums.some((n) => n > start + 32)) bytes[3] |= 0x01;
  return bytes;
}

/** "P0171" → [0x01, 0x71]. */
export function encodeDtc(code) {
  const sys = 'PCBU'.indexOf(code[0].toUpperCase());
  if (sys < 0 || !/^[PCBU][0-3][0-9A-F]{3}$/i.test(code)) throw new Error(`Bad DTC ${code}`);
  const n = (sys << 14) | (parseInt(code[1], 16) << 12) | parseInt(code.slice(2), 16);
  return [n >> 8, n & 0xff];
}

export const hex = (b) => b.toString(16).toUpperCase().padStart(2, '0');
