// Shop tab: everything for handing the car to a mechanic.
//   Handoff  — one-page sheet (PDF + QR): VIN, miles, codes + freeze frame, trends, services, installed parts
//   Symptoms — when it happens, audio/video, OBD snapshot
//   Issues   — known weak spots for this engine and what has been ruled out
//   Specs    — spec card (fluids, torque, firing order, gap, belt)
//   Share    — read-only link (encrypted gist) or offline HTML file
import { db, getSetting, setSetting, todayISO } from '../data/db.js';
import { buildHandoff, handoffQrText, obdSnapText, CONDITIONS, FREQUENCY } from '../data/handoff.js';
import { mergeIssues, issueSummary, ISSUE_STATUS, statusLabel } from '../data/knownIssues.js';
import { specCardFor } from '../data/specCard.js';
import { listShares, publishShare, revokeShare, shareFile, shareToken, saveShareToken, linkFor } from '../data/share.js';
import { renderSheet, renderSpec, SHEET_CSS, attachZoom } from '../share/render.js';
import { liveSnapshot } from './obdView.js';
import { esc, fmtMi, fmtDate, modal, toast, confirmDialog, download, blobURL, num } from './util.js';

const MODES = [['handoff', 'Handoff'], ['symptoms', 'Symptoms'], ['issues', 'Issues'], ['spec', 'Spec card'], ['share', 'Share']];
const modeBar = (m) => `<div class="seg wide">${MODES.map(([k, l]) => `<button class="seg-b ${m === k ? 'on' : ''}" data-mode="${k}">${l}</button>`).join('')}</div>`;

function sheetCss() {
  if (document.getElementById('gh-sheet-css')) return;
  const s = document.createElement('style');
  s.id = 'gh-sheet-css';
  s.textContent = SHEET_CSS;
  document.head.appendChild(s);
}

const fileName = (v, ext, what = 'shop-sheet') => `${(v.name || 'vehicle').replace(/[^\w-]+/g, '-')}-${what}-${todayISO()}.${ext}`;

export async function renderShop(app, el) {
  sheetCss();
  const mode = app.shopMode || 'handoff';
  const render = { handoff: renderHandoff, symptoms: renderSymptoms, issues: renderIssues, spec: renderSpecCard, share: renderShare }[mode];
  el.onclick = null;
  await render(app, el, modeBar(mode));
  const inner = el.onclick;
  el.onclick = (e) => {
    const m = e.target.closest('[data-mode]');
    if (m) { app.shopMode = m.dataset.mode; return renderShop(app, el); }
    return inner?.(e);
  };
}

// ---------- Handoff ----------
async function qrFor(app, h) {
  const shares = await listShares(app.st.vehicle.id);
  if (shares.length) return { text: linkFor(shares.at(-1)), label: 'Scan for full history and photos (read-only)' };
  return { text: handoffQrText(h), label: 'Scan for VIN, miles, codes, recent work' };
}

async function renderHandoff(app, el, bar) {
  const v = app.st.vehicle;
  const note = await getSetting(`handoffNote:${v.id}`, '');
  const h = await buildHandoff(app.st, { note });
  el.innerHTML = `${bar}
    <label class="form" style="margin-bottom:.5rem">Note for the mechanic<textarea data-note rows="2" placeholder="What you want checked, what you already did, when you need it back">${esc(note)}</textarea></label>
    <div class="actions"><button class="btn primary" data-act="pdf">PDF</button><button class="btn" data-act="qr">QR code</button><button class="btn" data-act="file">Share file</button>
    ${!v.vin ? '<span class="muted small">Add the VIN in Garage so it prints on the sheet.</span>' : ''}</div>
    <div class="sheet-wrap">${renderSheet(h, { sections: ['dtcs', 'symptoms', 'issues', 'attention', 'trends', 'services', 'installed', 'recalls'] })}</div>`;
  attachZoom(el);
  el.querySelector('[data-note]').onchange = async (e) => { await setSetting(`handoffNote:${v.id}`, e.target.value.trim()); renderShop(app, el); };
  el.onclick = async (e) => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (!a) return;
    const cur = await buildHandoff(app.st, { note: await getSetting(`handoffNote:${v.id}`, '') });
    if (a === 'pdf') {
      toast('Building PDF…', 1500);
      const { handoffPdf } = await import('./handoffPdf.js');
      const qr = await qrFor(app, cur);
      await download(await handoffPdf(cur, { qrText: qr.text, qrLabel: qr.label }), fileName(v, 'pdf'));
    }
    if (a === 'qr') showQr(await qrFor(app, cur));
    if (a === 'file') return shareAsFile(app);
  };
}

