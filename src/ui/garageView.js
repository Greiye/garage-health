import { getCustomModel, saveCustomModel, removeCustomModel, placeholderFor } from '../scene/customModel.js';
import { syncCardHTML, onSyncClick, openSyncSetup } from './syncView.js';
import { db, setSetting, getSetting, exportBackup, importBackupData, todayISO } from '../data/db.js';
import { encryptBackup, decryptBackup, isEncrypted } from '../data/backupCrypto.js';
import { widgetPreviewHTML } from './widget.js';
import { warrantyStatus, warrantyText } from '../data/records.js';
import { decodeVin, VIN_RE } from '../data/nhtsa.js';
import { getNotifySettings, setNotifySettings, requestPermission, checkNotifications } from './notify.js';
import { createVehicle, applyOptions, setOdometer } from '../data/repo.js';
import { PRESETS, OPTION_FIELDS, SYSTEMS } from '../data/templates.js';
import { exportServicesCsv, exportPartsCsv, exportTiresCsv, exportCostsCsv } from './csvExport.js';
import { esc, fmtMi, fmtDate, modal, toast, confirmDialog, download, num } from './util.js';
import { getKeepScreenOn, setKeepScreenOn } from './display.js';

export async function renderGarage(app, el) {
  const vehicles = await db.vehicles.toArray();
  const v = app.st.vehicle;
  const odo = (await db.odometer.where({ vehicleId: v.id }).toArray()).sort((a, b) => (a.date < b.date ? 1 : -1));
  const hidden = app.st.allParts.filter((p) => p.hidden);
  const syncCard = await syncCardHTML();
  const cm = await getCustomModel(v.id).catch(() => null);
  const keepOn = await getKeepScreenOn();
  const ns = await getNotifySettings();
  const obdOdo = await getSetting('obdOdometer', true);
  const backupPass = await getSetting('backupPass', null);
  const lastBackup = await getSetting('lastBackup', null);
  const warranties = app.st.parts.map((p) => ({ p, c: app.st.component.get(p.id) })).map((x) => ({ ...x, w: warrantyStatus(x.c, v.odometer) })).filter((x) => x.w);
  const activeW = warranties.filter((x) => x.w.active !== false);
  el.innerHTML = `
  <section class="card"><div class="sec-head"><h3>Vehicles</h3><button class="btn small primary" data-act="add">Add vehicle</button></div>
    <ul class="list">${vehicles.map((x) => `<li class="row-item ${x.id === v.id ? 'current' : ''}" data-vehicle="${x.id}"><span class="swatch" style="background:${esc(x.bodyColor)}"></span><div class="grow"><div>${esc(x.name)}</div><div class="muted small">${esc([x.engine, x.transmission].filter(Boolean).join(' · '))} · ${fmtMi(x.odometer)}</div></div>${x.id === v.id ? '<span class="muted small">current</span>' : '<span>›</span>'}</li>`).join('')}</ul>
  </section>

  <section class="card"><div class="sec-head"><h3>${esc(v.name)}</h3><button class="btn small" data-act="edit">Edit</button></div>
    <dl class="kv">${[['Year', v.year], ['Make', v.make], ['Model', v.model], ['Trim', v.trim], ['Engine', v.engine], ['Transmission', v.transmission], ['VIN', v.vin], ['Odometer', fmtMi(v.odometer)]].filter(([, x]) => x).map(([k, x]) => `<dt>${k}</dt><dd>${esc(x)}</dd>`).join('')}</dl>
    <details class="small"><summary>Configuration (decides which parts exist)</summary><dl class="kv">${OPTION_FIELDS.map(([k, label]) => `<dt>${label}</dt><dd>${esc(String(v.options?.[k]))}</dd>`).join('')}</dl></details>
  </section>

  <section class="card"><h3>3D model</h3>
    <p class="small">${cm ? `Using <b>${esc(cm.name)}</b> (${(cm.size / 1048576).toFixed(1)} MB). Wheels show tire health, calipers show brake health; tap X-ray to see every other part inside.` : placeholderFor(v) ? 'Using the placeholder Mustang model until you import your own.' : 'Using the built-in model.'}</p>
    <p class="muted small">Load your own .glb model for this vehicle. It's saved on this device only: not synced, not in backups, so import it on each device. Front, size and wheels are fitted automatically.</p>
    <div class="actions"><label class="btn file-btn">${cm ? 'Replace model' : 'Use my own 3D model'}<input type="file" accept=".glb,model/gltf-binary,application/octet-stream" data-model hidden></label>${cm ? `<button class="btn" data-act="model-reset">${placeholderFor(v) ? 'Use placeholder model' : 'Use built-in model'}</button>` : ''}</div>
  </section>

  <section class="card"><h3>Display</h3>
    <label class="row-item"><span class="grow">Keep screen on<div class="muted small">Stops the screen from sleeping while the app is open. Only applies while this app is on screen; this device only.</div></span><input type="checkbox" data-keep-on ${keepOn ? 'checked' : ''}></label>
  </section>

  <section class="card"><h3>Notifications</h3>
    <label class="row-item"><span class="grow">Remind me about due maintenance<div class="muted small">${window.Capacitor?.isNativePlatform?.() ? 'Phone notifications for overdue items when you open the app, plus reminders scheduled ahead for date-based items (they fire with the app closed).' : 'Browser notifications while the app is open. Install the Android app for reminders with the app closed.'}</div></span><input type="checkbox" data-notify ${ns.enabled ? 'checked' : ''}></label>
    ${ns.enabled ? `<div class="grid2"><label>Warn when due within (mi)<input type="number" data-notify-miles value="${ns.soonMiles}"></label><label>Reminder time<select data-notify-hour>${[7, 8, 9, 12, 17, 19].map((h) => `<option value="${h}" ${h === ns.hour ? 'selected' : ''}>${h}:00</option>`).join('')}</select></label></div>
    <div class="actions"><button class="btn small" data-act="notify-test">Send summary now</button></div>` : ''}
  </section>

  <section class="card"><div class="sec-head"><h3>Warranties</h3><span class="muted small">${activeW.length} active</span></div>
    ${warranties.length ? `<ul class="list compact">${warranties.sort((a, b) => (b.w.active === true) - (a.w.active === true) || (a.w.daysLeft ?? 1e9) - (b.w.daysLeft ?? 1e9)).map(({ p, w }) => `<li class="row-item" data-part="${p.id}"><span class="dot lv-${w.active === false ? 'unknown' : w.soon ? 'yellow' : 'green'}"></span><div class="grow"><div>${esc(p.name)}</div><div class="muted small">${esc(warrantyText(w))}</div></div><span>›</span></li>`).join('')}</ul>` : '<p class="muted small">No warranties recorded. When you install a part, fill in Warranty (months / miles / lifetime) and attach the receipt in the service entry.</p>'}
  </section>

  <section class="card"><div class="sec-head"><h3>Odometer</h3><button class="btn small" data-act="odo">Update</button></div>
    <label class="row-item"><span class="grow">Update from OBD drives<div class="muted small">Adds the distance from the speed readings of each recorded live session.</div></span><input type="checkbox" data-obd-odo ${obdOdo ? 'checked' : ''}></label>
    <ul class="list compact">${odo.slice(0, 8).map((o) => `<li class="row-item"><span class="grow">${fmtDate(o.date)}</span><span>${fmtMi(o.miles)}</span><span class="muted small">${esc(o.source)}</span></li>`).join('')}</ul>
  </section>

  <section class="card"><div class="sec-head"><h3>Parts</h3><button class="btn small" data-act="custom">Add custom part</button></div>
    <p class="muted small">${app.st.parts.length} tracked parts. Edit any part's intervals from its page.</p>
    ${hidden.length ? `<details class="small"><summary>Hidden parts (${hidden.length})</summary><ul class="list compact">${hidden.map((p) => `<li class="row-item"><span class="grow">${esc(p.name)}</span><button class="btn small" data-unhide="${p.id}">Restore</button></li>`).join('')}</ul></details>` : ''}
  </section>

  ${syncCard}
  <section class="card"><div class="sec-head"><h3>Backup</h3><span class="muted small">${lastBackup ? `last ${fmtDate(lastBackup.slice(0, 10))}` : 'never on this device'}</span></div>
    <p class="muted small">A full backup of every vehicle, including photos and receipts, in one file you keep (Drive, USB, email). Separate from GitHub sync. Encrypted backups need the passphrase to restore; if you lose it, the file can't be opened.</p>
    <div class="actions"><button class="btn primary" data-act="export-enc">${backupPass ? 'Encrypted backup (one tap)' : 'Encrypted backup'}</button><label class="btn file-btn">Restore backup<input type="file" accept="application/json,.json,.ghbk" data-import hidden></label><button class="btn small" data-act="export">Plain backup (not encrypted)</button></div>
    ${backupPass ? '<div class="row-item small"><span class="grow muted">Passphrase saved on this device for one-tap backups.</span><button class="btn small" data-act="forget-pass">Forget it</button></div>' : ''}
  </section>
  <section class="card"><h3>Home screen widget</h3>
    <p class="muted small">${window.Capacitor?.isNativePlatform?.() ? 'Long-press the home screen, tap Widgets, find Garage Health and drag it out.' : 'In the Android app: long-press the home screen, Widgets, Garage Health.'} It shows the next service due and active warnings, and updates whenever the app opens or you log something.</p>
    ${widgetPreviewHTML(app)}
  </section>
  <section class="card"><h3>Export CSV</h3>
    <p class="muted small">Spreadsheets for Excel or Google Sheets. OBD sessions and inspections export from their own screens.</p>
    <div class="actions"><button class="btn" data-csv-x="services">Service log</button><button class="btn" data-csv-x="parts">Parts & health</button><button class="btn" data-csv-x="tires">Tires</button><button class="btn" data-csv-x="costs">Costs by year</button></div>
  </section>
  <section class="card danger-zone"><button class="btn danger small" data-act="delete">Delete ${esc(v.name)}</button></section>`;

  el.onclick = async (e) => {
    const t = e.target.closest('[data-act],[data-vehicle],[data-unhide],[data-csv-x],[data-sync]');
    if (t?.dataset.sync) return onSyncClick(app, t.dataset.sync, () => renderGarage(app, el));
    if (e.target.matches('[data-keep-on]')) return setKeepScreenOn(e.target.checked);
    if (e.target.matches('[data-sync-obd]')) return onSyncClick(app, e.target.checked ? 'obd-on' : 'obd-off', () => renderGarage(app, el));
    if (e.target.matches('[data-obd-odo]')) return setSetting('obdOdometer', e.target.checked);
    if (e.target.matches('[data-notify]')) {
      const on = e.target.checked && (await requestPermission());
      if (e.target.checked && !on) toast('Notifications are blocked. Allow them in the phone or browser settings.', 5000);
      await setNotifySettings({ ...ns, enabled: on });
      if (on) await checkNotifications(app, { force: true });
      return renderGarage(app, el);
    }
    const pp = e.target.closest('li[data-part]');
    if (pp) return app.openPart(+pp.dataset.part);
    if (!t) return;
    if (t.dataset.vehicle) { await setSetting('currentVehicle', +t.dataset.vehicle); return app.loadVehicle(+t.dataset.vehicle); }
    if (t.dataset.unhide) { await db.parts.update(+t.dataset.unhide, { hidden: false, userHidden: false }); return app.refresh(); }
    if (t.dataset.csvX) return ({ services: exportServicesCsv, parts: exportPartsCsv, tires: exportTiresCsv, costs: exportCostsCsv })[t.dataset.csvX](app.st);
    const a = t.dataset.act;
    if (a === 'add') openVehicleWizard(app);
    if (a === 'edit') openVehicleEdit(app);
    if (a === 'odo') openOdometer(app);
    if (a === 'notify-test') { const r = await checkNotifications(app, { force: true }); toast(r ? `Sent. ${r.scheduled ? `${r.scheduled} reminders scheduled.` : ''}` : 'Notifications are off'); }
    if (a === 'model-reset') { await removeCustomModel(v.id); app.viewer.setVehicle(v.options, v.bodyColor, v); toast('Built-in model'); return renderGarage(app, el); }
    if (a === 'custom') openCustomPart(app);
    if (a === 'export') { download(await exportBackup(), `garage-health-backup-${todayISO()}.json`); await setSetting('lastBackup', new Date().toISOString()); toast('Backup exported'); }
    if (a === 'export-enc') {
      if (backupPass) { await exportEncrypted(backupPass); return renderGarage(app, el); }
      return openEncryptedExport(() => renderGarage(app, el));
    }
    if (a === 'forget-pass') { await setSetting('backupPass', null); toast('Passphrase forgotten'); return renderGarage(app, el); }
    if (a === 'delete') {
      if (!(await confirmDialog(`Delete ${v.name} and all of its history, photos and receipts? Export a backup first if unsure.`, 'Delete vehicle'))) return;
      for (const t2 of ['parts', 'components', 'services', 'attachments', 'flags', 'obdSessions', 'dtcs', 'odometer', 'topups', 'fuel']) await db[t2].where({ vehicleId: v.id }).delete();
      await db.vehicles.delete(v.id);
      const next = await db.vehicles.toCollection().first();
      if (next) app.loadVehicle(next.id); else location.reload();
    }
  };
  el.querySelector('[data-notify-miles]')?.addEventListener('change', async (e) => setNotifySettings({ ...ns, soonMiles: +e.target.value || 500 }));
  el.querySelector('[data-notify-hour]')?.addEventListener('change', async (e) => { await setNotifySettings({ ...ns, hour: +e.target.value }); checkNotifications(app); });
  el.querySelector('[data-model]').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    toast('Loading model…');
    try {
      await saveCustomModel(v.id, f);
      app.viewer.setVehicle(v.options, v.bodyColor, v);
      toast(`3D model saved on this device (${(f.size / 1048576).toFixed(1)} MB)`);
    } catch (err) { toast(err.message, 6000); }
    renderGarage(app, el);
  };
  el.querySelector('[data-import]').onchange = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    let data;
    try { data = JSON.parse(await f.text()); } catch { return toast('Not a Garage Health backup file', 5000); }
    const restore = async (plain) => {
      if (!(await confirmDialog(`Restoring replaces everything on this device with the backup${plain.exportedAt ? ` from ${fmtDate(plain.exportedAt.slice(0, 10))}` : ''}. Continue?`, 'Restore'))) return;
      try { await importBackupData(plain); toast('Backup restored'); location.reload(); } catch (err) { toast(err.message, 6000); }
    };
    if (!isEncrypted(data)) return restore(data);
    modal('Encrypted backup', `<form class="form"><p class="muted small">Backup made ${esc(fmtDate(data.createdAt?.slice(0, 10)))}. Enter its passphrase.</p>
      <label>Passphrase<input type="password" name="pass" autocomplete="current-password" required></label>
      <div class="row end"><button class="btn" type="button" data-close>Cancel</button><button class="btn primary" type="submit">Unlock</button></div></form>`, {
      onSubmit: async (fd) => {
        const plain = await decryptBackup(data, fd.get('pass'));
        setTimeout(() => restore(plain), 0);
      },
    });
  };
}

