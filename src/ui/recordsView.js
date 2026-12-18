// Log tab extras: fluid top-ups, fuel fill-ups (MPG) and cost per mile.
import { db, todayISO } from '../data/db.js';
import { setOdometer } from '../data/repo.js';
import { FLUIDS, fluidWindows, fluidStatus, rateLevel, mpgSegments, mpgTrend, costSummary, loadRecords } from '../data/records.js';
import { LEVELS } from '../data/health.js';
import { partsPricesHTML, runSync } from './pricesView.js';
import { esc, fmtMi, fmtDate, fmtMoney, modal, num, toast, confirmDialog } from './util.js';

const lvChip = (lv, text) => `<span class="chip lv-${lv}">${esc(text || LEVELS[lv]?.label || '')}</span>`;

// Simple bar chart: one bar per value, optional threshold lines.
function bars(values, { labels = [], lines = [], unit = '', fmt = (v) => v.toFixed(2) } = {}) {
  if (!values.length) return '';
  const W = 320, H = 90, pad = 4;
  const hi = Math.max(...values, ...lines.map((l) => l.v), 0.0001) * 1.1;
  const bw = (W - pad * 2) / values.length;
  const y = (v) => H - 14 - (v / hi) * (H - 24);
  return `<svg class="bars" viewBox="0 0 ${W} ${H}" role="img" aria-label="trend">
    ${lines.map((l) => `<line x1="0" x2="${W}" y1="${y(l.v)}" y2="${y(l.v)}" class="ln-${l.lv}"/><text x="${W - 2}" y="${y(l.v) - 2}" text-anchor="end" class="ln-t">${esc(l.label)}</text>`).join('')}
    ${values.map((v, i) => `<rect x="${pad + i * bw + bw * 0.15}" y="${y(v)}" width="${bw * 0.7}" height="${Math.max(1, H - 14 - y(v))}" class="b-${labels[i]?.lv || 'n'}"><title>${esc(labels[i]?.t || '')} ${fmt(v)} ${esc(unit)}</title></rect>`).join('')}
  </svg>`;
}

// ---------- Fluids ----------
export async function renderFluids(app, el, header) {
  const st = app.st;
  const { topups } = await loadRecords(st.vehicle.id);
  const list = topups.slice().sort((a, b) => (a.date < b.date ? 1 : -1) || (b.miles ?? 0) - (a.miles ?? 0));
  const cards = Object.keys(FLUIDS).filter((k) => k !== 'washer' || topups.some((t) => t.fluid === k)).map((k) => {
    const d = FLUIDS[k];
    const s = fluidStatus(k, topups, st.services, st.allParts, st.vehicle.odometer);
    const w = fluidWindows(k, topups, st.services, st.allParts, st.vehicle.odometer).filter((x) => x.rate != null);
    const n = topups.filter((t) => t.fluid === k).length;
    return `<section class="fluid"><div class="sec-head"><h3>${esc(d.label)}</h3>${s ? lvChip(s.level, `${s.rate.toFixed(2)} ${d.unit}/1k mi`) : `<span class="muted small">${n ? `${n} top-up${n > 1 ? 's' : ''}, not enough miles yet` : 'No top-ups'}</span>`}</div>
      ${w.length ? bars(w.map((x) => x.rate), { labels: w.map((x) => ({ lv: rateLevel(k, x.rate), t: `${fmtDate(x.from.date)}${x.open ? ' → now' : ` → ${fmtDate(x.to.date)}`}` })), lines: d.watch != null ? [{ v: d.watch, lv: 'yellow', label: 'watch' }, { v: d.bad, lv: 'red', label: 'high' }] : [], unit: `${d.unit}/1k mi` }) : ''}
      ${s && s.level !== 'green' && d.hint ? `<p class="callout warn small">${esc(d.hint)}</p>` : ''}
      ${w.length ? `<p class="muted small">Each bar is one interval between ${d.reset.length ? 'changes' : 'top-ups'} (rate = amount added ÷ miles driven). Watch at ${d.watch} ${d.unit}, high at ${d.bad} ${d.unit} per 1,000 mi.</p>` : ''}
    </section>`;
  }).join('');
  el.innerHTML = `${header}
    <div class="actions"><button class="btn primary" data-act="add">Add top-up</button></div>
    <p class="muted small">Log every bit of oil, coolant or other fluid you add between services. A rising rate is the earliest warning of a leak or internal failure.</p>
    ${cards}
    <section><h3>All top-ups</h3>${list.length ? `<table class="tbl"><tr><th>Date</th><th>Miles</th><th>Fluid</th><th>Added</th><th></th></tr>${list.map((t) => `<tr><td>${fmtDate(t.date)}</td><td>${fmtMi(t.miles)}</td><td>${esc(FLUIDS[t.fluid]?.label || t.fluid)}</td><td>${t.qty} ${esc(FLUIDS[t.fluid]?.unit || '')}${t.note ? ` <span class="muted small">${esc(t.note)}</span>` : ''}</td><td><button class="icon-btn" data-del-topup="${t.id}" aria-label="Delete">✕</button></td></tr>`).join('')}</table>` : '<p class="muted small">None yet.</p>'}</section>`;
  el.onclick = async (e) => {
    if (e.target.closest('[data-act=add]')) return openTopup(app, () => renderFluids(app, el, header));
    const d = e.target.closest('[data-del-topup]');
    if (d && (await confirmDialog('Delete this top-up?', 'Delete'))) { await db.topups.delete(+d.dataset.delTopup); renderFluids(app, el, header); }
  };
}