async function showQr({ text, label }) {
  const QR = await import('qrcode');
  const url = await QR.toDataURL(text, { errorCorrectionLevel: 'M', margin: 2, width: 560 });
  modal('Show this to the shop', `<div style="background:#fff;border-radius:8px;padding:10px;text-align:center"><img src="${url}" style="width:100%;max-width:340px" alt="QR code"></div><p class="small muted">${esc(label)}</p>${/^https:/.test(text) ? `<p class="small" style="word-break:break-all">${esc(text.replace(/&k=.*/, '&k=…'))}</p>` : ''}`);
}

async function shareAsFile(app) {
  toast('Building file…', 1500);
  const note = await getSetting(`handoffNote:${app.st.vehicle.id}`, '');
  const { blob, skipped } = await shareFile(app.st, { note });
  await download(blob, fileName(app.st.vehicle, 'html'));
  if (skipped) toast(`${skipped} large file(s) left out`, 4000);
}

// ---------- Symptoms ----------
async function renderSymptoms(app, el, bar) {
  const vid = app.st.vehicle.id;
  const rows = (await db.symptoms.where({ vehicleId: vid }).toArray()).sort((a, b) => (a.date < b.date ? 1 : -1));
  const atts = await db.attachments.where({ vehicleId: vid }).filter((a) => a.symptomId != null).toArray();
  const pname = (id) => app.st.allParts.find((p) => p.id === id)?.name || '?';
  const item = (s) => `<li class="row-item symptom ${s.status === 'resolved' ? 'resolved' : ''}" data-sym="${s.id}">
      <div class="t-date">${fmtDate(s.date)}<br><span class="muted small">${fmtMi(s.miles)}</span></div>
      <div class="grow"><b>${esc(s.title)}</b>${s.frequency ? ` <span class="muted small">· ${esc(s.frequency)}</span>` : ''}${s.status === 'resolved' ? ' <span class="chip lv-green">Resolved</span>' : ''}
        <div class="tags">${(s.conditions || []).map((c) => `<span class="tag">${esc(c)}</span>`).join('')}</div>
        ${s.notes ? `<div class="small pre">${esc(s.notes)}</div>` : ''}
        ${s.partIds?.length ? `<div class="muted small">Suspect: ${esc(s.partIds.map(pname).join(', '))}</div>` : ''}
        ${s.obd ? `<div class="small ff">OBD: ${esc(obdSnapText(s.obd))}</div>` : ''}
        <div class="media-row">${atts.filter((a) => a.symptomId === s.id).map(mediaThumb).join('')}</div>
      </div></li>`;
  el.innerHTML = `${bar}
    <div class="actions"><button class="btn primary" data-act="new">Log symptom</button><span class="muted small">Tap one to edit. Open ones go on the shop sheet.</span></div>
    ${rows.length ? `<ul class="list timeline">${rows.map(item).join('')}</ul>` : '<p class="muted">No symptoms yet. Log a noise, smell, or drivability problem the moment it happens: when, how warm, what you were doing, and a recording.</p>'}`;
  el.onclick = (e) => {
    if (e.target.closest('audio,video')) return;
    if (e.target.closest('[data-act=new]')) return openSymptom(app, null, () => renderShop(app, el));
    const img = e.target.closest('[data-att-img]');
    if (img) return modal('Photo', `<img class="full" src="${img.src}" alt="">`, { wide: true });
    const r = e.target.closest('[data-sym]');
    if (r) openSymptom(app, rows.find((s) => s.id === +r.dataset.sym), () => renderShop(app, el));
  };
}

