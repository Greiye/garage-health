// Health tab > Wear forecast: brakes, clutch and tires ranked by when they wear out.
import { forecastAll, forecastText, BASIS_LABEL, drivingRate, forecastPart, isWearPart, TYPICAL_LIFE } from '../data/wear.js';
import { todayISO, db } from '../data/db.js';
import { esc, fmtMi, modal, num, toast } from './util.js';

const CONF = { high: 'green', medium: 'yellow', low: 'unknown' };

export async function renderWear(app, el, header) {
  const st = app.st;
  const rate = await drivingRate(st.vehicle.id);
  const list = forecastAll(st, rate);
  const ready = list.filter((f) => f.basis !== 'none');
  const missing = list.filter((f) => f.basis === 'none');
  el.innerHTML = `${header}
    <p class="muted small">Forecasts from how fast each part is actually wearing on this car, not a fixed interval. Add a measurement (pad thickness, tread depth) every few thousand miles and they get sharper.
    ${rate ? `Dates use your driving rate: <b>${Math.round(rate.perMonth).toLocaleString()} mi/month</b> (odometer ${esc(rate.from)} to ${esc(rate.to)}).` : '<b>Update the odometer a couple of times (2+ weeks apart) to turn miles into dates.</b>'}</p>
    ${ready.length ? `<ul class="list">${ready.map((f) => rowHTML(f)).join('')}</ul>` : '<p class="muted">No forecasts yet.</p>'}
    ${missing.length ? `<details class="sys"><summary><span class="dot lv-unknown"></span><span class="grow">Not enough data</span><span class="muted small">${missing.length}</span></summary><ul class="list">${missing.map((f) => `<li class="row-item" data-part="${f.part.id}"><span class="dot lv-unknown"></span><div class="grow"><div>${esc(f.part.name)}</div><div class="muted small">${esc(f.notes[0] || '')}</div></div><span>›</span></li>`).join('')}</ul></details>` : ''}`;
  el.onclick = (e) => {
    const hv = e.target.closest('[data-hview]');
    if (hv) { app.healthView = hv.dataset.hview; return app.renderPanel(); }
    const pr = e.target.closest('[data-part]');
    if (pr) app.openPart(+pr.dataset.part);
  };
}

function rowHTML(f) {
  const pct = Math.max(0, Math.min(1, f.frac ?? 0)) * 100;
  return `<li class="row-item wear-row" data-part="${f.part.id}"><span class="dot lv-${f.level}"></span>
    <div class="grow"><div class="row between"><span>${esc(f.part.name)}</span><b class="lv-txt-${f.level}">${esc(forecastText(f))}</b></div>
      <span class="meter wear-m lv-${f.level}"><i style="width:${pct.toFixed(0)}%"></i></span>
      <div class="muted small">${esc(BASIS_LABEL[f.basis])} · <span class="wconf c-${CONF[f.confidence]}">${esc(f.confidence)} confidence</span></div>
      ${f.notes.map((n) => `<div class="muted small">${esc(n)}</div>`).join('')}</div><span>›</span></li>`;
}

// Part page section.
export async function wearSectionHTML(app, p) {
  if (!isWearPart(p)) return '';
  const st = app.st;
  const rate = await drivingRate(st.vehicle.id);
  const flags = new Map();
  for (const fl of st.flags || []) if (fl.active) { if (!flags.has(fl.partId)) flags.set(fl.partId, []); flags.get(fl.partId).push(fl); }
  const f = forecastPart(p, { odometer: st.vehicle.odometer, today: todayISO(), rate, component: st.component, components: st.components, flags });
  if (!f) return '';
  const typical = p.wearLife || TYPICAL_LIFE[p.key] || (p.kind === 'tire' ? TYPICAL_LIFE.tire : null);
  return `<section class="wear"><div class="sec-head"><h3>Wear forecast</h3><button class="btn small" data-act="wearlife">Expected life</button></div>
    <div class="row between"><b class="lv-txt-${f.level || 'unknown'}">${esc(forecastText(f))}</b><span class="muted small">${esc(f.confidence)} confidence</span></div>
    ${f.frac != null ? `<span class="meter wear-m lv-${f.level}"><i style="width:${Math.max(0, Math.min(1, f.frac)) * 100}%"></i></span>` : ''}
    <div class="muted small">${esc(BASIS_LABEL[f.basis])}${typical ? ` · fallback life ${fmtMi(typical)}${p.wearLife ? ' (yours)' : ' (typical)'}` : ''}</div>
    ${f.notes.map((n) => `<div class="small">${esc(n)}</div>`).join('')}
  </section>`;
}

export function openWearLife(app, p) {
  const typical = TYPICAL_LIFE[p.key] || (p.kind === 'tire' ? TYPICAL_LIFE.tire : null);
  modal(`Expected life: ${p.name}`, `<form class="form">
    <p class="muted small">Used only until the part has measurements or a replacement history on this car. Leave blank for the typical value${typical ? ` (${fmtMi(typical)})` : ''}.</p>
    <label>Expected life (miles)<input type="number" name="life" inputmode="numeric" value="${esc(p.wearLife ?? '')}" placeholder="${typical ?? ''}"></label>
    <div class="row end"><button class="btn" type="button" data-close>Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`,
  {
    onSubmit: async (fd) => {
      await db.parts.update(p.id, { wearLife: num(fd.get('life')) });
      toast('Saved');
      await app.refresh();
    },
  });
}