async function exportEncrypted(pass) {
  toast('Encrypting backup…');
  const blob = await encryptBackup(await exportBackup(), pass);
  await download(blob, `garage-health-${todayISO()}.ghbk`);
  await setSetting('lastBackup', new Date().toISOString());
  toast(`Encrypted backup saved (${(blob.size / 1048576).toFixed(1)} MB)`);
}

function openEncryptedExport(after) {
  modal('Encrypted backup', `<form class="form">
    <p class="muted small">Pick a passphrase you won't forget. Nobody (including GitHub or Google) can open the file without it, and it can't be recovered.</p>
    <label>Passphrase (8+ characters)<input type="password" name="pass" minlength="8" autocomplete="new-password" required></label>
    <label>Repeat it<input type="password" name="pass2" minlength="8" autocomplete="new-password" required></label>
    <label class="row-item"><input type="checkbox" name="remember"><span class="grow">Remember on this device for one-tap backups<div class="muted small">Stored only on this phone/PC, never synced or put in backups.</div></span></label>
    <div class="row end"><button class="btn" type="button" data-close>Cancel</button><button class="btn primary" type="submit">Encrypt and save</button></div></form>`, {
    onSubmit: async (fd) => {
      const pass = fd.get('pass');
      if (pass !== fd.get('pass2')) { toast("Passphrases don't match"); return false; }
      if (fd.get('remember')) await setSetting('backupPass', pass);
      await exportEncrypted(pass);
      after?.();
    },
  });
}

