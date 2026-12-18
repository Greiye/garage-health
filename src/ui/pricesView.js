// Price tracking UI: part page "Prices" section, Costs view "Parts prices"
// list with the one-tap Price sync button, and cost per mile per part.
import { db, todayISO } from '../data/db.js';
import { RETAILERS, canFetch, sourceUrl, sourceLabel, priceSync, addManualPrice, priceSummary, costPerMile, newSourceId } from '../data/prices.js';
import { esc, fmtMi, fmtDate, fmtMoney, modal, num, toast, confirmDialog } from './util.js';

const cents = (x) => (x == null ? '—' : x < 0.01 ? `${(x * 100).toFixed(2)}¢` : `${(x * 100).toFixed(1)}¢`);
const ago = (iso) => { if (!iso) return ''; const d = Math.round((Date.now() - new Date(iso)) / 864e5); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`; };

export async function loadPrices(vehicleId) {
  return db.prices.where({ vehicleId }).toArray();
}

// ---------- Part page ----------
export async function priceSectionHTML(app, p) {
  const rows = await loadPrices(app.st.vehicle.id);
  const sum = priceSummary(p, rows);
  const srcs = p.priceSources || [];
  const cpm = costPerMile(p, app.st);
  return `<section class="prices"><div class="sec-head"><h3>Prices</h3><span class="row"><button class="btn small" data-act="price-add-src">Add part # / link</button>${srcs.length ? '<button class="btn small primary" data-act="price-sync-part">Price sync</button>' : ''}</span></div>
    ${srcs.length ? `<ul class="list compact">${srcs.map((s) => {
      const last = sum.latest.get(s.id);
      const url = sourceUrl(s);
      return `<li class="row-item price-src"><div class="grow"><div>${esc(sourceLabel(s))}</div>
        <div class="muted small">${last ? `${fmtMoney(last.price)} · ${esc(last.source === 'manual' ? 'entered' : 'synced')} ${ago(last.at)}${last.exact === false ? ' · closest match, not exact part #' : ''}` : 'No price yet'}${s.lastError ? `<div class="txt-orange">Last sync: ${esc(s.lastError)}</div>` : ''}</div></div>
        ${last && sum.cheapest?.id === last.id && sum.latest.size > 1 ? '<span class="chip lv-green">Cheapest</span>' : ''}
        ${url ? `<a class="btn small" href="${esc(url)}" target="_blank" rel="noopener">Open</a>` : ''}
        <button class="btn small" data-price-manual="${esc(s.id)}">$</button><button class="btn small danger" data-price-del="${esc(s.id)}" aria-label="Remove">✕</button></li>`;
    }).join('')}</ul>
    ${sum.rows.length > 1 ? `<div class="muted small">Seen ${fmtMoney(sum.low)} to ${fmtMoney(sum.high)} over ${sum.rows.length} prices.</div>${priceChart(sum.rows)}` : ''}`
    : '<p class="muted small">Save the part numbers you buy (RockAuto, AutoZone, O\'Reilly…) and tap Price sync when you want current prices. Nothing is checked in the background.</p>'}
    ${cpm.items.length ? `<div class="cpm"><b>${cents(cpm.perMile)}</b> per mile <span class="muted small">(${fmtMoney(cpm.totalPrice)} over ${fmtMi(cpm.totalMiles)}${cpm.items.some((x) => x.current) ? ', current part so far' : ''})</span></div>` : '<p class="muted small">Cost per mile shows once an installed part has a price and install mileage.</p>'}
  </section>`;
}

function priceChart(rows) {
  const pts = rows.slice().sort((a, b) => (a.at < b.at ? -1 : 1));
  if (pts.length < 2) return '';
  const W = 300, H = 50;
  const lo = Math.min(...pts.map((r) => r.price)), hi = Math.max(...pts.map((r) => r.price));
  const y = (v) => H - 5 - ((v - lo) / (hi - lo || 1)) * (H - 10);
  return `<svg class="spark" viewBox="0 0 ${W} ${H}"><polyline points="${pts.map((r, i) => `${(i / (pts.length - 1)) * (W - 10) + 5},${y(r.price)}`).join(' ')}"/></svg>`;
}

// Click handler for the part page. Returns true if handled.
export async function onPriceClick(app, p, e, rerender) {
  const t = e.target.closest('[data-act^="price-"],[data-price-manual],[data-price-del]');
  if (!t) return false;
  if (t.dataset.priceManual) { openManualPrice(app, p, (p.priceSources || []).find((s) => s.id === t.dataset.priceManual), rerender); return true; }
  if (t.dataset.priceDel) {
    if (await confirmDialog('Remove this price source? Prices already saved stay in the history.', 'Remove')) {
      await db.parts.update(p.id, { priceSources: (p.priceSources || []).filter((s) => s.id !== t.dataset.priceDel) });
      await app.refresh();
    }
    return true;
  }
  if (t.dataset.act === 'price-add-src') { openSource(app, p); return true; }
  if (t.dataset.act === 'price-sync-part') { await runSync(app, [p]); return true; }
  return false;
}

export function openSource(app, p) {
  const comp = app.st.component.get(p.id);
  modal(`Price source: ${p.name}`, `<form class="form">
    <label>Shop<select name="retailer">${Object.entries(RETAILERS).map(([k, r]) => `<option value="${k}">${esc(r.label)}</option>`).join('')}</select></label>
    <div class="grid2"><label>Part number<input name="partNo" value="${esc(comp?.partNumber || '')}" autocomplete="off"></label><label>Brand<input name="brand" value="${esc(comp?.brand || '')}"></label></div>
    <label>Product page link (optional)<input name="url" type="url" placeholder="https://…" inputmode="url"></label>
    <p class="muted small">RockAuto prices are read from its part-number search. For other shops, paste the product page link: it's read when the page publishes its price, otherwise use the $ button to enter it.</p>
    <div class="row end"><button class="btn" type="button" data-close>Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`, {
    onSubmit: async (fd) => {
      const s = { id: newSourceId(), retailer: fd.get('retailer'), partNo: fd.get('partNo').trim(), brand: fd.get('brand').trim(), url: fd.get('url').trim() || null };
      if (!s.partNo && !s.url) { toast('Enter a part number or a link'); return false; }
      const fresh = await db.parts.get(p.id);
      await db.parts.update(p.id, { priceSources: [...(fresh.priceSources || []), s] });
      await app.refresh();
    },
  });
}

function openManualPrice(app, p, src) {
  modal(`Enter price: ${sourceLabel(src || { retailer: 'other' })}`, `<form class="form">
    <div class="grid2"><label>Price ($)<input name="price" type="number" step="0.01" inputmode="decimal" required></label><label>Date<input name="date" type="date" value="${todayISO()}"></label></div>
    <div class="row end"><button class="btn" type="button" data-close>Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`, {
    onSubmit: async (fd) => {
      await addManualPrice(app.st.vehicle.id, p.id, src, num(fd.get('price')), fd.get('date'));
      await app.refresh();
    },
  });
}

export async function runSync(app, parts) {
  const withSrc = parts.filter((p) => p.priceSources?.length);
  if (!withSrc.length) { toast('Add a part number to a part first'); return; }
  if (!canFetch()) { toast('Price sync runs in the Android app. Desktop browsers block reading shop pages, so enter prices with the $ button.', 6000); return; }
  const total = withSrc.reduce((a, p) => a + p.priceSources.length, 0);
  toast(`Price sync: checking ${total} price${total > 1 ? 's' : ''}…`, 3000);
  const r = await priceSync(app.st.vehicle.id, withSrc, (i, n) => { const b = document.querySelector('[data-act="price-sync-all"]'); if (b) b.textContent = `Syncing ${i + 1}/${n}…`; });
  toast(`Price sync: ${r.ok} updated${r.failed ? `, ${r.failed} couldn't be read (see each part)` : ''}`, 5000);
  await app.refresh();
}

// ---------- Costs view section ----------
export async function partsPricesHTML(app) {
  const st = app.st;
  const rows = await loadPrices(st.vehicle.id);
  const tracked = st.parts.filter((p) => p.priceSources?.length || rows.some((r) => r.partId === p.id));
  const cpmRows = st.parts.map((p) => ({ p, c: costPerMile(p, st) })).filter((x) => x.c.perMile != null).sort((a, b) => b.c.perMile - a.c.perMile);
  const lastSync = tracked.flatMap((p) => (p.priceSources || []).map((s) => s.lastTried)).filter(Boolean).sort().at(-1);
  return `<section><div class="sec-head"><h3>Parts prices</h3><button class="btn small primary" data-act="price-sync-all" ${tracked.length ? '' : 'disabled'}>Price sync</button></div>
    <p class="muted small">Prices are only checked when you tap Price sync.${lastSync ? ` Last sync ${ago(lastSync)}.` : ''}${canFetch() ? '' : ' On PC, enter prices by hand; sync works in the Android app.'}</p>
    ${tracked.length ? `<ul class="list compact">${tracked.map((p) => { const s = priceSummary(p, rows); const err = (p.priceSources || []).filter((x) => x.lastError).length; return `<li class="row-item" data-part="${p.id}"><div class="grow"><div>${esc(p.name)}</div><div class="muted small">${(p.priceSources || []).length} source${(p.priceSources || []).length === 1 ? '' : 's'}${s.cheapest ? ` · best ${esc(sourceLabel({ retailer: s.cheapest.retailer }))}` : ''}${err ? ` · <span class="txt-orange">${err} not readable</span>` : ''}</div></div><b>${s.cheapest ? fmtMoney(s.cheapest.price) : '—'}</b><span>›</span></li>`; }).join('')}</ul>` : '<p class="muted small">No part numbers saved yet. Open a part and tap "Add part # / link".</p>'}
  </section>
  <section><h3>Cost per mile by part</h3>${cpmRows.length ? `<ul class="list compact">${cpmRows.slice(0, 20).map(({ p, c }) => `<li class="row-item" data-part="${p.id}"><span class="grow">${esc(p.name)}<div class="muted small">${fmtMoney(c.totalPrice)} over ${fmtMi(c.totalMiles)}</div></span><b>${cents(c.perMile)}</b><span class="muted small">/mi</span></li>`).join('')}</ul>` : '<p class="muted small">Shows once installed parts have a price and install mileage (Installed part > Edit).</p>'}</section>`;
}
