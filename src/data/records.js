// Records that aren't services: fluid top-ups, fuel fill-ups, warranty status,
// cost per mile, and distance from OBD speed. Pure functions where possible so
// they can be unit-tested without a browser.

import { db, todayISO } from './db.js';
import { monthsBetween } from './health.js';

// ---------- Fluid top-ups ----------
// reset = part keys whose service starts a fresh consumption window (a drain/fill).
// watch/bad = qt (or the fluid's unit) per 1,000 mi.
export const FLUIDS = {
  oil: { label: 'Engine oil', unit: 'qt', reset: ['oil'], watch: 0.5, bad: 1.0, parts: ['oil', 'valve_cover_gaskets', 'rear_main_seal', 'pcv'],
    hint: 'Oil use over 1 qt per 1,000 mi points to worn rings or valve guides, a stuck PCV valve, or an external leak (valve covers, rear main).' },
  coolant: { label: 'Coolant', unit: 'qt', reset: ['coolant'], watch: 0.15, bad: 0.4, parts: ['coolant', 'intake_gasket', 'head_gaskets', 'water_pump', 'hoses'],
    hint: 'A sealed cooling system shouldn\'t use coolant. Steady loss on the 3.8 is the classic sign of a failing lower intake or head gasket: check for milky oil and run a combustion-gas (block) test.' },
  brake: { label: 'Brake fluid', unit: 'oz', reset: ['brake_fluid'], watch: 1, bad: 3, parts: ['brake_fluid', 'brake_lines', 'brake_master'],
    hint: 'The level drops slowly as pads wear. Needing to add fluid often means a leak: check the lines, the calipers or wheel cylinders, and the master cylinder.' },
  ps: { label: 'Power steering fluid', unit: 'oz', reset: ['ps_fluid'], watch: 2, bad: 6, parts: ['ps_fluid', 'ps_pump', 'ps_hoses', 'steering_rack'],
    hint: 'Look for leaks at the pressure hose crimps, the pump shaft seal and the rack boots.' },
  trans: { label: 'Transmission fluid', unit: 'pt', reset: ['trans_fluid'], watch: 0.25, bad: 0.5, parts: ['trans_fluid', 'transmission'],
    hint: 'A manual box shouldn\'t use fluid. Check the input and output seals and the shifter seal.' },
  washer: { label: 'Washer fluid', unit: 'qt', reset: [], parts: ['washer'], hint: '' },
};

// Consumption windows for one fluid: each window runs from a reset service
// (or the first top-up) to the next reset or today.
export function fluidWindows(fluid, topups, services, parts, odometer) {
  const def = FLUIDS[fluid];
  const resetIds = new Set(parts.filter((p) => def.reset.includes(p.key)).map((p) => p.id));
  const resets = services.filter((s) => s.miles != null && (s.partIds || []).some((id) => resetIds.has(id)) && s.type !== 'Inspection')
    .map((s) => ({ date: s.date, miles: s.miles })).sort((a, b) => a.miles - b.miles);
  const ups = topups.filter((t) => t.fluid === fluid && t.miles != null).sort((a, b) => a.miles - b.miles);
  if (!ups.length) return [];
  const bounds = [...resets];
  if (!bounds.length || bounds[0].miles > ups[0].miles) bounds.unshift({ date: ups[0].date, miles: ups[0].miles, start: 'first top-up' });
  const out = [];
  for (let i = 0; i < bounds.length; i++) {
    const a = bounds[i], b = bounds[i + 1] || { date: todayISO(), miles: odometer ?? ups.at(-1).miles, open: true };
    const inside = ups.filter((t) => t.miles >= a.miles && (b.open ? true : t.miles < b.miles));
    if (!inside.length) continue;
    const qty = inside.reduce((x, t) => x + (+t.qty || 0), 0);
    // Rate over the miles driven in the window. A window that starts at the
    // first top-up doesn't count that top-up's fluid (it refilled earlier use).
    const counted = a.start ? qty - (+inside[0].qty || 0) : qty;
    const miles = b.miles - a.miles;
    const rate = miles >= 300 ? (counted / miles) * 1000 : null;
    out.push({ from: a, to: b, qty, count: inside.length, miles, rate, open: !!b.open });
  }
  return out;
}