export function openOdometer(app) {
  const v = app.st.vehicle;
  modal('Update odometer', `<form class="form"><div class="grid2">
    <label>Miles<input type="number" name="miles" value="${v.odometer ?? ''}" required inputmode="numeric" autofocus></label>
    <label>Date<input type="date" name="date" value="${todayISO()}"></label></div>
    <div class="row end"><button class="btn" type="button" data-close>Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`, {
    onSubmit: async (fd) => {
      const m = +fd.get('miles');
      if (v.odometer != null && m < v.odometer && !(await confirmDialog(`${m.toLocaleString()} is lower than the current ${v.odometer.toLocaleString()}. Save anyway as a history entry?`, 'Save'))) return false;
      await setOdometer(v.id, m, fd.get('date'));
      await app.refresh();
    },
  });
}

function optionInputs(opts) {
  return `<div class="grid3">${OPTION_FIELDS.map(([k, label, values]) => `<label>${label}<select name="opt_${k}">${values.map((x) => `<option value="${x}" ${String(opts[k]) === String(x) ? 'selected' : ''}>${x}</option>`).join('')}</select></label>`).join('')}</div>`;
}
function readOptions(fd, base) {
  const o = { ...base };
  for (const [k, , values] of OPTION_FIELDS) {
    const raw = fd.get(`opt_${k}`);
    const match = values.find((x) => String(x) === raw);
    if (match !== undefined) o[k] = match;
  }
  return o;
}
const vehicleFields = (v) => `<div class="grid3">
  <label>Year<input name="year" type="number" value="${esc(v.year ?? '')}"></label>
  <label>Make<input name="make" value="${esc(v.make ?? '')}"></label>
  <label>Model<input name="model" value="${esc(v.model ?? '')}"></label>
  <label>Trim<input name="trim" value="${esc(v.trim ?? '')}"></label>
  <label>Engine<input name="engine" value="${esc(v.engine ?? '')}"></label>
  <label>Transmission<input name="transmission" value="${esc(v.transmission ?? '')}"></label>
  <label>VIN<span class="row"><input name="vin" value="${esc(v.vin ?? '')}" maxlength="17" class="grow" autocapitalize="characters"><button type="button" class="btn small" data-decode-vin title="Fill in year, make, model, engine and configuration from NHTSA">Decode</button></span></label>
  <label>Body color<input name="bodyColor" type="color" value="${esc(v.bodyColor || '#888888')}"></label>
  <label>Nickname<input name="name" value="${esc(v.name ?? '')}" placeholder="optional"></label></div>`;
