// Parts price tracking. Each part can have price sources (retailer + part
// number, or a product page URL). Prices are only fetched when the user taps
// "Price sync": there is no background or scheduled polling.
//
// What can be read automatically:
//   - RockAuto part-number search pages (plain HTML with prices).
//   - Any product page URL that publishes its price as schema.org JSON-LD or
//     price meta tags (many shops do).
// AutoZone, O'Reilly, Advance and Amazon run bot protection and build prices
// with JavaScript, so their search pages usually can't be read; those sources
// get a link to open and a manual price entry. Fetching runs through the
// Android app's native HTTP client; desktop browsers block reading other sites
// (CORS), so on PC prices are entered by hand.
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { db, todayISO } from './db.js';

export const RETAILERS = {
  rockauto: { label: 'RockAuto', search: (pn) => `https://www.rockauto.com/en/partsearch/?partnum=${encodeURIComponent(pn)}`, auto: true },
  autozone: { label: 'AutoZone', search: (pn) => `https://www.autozone.com/searchresult?searchText=${encodeURIComponent(pn)}` },
  oreilly: { label: "O'Reilly", search: (pn) => `https://www.oreillyauto.com/search?q=${encodeURIComponent(pn)}` },
  advance: { label: 'Advance Auto', search: (pn) => `https://shop.advanceautoparts.com/web/SearchResults?searchTerm=${encodeURIComponent(pn)}` },
  napa: { label: 'NAPA', search: (pn) => `https://www.napaonline.com/en/search?text=${encodeURIComponent(pn)}` },
  amazon: { label: 'Amazon', search: (pn) => `https://www.amazon.com/s?k=${encodeURIComponent(pn)}` },
  other: { label: 'Other shop', search: () => null },
};

export const canFetch = () => Capacitor.isNativePlatform();
export const sourceUrl = (s) => s.url || RETAILERS[s.retailer]?.search(s.partNo || '') || null;
export const sourceLabel = (s) => `${RETAILERS[s.retailer]?.label || s.retailer}${s.partNo ? ` #${s.partNo}` : ''}${s.brand ? ` (${s.brand})` : ''}`;
const normPn = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';

async function getHtml(url) {
  const r = await CapacitorHttp.get({ url, headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'en-US,en;q=0.9' }, responseType: 'text', connectTimeout: 15000, readTimeout: 20000 });
  if (r.status === 403 || r.status === 429) throw new Error(`blocked by the site (HTTP ${r.status})`);
  if (r.status >= 400) throw new Error(`HTTP ${r.status}`);
  return typeof r.data === 'string' ? r.data : JSON.stringify(r.data);
}

const decode = (s) => String(s).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/<[^>]+>/g, '').trim();
const money = (s) => { const m = String(s).replace(/,/g, '').match(/(\d+(?:\.\d{1,2})?)/); return m ? +m[1] : null; };

// RockAuto search result listing. Each listing has a manufacturer, a part
// number and a price span with id "dprice[<listing>][v]".
export function parseRockAuto(html, partNo) {
  if (/captcha|are you a human|access denied/i.test(html) && !/dprice\[/.test(html)) throw new Error('blocked by the site (bot check)');
  const out = [];
  const re = /id="dprice\[(\d+)\]\[v\]"[^>]*>([^<]*)</g;
  let m;
  while ((m = re.exec(html))) {
    const price = money(m[2]);
    if (price == null) continue;
    const before = html.slice(Math.max(0, m.index - 6000), m.index);
    const mf = [...before.matchAll(/listing-final-manufacturer[^>]*>([\s\S]*?)<\/span>/g)].at(-1);
    const pn = [...before.matchAll(/listing-final-partnumber[^>]*>([\s\S]*?)<\/span>/g)].at(-1);
    out.push({ price, brand: mf ? decode(mf[1]) : null, partNo: pn ? decode(pn[1]) : null });
  }
  if (!out.length) throw new Error(/no results|0 results|not find/i.test(html) ? 'part number not found' : 'no price found on the page');
  const want = normPn(partNo);
  const exact = out.filter((x) => want && normPn(x.partNo) === want);
  const pick = (exact.length ? exact : out).sort((a, b) => a.price - b.price)[0];
  return { ...pick, exact: exact.length > 0, listings: out.length };
}

// Generic product page: schema.org JSON-LD offers, then price meta tags.
export function parseProductPage(html) {
  if (/captcha|are you a human|px-captcha|access denied/i.test(html) && html.length < 20000) throw new Error('blocked by the site (bot check)');
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data;
    try { data = JSON.parse(m[1].trim()); } catch { continue; }
    const found = findOffer(data);
    if (found) return found;
  }
  const meta = html.match(/<meta[^>]+(?:itemprop="price"|property="(?:product|og):price:amount")[^>]*content="([^"]+)"/i)
    || html.match(/<meta[^>]+content="([^"]+)"[^>]+(?:itemprop="price"|property="(?:product|og):price:amount")/i);
  if (meta && money(meta[1]) != null) return { price: money(meta[1]) };
  throw new Error('no price published on the page (it may be built with JavaScript)');
}

