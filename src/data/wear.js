// Predictive wear: when will brakes, clutch and tires actually wear out?
// Instead of a fixed interval, each wear part gets a forecast from (best first):
//   1. measured  - straight-line fit of its own measurements (pad mm, tread /32")
//                  against miles, projected to the limit
//   2. history   - how long the previous parts in this spot lasted on this car
//   3. typical   - a typical life for the part (labelled as such; editable per part)
// Tire age (DOT date) caps a tire forecast. Miles are turned into a date with
// this car's own driving rate from odometer history.
import { db, todayISO } from './db.js';
import { monthsBetween } from './health.js';

const DAY = 864e5;

// Typical life in miles when nothing better is known. Ranges are wide; these
// are middle-of-the-road street numbers and are always shown as "typical".
export const TYPICAL_LIFE = {
  pads_F: 40000,
  pads_R: 50000,
  shoes_R: 60000,
  rotors_F: 70000,
  rotors_R: 80000,
  clutch: 100000,
  tire: 45000,
};

// Symptoms in a flag that mean the clutch is near the end.
const CLUTCH_SLIP = /slip|flare|engag.*high|smell|chatter|judder/i;

export const isWearPart = (p) => !!(TYPICAL_LIFE[p.key] || p.kind === 'tire' || p.wearLife || (p.measure && p.measure.nominal != null && p.measure.limit != null && p.system === 'Brakes'));

// Miles per day over the last year of odometer readings (falls back to all).
export async function drivingRate(vehicleId) {
  const rows = (await db.odometer.where({ vehicleId }).toArray()).filter((r) => r.date && r.miles != null).sort((a, b) => (a.date < b.date ? -1 : 1));
  return rateFromRows(rows);
}

export function rateFromRows(rows, today = todayISO()) {
  if (rows.length < 2) return null;
  const cutoff = new Date(new Date(today).getTime() - 365 * DAY).toISOString().slice(0, 10);
  let use = rows.filter((r) => r.date >= cutoff);
  if (use.length < 2) use = rows;
  const a = use[0], b = use.at(-1);
  const days = (new Date(b.date) - new Date(a.date)) / DAY;
  if (days < 14 || b.miles <= a.miles) return null;
  return { perDay: (b.miles - a.miles) / days, perMonth: ((b.miles - a.miles) / days) * 30.4375, from: a.date, to: b.date };
}

// Least-squares line through (miles, value). Returns slope per mile and the fitted value at x.
export function fitLine(pts) {
  const n = pts.length;
  const mx = pts.reduce((s, p) => s + p.x, 0) / n;
  const my = pts.reduce((s, p) => s + p.y, 0) / n;
  let sxy = 0, sxx = 0;
  for (const p of pts) { sxy += (p.x - mx) * (p.y - my); sxx += (p.x - mx) ** 2; }
  if (!sxx) return null;
  const slope = sxy / sxx;
  return { slope, at: (x) => my + slope * (x - mx) };
}

const confidenceFor = (n) => (n >= 5 ? 'high' : n >= 3 ? 'medium' : 'low');

