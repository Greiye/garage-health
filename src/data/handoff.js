// Shop handoff: one plain object with everything a mechanic needs. The
// on-screen sheet, the PDF and the read-only share page all render from it.
import { db } from './db.js';
import { LEVELS } from './health.js';
import { describeDtc } from '../obd/dtc.js';
import { CHANNELS } from '../obd/pids.js';
import { mergeIssues, issueSummary, statusLabel } from './knownIssues.js';
import { specCardFor } from './specCard.js';

// Channels worth trending for a shop: trims, temps, charging, airflow.
const TREND = [
  ['ltft1', 'avg'], ['ltft2', 'avg'], ['stft1', 'avg'], ['stft2', 'avg'],
  ['coolant', 'max'], ['voltage', 'avg'], ['maf', 'avg'], ['iat', 'avg'], ['timing', 'avg'],
];

export const CONDITIONS = ['Cold start', 'Warming up', 'Fully warm', 'Hot / heat soak', 'Idle', 'Accelerating', 'Cruising', 'Under load / uphill', 'Decelerating', 'Braking', 'Turning', 'Over bumps', 'Clutch in', 'Clutch out', 'Shifting', 'A/C on', 'Rain / wet', 'After sitting'];
export const FREQUENCY = ['Once', 'Sometimes', 'Often', 'Every time'];

function warranty(c, odo) {
  if (!c.warrantyMonths && !c.warrantyMiles) return '';
  const parts = [];
  let active = true;
  if (c.warrantyMonths && c.installDate) {
    const d = new Date(c.installDate + 'T12:00:00');
    d.setMonth(d.getMonth() + +c.warrantyMonths);
    const iso = d.toISOString().slice(0, 10);
    parts.push(`until ${iso}`);
    if (iso < new Date().toISOString().slice(0, 10)) active = false;
  }
  if (c.warrantyMiles && c.installMiles != null) {
    const until = +c.installMiles + +c.warrantyMiles;
    parts.push(`to ${until.toLocaleString()} mi`);
    if (odo != null && odo > until) active = false;
  }
  if (!parts.length) parts.push([c.warrantyMonths && `${c.warrantyMonths} mo`, c.warrantyMiles && `${(+c.warrantyMiles).toLocaleString()} mi`].filter(Boolean).join(' / '));
  return `${active ? '' : 'expired, '}${parts.join(', ')}`;
}

export function freezeText(ff) {
  if (!ff?.values) return '';
  const v = ff.values;
  const f = (k, lab, dp, u) => (v[k] != null ? `${lab}${(+v[k]).toFixed(dp)}${u}` : null);
  return [f('rpm', '', 0, ' rpm'), f('speed', '', 0, ' mph'), f('coolant', 'ECT ', 0, '°F'), f('load', 'load ', 0, '%'), f('ltft1', 'LTFT1 ', 1, '%'), f('ltft2', 'LTFT2 ', 1, '%'), f('stft1', 'STFT1 ', 1, '%'), f('stft2', 'STFT2 ', 1, '%'), f('map', 'MAP ', 0, ' kPa'), f('maf', 'MAF ', 1, ' g/s'), f('throttle', 'TPS ', 0, '%'), f('iat', 'IAT ', 0, '°F')].filter(Boolean).join(' · ');
}

export function obdSnapText(o) {
  if (!o) return '';
  const vals = o.values ? freezeText(o) : '';
  const codes = o.codes?.length ? ` · codes ${o.codes.join(', ')}` : '';
  if (o.kind === 'session') return `Session "${o.sessionName || ''}" ${(o.date || '').slice(0, 10)} (averages): ${vals}`;
  return `Live ${(o.at || '').slice(11, 16)}: ${vals}${codes}`;
}

