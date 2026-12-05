// Read-only shop sheet renderer. Pure function: handoff object (+ optional
// media) → HTML string. Used by the in-app preview, the offline HTML file and
// the share-link viewer page, so all three show the same thing.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mi = (n) => (n == null || n === '' ? '' : `${Math.round(n).toLocaleString('en-US')} mi`);
const money = (n) => (n == null || n === '' ? '' : `$${(+n).toFixed(2)}`);
const fmtN = (x, dp) => (x == null ? '' : (+x).toFixed(dp));

export const SHEET_CSS = `
.gh-sheet{--ink:#111827;--mut:#6b7280;--line:#e5e7eb;--red:#b91c1c;--amb:#b45309;--grn:#15803d;background:#fff;color:var(--ink);font:14px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;padding:16px;max-width:900px;margin:0 auto;border-radius:6px}
.gh-sheet h1{font-size:20px;margin:0}.gh-sheet h2{font-size:15px;margin:18px 0 6px;padding-bottom:3px;border-bottom:2px solid var(--ink);text-transform:uppercase;letter-spacing:.04em}
.gh-sheet .sub{color:var(--mut);font-size:12px}.gh-sheet .ro{display:inline-block;border:1px solid var(--mut);border-radius:3px;padding:0 6px;font-size:11px;color:var(--mut);margin-left:6px;vertical-align:middle}
.gh-sheet table{width:100%;border-collapse:collapse;font-size:13px}.gh-sheet th,.gh-sheet td{text-align:left;padding:4px 6px;border-bottom:1px solid var(--line);vertical-align:top}.gh-sheet th{color:var(--mut);font-weight:600;font-size:12px}
.gh-sheet .kv{display:grid;grid-template-columns:max-content 1fr;gap:2px 14px}.gh-sheet .kv dt{color:var(--mut)}.gh-sheet .kv dd{margin:0}
.gh-sheet .code{font-weight:700;font-family:ui-monospace,Menlo,monospace}.gh-sheet .ff{font-size:12px;color:#374151;background:#f3f4f6;border-radius:3px;padding:2px 6px;margin-top:2px}
.gh-sheet .st{font-size:11px;font-weight:700;border-radius:3px;padding:1px 6px;white-space:nowrap}.gh-sheet .st-ruled_out,.gh-sheet .st-fixed{background:#dcfce7;color:var(--grn)}.gh-sheet .st-suspect{background:#fee2e2;color:var(--red)}.gh-sheet .st-watch{background:#fef3c7;color:var(--amb)}.gh-sheet .st-{background:#f3f4f6;color:var(--mut)}
.gh-sheet .lv-red{color:var(--red);font-weight:700}.gh-sheet .lv-orange{color:var(--amb);font-weight:700}
.gh-sheet .ok{color:var(--grn)}.gh-sheet .bad{color:var(--red)}.gh-sheet ul{margin:2px 0;padding-left:18px}
.gh-sheet .chips span{display:inline-block;background:#eef2ff;color:#3730a3;border-radius:10px;padding:0 7px;margin:1px 2px 1px 0;font-size:11px}
.gh-sheet .media{display:flex;flex-wrap:wrap;gap:6px;margin-top:4px}.gh-sheet .media img{height:90px;border-radius:4px;border:1px solid var(--line);cursor:zoom-in}.gh-sheet .media video{height:140px;border-radius:4px}.gh-sheet .media audio{height:34px}
.gh-sheet .trend{display:grid;grid-template-columns:150px 1fr 120px;gap:6px;align-items:center;font-size:12px;border-bottom:1px solid var(--line);padding:3px 0}.gh-sheet .trend svg{width:100%;height:28px}
.gh-sheet .note{background:#fffbeb;border-left:3px solid #f59e0b;padding:6px 10px;white-space:pre-wrap}.gh-sheet .pre{white-space:pre-wrap}
.gh-sheet .verify{font-size:10px;color:var(--amb);border:1px solid var(--amb);border-radius:3px;padding:0 3px;margin-left:4px}
.gh-sheet .muted{color:var(--mut)}.gh-sheet .small{font-size:12px}
@media print{.gh-sheet{padding:0}.gh-sheet .media video,.gh-sheet .media audio{display:none}}
`;