// Forecast for one part. ctx: { odometer, today, rate, component, components, flags }
export function forecastPart(p, ctx) {
  const odo = ctx.odometer;
  if (odo == null) return null;
  const comp = ctx.component.get(p.id);
  const typical = p.wearLife || TYPICAL_LIFE[p.key] || (p.kind === 'tire' ? TYPICAL_LIFE.tire : null);
  const ms = p.measure;
  const out = { part: p, basis: null, milesLeft: null, date: null, confidence: 'low', notes: [] };

  // 1. Measured wear
  if (ms && ms.nominal != null && ms.limit != null && ms.nominal !== ms.limit && comp) {
    const pts = (comp.measurements || []).filter((m) => m.miles != null && m.value != null && !Number.isNaN(+m.value)).map((m) => ({ x: +m.miles, y: +m.value }));
    // New part at install counts as a reading at the nominal value.
    if (comp.installMiles != null && !comp.unknownOrigin && !pts.some((q) => q.x === comp.installMiles)) pts.push({ x: comp.installMiles, y: ms.nominal, install: true });
    pts.sort((a, b) => a.x - b.x);
    const span = pts.length ? pts.at(-1).x - pts[0].x : 0;
    const readings = pts.filter((q) => !q.install).length;
    if (pts.length >= 2 && span >= 300 && readings >= 1) {
      const fit = fitLine(pts);
      const wearing = fit && (ms.nominal > ms.limit ? fit.slope < 0 : fit.slope > 0);
      if (wearing) {
        const perMile = Math.abs(fit.slope);
        const latest = pts.at(-1);
        const nowVal = latest.y - (ms.nominal > ms.limit ? 1 : -1) * perMile * Math.max(0, odo - latest.x);
        const left = (ms.nominal > ms.limit ? nowVal - ms.limit : ms.limit - nowVal) / perMile;
        Object.assign(out, {
          basis: 'measured', milesLeft: left, confidence: confidenceFor(pts.length),
          rate: perMile * 1000, unit: ms.unit, estNow: nowVal, readings, span,
          frac: (ms.nominal - nowVal) / (ms.nominal - ms.limit),
        });
        out.notes.push(`${fmtN(perMile * 1000, 2)} ${ms.unit} per 1,000 mi from ${readings} reading${readings > 1 ? 's' : ''}${pts.some((q) => q.install) ? ' + new at install' : ''} over ${fmtN(span)} mi`);
      } else if (fit) {
        out.notes.push(`No measurable wear yet over ${fmtN(span)} mi`);
      }
    }
  }

  // 2. History: how long earlier parts in this spot lasted
  const used = comp?.installMiles != null ? odo - comp.installMiles : null;
  if (!out.basis) {
    const lives = ctx.components.filter((c) => c.partId === p.id && c.removedDate && c.installMiles != null && c.removedMiles != null && c.removedMiles > c.installMiles).map((c) => c.removedMiles - c.installMiles);
    if (lives.length && used != null) {
      const avg = lives.reduce((a, b) => a + b, 0) / lives.length;
      Object.assign(out, { basis: 'history', milesLeft: avg - used, life: avg, confidence: lives.length >= 2 ? 'medium' : 'low', frac: used / avg });
      out.notes.push(`Previous ${lives.length > 1 ? `${lives.length} parts` : 'part'} here lasted ${lives.length > 1 ? 'about ' : ''}${fmtN(avg)} mi`);
    }
  }

  // 3. Typical life
  if (!out.basis && typical && used != null) {
    Object.assign(out, { basis: 'typical', milesLeft: typical - used, life: typical, confidence: 'low', frac: used / typical });
    out.notes.push(`Typical life about ${fmtN(typical)} mi${p.wearLife ? ' (your setting)' : ''}; ${fmtN(used)} mi on this one`);
  }

  // Clutch: slipping symptoms override the mileage estimate.
  if (p.key === 'clutch') {
    const slip = (ctx.flags.get(p.id) || []).find((f) => CLUTCH_SLIP.test(f.text || ''));
    if (slip) {
      out.notes.unshift(`Symptom logged: "${slip.text}". A slipping clutch is near the end whatever the mileage.`);
      out.basis ||= 'symptom';
      out.milesLeft = Math.min(out.milesLeft ?? 1000, 1000);
      out.confidence = 'medium';
    }
  }

  // Miles → date
  if (out.milesLeft != null && ctx.rate?.perDay) {
    out.date = new Date(new Date(ctx.today + 'T12:00:00').getTime() + Math.max(0, out.milesLeft) / ctx.rate.perDay * DAY);
  }

  // Tires age out even with good tread.
  if (p.kind === 'tire' && p.age && comp) {
    const born = comp.mfgDate || comp.installDate;
    if (born) {
      const ageOut = new Date(new Date(born + 'T12:00:00').getTime() + p.age * 30.4375 * DAY);
      if (!out.date || ageOut < out.date) {
        out.notes.push(`Ages out ${ageOut.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })} (${(p.age / 12).toFixed(0)}-year limit${comp.mfgDate ? ', DOT date' : ', from install date'}) before the tread does`);
        out.ageLimited = true;
        out.date = ageOut;
        out.basis ||= 'age';
        const daysLeft = (ageOut - new Date(ctx.today + 'T12:00:00')) / DAY;
        if (ctx.rate?.perDay) out.milesLeft = Math.min(out.milesLeft ?? Infinity, daysLeft * ctx.rate.perDay);
        else if (daysLeft <= 0) out.milesLeft = Math.min(out.milesLeft ?? 0, 0);
        out.frac = Math.max(out.frac ?? 0, monthsBetween(born, ctx.today) / p.age);
      }
    }
  }

  if (!out.basis) return { ...out, basis: 'none', notes: out.notes.length ? out.notes : [comp ? 'Add install mileage and a measurement to forecast wear' : 'Add the installed part (install date and mileage) to forecast wear'] };
  out.level = out.milesLeft != null && out.milesLeft <= 0 ? 'red' : (out.milesLeft != null && out.milesLeft < 3000) || (out.date && out.date - new Date(ctx.today) < 90 * DAY) ? 'orange' : (out.frac ?? 0) >= 0.5 ? 'yellow' : 'green';
  return out;
}

export function forecastAll(st, rate) {
  const ctx = { odometer: st.vehicle.odometer, today: todayISO(), rate, component: st.component, components: st.components, flags: flagMap(st) };
  return st.parts.filter(isWearPart).map((p) => forecastPart(p, ctx)).filter(Boolean)
    .sort((a, b) => (a.basis === 'none') - (b.basis === 'none') || (a.milesLeft ?? Infinity) - (b.milesLeft ?? Infinity));
}

function flagMap(st) {
  const m = new Map();
  for (const f of st.flags || []) if (f.active) { if (!m.has(f.partId)) m.set(f.partId, []); m.get(f.partId).push(f); }
  return m;
}

export const BASIS_LABEL = { measured: 'From your measurements', history: 'From earlier parts on this car', typical: 'Typical life (no measurements yet)', age: 'Age limit', symptom: 'From a symptom', none: 'Not enough data' };

export function forecastText(f) {
  if (!f || f.basis === 'none') return 'Not enough data to forecast';
  const mi = f.milesLeft;
  const when = f.date ? f.date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) : null;
  if (mi != null && mi <= 0) return `Worn out by now (${fmtN(-mi)} mi past)`;
  return [mi != null && Number.isFinite(mi) && `~${fmtN(roundTo(mi))} mi left`, when && `around ${when}`].filter(Boolean).join(', ');
}

const roundTo = (mi) => (mi > 10000 ? Math.round(mi / 1000) * 1000 : mi > 1000 ? Math.round(mi / 100) * 100 : Math.round(mi / 10) * 10);
const fmtN = (n, d = 0) => (+n).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
