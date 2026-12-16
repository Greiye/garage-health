// Vehicle profiles for the simulator. `protocol` is the ELM327 protocol
// number (ATDPN): 1 = SAE J1850 PWM (1996-2003 Fords), 6 = ISO 15765-4 CAN
// 11-bit 500 kbaud (2008+ cars).

const PROTOCOLS = {
  1: 'SAE J1850 PWM',
  2: 'SAE J1850 VPW',
  3: 'ISO 9141-2',
  4: 'ISO 14230-4 (KWP 5BAUD)',
  5: 'ISO 14230-4 (KWP FAST)',
  6: 'ISO 15765-4 (CAN 11/500)',
  7: 'ISO 15765-4 (CAN 29/500)',
  8: 'ISO 15765-4 (CAN 11/250)',
  9: 'ISO 15765-4 (CAN 29/250)',
};
export const protocolName = (n) => PROTOCOLS[n] || 'AUTO';

const warmIdle = {
  loadPct: 22, coolantC: 90, stft1Pct: 1.6, ltft1Pct: 3.1, stft2Pct: -0.8, ltft2Pct: 2.3,
  mapKpa: 33, rpm: 760, speedKph: 0, timingDeg: 12, iatC: 28, mafGs: 4.12, throttlePct: 14.9,
  o2B1S1V: 0.45, o2B1S2V: 0.7, o2B2S1V: 0.44, o2B2S2V: 0.68, runtimeS: 960, fuelPct: 62,
  baroKpa: 92, moduleV: 14.12, ambientC: 18, oilC: 101,
};

export const PROFILES = {
  // The app's first vehicle: 2001 Mustang 3.8 V6, J1850 PWM, no PIDs past 0x20.
  mustang2001: {
    name: '2001 Ford Mustang 3.8 V6',
    protocol: 1,
    pids: ['04', '05', '06', '07', '08', '09', '0B', '0C', '0D', '0E', '0F', '10', '11', '14', '15', '18', '19'],
    state: { ...warmIdle },
    batteryV: 14.1,
    dtcs: ['P0171', 'P0174'],
    pending: [],
  },
  // A CAN car with the extended PID ranges and multi-frame trouble codes.
  can2012: {
    name: 'Generic 2012 CAN sedan',
    protocol: 6,
    pids: ['04', '05', '06', '07', '0B', '0C', '0D', '0E', '0F', '10', '11', '14', '15', '1F', '2F', '33', '42', '46', '5C'],
    state: { ...warmIdle },
    batteryV: 14.3,
    dtcs: [],
    pending: [],
  },
};