const readVehicle = (fd) => ({ year: num(fd.get('year')), make: fd.get('make').trim(), model: fd.get('model').trim(), trim: fd.get('trim').trim(), engine: fd.get('engine').trim(), transmission: fd.get('transmission').trim(), vin: fd.get('vin').trim().toUpperCase(), bodyColor: fd.get('bodyColor') });

export function openVehicleWizard(app, { first = false } = {}) {
  const preset0 = PRESETS[0];
  modal(first ? 'Set up your first vehicle' : 'Add vehicle', `<form class="form">
    <label>Start from<select name="preset">${PRESETS.map((p) => `<option value="${p.id}">${esc(p.label)}</option>`).join('')}</select></label>
    <div data-vfields>${vehicleFields(preset0.vehicle)}</div>
    <div class="grid2"><label>Current odometer (mi)<input type="number" name="odometer" required inputmode="numeric" value="${first ? 180200 : ''}"></label></div>
    <details><summary>Configuration</summary><p class="muted small">Decides which parts exist and how the 3D model is built. Change later in Garage.</p><div data-opts>${optionInputs(preset0.options)}</div></details>
    <div class="row ${first ? 'between' : 'end'}">${first ? '<button class="btn" type="button" data-from-sync>Already using it on another device? Sync from GitHub</button>' : '<button class="btn" type="button" data-close>Cancel</button>'}<button class="btn primary" type="submit">Create</button></div></form>`, {
    wide: true,
    onMount: (root, close) => { hookVinDecode(root); root.querySelector('[data-from-sync]')?.addEventListener('click', () => { close(); openSyncSetup(() => location.reload()); }); root.querySelector('[name=preset]').addEventListener('change', (e) => {
      const p = PRESETS.find((x) => x.id === e.target.value);
      root.querySelector('[data-vfields]').innerHTML = vehicleFields(p.vehicle);
      root.querySelector('[data-opts]').innerHTML = optionInputs(p.options);
    }); },
    onSubmit: async (fd) => {
      const p = PRESETS.find((x) => x.id === fd.get('preset'));
      const vehicle = readVehicle(fd);
      const id = await createVehicle({ presetId: p.id, name: fd.get('name').trim() || undefined, vehicle, options: readOptions(fd, p.options), odometer: num(fd.get('odometer')) });
      await app.loadVehicle(id);
      toast('Vehicle created. Tap any part to add its history.');
    },
  });
}