export async function buildHandoff(st, { note = '', servicesN = 12, sessionsN = 8 } = {}) {
  const v = st.vehicle;
  const vid = v.id;
  const [dtcRows, sessions, issueRows, symptomRows] = await Promise.all([
    db.dtcs.where({ vehicleId: vid }).toArray(),
    db.obdSessions.where({ vehicleId: vid }).sortBy('date'),
    db.issues.where({ vehicleId: vid }).toArray(),
    db.symptoms.where({ vehicleId: vid }).toArray(),
  ]);
  const pname = (id) => st.allParts.find((p) => p.id === id)?.name || '?';
  const pkey = (k) => st.allParts.find((p) => p.key === k)?.name || k;

  const dtcs = dtcRows.filter((d) => d.active).map((d) => ({ code: d.code, desc: describeDtc(d.code), pending: !!d.pending, firstSeen: d.firstSeen?.slice(0, 10), lastSeen: d.lastSeen?.slice(0, 10), freeze: d.freeze || null, freezeText: freezeText(d.freeze) }));
  const cleared = dtcRows.filter((d) => !d.active && d.clearedAt).sort((a, b) => (b.clearedAt > a.clearedAt ? 1 : -1)).slice(0, 8).map((d) => ({ code: d.code, desc: describeDtc(d.code), firstSeen: d.firstSeen?.slice(0, 10), cleared: d.clearedAt.slice(0, 10) }));

  const attention = st.parts
    .map((p) => ({ p, h: st.health.get(p.id) }))
    .filter(({ h }) => ['red', 'orange'].includes(h.level))
    .sort((a, b) => (b.h.frac ?? 0) - (a.h.frac ?? 0))
    .map(({ p, h }) => ({ part: p.name, level: h.level, label: h.levelLabel || LEVELS[h.level].label, why: h.reasons?.[0]?.text || '' }));

  const flags = st.flags.map((f) => ({ part: pname(f.partId), severity: f.severity, text: f.text, source: f.source }));

  const recent = sessions.slice(-sessionsN);
  const trends = TREND.map(([ch, stat]) => ({
    ch, stat, name: CHANNELS[ch]?.name || ch, unit: CHANNELS[ch]?.unit || '', dp: CHANNELS[ch]?.dp ?? 1,
    points: recent.filter((s) => s.stats?.[ch]?.n).map((s) => ({ date: s.date.slice(0, 10), v: s.stats[ch][stat], min: s.stats[ch].min, max: s.stats[ch].max })),
  })).filter((t) => t.points.length);

  const services = st.services.slice().sort((a, b) => ((a.date || '') < (b.date || '') ? 1 : -1)).slice(0, servicesN)
    .map((s) => ({ id: s.id, date: s.date, miles: s.miles, title: s.title, type: s.type, shop: s.shop || '', cost: s.cost ?? null, parts: (s.partIds || []).map(pname), notes: s.notes || '' }));

  const installed = st.components.filter((c) => !c.removedDate && (c.brand || c.partNumber))
    .map((c) => ({ part: pname(c.partId), brand: c.brand || '', model: c.model || '', partNumber: c.partNumber || '', installDate: c.installDate || '', installMiles: c.installMiles ?? null, warranty: warranty(c, v.odometer) }))
    .sort((a, b) => ((a.installDate || '') < (b.installDate || '') ? 1 : -1));

  const issues = mergeIssues(v, issueRows).map((i) => {
    const s = issueSummary(i);
    return { key: i.key, title: i.title, status: s.status, statusLabel: statusLabel(s.status), passed: s.passed.map((c) => ({ label: c.label, date: c.date, miles: c.miles, note: c.note })), failed: s.failed.map((c) => ({ label: c.label, date: c.date, miles: c.miles, note: c.note })), open: s.open.map((c) => c.label), notes: s.notes, parts: (i.parts || []).map(pkey) };
  });

  const symptoms = symptomRows.filter((s) => s.status !== 'resolved').sort((a, b) => (a.date < b.date ? 1 : -1))
    .map((s) => ({ id: s.id, date: s.date, miles: s.miles, title: s.title, notes: s.notes || '', conditions: s.conditions || [], frequency: s.frequency || '', parts: (s.partIds || []).map(pname), obd: s.obd || null, obdText: obdSnapText(s.obd), media: s.mediaCount || 0 }));

  return {
    generatedAt: new Date().toISOString(),
    note,
    vehicle: { name: v.name, year: v.year, make: v.make, model: v.model, trim: v.trim, engine: v.engine, transmission: v.transmission, vin: v.vin || '', odometer: v.odometer, odometerDate: v.odometerDate, color: v.bodyColor },
    dtcs, cleared, attention, flags, trends, services, installed, issues, symptoms,
    recalls: (v.recalls?.recalls || []).map((r) => ({ campaign: r.campaign, component: r.component, summary: r.summary, date: r.date })),
    spec: specCardFor(v),
  };
}

// Short text for the QR code when there is no share link: fits easily in one QR.
export function handoffQrText(h) {
  const v = h.vehicle;
  const lines = [
    `${v.year || ''} ${v.make || ''} ${v.model || ''} ${v.engine || ''} ${v.transmission || ''}`.replace(/\s+/g, ' ').trim(),
    v.vin && `VIN ${v.vin}`,
    v.odometer != null && `Miles ${Math.round(v.odometer)} (${v.odometerDate || ''})`,
    h.dtcs.length ? `Codes: ${h.dtcs.map((d) => d.code + (d.pending ? '(p)' : '')).join(' ')}` : 'Codes: none',
    ...h.symptoms.slice(0, 3).map((s) => `Symptom: ${s.title}${s.conditions.length ? ` [${s.conditions.join(', ')}]` : ''}`),
    ...h.services.slice(0, 4).map((s) => `${s.date} ${s.miles ?? ''}mi ${s.title}`),
    ...h.issues.filter((i) => i.status === 'ruled_out').map((i) => `Ruled out: ${i.title}`),
  ].filter(Boolean);
  let txt = lines.join('\n');
  if (txt.length > 1200) txt = txt.slice(0, 1200);
  return txt;
}
