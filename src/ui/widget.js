// Android home screen widget data: next service due and active warnings.
// The app pushes a small JSON summary to the native widget (GarageWidgetPlugin)
// every time the vehicle state loads or changes. The Garage tab shows an HTML
// preview built from the same data.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { buildTasks, milesPerMonth } from './scheduleView.js';
import { esc } from './util.js';

const GarageWidget = registerPlugin('GarageWidget');
const fmt = (n) => Math.round(n).toLocaleString();
const mon = (d) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

export function widgetData(st, tasks) {
  const v = st.vehicle;
  const real = tasks.filter((t) => t.kind !== 'life' && t.status !== 'never');
  // Next replacement/service first; inspections only if nothing else is scheduled.
  const t = real.find((x) => x.kind === 'service') || real[0];
  let next = null;
  if (t) {
    const parts = [];
    let level = 'green';
    if (t.status === 'overdue') {
      level = t.kind === 'inspect' ? 'orange' : 'red';
      if (t.milesLeft != null && t.milesLeft <= 0) parts.push(`overdue ${fmt(-t.milesLeft)} mi`);
      else if (t.dueDate) parts.push(`overdue since ${mon(t.dueDate)}`);
      else parts.push('overdue');
    } else {
      if (t.status === 'soon') level = 'orange';
      if (t.milesLeft != null) parts.push(`in ${fmt(t.milesLeft)} mi`);
      if (t.when) parts.push(mon(t.when));
    }
    next = { name: `${t.kind === 'inspect' ? 'Inspect ' : ''}${t.part.name}`, when: parts.join(' · '), level };
  }
  const warn = st.parts.map((p) => ({ p, h: st.health.get(p.id) })).filter((x) => x.h.level === 'red' || x.h.level === 'orange')
    .sort((a, b) => (b.h.level === 'red') - (a.h.level === 'red') || (b.h.frac ?? 0) - (a.h.frac ?? 0));
  return {
    vehicle: v.name,
    odometer: v.odometer != null ? `${fmt(v.odometer)} mi` : '',
    storage: !!v.storage,
    next: v.storage ? { name: `Since ${mon(new Date(v.storage.since + 'T12:00:00'))}`, when: 'Mileage reminders paused', level: 'yellow' } : next,
    warningCount: warn.length,
    warnings: warn.slice(0, 3).map(({ p, h }) => ({ text: `${p.name}: ${h.levelLabel}`, level: h.level })),
    updated: `Updated ${new Date().toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`,
  };
}

export async function pushWidget(app) {
  if (!app.st) return null;
  const data = widgetData(app.st, buildTasks(app.st, await milesPerMonth(app.st.vehicle.id)));
  app.widgetData = data;
  if (!Capacitor.isNativePlatform()) return data;
  try { await GarageWidget.update({ json: JSON.stringify(data) }); } catch (e) { console.warn('widget', e); }
  return data;
}

// Same layout as res/layout/widget_garage.xml.
export function widgetPreviewHTML(app) {
  const d = app.widgetData || (app.st ? widgetData(app.st, buildTasks(app.st, null)) : null);
  if (!d) return '';
  return `<div class="widget-preview" aria-label="Widget preview">
    <div class="wp-top"><b>${esc(d.vehicle)}</b><span class="wp-odo">${esc(d.odometer)}</span></div>
    <div class="wp-lbl">${d.storage ? 'IN STORAGE' : 'NEXT DUE'}</div>
    <div class="wp-next">${esc(d.next?.name || 'Nothing scheduled')}</div>
    <div class="wp-when lv-txt-${esc(d.next?.level || '')}">${esc(d.next?.when || '')}</div>
    <div class="wp-lbl">${d.warnings.length ? `WARNINGS (${d.warningCount})` : 'NO ACTIVE WARNINGS'}</div>
    ${d.warnings.map((w) => `<div class="wp-warn lv-txt-${esc(w.level)}">● ${esc(w.text)}</div>`).join('')}
    <div class="wp-upd">${esc(d.updated)}</div>
  </div><div class="muted small">Preview of the widget with this car's data.</div>`;
}