// Fills the vehicle form from the NHTSA VIN decoder. Only the VIN is sent.
function hookVinDecode(root) {
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-decode-vin]');
    if (!b) return;
    const vin = root.querySelector('[name=vin]').value.trim().toUpperCase();
    if (!VIN_RE.test(vin)) return toast('Enter the full 17-character VIN first', 4000);
    b.disabled = true; b.textContent = '…';
    try {
      const r = await decodeVin(vin);
      for (const [k, val] of Object.entries(r.vehicle)) { const i = root.querySelector(`[name=${k}]`); if (i && val != null && val !== '') i.value = val; }
      const set = [];
      for (const [k, val] of Object.entries(r.options)) { const sel = root.querySelector(`[name=opt_${k}]`); if (sel && [...sel.options].some((o) => o.value === String(val))) { if (sel.value !== String(val)) set.push(k); sel.value = String(val); } }
      toast(r.error ? `Decoded with a warning: ${r.error}` : `Decoded: ${[r.vehicle.year, r.vehicle.make, r.vehicle.model].filter(Boolean).join(' ')}${set.length ? `. Updated ${set.length} configuration setting${set.length > 1 ? 's' : ''}; check them before saving.` : ''}`, 6000);
    } catch (err) { toast(`VIN decode failed: ${err.message}`, 6000); }
    b.disabled = false; b.textContent = 'Decode';
  });
}