export function openTopup(app, done, fluid = 'oil') {
  const v = app.st.vehicle;
  modal('Add fluid top-up', `<form class="form"><div class="grid2">
    <label>Fluid<select name="fluid">${Object.entries(FLUIDS).map(([k, d]) => `<option value="${k}" ${k === fluid ? 'selected' : ''}>${esc(d.label)} (${d.unit})</option>`).join('')}</select></label>
    <label>Amount added<input type="number" step="0.05" name="qty" required inputmode="decimal" placeholder="0.5"></label>
    <label>Date<input type="date" name="date" value="${todayISO()}"></label>
    <label>Odometer<input type="number" name="miles" value="${v.odometer ?? ''}" required inputmode="numeric"></label>
    <label class="span2">Note<input name="note" placeholder="Level was at ADD, cold engine…"></label></div>
    <div class="row end"><button class="btn" type="button" data-close>Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`, {
    onSubmit: async (fd) => {
      const miles = num(fd.get('miles'));
      await db.topups.add({ vehicleId: v.id, fluid: fd.get('fluid'), qty: +fd.get('qty'), date: fd.get('date'), miles, note: fd.get('note').trim() });
      if (miles != null && (v.odometer == null || miles > v.odometer)) await setOdometer(v.id, miles, fd.get('date'), 'top-up');
      toast('Top-up saved');
      await app.refresh();
      done?.();
    },
  });
}

// ---------- Fuel ----------
export async function renderFuel(app, el, header) {
  const st = app.st;
  const { fills } = await loadRecords(st.vehicle.id);
  const segs = mpgSegments(fills);
  const tr = mpgTrend(segs);
  const list = fills.slice().sort((a, b) => (a.miles ?? 0) < (b.miles ?? 0) ? 1 : -1);
  const segAt = new Map(segs.map((s) => [s.miles, s]));
  const avg = segs.length ? segs.reduce((a, s) => a + s.dist, 0) / segs.reduce((a, s) => a + s.gallons, 0) : null;
  const spent = fills.reduce((a, f) => a + (f.price != null ? f.price * f.gallons : +f.total || 0), 0);
  el.innerHTML = `${header}
    <div class="actions"><button class="btn primary" data-act="add">Add fill-up</button></div>
    <div class="summary">
      <div class="sum"><b>${avg ? avg.toFixed(1) : '—'}</b><span>Average mpg</span></div>
      <div class="sum lv-${tr?.level || 'unknown'}"><b>${tr ? tr.recent.toFixed(1) : '—'}</b><span>Last 3 tanks</span></div>
      <div class="sum"><b>${fills.length}</b><span>Fill-ups</span></div>
      <div class="sum"><b>${spent ? fmtMoney(spent) : '—'}</b><span>Fuel spent</span></div>
    </div>
    ${tr && tr.level !== 'green' ? `<p class="callout warn small">Fuel economy is down ${Math.round(tr.drop * 100)}% from your usual ${tr.baseline.toFixed(1)} mpg. Check tire pressure, dragging brakes, the thermostat (OBD coolant temp should reach about 195°F), O2 sensors and fuel trims.</p>` : ''}
    ${segs.length ? `<section><h3>MPG per tank</h3>${bars(segs.map((s) => s.mpg), { labels: segs.map((s) => ({ t: fmtDate(s.date), lv: tr && s.mpg < tr.baseline * 0.85 ? 'red' : 'n' })), lines: tr ? [{ v: tr.baseline, lv: 'green', label: 'usual' }] : [], unit: 'mpg', fmt: (v) => v.toFixed(1) })}</section>` : '<p class="muted small">MPG shows after two full fill-ups. Fill to the first click and log the odometer each time; mark partial fills so they roll into the next full tank.</p>'}
    <section><h3>Fill-ups</h3>${list.length ? `<table class="tbl"><tr><th>Date</th><th>Miles</th><th>Gal</th><th>$/gal</th><th>MPG</th><th></th></tr>${list.map((f) => `<tr><td>${fmtDate(f.date)}</td><td>${fmtMi(f.miles)}</td><td>${(+f.gallons).toFixed(2)}${f.full === false ? ' <span class="muted small">partial</span>' : ''}</td><td>${f.price != null ? fmtMoney(f.price) : ''}</td><td>${segAt.get(f.miles) && f.full !== false ? segAt.get(f.miles).mpg.toFixed(1) : ''}</td><td><button class="icon-btn" data-del-fill="${f.id}" aria-label="Delete">✕</button></td></tr>`).join('')}</table>` : '<p class="muted small">None yet.</p>'}</section>`;
  el.onclick = async (e) => {
    if (e.target.closest('[data-act=add]')) return openFill(app, () => renderFuel(app, el, header));
    const d = e.target.closest('[data-del-fill]');
    if (d && (await confirmDialog('Delete this fill-up?', 'Delete'))) { await db.fuel.delete(+d.dataset.delFill); renderFuel(app, el, header); }
  };
}