export function rateLevel(fluid, rate) {
  const d = FLUIDS[fluid];
  if (rate == null || d.watch == null) return 'unknown';
  return rate >= d.bad ? 'red' : rate >= d.watch ? 'yellow' : 'green';
}

// The latest window with a measurable rate (the current one if it has enough miles).
export function fluidStatus(fluid, topups, services, parts, odometer) {
  const w = fluidWindows(fluid, topups, services, parts, odometer).filter((x) => x.rate != null);
  if (!w.length) return null;
  const cur = w.at(-1);
  return { ...cur, level: rateLevel(fluid, cur.rate), windows: w };
}

// ---------- Fuel ----------
// MPG between full fill-ups: miles since the previous full fill / every gallon
// pumped since then (partials included).
export function mpgSegments(fills) {
  const f = fills.filter((x) => x.miles != null && x.gallons).sort((a, b) => a.miles - b.miles || (a.date < b.date ? -1 : 1));
  const seg = [];
  let lastFull = null, gal = 0;
  for (const x of f) {
    if (lastFull) gal += +x.gallons;
    if (x.full !== false) {
      if (lastFull && x.miles > lastFull.miles && gal > 0) seg.push({ date: x.date, miles: x.miles, dist: x.miles - lastFull.miles, gallons: gal, mpg: (x.miles - lastFull.miles) / gal });
      lastFull = x;
      gal = 0;
    }
  }
  return seg;
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// Compares the last 3 tanks with the median of the earlier ones.
export function mpgTrend(segs) {
  if (segs.length < 5) return null;
  const recent = segs.slice(-3), base = segs.slice(0, -3);
  const r = recent.reduce((a, s) => a + s.dist, 0) / recent.reduce((a, s) => a + s.gallons, 0);
  const b = median(base.map((s) => s.mpg));
  const drop = (b - r) / b;
  return { recent: r, baseline: b, drop, level: drop >= 0.15 ? 'red' : drop >= 0.08 ? 'yellow' : 'green' };
}

// ---------- Warranty ----------
const addMonthsISO = (iso, m) => { const d = new Date(iso + 'T12:00:00'); d.setMonth(d.getMonth() + m); return d.toISOString().slice(0, 10); };
export function warrantyStatus(c, odo, today = todayISO()) {
  if (!c || (!c.warrantyMonths && !c.warrantyMiles && !c.warrantyLifetime)) return null;
  if (c.warrantyLifetime) return { active: true, lifetime: true, vendor: c.vendor };
  const untilDate = c.warrantyMonths && c.installDate ? addMonthsISO(c.installDate, c.warrantyMonths) : null;
  const untilMiles = c.warrantyMiles && c.installMiles != null ? c.installMiles + c.warrantyMiles : null;
  const daysLeft = untilDate ? Math.round((new Date(untilDate + 'T12:00:00') - new Date(today + 'T12:00:00')) / 864e5) : null;
  const milesLeft = untilMiles != null && odo != null ? untilMiles - odo : null;
  if (daysLeft == null && milesLeft == null) return { active: null, untilDate, untilMiles, vendor: c.vendor, incomplete: true };
  const active = (daysLeft == null || daysLeft >= 0) && (milesLeft == null || milesLeft >= 0);
  return { active, untilDate, untilMiles, daysLeft, milesLeft, vendor: c.vendor, soon: active && ((daysLeft != null && daysLeft <= 30) || (milesLeft != null && milesLeft <= 1000)) };
}

export function warrantyText(w) {
  if (!w) return '';
  if (w.lifetime) return `Lifetime warranty${w.vendor ? ` (${w.vendor})` : ''}`;
  if (w.incomplete) return 'Warranty set, but install date or mileage is missing';
  const bits = [w.untilDate && `until ${w.untilDate}`, w.untilMiles != null && `or ${Math.round(w.untilMiles).toLocaleString()} mi`].filter(Boolean).join(' ');
  if (!w.active) return `Warranty expired (${bits})`;
  const left = [w.daysLeft != null && `${w.daysLeft} days`, w.milesLeft != null && `${Math.round(w.milesLeft).toLocaleString()} mi`].filter(Boolean).join(' / ');
  return `Under warranty ${bits}: ${left} left${w.vendor ? ` · ${w.vendor}` : ''}`;
}

// ---------- Costs ----------
// Splits each service's cost evenly across the systems of the parts it touched.
export function costSummary(st, fills, odoRows) {
  const bySystem = new Map();
  let service = 0;
  for (const s of st.services) {
    const c = +s.cost || 0;
    if (!c) continue;
    service += c;
    const sys = [...new Set((s.partIds || []).map((id) => st.allParts.find((p) => p.id === id)?.system).filter(Boolean))];
    const share = sys.length ? c / sys.length : c;
    for (const k of sys.length ? sys : ['Other']) bySystem.set(k, (bySystem.get(k) || 0) + share);
  }
  const fuel = fills.reduce((a, f) => a + (f.price != null ? +f.price * (+f.gallons || 0) : +f.total || 0), 0);
  const gallons = fills.reduce((a, f) => a + (+f.gallons || 0), 0);
  const miles = [...odoRows.map((o) => o.miles), ...st.services.map((s) => s.miles), ...fills.map((f) => f.miles)].filter((m) => m != null);
  const tracked = miles.length > 1 ? Math.max(...miles) - Math.min(...miles) : 0;
  const dates = [...odoRows.map((o) => o.date), ...st.services.map((s) => s.date), ...fills.map((f) => f.date)].filter(Boolean).sort();
  const months = dates.length > 1 ? monthsBetween(dates[0], dates.at(-1)) : 0;
  return {
    service, fuel, gallons, total: service + fuel, tracked, months,
    perMile: tracked > 0 ? (service + fuel) / tracked : null,
    servicePerMile: tracked > 0 ? service / tracked : null,
    fuelPerMile: tracked > 0 ? fuel / tracked : null,
    perMonth: months >= 1 ? (service + fuel) / months : null,
    systems: [...bySystem].sort((a, b) => b[1] - a[1]),
  };
}

// ---------- Distance from OBD speed ----------
// Trapezoid sum of speed (mph) over time (s). Gaps over 15 s are skipped,
// so a dropped connection doesn't add phantom miles.
export function distanceFromRows(rows) {
  let mi = 0, prev = null;
  for (const r of rows) {
    if (r.speed == null || r.t == null || Number.isNaN(+r.speed)) continue;
    if (prev) {
      const dt = r.t - prev.t;
      if (dt > 0 && dt <= 15) mi += ((+r.speed + +prev.speed) / 2) * (dt / 3600);
    }
    prev = r;
  }
  return mi;
}

// ---------- Insights for the Health tab ----------
export async function loadRecords(vehicleId) {
  const [topups, fills] = await Promise.all([
    db.topups.where({ vehicleId }).toArray(),
    db.fuel.where({ vehicleId }).toArray(),
  ]);
  return { topups, fills };
}

export function insights(st, rec) {
  const out = [];
  for (const k of Object.keys(FLUIDS)) {
    const s = fluidStatus(k, rec.topups, st.services, st.allParts, st.vehicle.odometer);
    if (s && (s.level === 'red' || s.level === 'yellow')) out.push({ level: s.level, kind: 'fluid', fluid: k, text: `${FLUIDS[k].label}: ${s.rate.toFixed(2)} ${FLUIDS[k].unit} per 1,000 mi ${s.open ? 'since the last change' : 'last interval'}`, hint: FLUIDS[k].hint });
  }
  const tr = mpgTrend(mpgSegments(rec.fills));
  if (tr && tr.level !== 'green') out.push({ level: tr.level, kind: 'fuel', text: `Fuel economy down ${Math.round(tr.drop * 100)}%: last 3 tanks ${tr.recent.toFixed(1)} mpg vs usual ${tr.baseline.toFixed(1)}`, hint: 'Check tire pressure, dragging brakes, the thermostat (OBD coolant temp), O2 sensors and fuel trims.' });
  for (const p of st.parts) {
    const w = warrantyStatus(st.component.get(p.id), st.vehicle.odometer);
    if (w?.soon) out.push({ level: 'yellow', kind: 'warranty', partId: p.id, text: `${p.name}: ${warrantyText(w)}`, hint: 'Check it now, while a failure is still covered.' });
  }
  return out;
}