function mediaThumb(a) {
  const url = blobURL(a);
  if (a.type?.startsWith('audio')) return `<audio src="${url}" controls preload="none"></audio>`;
  if (a.type?.startsWith('video')) return `<video src="${url}" controls preload="metadata"></video>`;
  if (a.type?.startsWith('image')) return `<img src="${url}" alt="" data-att-img>`;
  return `<span class="tag">${esc(a.name)}</span>`;
}

const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

async function openSymptom(app, s, done) {
  const st = app.st;
  const vid = st.vehicle.id;
  const sessions = (await db.obdSessions.where({ vehicleId: vid }).toArray()).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 30);
  const existing = s ? await db.attachments.where({ vehicleId: vid }).filter((a) => a.symptomId === s.id).toArray() : [];
  const live = liveSnapshot();
  const conds = new Set(s?.conditions || []);
  const sel = new Set(s?.partIds || []);
  let obd = s?.obd || (live ? { kind: 'live', ...live } : null);
  const recorded = [];
  const when = s?.when || nowLocal();
  const nearest = () => {
    const t = new Date(document.querySelector('[name=when]')?.value || when).getTime();
    let best = null;
    for (const x of sessions) { const d = Math.abs(new Date(x.date).getTime() - t); if (d < 2 * 86400e3 && (!best || d < best.d)) best = { d, x }; }
    return best?.x || null;
  };
  const partOpts = st.parts.slice().sort((a, b) => a.name.localeCompare(b.name)).map((p) => `<option value="${p.id}" ${sel.has(p.id) ? 'selected' : ''}>${esc(p.name)}</option>`).join('');

  const m = modal(s ? 'Edit symptom' : 'Log symptom', `<form class="form">
    <label>What happens<input name="title" required value="${esc(s?.title || '')}" placeholder="Ticking from the passenger side at idle"></label>
    <div class="grid2"><label>When<input type="datetime-local" name="when" value="${esc(when)}"></label><label>Odometer<input type="number" name="miles" inputmode="numeric" value="${esc(s?.miles ?? st.vehicle.odometer ?? '')}"></label></div>
    <div><div class="muted small">Conditions (tap all that apply)</div><div class="cond-chips">${CONDITIONS.map((c) => `<button type="button" class="cond ${conds.has(c) ? 'on' : ''}" data-cond="${esc(c)}">${esc(c)}</button>`).join('')}</div></div>
    <div class="grid2"><label>How often<select name="frequency"><option value=""></option>${FREQUENCY.map((f) => `<option ${s?.frequency === f ? 'selected' : ''}>${f}</option>`).join('')}</select></label>
      <label>Coolant / outside temp<input name="temps" value="${esc(s?.temps || '')}" placeholder="195°F engine, 40°F out"></label></div>
    <label>Details<textarea name="notes" rows="3" placeholder="Speed, gear, rpm, where the sound comes from, what makes it stop">${esc(s?.notes || '')}</textarea></label>
    <label>Suspect parts<select name="parts" multiple size="4">${partOpts}</select></label>
    <div class="obd-snap"><div class="row between"><span class="muted small">OBD snapshot</span><span>
      <button type="button" class="btn small" data-snap="live" ${live ? '' : 'disabled title="Connect OBD on the OBD tab first"'}>Capture live</button>
      <select data-snap-session class="small"><option value="">Link a session…</option>${sessions.map((x) => `<option value="${x.id}">${esc(fmtDate(x.date.slice(0, 10)))} · ${esc(x.name || x.source)}</option>`).join('')}</select>
      <button type="button" class="btn small" data-snap="clear">Clear</button></span></div>
      <div class="small ff" data-snap-text>${obd ? esc(obdSnapText(obd)) : '<span class="muted">None. Capture while it happens, or link the recorded session.</span>'}</div></div>
    <div><div class="muted small">Recordings and photos</div>
      <div class="actions"><button type="button" class="btn small" data-rec>● Record audio</button>
        <label class="btn small file-btn">Audio file<input type="file" name="audio" accept="audio/*" capture multiple hidden></label>
        <label class="btn small file-btn">Video<input type="file" name="video" accept="video/*" capture="environment" multiple hidden></label>
        <label class="btn small file-btn">Photo<input type="file" name="photo" accept="image/*" multiple hidden></label></div>
      <div class="media-row" data-media>${existing.map((a) => `<span class="media-item">${mediaThumb(a)}<button type="button" class="icon-btn" data-rm="${a.id}" title="Remove">✕</button></span>`).join('')}</div>
      <div class="small muted" data-picked></div></div>
    ${s ? `<label class="chk"><input type="checkbox" name="resolved" ${s.status === 'resolved' ? 'checked' : ''}> Resolved (leave off the shop sheet)</label>` : ''}
    <div class="row between">${s ? '<button class="btn danger" type="button" data-del>Delete</button>' : '<span></span>'}<span><button class="btn" type="button" data-close>Cancel</button> <button class="btn primary" type="submit">Save</button></span></div>
  </form>`, {
    wide: true,
    onMount: (root, close) => {
      const snapText = root.querySelector('[data-snap-text]');
      const showSnap = () => { snapText.innerHTML = obd ? esc(obdSnapText(obd)) : '<span class="muted">None.</span>'; };
      if (!obd) { const n = nearest(); if (n) { obd = sessionSnap(n); showSnap(); } }
      root.querySelector('.cond-chips').onclick = (e) => { const b = e.target.closest('[data-cond]'); if (!b) return; b.classList.toggle('on'); conds[b.classList.contains('on') ? 'add' : 'delete'](b.dataset.cond); };
      root.querySelector('[data-snap=live]').onclick = () => { const l = liveSnapshot(); if (l) { obd = { kind: 'live', ...l }; showSnap(); } };
      root.querySelector('[data-snap=clear]').onclick = () => { obd = null; showSnap(); };
      root.querySelector('[data-snap-session]').onchange = (e) => { const x = sessions.find((y) => y.id === +e.target.value); if (x) { obd = sessionSnap(x); showSnap(); } };
      const picked = root.querySelector('[data-picked]');
      const updPicked = () => { const fs = ['audio', 'video', 'photo'].flatMap((n) => [...root.querySelector(`[name=${n}]`).files]); const all = [...fs.map((f) => f.name), ...recorded.map((r) => r.name)]; picked.textContent = all.length ? `New: ${all.join(', ')}` : ''; const big = fs.filter((f) => f.size > 25e6); if (big.length) picked.textContent += ` · ${big.length} file(s) over 25 MB: sync and share links skip them`; };
      root.querySelectorAll('input[type=file]').forEach((i) => { i.onchange = updPicked; });
      root.querySelector('[data-media]').onclick = async (e) => { const b = e.target.closest('[data-rm]'); if (b && (await confirmDialog('Remove this file?', 'Remove'))) { await db.attachments.delete(+b.dataset.rm); b.closest('.media-item').remove(); } };
      setupRecorder(root.querySelector('[data-rec]'), (file) => { recorded.push(file); updPicked(); });
      const d = root.querySelector('[data-del]');
      if (d) d.onclick = async () => { if (!(await confirmDialog('Delete this symptom and its recordings?', 'Delete'))) return; await db.attachments.where({ vehicleId: vid }).filter((a) => a.symptomId === s.id).delete(); await db.symptoms.delete(s.id); close(); done(); };
    },
    onSubmit: async (fd, form) => {
      const whenV = fd.get('when') || nowLocal();
      const row = {
        vehicleId: vid, title: fd.get('title').trim(), when: whenV, date: whenV.slice(0, 10), miles: num(fd.get('miles')),
        conditions: [...conds], frequency: fd.get('frequency') || '', temps: fd.get('temps').trim(), notes: fd.get('notes').trim(),
        partIds: [...form.querySelector('[name=parts]').selectedOptions].map((o) => +o.value), obd,
        status: fd.get('resolved') ? 'resolved' : 'open', updatedAt: new Date().toISOString(),
      };
      const id = s ? (await db.symptoms.update(s.id, row), s.id) : await db.symptoms.add({ ...row, createdAt: new Date().toISOString() });
      const files = [...['audio', 'video', 'photo'].flatMap((n) => [...form.querySelector(`[name=${n}]`).files]), ...recorded];
      for (const f of files) await db.attachments.add({ vehicleId: vid, symptomId: id, kind: 'symptom', name: f.name, type: f.type, size: f.size, blob: f, addedAt: new Date().toISOString() });
      const count = await db.attachments.where({ vehicleId: vid }).filter((a) => a.symptomId === id).count();
      await db.symptoms.update(id, { mediaCount: count });
      done();
    },
  });
  return m;
}