export function openFill(app, done) {
  const v = app.st.vehicle;
  modal('Add fill-up', `<form class="form"><div class="grid2">
    <label>Odometer<input type="number" name="miles" value="${v.odometer ?? ''}" required inputmode="numeric"></label>
    <label>Gallons<input type="number" step="0.001" name="gallons" required inputmode="decimal"></label>
    <label>Price per gallon ($)<input type="number" step="0.001" name="price" inputmode="decimal"></label>
    <label>Date<input type="date" name="date" value="${todayISO()}"></label>
    <label class="chk span2"><input type="checkbox" name="full" checked> Filled to full (uncheck for a partial fill)</label>
    <label class="span2">Station / note<input name="note"></label></div>
    <div class="row end"><button class="btn" type="button" data-close>Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`, {
    onSubmit: async (fd) => {
      const miles = num(fd.get('miles'));
      await db.fuel.add({ vehicleId: v.id, date: fd.get('date'), miles, gallons: +fd.get('gallons'), price: num(fd.get('price')), full: !!fd.get('full'), note: fd.get('note').trim() });
      if (miles != null && (v.odometer == null || miles > v.odometer)) await setOdometer(v.id, miles, fd.get('date'), 'fuel');
      toast('Fill-up saved');
      await app.refresh();
      done?.();
    },
  });
}

// ---------- Costs ----------
export async function renderCosts(app, el, header) {
  const st = app.st;
  const { fills } = await loadRecords(st.vehicle.id);
  const odo = await db.odometer.where({ vehicleId: st.vehicle.id }).toArray();
  const c = costSummary(st, fills, odo);
  const maxSys = c.systems[0]?.[1] || 1;
  const cents = (x) => (x == null ? '—' : `${(x * 100).toFixed(1)}¢`);
  el.innerHTML = `${header}
    <div class="summary">
      <div class="sum"><b>${cents(c.perMile)}</b><span>Per mile (all)</span></div>
      <div class="sum"><b>${cents(c.servicePerMile)}</b><span>Maintenance per mile</span></div>
      <div class="sum"><b>${cents(c.fuelPerMile)}</b><span>Fuel per mile</span></div>
      <div class="sum"><b>${c.perMonth != null ? fmtMoney(c.perMonth) : '—'}</b><span>Per month</span></div>
    </div>
    <p class="muted small">${c.tracked ? `Over ${fmtMi(c.tracked)} tracked${c.months >= 1 ? ` and ${c.months.toFixed(0)} months` : ''}: ${fmtMoney(c.service) || '$0.00'} maintenance + ${fmtMoney(c.fuel) || '$0.00'} fuel = <b>${fmtMoney(c.total) || '$0.00'}</b>.` : 'Log services with costs, fill-ups and odometer readings to see cost per mile.'} A job that touched several systems is split evenly between them.</p>
    <section><h3>Maintenance by system</h3>${c.systems.length ? `<ul class="list compact">${c.systems.map(([sys, v]) => `<li class="row-item"><span class="grow">${esc(sys)}<span class="meter"><i style="width:${(v / maxSys) * 100}%"></i></span></span><b>${fmtMoney(v)}</b><span class="muted small">${c.tracked ? cents(v / c.tracked) + '/mi' : ''}</span></li>`).join('')}</ul>` : '<p class="muted small">No service costs logged yet.</p>'}</section>
    ${await partsPricesHTML(app)}`;
  el.onclick = async (e) => {
    if (e.target.closest('[data-act="price-sync-all"]')) return runSync(app, app.st.parts);
    const pr = e.target.closest('[data-part]');
    if (pr) app.openPart(+pr.dataset.part);
  };
}