function openVehicleEdit(app) {
  const v = app.st.vehicle;
  modal(`Edit ${v.name}`, `<form class="form">${vehicleFields(v)}
    <details><summary>Configuration</summary><p class="muted small">Parts that no longer apply are hidden, not deleted.</p>${optionInputs(v.options)}</details>
    <div class="row end"><button class="btn" type="button" data-close>Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`, {
    wide: true,
    onMount: (root) => hookVinDecode(root),
    onSubmit: async (fd) => {
      const upd = readVehicle(fd);
      upd.name = fd.get('name').trim() || [upd.year, upd.make, upd.model].filter(Boolean).join(' ') || v.name;
      await db.vehicles.update(v.id, upd);
      const opts = readOptions(fd, v.options);
      if (JSON.stringify(opts) !== JSON.stringify(v.options)) await applyOptions(v.id, opts);
      await app.loadVehicle(v.id);
    },
  });
}

function openCustomPart(app) {
  const slots = [...app.viewer.model.slots.keys()].sort();
  modal('Add custom part', `<form class="form">
    <label>Name<input name="name" required placeholder="Aftermarket clutch quadrant, catch can, coilovers…"></label>
    <div class="grid2"><label>System<select name="system">${SYSTEMS.map((s) => `<option>${s}</option>`).join('')}</select></label>
    <label>Show on 3D model at<select name="slot">${slots.map((s) => `<option value="${s}">${esc(app.viewer.label(s))} (${s})</option>`).join('')}</select></label>
    <label>Interval (miles)<input type="number" name="im"></label><label>Interval (months)<input type="number" name="mo"></label>
    <label>Max age (months)<input type="number" name="age"></label></div>
    <div class="row end"><button class="btn" type="button" data-close>Cancel</button><button class="btn primary" type="submit">Add</button></div></form>`, {
    onSubmit: async (fd) => {
      await db.parts.add({ vehicleId: app.st.vehicle.id, key: `custom_${Date.now()}`, custom: true, name: fd.get('name').trim(), system: fd.get('system'), slot: fd.get('slot'), im: num(fd.get('im')) || 0, mo: num(fd.get('mo')) || 0, age: num(fd.get('age')) || 0, notes: '' });
      await app.refresh();
    },
  });
}