function sessionSnap(x) {
  const pick = ['rpm', 'speed', 'coolant', 'load', 'ltft1', 'ltft2', 'stft1', 'stft2', 'maf', 'iat', 'throttle', 'map'];
  const values = {};
  for (const k of pick) if (x.stats?.[k]?.n) values[k] = x.stats[k].avg;
  return { kind: 'session', sessionId: x.id, sessionName: x.name || x.source, date: x.date, values };
}

// In-app audio recorder (MediaRecorder). Falls back to the file picker if the
// WebView or browser has no microphone access.
function setupRecorder(btn, onFile) {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { btn.hidden = true; return; }
  let rec = null;
  let t0 = 0;
  let timer = null;
  btn.onclick = async () => {
    if (rec) { rec.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
      rec = new MediaRecorder(stream, type ? { mimeType: type } : {});
      const chunks = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        clearInterval(timer);
        const mime = rec.mimeType || 'audio/webm';
        const ext = mime.includes('mp4') ? 'm4a' : 'webm';
        onFile(new File(chunks, `recording-${new Date().toISOString().slice(0, 19).replace(/:/g, '')}.${ext}`, { type: mime.split(';')[0] }));
        rec = null;
        btn.textContent = '● Record audio';
        btn.classList.remove('danger');
      };
      rec.start(1000);
      t0 = Date.now();
      btn.classList.add('danger');
      timer = setInterval(() => { btn.textContent = `■ Stop ${Math.round((Date.now() - t0) / 1000)} s`; }, 500);
      btn.textContent = '■ Stop 0 s';
    } catch (e) {
      toast(`Microphone not available: ${e.message || e}. Use "Audio file" instead.`, 5000);
    }
  };
}