function spark(points, dp) {
  const vs = points.map((p) => p.v);
  const lo = Math.min(...vs), hi = Math.max(...vs);
  const span = hi - lo || 1;
  const w = 200, h = 28;
  const xy = points.map((p, i) => [points.length === 1 ? w / 2 : (i / (points.length - 1)) * (w - 8) + 4, h - 4 - ((p.v - lo) / span) * (h - 8)]);
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><polyline fill="none" stroke="#2563eb" stroke-width="1.6" points="${xy.map((a) => a.join(',')).join(' ')}"/>${xy.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2" fill="#2563eb"/>`).join('')}</svg>`;
}

function mediaHtml(ids, media) {
  if (!ids?.length || !media) return '';
  const items = ids.map((id) => media[id]).filter(Boolean);
  if (!items.length) return '';
  return `<div class="media">${items.map((m) => {
    if (m.type.startsWith('image/')) return `<img src="${m.data}" alt="${esc(m.name)}" loading="lazy" data-zoom>`;
    if (m.type.startsWith('video/')) return `<video src="${m.data}" controls preload="metadata"></video>`;
    if (m.type.startsWith('audio/')) return `<audio src="${m.data}" controls preload="metadata"></audio>`;
    return `<a href="${m.data}" download="${esc(m.name)}">${esc(m.name || 'file')}</a>`;
  }).join('')}</div>`;
}

export function renderSheet(h, { media = null, mediaRefs = {}, sections = null } = {}) {
  const v = h.vehicle;
  const want = (k) => !sections || sections.includes(k);
  const out = [];
  out.push(`<header><h1>${esc([v.year, v.make, v.model, v.trim].filter(Boolean).join(' ') || v.name)}<span class="ro">Read-only</span></h1>
    <div class="sub">${esc([v.engine, v.transmission].filter(Boolean).join(' · '))}</div>
    <dl class="kv" style="margin-top:6px"><dt>VIN</dt><dd class="code">${esc(v.vin || '—')}</dd><dt>Odometer</dt><dd>${esc(mi(v.odometer) || '—')}${v.odometerDate ? ` <span class="muted small">(${esc(v.odometerDate)})</span>` : ''}</dd><dt>Prepared</dt><dd>${esc(h.generatedAt.slice(0, 16).replace('T', ' '))} UTC by the owner (Garage Health)</dd></dl></header>`);
  if (h.note) out.push(`<h2>Owner's note</h2><div class="note">${esc(h.note)}</div>`);

  if (want('dtcs')) {
    out.push(`<h2>Trouble codes</h2>`);
    out.push(h.dtcs.length ? `<table><tr><th>Code</th><th>Description</th><th>First seen</th></tr>${h.dtcs.map((d) => `<tr><td class="code">${esc(d.code)}${d.pending ? ' <span class="muted small">pending</span>' : ''}</td><td>${esc(d.desc)}${d.freezeText ? `<div class="ff">Freeze frame: ${esc(d.freezeText)}</div>` : ''}</td><td>${esc(d.firstSeen || '')}</td></tr>`).join('')}</table>` : '<p class="muted">No active codes.</p>');
    if (h.cleared?.length) out.push(`<p class="small muted">Recently cleared: ${h.cleared.map((d) => `${esc(d.code)} (${esc(d.cleared)})`).join(', ')}</p>`);
  }

  if (want('symptoms') && h.symptoms.length) {
    out.push(`<h2>Symptoms</h2><table><tr><th>When</th><th>Symptom</th><th>OBD at the time</th></tr>${h.symptoms.map((s) => `<tr><td>${esc(s.date)}<br><span class="muted small">${esc(mi(s.miles))}</span></td><td><b>${esc(s.title)}</b>${s.frequency ? ` <span class="muted small">· ${esc(s.frequency)}</span>` : ''}<div class="chips">${s.conditions.map((c) => `<span>${esc(c)}</span>`).join('')}</div>${s.notes ? `<div class="pre small">${esc(s.notes)}</div>` : ''}${s.parts.length ? `<div class="small muted">Suspect: ${esc(s.parts.join(', '))}</div>` : ''}${mediaHtml(mediaRefs[`symptom:${s.id}`], media)}${!media && s.media ? `<div class="small muted">${s.media} audio/video/photo file(s) on the owner's phone</div>` : ''}</td><td class="small">${esc(s.obdText || '—')}</td></tr>`).join('')}</table>`);
  }

  if (want('issues') && h.issues.length) {
    out.push(`<h2>Known issues: checked and ruled out</h2><table><tr><th>Issue</th><th>Status</th><th>Checks done</th></tr>${h.issues.map((i) => `<tr><td><b>${esc(i.title)}</b>${i.notes ? `<div class="small pre">${esc(i.notes)}</div>` : ''}</td><td><span class="st st-${esc(i.status)}">${esc(i.statusLabel)}</span></td><td class="small">${[
      ...i.passed.map((c) => `<div class="ok">✓ ${esc(c.label)}${c.date ? ` <span class="muted">(${esc(c.date)}${c.miles != null ? `, ${esc(mi(c.miles))}` : ''})</span>` : ''}${c.note ? ` — ${esc(c.note)}` : ''}</div>`),
      ...i.failed.map((c) => `<div class="bad">✗ ${esc(c.label)}${c.date ? ` <span class="muted">(${esc(c.date)})</span>` : ''}${c.note ? ` — ${esc(c.note)}` : ''}</div>`),
    ].join('') || '<span class="muted">None yet</span>'}${i.open.length && (i.passed.length || i.failed.length) ? `<div class="muted">Not done: ${esc(i.open.join('; '))}</div>` : ''}</td></tr>`).join('')}</table>`);
  }

  if (want('attention') && (h.attention.length || h.flags.length)) {
    out.push(`<h2>Needs attention</h2><ul>${h.attention.map((a) => `<li><span class="lv-${esc(a.level)}">${esc(a.label)}</span> ${esc(a.part)}${a.why ? ` <span class="muted small">— ${esc(a.why)}</span>` : ''}</li>`).join('')}</ul>`);
  }

  if (want('trends') && h.trends.length) {
    out.push(`<h2>Recent OBD trends</h2><div class="small muted">One point per recorded session (${esc(h.trends[0].points[0].date)} to ${esc(h.trends[0].points.at(-1).date)}).</div>${h.trends.map((t) => `<div class="trend"><span>${esc(t.name)} <span class="muted">(${t.stat})</span></span>${spark(t.points, t.dp)}<span>latest <b>${fmtN(t.points.at(-1).v, t.dp)} ${esc(t.unit)}</b></span></div>`).join('')}`);
  }

  if (want('services')) {
    out.push(`<h2>Service history</h2>`);
    out.push(h.services.length ? `<table><tr><th>Date</th><th>Miles</th><th>Work</th><th>Cost</th></tr>${h.services.map((s) => `<tr><td>${esc(s.date || '')}</td><td>${esc(mi(s.miles))}</td><td><b>${esc(s.title)}</b> <span class="muted small">${esc(s.type || '')}${s.shop ? ` · ${esc(s.shop)}` : ''}</span>${s.parts.length ? `<div class="small muted">${esc(s.parts.join(', '))}</div>` : ''}${s.notes && media ? `<div class="small pre">${esc(s.notes)}</div>` : ''}${mediaHtml(mediaRefs[`service:${s.id}`], media)}</td><td>${esc(money(s.cost))}</td></tr>`).join('')}</table>` : '<p class="muted">No services logged.</p>');
  }

  if (want('installed') && h.installed.length) {
    out.push(`<h2>Installed parts</h2><table><tr><th>Part</th><th>Brand / model</th><th>Part #</th><th>Installed</th><th>Warranty</th></tr>${h.installed.map((c) => `<tr><td>${esc(c.part)}</td><td>${esc([c.brand, c.model].filter(Boolean).join(' '))}</td><td class="code">${esc(c.partNumber)}</td><td>${esc(c.installDate)}${c.installMiles != null ? `<br><span class="muted small">${esc(mi(c.installMiles))}</span>` : ''}</td><td class="small">${esc(c.warranty)}</td></tr>`).join('')}</table>`);
  }

  if (want('recalls') && h.recalls?.length) {
    out.push(`<h2>Recalls on file</h2><ul>${h.recalls.map((r) => `<li><b>${esc(r.campaign)}</b> ${esc(r.component)}<div class="small muted">${esc(r.summary)}</div></li>`).join('')}</ul>`);
  }

  if (want('spec') && h.spec) out.push(renderSpec(h.spec, { media, ids: mediaRefs.belt }));
  return `<div class="gh-sheet">${out.join('\n')}</div>`;
}

export function renderSpec(spec, { media, ids } = {}) {
  const out = [`<h2>Spec card</h2>`];
  for (const s of spec.sections) {
    out.push(`<h3 style="margin:10px 0 2px;font-size:13px">${esc(s.title)}</h3><table>${s.rows.map((r) => `<tr><td style="width:42%">${esc(r.label)}</td><td>${esc(r.value)}${r.verify ? '<span class="verify">verify</span>' : ''}</td></tr>`).join('')}</table>`);
  }
  if (spec.belt) {
    out.push(`<h3 style="margin:10px 0 2px;font-size:13px">Serpentine belt</h3><dl class="kv small"><dt>Pulleys</dt><dd>${esc(spec.belt.pulleys)}</dd><dt>Tensioner</dt><dd>${esc(spec.belt.tensioner)}</dd><dt>Routing</dt><dd>${esc(spec.belt.routing)}</dd></dl>${mediaHtml(ids, media)}`);
  }
  if (spec.sources?.length) out.push(`<p class="small muted">Torque values marked verify come from the ${esc(spec.sources.join(', '))} for the same engine family. Confirm against the 1999-2004 manual before final torque.</p>`);
  return out.join('');
}

// Tap a photo to see it full screen. Same code inline in the offline file.
export function attachZoom(root) {
  root.addEventListener('click', (e) => {
    const img = e.target.closest('img[data-zoom]');
    if (!img) return;
    const o = document.createElement('div');
    o.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.92);display:flex;align-items:center;justify-content:center;z-index:9999;cursor:zoom-out';
    o.innerHTML = `<img src="${img.src}" style="max-width:100%;max-height:100%">`;
    o.onclick = () => o.remove();
    document.body.appendChild(o);
  });
}

// Complete standalone HTML document (offline share file).
export function sheetDocument(h, opts = {}) {
  const title = `${h.vehicle.name || 'Vehicle'}: shop sheet`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>body{margin:0;background:#e5e7eb;padding:12px}${SHEET_CSS}</style></head><body>${renderSheet(h, opts)}<script>(${attachZoom.toString()})(document.body)</script></body></html>`;
}
