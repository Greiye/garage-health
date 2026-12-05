// NHTSA public APIs (no key): VIN decode (vPIC), recalls and owner complaints.
// Only the VIN (decode) or year/make/model (recalls, complaints) is sent, and only
// when the user taps the button. On Android the native HTTP client is used so
// CORS doesn't matter.
import { Capacitor, CapacitorHttp } from '@capacitor/core';

async function getJSON(url) {
  if (Capacitor.isNativePlatform()) {
    const r = await CapacitorHttp.get({ url, headers: { Accept: 'application/json' } });
    if (r.status >= 400) throw new Error(`NHTSA HTTP ${r.status}`);
    return typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
  }
  const r = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(`NHTSA HTTP ${r.status}`);
  return r.json();
}

export const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/;

// Fields from DecodeVinValues → vehicle fields plus suggested options.
export function mapVin(x) {
  const n = (v) => (v == null || v === '' || v === 'Not Applicable' ? null : String(v).trim());
  const cyl = +n(x.EngineCylinders) || null;
  const disp = n(x.DisplacementL);
  const drive = (n(x.DriveType) || '').toLowerCase();
  const trans = (n(x.TransmissionStyle) || '').toLowerCase();
  const body = (n(x.BodyClass) || '').toLowerCase();
  const vehicle = {
    year: +n(x.ModelYear) || null,
    make: n(x.Make) ? n(x.Make).replace(/\b\w+/g, (w) => w[0] + w.slice(1).toLowerCase()) : null,
    model: n(x.Model),
    trim: n(x.Trim) || n(x.Series),
    engine: [disp && `${(+disp).toFixed(1)}L`, cyl && (n(x.EngineConfiguration)?.toLowerCase().includes('v') ? `V${cyl}` : `${cyl}-cyl`), n(x.EngineModel)].filter(Boolean).join(' ') || null,
    transmission: n(x.TransmissionStyle) ? `${n(x.TransmissionStyle)}${n(x.TransmissionSpeeds) ? ` ${n(x.TransmissionSpeeds)}-speed` : ''}` : null,
  };
  const options = {};
  if (cyl) options.cylinders = cyl;
  const cfg = (n(x.EngineConfiguration) || '').toLowerCase();
  if (cfg.includes('v')) options.layout = 'V'; else if (cfg.includes('in-line') || cfg.includes('inline')) options.layout = 'I';
  if (/4x4|4wd|four/.test(drive)) options.drivetrain = '4wd';
  else if (/awd|all/.test(drive)) options.drivetrain = 'awd';
  else if (/fwd|front/.test(drive)) options.drivetrain = 'fwd';
  else if (/rwd|rear/.test(drive)) options.drivetrain = 'rwd';
  if (/manual/.test(trans)) options.trans = 'manual'; else if (/auto|cvt|dual/.test(trans)) options.trans = 'auto';
  if (/coupe|convertible/.test(body)) options.bodyType = 'coupe';
  else if (/sedan/.test(body)) options.bodyType = 'sedan';
  else if (/hatch|wagon/.test(body)) options.bodyType = 'hatch';
  else if (/sport utility|suv|crossover/.test(body)) options.bodyType = 'suv';
  else if (/pickup|truck/.test(body)) options.bodyType = 'truck';
  const error = n(x.ErrorCode) && !/^0\b/.test(n(x.ErrorCode)) ? n(x.ErrorText) : null;
  return { vehicle, options, error };
}

export async function decodeVin(vin) {
  vin = vin.trim().toUpperCase();
  if (!VIN_RE.test(vin)) throw new Error('A VIN has 17 letters and numbers (no I, O or Q).');
  const j = await getJSON(`https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${encodeURIComponent(vin)}?format=json`);
  const x = j?.Results?.[0];
  if (!x) throw new Error('No result from NHTSA');
  return mapVin(x);
}

const pick = (o, ...keys) => { for (const k of keys) if (o?.[k] != null && o[k] !== '') return o[k]; return null; };
const q = (v) => encodeURIComponent(String(v || '').trim());

export function mapRecalls(j) {
  const rows = j?.results || j?.Results || [];
  return rows.map((r) => ({
    campaign: pick(r, 'NHTSACampaignNumber', 'nhtsaCampaignNumber'),
    component: pick(r, 'Component', 'component'),
    summary: pick(r, 'Summary', 'summary'),
    consequence: pick(r, 'Consequence', 'consequence'),
    remedy: pick(r, 'Remedy', 'remedy'),
    date: pick(r, 'ReportReceivedDate', 'reportReceivedDate'),
  })).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
}

// Owner complaints, grouped by component: the most common failures for this car.
export function mapComplaints(j) {
  const rows = j?.results || j?.Results || [];
  const by = new Map();
  for (const r of rows) for (const c of String(pick(r, 'components', 'Components') || 'UNKNOWN').split(',')) {
    const k = c.trim();
    if (k) by.set(k, (by.get(k) || 0) + 1);
  }
  return { count: rows.length, top: [...by].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([component, count]) => ({ component, count })) };
}

export async function fetchRecalls(v) {
  if (!v.make || !v.model || !v.year) throw new Error('Set the year, make and model first (Garage → Edit).');
  const base = `make=${q(v.make)}&model=${q(v.model)}&modelYear=${q(v.year)}`;
  const [r, c] = await Promise.all([
    getJSON(`https://api.nhtsa.gov/recalls/recallsByVehicle?${base}`),
    getJSON(`https://api.nhtsa.gov/complaints/complaintsByVehicle?${base}`).catch(() => null),
  ]);
  return { fetchedAt: new Date().toISOString(), recalls: mapRecalls(r), complaints: c ? mapComplaints(c) : null };
}