// ---------- Known issues ----------
async function renderIssues(app, el, bar) {
  const v = app.st.vehicle;
  const rows = await db.issues.where({ vehicleId: v.id }).toArray();
  const issues = mergeIssues(v, rows);
  const active = new Set((await db.dtcs.where({ vehicleId: v.id }).filter((d) => d.active).toArray()).map((d) => d.code));
  el.innerHTML = `${bar}
    <p class="callout small">Known weak spots for the ${esc(v.engine || 'engine')}. Mark each check pass or fail as you do it, so the shop sees what is already ruled out.</p>
    <div class="actions"><button class="btn" data-act="custom">Add your own</button></div>
    ${issues.length ? `<ul class="list">${issues.map((i) => {
      const s = issueSummary(i);
      const hits = (i.dtcs || []).filter((c) => active.has(c));
      const total = i.checks.length;
      return `<li class="row-item" data-issue="${esc(i.key)}"><span class="ist ist-${esc(s.status)}">${esc(statusLabel(s.status))}</span>
        <div class="grow"><b>${esc(i.title)}</b>${hits.length ? ` <span class="chip lv-red">${esc(hits.join(', '))} active</span>` : ''}
        <div class="muted small">${total ? `${s.passed.length} passed, ${s.failed.length} failed, ${s.open.length} not done` : 'Custom'}${s.notes ? ` · ${esc(s.notes.slice(0, 80))}` : ''}</div></div><span class="muted">›</span></li>`;
    }).join('')}</ul>` : '<p class="muted">No known-issue list for this engine yet. Add your own.</p>'}`;
  el.onclick = (e) => {
    if (e.target.closest('[data-act=custom]')) return openCustomIssue(app, () => renderShop(app, el));
    const r = e.target.closest('[data-issue]');
    if (r) openIssue(app, issues.find((i) => i.key === r.dataset.issue), active, () => renderShop(app, el));
  };
}

