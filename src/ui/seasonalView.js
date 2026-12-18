// Health tab > Seasonal: winter / summer prep checklists and storage mode.
import { todayISO } from '../data/db.js';
import { saveService } from '../data/repo.js';
import { CHECKLISTS, loadSeasonal, saveSeasonal, dueSeasonal, seasonKey, nextDate, enterStorage, exitStorage, storageChecked, storageDays } from '../data/seasonal.js';
import { esc, fmtMi, fmtDate, modal, toast } from './util.js';

const md = (mmdd) => new Date(`2000-${mmdd}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

// Banner on the main Health view (storage, or a seasonal checklist due).
export function seasonalBannerHTML(app) {
  const v = app.st.vehicle;
  if (v.storage) {
    const days = storageDays(v);
    const sinceCheck = Math.round((new Date(todayISO()) - new Date(v.storage.lastCheck || v.storage.since)) / 864e5);
    const every = app.st.seasonal?.prefs.storageCheckDays || 30;
    return `<section class="callout storage-banner"><b>⏸ In storage</b> since ${fmtDate(v.storage.since)} (${days} day${days === 1 ? '' : 's'}). Mileage reminders are paused; date-based items still count.
      ${sinceCheck >= every ? `<div class="txt-orange small">Battery and tire check due (${sinceCheck} days since last).</div>` : ''}
      <div class="row end"><button class="btn small" data-hview="seasonal">Storage</button></div></section>`;
  }
  const due = app.st.seasonal && dueSeasonal(app.st.seasonal);
  if (!due) return '';
  const c = CHECKLISTS[due.kind];
  return `<section class="callout season-banner"><b>${c.icon} ${esc(c.label)} due</b> <span class="muted small">${esc(c.when)}</span><div class="row end"><button class="btn small primary" data-season-start="${due.kind}">Start checklist</button></div></section>`;
}

export async function renderSeasonal(app, el, header) {
  const st = app.st, v = st.vehicle;
  const data = await loadSeasonal(v.id);
  const due = dueSeasonal(data);
  const lastRun = (kind) => data.runs.filter((r) => r.kind === kind && r.completedAt).sort((a, b) => (a.completedAt < b.completedAt ? 1 : -1))[0];
  const draft = (kind) => data.runs.find((r) => r.kind === kind && !r.completedAt);
  const card = (kind) => {
    const c = CHECKLISTS[kind], last = lastRun(kind), d = draft(kind);
    const isDue = due?.kind === kind;
    return `<section class="card season ${isDue ? 'due' : ''}"><div class="sec-head"><h3>${c.icon} ${esc(c.label)}</h3>${isDue ? '<span class="chip lv-orange">Due</span>' : ''}</div>
      <div class="muted small">${c.items.length} checks · reminder ${data.prefs.enabled ? `every ${md(data.prefs[kind])} (next ${fmtDate(nextDate(data.prefs[kind]))})` : 'off'}</div>
      <div class="small">${last ? `Last done ${fmtDate(last.completedAt.slice(0, 10))}${last.miles != null ? ` at ${fmtMi(last.miles)}` : ''}: ${last.done.length}/${c.items.length} checked` : 'Not done yet'}</div>
      <div class="actions"><button class="btn ${isDue ? 'primary' : ''}" data-season-start="${kind}">${d ? `Continue (${d.done.length}/${c.items.length})` : 'Start checklist'}</button></div></section>`;
  };
  const stored = !!v.storage;
  el.innerHTML = `${header}
    <section class="card storage ${stored ? 'on' : ''}"><div class="sec-head"><h3>Storage mode</h3>${stored ? '<span class="chip lv-yellow">In storage</span>' : ''}</div>
      ${stored ? `<p class="small">Stored since <b>${fmtDate(v.storage.since)}</b>${v.storage.miles != null ? ` at ${fmtMi(v.storage.miles)}` : ''} (${storageDays(v)} days). Last battery/tire check ${fmtDate(v.storage.lastCheck)}. Mileage-based reminders and the overdue notification are paused; the widget shows "In storage".</p>
        <div class="actions"><button class="btn" data-act="st-check">Checked on it today</button><button class="btn primary" data-season-start="unstorage">Bring out of storage</button></div>`
      : `<p class="muted small">Parking it for a month or more? The put-away checklist covers fuel, battery, tires and rodents, then pauses mileage reminders and reminds you to check the battery every ${data.prefs.storageCheckDays} days.</p>
        <div class="actions"><button class="btn" data-season-start="storage">Put into storage</button></div>`}
      ${(v.storageHistory || []).length ? `<details class="small"><summary>Past storage (${v.storageHistory.length})</summary><ul class="list compact">${v.storageHistory.slice().reverse().map((h) => `<li class="row-item"><span class="grow">${fmtDate(h.since)} → ${fmtDate(h.until)}</span><span class="muted small">${Math.round((new Date(h.until) - new Date(h.since)) / 864e5)} days</span></li>`).join('')}</ul></details>` : ''}
    </section>
    ${card('winter')}${card('summer')}
    <section class="card"><h3>Reminders</h3>
      <label class="row-item"><span class="grow">Seasonal reminders<div class="muted small">Shows the checklist on the Health tab from the reminder date, and sends a phone notification that day if notifications are on.</div></span><input type="checkbox" data-sp="enabled" ${data.prefs.enabled ? 'checked' : ''}></label>
      <div class="grid2"><label>Winter prep on<input type="text" data-sp="winter" value="${data.prefs.winter}" pattern="\\d{2}-\\d{2}" placeholder="MM-DD"></label><label>Summer prep on<input type="text" data-sp="summer" value="${data.prefs.summer}" pattern="\\d{2}-\\d{2}" placeholder="MM-DD"></label></div>
      <label>Storage check every (days)<input type="number" data-sp="storageCheckDays" value="${data.prefs.storageCheckDays}"></label>
    </section>`;

  el.onclick = async (e) => {
    const hv = e.target.closest('[data-hview]');
    if (hv) { app.healthView = hv.dataset.hview; return app.renderPanel(); }
    const s = e.target.closest('[data-season-start]');
    if (s) return openChecklist(app, s.dataset.seasonStart);
    if (e.target.closest('[data-act="st-check"]')) { await storageChecked(v); toast('Noted'); return app.refresh(); }
  };
  el.querySelectorAll('[data-sp]').forEach((inp) => inp.addEventListener('change', async () => {
    const d = await loadSeasonal(v.id);
    const k = inp.dataset.sp;
    let val = inp.type === 'checkbox' ? inp.checked : inp.type === 'number' ? Math.max(7, +inp.value || 30) : inp.value.trim();
    if ((k === 'winter' || k === 'summer') && !/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(val)) { toast('Use MM-DD, e.g. 11-01'); return; }
    d.prefs[k] = val;
    await saveSeasonal(v.id, d);
    toast('Saved');
    await app.refresh();
  }));
}

export async function openChecklist(app, kind) {
  const st = app.st, v = st.vehicle;
  const c = CHECKLISTS[kind];
  const data = await loadSeasonal(v.id);
  let run = data.runs.find((r) => r.kind === kind && !r.completedAt);
  if (!run) run = { id: Date.now(), kind, season: seasonKey(kind), startedAt: new Date().toISOString(), done: [], notes: '' };
  const byKey = new Map(st.parts.map((p) => [p.key, p]));
  const pnames = (keys) => keys.map((k) => byKey.get(k)?.name).filter(Boolean);
  const finishLabel = kind === 'storage' ? 'Finish and start storage' : kind === 'unstorage' ? 'Finish and end storage' : 'Finish';
  modal(`${c.icon} ${c.label}`, `<form class="form checklist">
    <p class="muted small">${esc(c.when)}. Tick what you've done; you can save and come back.</p>
    <ul class="list check-items">${c.items.map((it) => { const names = pnames(it.parts); return `<li><label class="row-item"><input type="checkbox" name="i_${it.id}" ${run.done.includes(it.id) ? 'checked' : ''}><span class="grow">${esc(it.text)}${it.tip ? `<div class="muted small">${esc(it.tip)}</div>` : ''}${names.length ? `<div class="muted small">Parts: ${esc(names.slice(0, 4).join(', '))}${names.length > 4 ? ` +${names.length - 4}` : ''}</div>` : ''}</span></label></li>`; }).join('')}</ul>
    <label>Notes<textarea name="notes" rows="2">${esc(run.notes || '')}</textarea></label>
    ${kind === 'unstorage' || kind === 'storage' ? '' : '<label class="row-item"><input type="checkbox" name="logInspect" checked><span class="grow">Log an inspection for the checked parts<div class="muted small">Resets their "inspect every" intervals.</div></span></label>'}
    <div class="row end"><button class="btn" type="submit" name="save" value="1">Save progress</button><button class="btn primary" type="submit" name="finish" value="1">${finishLabel}</button></div></form>`, {
    wide: true,
    onMount: (wrap) => {
      // FormData doesn't include which submit button was used: remember it.
      wrap.querySelectorAll('button[type=submit]').forEach((b) => b.addEventListener('click', () => { wrap.dataset.which = b.name; }));
    },
    onSubmit: async (fd, form) => {
      const which = form.closest('.modal-wrap').dataset.which || 'save';
      run.done = c.items.filter((it) => fd.get(`i_${it.id}`)).map((it) => it.id);
      run.notes = fd.get('notes').trim();
      const fresh = await loadSeasonal(v.id);
      if (which === 'finish') {
        run.completedAt = new Date().toISOString();
        run.miles = v.odometer ?? null;
        const checkedParts = [...new Set(c.items.filter((it) => run.done.includes(it.id)).flatMap((it) => it.parts).map((k) => byKey.get(k)?.id).filter(Boolean))];
        if (fd.get('logInspect') && checkedParts.length) {
          await saveService({ vehicleId: v.id, date: todayISO(), miles: v.odometer, title: c.label, type: 'Inspection', partIds: checkedParts, cost: null, notes: [`${run.done.length}/${c.items.length} checks done`, run.notes].filter(Boolean).join('. '), resolveFlags: false });
        }
        if (kind === 'storage') await enterStorage(v, { notes: run.notes });
        if (kind === 'unstorage') await exitStorage(v);
      }
      fresh.runs = [...fresh.runs.filter((r) => r.id !== run.id), run].slice(-40);
      await saveSeasonal(v.id, fresh);
      toast(which === 'finish' ? `${c.label} done` : 'Saved');
      await app.refresh();
    },
  });
}