function findOffer(node, depth = 0) {
  if (!node || depth > 6) return null;
  if (Array.isArray(node)) { for (const n of node) { const r = findOffer(n, depth + 1); if (r) return r; } return null; }
  if (typeof node !== 'object') return null;
  if (node['@graph']) return findOffer(node['@graph'], depth + 1);
  const offers = node.offers;
  if (offers) {
    const list = Array.isArray(offers) ? offers : [offers];
    for (const o of list) {
      const p = money(o.price ?? o.lowPrice ?? o.priceSpecification?.price ?? '');
      if (p != null) return { price: p, brand: typeof node.brand === 'object' ? node.brand?.name : node.brand || null, partNo: node.mpn || node.sku || null, inStock: o.availability ? /InStock/i.test(o.availability) : null };
    }
  }
  for (const k of Object.keys(node)) if (typeof node[k] === 'object') { const r = findOffer(node[k], depth + 1); if (r) return r; }
  return null;
}

// Fetch one source. Returns { price, ... } or throws with a readable reason.
export async function fetchPrice(src) {
  if (!canFetch()) throw new Error('price sync runs in the Android app (desktop browsers block reading other sites)');
  if (src.url) return parseProductPage(await getHtml(src.url));
  if (src.retailer === 'rockauto' && src.partNo) return parseRockAuto(await getHtml(RETAILERS.rockauto.search(src.partNo)), src.partNo);
  throw new Error(`${RETAILERS[src.retailer]?.label || 'This shop'} search pages can't be read automatically. Add the product page link, or open it and enter the price`);
}

// Price sync for a list of parts (one tap). Sequential with a short pause so
// no site sees a burst. Results go into the prices table and onto the source.
export async function priceSync(vehicleId, parts, onProgress = () => {}) {
  const jobs = parts.flatMap((p) => (p.priceSources || []).map((s) => ({ p, s })));
  const res = { ok: 0, failed: 0, skipped: 0, errors: [] };
  for (let i = 0; i < jobs.length; i++) {
    const { p, s } = jobs[i];
    onProgress(i, jobs.length, p, s);
    let patch;
    try {
      const r = await fetchPrice(s);
      await db.prices.add({ vehicleId, partId: p.id, sourceId: s.id, retailer: s.retailer, partNo: r.partNo || s.partNo || null, brand: r.brand || s.brand || null, price: r.price, date: todayISO(), at: new Date().toISOString(), source: 'sync', exact: r.exact ?? null });
      patch = { lastTried: new Date().toISOString(), lastError: null, lastPrice: r.price };
      res.ok++;
    } catch (e) {
      patch = { lastTried: new Date().toISOString(), lastError: e.message || String(e) };
      res.failed++;
      res.errors.push(`${p.name} · ${sourceLabel(s)}: ${patch.lastError}`);
    }
    const fresh = await db.parts.get(p.id);
    await db.parts.update(p.id, { priceSources: (fresh.priceSources || []).map((x) => (x.id === s.id ? { ...x, ...patch } : x)) });
    if (i < jobs.length - 1) await new Promise((r) => setTimeout(r, 1200));
  }
  return res;
}

export const addManualPrice = (vehicleId, partId, src, price, date = todayISO()) =>
  db.prices.add({ vehicleId, partId, sourceId: src?.id ?? null, retailer: src?.retailer || 'other', partNo: src?.partNo || null, brand: src?.brand || null, price: +price, date, at: new Date().toISOString(), source: 'manual' });

// Latest price per source, cheapest current, and lowest seen.
export function priceSummary(part, rows) {
  const mine = rows.filter((r) => r.partId === part.id).sort((a, b) => (a.at < b.at ? 1 : -1));
  const latest = new Map();
  for (const r of mine) { const k = r.sourceId ?? `m:${r.retailer}`; if (!latest.has(k)) latest.set(k, r); }
  const cur = [...latest.values()].sort((a, b) => a.price - b.price);
  return { rows: mine, latest, cheapest: cur[0] || null, low: mine.length ? Math.min(...mine.map((r) => r.price)) : null, high: mine.length ? Math.max(...mine.map((r) => r.price)) : null };
}

// Cost per mile for a part: what each installed part cost over the miles it ran.
export function costPerMile(part, st) {
  const odo = st.vehicle.odometer;
  const comps = st.components.filter((c) => c.partId === part.id && c.price != null && c.installMiles != null);
  const items = comps.map((c) => {
    const end = c.removedDate ? c.removedMiles : odo;
    const miles = end != null ? end - c.installMiles : null;
    return { c, miles, current: !c.removedDate, perMile: miles > 0 ? c.price / miles : null };
  }).filter((x) => x.perMile != null);
  const done = items.filter((x) => !x.current);
  const totalPrice = items.reduce((a, x) => a + x.c.price, 0);
  const totalMiles = items.reduce((a, x) => a + x.miles, 0);
  return { items, done, perMile: totalMiles > 0 ? totalPrice / totalMiles : null, totalPrice, totalMiles };
}

export const newSourceId = () => Math.random().toString(36).slice(2, 10);
