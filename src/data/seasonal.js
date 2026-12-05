// Seasonal checklists (winter prep, summer prep) and storage mode
// (put away / bring back). Each item names the parts it checks, so finishing a
// checklist can log an Inspection for them (which resets their inspect intervals).
import { db, todayISO, getSetting, setSetting } from './db.js';

const T = (id, text, parts, tip) => ({ id, text, parts, tip });

export const CHECKLISTS = {
  winter: {
    label: 'Winter prep', icon: '❄', when: 'Before the first cold nights',
    items: [
      T('w_coolant', 'Coolant freeze protection and level', ['coolant', 'coolant_reservoir'], 'Hydrometer or test strip. 50/50 protects to about -34°F.'),
      T('w_battery', 'Battery load test, clean terminals', ['battery', 'battery_cables'], 'Cold cranking drops a weak battery first. Resting 12.6 V+, cranking stays above 9.6 V.'),
      T('w_heater', 'Heater and defroster blow hot', ['blower', 'heater_core', 'thermostat'], 'Lukewarm heat: thermostat stuck open or low coolant. Check OBD coolant temp reaches ~195°F.'),
      T('w_wipers', 'Wiper blades and washer fluid (winter mix)', ['wipers', 'washer'], ''),
      T('w_tires', 'Tire pressure (drops ~1 psi per 10°F) and tread', ['tire_FL', 'tire_FR', 'tire_RL', 'tire_RR'], 'Set pressure cold, in the morning.'),
      T('w_belt', 'Belt and hoses: cracks, soft spots', ['belt', 'hoses', 'tensioner'], ''),
      T('w_lights', 'Headlights, tail and brake lights', ['headlights', 'taillights'], 'Shorter days. Restore hazy lenses.'),
      T('w_brakes', 'Brake pads, fluid level and colour', ['brake_fluid', 'pads_F', 'pads_R', 'shoes_R'], ''),
      T('w_oil', 'Oil change due before winter?', ['oil'], ''),
    ],
  },
  summer: {
    label: 'Summer prep', icon: '☀', when: 'Before the heat sets in',
    items: [
      T('s_ac', 'A/C blows cold (vent temp 35-45°F)', ['ac_system'], 'Thermometer in the centre vent, max A/C, recirc, 1,500 rpm.'),
      T('s_cooling', 'Coolant level, radiator cap, fan works', ['coolant', 'rad_cap', 'fan', 'radiator'], 'Fan must come on with A/C on. Pressure test the cap if it is old.'),
      T('s_battery', 'Battery test (heat kills batteries)', ['battery', 'battery_cables'], 'Desert heat shortens battery life to 2-3 years. Check date code.'),
      T('s_belt', 'Belt and hoses: cracks, swelling', ['belt', 'hoses', 'tensioner'], ''),
      T('s_tires', 'Tire pressure, sidewall cracks, age', ['tire_FL', 'tire_FR', 'tire_RL', 'tire_RR'], 'Hot pavement raises pressure; set it cold. Check DOT age.'),
      T('s_wipers', 'Wiper blades (sun-cracked rubber)', ['wipers', 'washer'], ''),
      T('s_oil', 'Oil level and condition', ['oil'], ''),
      T('s_trans', 'Clutch and transmission fluid leaks', ['trans_fluid', 'clutch_cable'], ''),
      T('s_cabin', 'Cabin air filter', ['cabin_filter'], ''),
    ],
  },
  storage: {
    label: 'Put into storage', icon: '⏸', when: 'Parking it for a month or more',
    items: [
      T('st_oil', 'Fresh oil before storage (old oil has acids)', ['oil'], ''),
      T('st_fuel', 'Fill the tank and add fuel stabilizer, run 10 min', ['fuel_tank'], 'A full tank limits condensation; stabilizer keeps gas fresh 12 months.'),
      T('st_battery', 'Battery tender on, or disconnect negative', ['battery'], ''),
      T('st_tires', 'Inflate tires to max sidewall pressure', ['tire_FL', 'tire_FR', 'tire_RL', 'tire_RR'], 'Prevents flat spots. Note the pressure so you can set it back.'),
      T('st_brake', 'Parking brake off, wheels chocked', ['parking_brake'], 'Pads can rust to the rotors and cables seize.'),
      T('st_clean', 'Wash, dry, clean interior (no food)', ['body', 'interior'], ''),
      T('st_rodent', 'Rodent deterrent, plug exhaust tip (with a reminder tag)', ['exhaust'], 'Put a note on the steering wheel if you plug the exhaust or intake.'),
      T('st_cover', 'Breathable cover, windows cracked slightly', ['body'], ''),
    ],
  },
  unstorage: {
    label: 'Bring out of storage', icon: '▶', when: 'Before the first drive',
    items: [
      T('un_tag', 'Remove exhaust plug / intake cover and reminder tag', ['exhaust', 'air_filter'], ''),
      T('un_rodent', 'Look for nests and chewed wires under hood and in air box', ['air_filter', 'battery_cables'], ''),
      T('un_battery', 'Battery charged and connected', ['battery'], ''),
      T('un_tires', 'Tire pressure back to spec, check flat spots', ['tire_FL', 'tire_FR', 'tire_RL', 'tire_RR'], ''),
      T('un_fluids', 'Fluid levels, drips under the car', ['oil', 'coolant', 'brake_fluid', 'trans_fluid'], ''),
      T('un_brakes', 'Brakes: first stops gently, rust scrubs off', ['pads_F', 'pads_R', 'shoes_R', 'parking_brake'], ''),
      T('un_wipers', 'Wiper blades not stuck or cracked', ['wipers'], ''),
      T('un_codes', 'Start, idle to temperature, scan for codes', ['engine'], 'Use the OBD tab: check coolant temp, idle trims and DTCs.'),
    ],
  },
};