function openIssue(app, issue, active, done) {
  const v = app.st.vehicle;
  const row = issue.row || { vehicleId: v.id, key: issue.key, status: '', notes: '', checks: {} };
  const checks = structuredClone(row.checks || {});
  const pkey = (k) => app.st.allParts.find((p) => p.key === k)?.name || k;
  modal(issue.title, `<form class="form">
    ${issue.why ? `<p class="small">${esc(issue.why)}</p>` : ''}
    ${issue.symptoms?.length ? `<div class="small"><b>Symptoms</b><ul>${issue.symptoms.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
    ${issue.dtcs?.length ? `<div class="small"><b>Related codes</b> ${issue.dtcs.map((c) => `<span class="tag ${active.has(c) ? 'lv-red' : ''}">${esc(c)}</span>`).join(' ')}</div>` : ''}
    ${issue.parts?.length ? `<div class="small muted">Parts: ${esc(issue.parts.map(pkey).join(', '))}</div>` : ''}
    ${issue.checks.length ? `<div class="checks">${issue.checks.map((c) => {
      const r = checks[c.id] || {};
      return `<div class="check-row" data-check="${esc(c.id)}"><div class="grow small">${esc(c.label)}${r.date ? `<div class="muted">${esc(r.date)}${r.miles != null ? ` · ${esc(fmtMi(r.miles))}` : ''}</div>` : ''}</div>
        <div class="seg">${[['pass', 'Pass'], ['fail', 'Fail'], ['', '—']].map(([k, l]) => `<button type="button" class="seg-b ${((r.result || '') === k) ? 'on' : ''} res-${k || 'none'}" data-res="${k}">${l}</button>`).join('')}</div>
        <input class="span2 small" data-cnote placeholder="Reading / note" value="${esc(r.note || '')}"></div>`;
    }).join('')}</div>` : ''}
    <label>Status<select name="status">${ISSUE_STATUS.map(([k, l]) => `<option value="${k}" ${row.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label>Notes<textarea name="notes" rows="3" placeholder="What you found, what you replaced, what the last shop said">${esc(row.notes || '')}</textarea></label>
    <div class="row between">${issue.custom ? '<button class="btn danger" type="button" data-del>Delete</button>' : '<span></span>'}<span><button class="btn" type="button" data-close>Cancel</button> <button class="btn primary" type="submit">Save</button></span></div></form>`, {
    wide: true,
    onMount: (root, close) => {
      root.querySelectorAll('[data-check]').forEach((rowEl) => {
        const id = rowEl.dataset.check;
        rowEl.querySelector('.seg').onclick = (e) => {
          const b = e.target.closest('[data-res]');
          if (!b) return;
          rowEl.querySelectorAll('[data-res]').forEach((x) => x.classList.toggle('on', x === b));
          checks[id] = { ...(checks[id] || {}), result: b.dataset.res, date: b.dataset.res ? todayISO() : null, miles: b.dataset.res ? v.odometer ?? null : null };
        };
        rowEl.querySelector('[data-cnote]').oninput = (e) => { checks[id] = { ...(checks[id] || {}), note: e.target.value }; };
      });
      const d = root.querySelector('[data-del]');
      if (d) d.onclick = async () => { await db.issues.delete(row.id); close(); done(); };
    },
    onSubmit: async (fd) => {
      // Status follows the checks unless set by hand: any fail → suspect, all pass → ruled out.
      let status = fd.get('status');
      const res = issue.checks.map((c) => checks[c.id]?.result || '');
      if (!status && res.some((r) => r === 'fail')) status = 'suspect';
      if (!status && res.length && res.every((r) => r === 'pass')) status = 'ruled_out';
      const data = { ...row, status, notes: fd.get('notes').trim(), checks, updatedAt: new Date().toISOString() };
      if (row.id) await db.issues.put(data); else await db.issues.add(data);
      done();
    },
  });
}

function openCustomIssue(app, done) {
  modal('Add an issue', `<form class="form">
    <label>Title<input name="title" required placeholder="Whine in 5th gear"></label>
    <label>Background<textarea name="why" rows="2"></textarea></label>
    <label>Checks (one per line)<textarea name="checks" rows="4" placeholder="Fluid level OK&#10;Noise stops with clutch in"></textarea></label>
    <div class="row end"><button class="btn" type="button" data-close>Cancel</button> <button class="btn primary" type="submit">Add</button></div></form>`, {
    onSubmit: async (fd) => {
      const checksDef = fd.get('checks').split('\n').map((x) => x.trim()).filter(Boolean).map((label, i) => ({ id: `c${i}`, label }));
      await db.issues.add({ vehicleId: app.st.vehicle.id, key: `custom-${Date.now()}`, custom: true, title: fd.get('title').trim(), why: fd.get('why').trim(), checksDef, status: '', notes: '', checks: {}, createdAt: new Date().toISOString() });
      done();
    },
  });
}

// ---------- Spec card ----------
async function renderSpecCard(app, el, bar) {
  const v = app.st.vehicle;
  const spec = specCardFor(v);
  const belt = await db.attachments.where({ vehicleId: v.id }).filter((a) => a.kind === 'belt').toArray();
  const media = Object.fromEntries(belt.map((a) => [a.id, { type: a.type || 'image/jpeg', name: a.name, data: blobURL(a) }]));
  el.innerHTML = `${bar}
    <div class="actions"><button class="btn primary" data-act="pdf">PDF</button>${spec.belt ? '<label class="btn file-btn">Add belt routing photo<input type="file" accept="image/*" data-belt hidden></label>' : ''}<span class="muted small">Edit values on the Specs tab.</span></div>
    <div class="sheet-wrap"><div class="gh-sheet">${renderSpec(spec, { media, ids: belt.map((a) => a.id) })}</div></div>
    ${belt.length ? `<div class="row end"><button class="btn small danger" data-act="rmbelt">Remove belt photo</button></div>` : ''}`;
  attachZoom(el);
  const inp = el.querySelector('[data-belt]');
  if (inp) inp.onchange = async () => { const f = inp.files[0]; if (!f) return; await db.attachments.add({ vehicleId: v.id, kind: 'belt', name: f.name, type: f.type, size: f.size, blob: f, addedAt: new Date().toISOString() }); renderShop(app, el); };
  el.onclick = async (e) => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    if (a === 'pdf') {
      const { handoffPdf } = await import('./handoffPdf.js');
      const h = await buildHandoff(app.st);
      await download(await handoffPdf(h, { specOnly: true, beltImages: belt }), fileName(v, 'pdf', 'spec-card'));
    }
    if (a === 'rmbelt' && (await confirmDialog('Remove the belt routing photo?', 'Remove'))) { for (const b of belt) await db.attachments.delete(b.id); renderShop(app, el); }
  };
}

// ---------- Share ----------
async function renderShare(app, el, bar) {
  const v = app.st.vehicle;
  const shares = await listShares(v.id);
  const token = await shareToken();
  const own = await getSetting('shareToken');
  el.innerHTML = `${bar}
    <section class="card"><h3>Read-only link</h3>
      <p class="small">The mechanic opens a page with the shop sheet, full service history and photos. They can't change anything. The data is encrypted; the key is only in the link. Revoke deletes it.</p>
      ${shares.length ? `<ul class="list">${shares.map((s) => `<li class="row-item" data-share="${esc(s.id)}"><div class="grow"><b>Link ${esc(s.id.slice(0, 7))}</b><div class="muted small">Created ${fmtDate(s.createdAt.slice(0, 10))} · updated ${fmtDate(s.updatedAt.slice(0, 10))} · ${Math.round((s.bytes || 0) / 1024)} KB</div>
        <div class="actions"><button class="btn small primary" data-sact="copy">Copy link</button><button class="btn small" data-sact="qr">QR</button><button class="btn small" data-sact="open">Open</button><button class="btn small" data-sact="update">Update with current data</button><button class="btn small danger" data-sact="revoke">Revoke</button></div></div></li>`).join('')}</ul>` : ''}
      <div class="actions"><button class="btn ${shares.length ? '' : 'primary'}" data-act="create" ${token ? '' : 'disabled'}>Create link</button></div>
      <details ${token ? '' : 'open'}><summary class="small">GitHub token for links ${own ? '(set on this device)' : token ? '(using the sync token)' : '(needed)'}</summary>
        <p class="small muted">Links are stored as secret gists on your GitHub account. Use a fine-grained token with account permission <b>Gists: Read and write</b> (or a classic token with the gist scope). The sync token works if it has that permission. Kept on this device only.</p>
        <div class="row"><input type="password" class="grow" data-token placeholder="github_pat_…" value=""><button class="btn" data-act="token">Save</button>${own ? '<button class="btn danger" data-act="untoken">Remove</button>' : ''}</div></details>
    </section>
    <section class="card"><h3>Share file</h3><p class="small">One HTML file with the same read-only sheet, photos, and recordings under 25 MB. Opens in any browser, works offline. Send it by text, email, or USB.</p>
      <div class="actions"><button class="btn" data-act="file">Share file</button></div></section>`;
  el.onclick = async (e) => {
    const a = e.target.closest('[data-act]')?.dataset.act;
    const sa = e.target.closest('[data-sact]')?.dataset.sact;
    try {
      if (a === 'token') { const t = el.querySelector('[data-token]').value.trim(); if (t) { await saveShareToken(t); toast('Token saved on this device'); } return renderShop(app, el); }
      if (a === 'untoken') { await saveShareToken(null); return renderShop(app, el); }
      if (a === 'file') return shareAsFile(app);
      if (a === 'create') {
        toast('Encrypting and uploading…', 2500);
        const { share, skipped } = await publishShare(app.st, { note: await getSetting(`handoffNote:${v.id}`, '') });
        await copy(linkFor(share));
        if (skipped) toast(`${skipped} large file(s) left out of the link`, 4000);
        return renderShop(app, el);
      }
      if (sa) {
        const s = shares.find((x) => x.id === e.target.closest('[data-share]').dataset.share);
        if (sa === 'copy') return copy(linkFor(s));
        if (sa === 'qr') return showQr({ text: linkFor(s), label: 'Read-only history and photos' });
        if (sa === 'open') return window.open(linkFor(s), '_blank');
        if (sa === 'update') { toast('Updating…', 2000); await publishShare(app.st, { share: s, note: await getSetting(`handoffNote:${v.id}`, '') }); toast('Link updated'); return renderShop(app, el); }
        if (sa === 'revoke' && (await confirmDialog('Revoke this link? Anyone who has it will no longer be able to open it.', 'Revoke'))) { await revokeShare(v.id, s); toast('Link revoked'); return renderShop(app, el); }
      }
    } catch (err) {
      console.error(err);
      toast(err.message || String(err), 7000);
    }
  };
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Link copied'); }
  catch { modal('Link', `<p class="small" style="word-break:break-all">${esc(text)}</p>`); }
}