// Season labels: winter season of 2026 runs into 2027, so it's "winter-2026".
export function seasonKey(kind, today = todayISO()) {
  const y = +today.slice(0, 4), m = +today.slice(5, 7);
  if (kind === 'winter') return `winter-${m <= 4 ? y - 1 : y}`;
  if (kind === 'summer') return `summer-${y}`;
  return `${kind}-${today}`;
}

export const DEFAULT_PREFS = { winter: '11-01', summer: '05-01', enabled: true, storageCheckDays: 30 };
const key = (vid) => `seasonal:${vid}`;
export async function loadSeasonal(vid) {
  const s = await getSetting(key(vid), {});
  return { runs: [], ...s, prefs: { ...DEFAULT_PREFS, ...(s.prefs || {}) } };
}
export const saveSeasonal = (vid, data) => setSetting(key(vid), data);

// The next date (Date) a seasonal reminder falls on, from MM-DD.
export function nextDate(mmdd, today = todayISO()) {
  const y = +today.slice(0, 4);
  let d = `${y}-${mmdd}`;
  if (d < today) d = `${y + 1}-${mmdd}`;
  return d;
}

// Which seasonal checklist is due now: from its reminder date until 60 days
// later, unless finished this season.
export function dueSeasonal(data, today = todayISO()) {
  if (!data.prefs.enabled) return null;
  for (const kind of ['winter', 'summer']) {
    const y = +today.slice(0, 4);
    for (const yy of [y, y - 1]) {
      const start = `${yy}-${data.prefs[kind]}`;
      const end = new Date(new Date(start).getTime() + 60 * 864e5).toISOString().slice(0, 10);
      if (today >= start && today <= end) {
        const sk = seasonKey(kind, start);
        const done = data.runs.find((r) => r.kind === kind && r.season === sk && r.completedAt);
        if (!done) return { kind, season: sk, since: start };
      }
    }
  }
  return null;
}

// Storage mode on the vehicle record (synced with everything else).
export async function enterStorage(vehicle, { date = todayISO(), notes = '' } = {}) {
  await db.vehicles.update(vehicle.id, { storage: { since: date, miles: vehicle.odometer ?? null, notes, lastCheck: date } });
}
export async function exitStorage(vehicle, { date = todayISO() } = {}) {
  const s = vehicle.storage;
  if (!s) return;
  await db.vehicles.update(vehicle.id, { storage: null, storageHistory: [...(vehicle.storageHistory || []), { ...s, until: date, milesOut: vehicle.odometer ?? null }] });
}
export async function storageChecked(vehicle) {
  if (vehicle.storage) await db.vehicles.update(vehicle.id, { storage: { ...vehicle.storage, lastCheck: todayISO() } });
}
export function storageDays(vehicle, today = todayISO()) {
  return vehicle.storage ? Math.round((new Date(today) - new Date(vehicle.storage.since)) / 864e5) : 0;
}
