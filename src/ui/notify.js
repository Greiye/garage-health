// Due-item notifications. Android: local notifications, including ones
// scheduled ahead for date-based due items, so they fire with the app closed.
// PC/browser: the Notification API, only while the app is open.
// Mileage-based items can't be predicted exactly, so those are checked each
// time the app opens (and after OBD sessions update the odometer).
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { getSetting, setSetting } from '../data/db.js';
import { buildTasks, milesPerMonth } from './scheduleView.js';
import { CHECKLISTS, nextDate } from '../data/seasonal.js';

const native = () => Capacitor.isNativePlatform();
const KEY = 'notify';
export const getNotifySettings = async () => ({ enabled: false, soonMiles: 500, hour: 9, ...(await getSetting(KEY, {})) });
export const setNotifySettings = (s) => setSetting(KEY, s);

export async function requestPermission() {
  if (native()) return (await LocalNotifications.requestPermissions()).display === 'granted';
  if (!('Notification' in window)) return false;
  return (await Notification.requestPermission()) === 'granted';
}

async function show(id, title, body) {
  if (native()) return LocalNotifications.schedule({ notifications: [{ id, title, body, extra: { tab: 'health' } }] });
  if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body, tag: `gh-${id}` });
}

// Notification ids: 1-999 immediate summary per vehicle, 1000+ scheduled.
const idFor = (vid, n) => 1000 + vid * 200 + n;

// What's overdue now, and what's due within soonMiles or 30 days.
export function dueSummary(st, tasks, soonMiles = 500) {
  const real = tasks.filter((t) => t.kind !== 'life');
  const overdue = real.filter((t) => t.status === 'overdue' && t.kind === 'service');
  const inspect = real.filter((t) => t.status === 'overdue' && t.kind === 'inspect');
  const soon = real.filter((t) => t.status === 'soon' || (t.status !== 'overdue' && t.milesLeft != null && t.milesLeft <= soonMiles));
  return { overdue, inspect, soon };
}

export async function checkNotifications(app, { force = false } = {}) {
  const s = await getNotifySettings();
  if (!s.enabled || !app.st) return null;
  const st = app.st, vid = st.vehicle.id;
  const tasks = buildTasks(st, await milesPerMonth(vid));
  const d = dueSummary(st, tasks, s.soonMiles);
  const stored = !!st.vehicle.storage;
  const names = (list) => [...new Set(list.map((t) => t.part.name))];
  // Immediate summary when the set of due items changed since the last one.
  const sig = JSON.stringify([names(d.overdue), names(d.inspect), names(d.soon)]);
  const last = await getSetting(`notifySig:${vid}`, '');
  // In storage: no overdue summary (the car isn't being driven), unless asked.
  if (force || (!stored && sig !== last && (d.overdue.length || d.soon.length || d.inspect.length))) {
    const parts = [];
    if (d.overdue.length) parts.push(`Overdue: ${names(d.overdue).slice(0, 4).join(', ')}${d.overdue.length > 4 ? ` +${d.overdue.length - 4}` : ''}`);
    if (d.soon.length) parts.push(`Due soon: ${names(d.soon).slice(0, 4).join(', ')}${d.soon.length > 4 ? ` +${d.soon.length - 4}` : ''}`);
    if (d.inspect.length) parts.push(`${d.inspect.length} inspection${d.inspect.length > 1 ? 's' : ''} due`);
    await show(vid, `${st.vehicle.name}: maintenance`, parts.join(' · ') || 'Nothing due right now.');
    await setSetting(`notifySig:${vid}`, sig);
  }
  // Android: schedule future date-based due items (up to 60) at the chosen hour.
  if (native()) {
    const pending = (await LocalNotifications.getPending()).notifications.filter((n) => n.id >= idFor(vid, 0) && n.id < idFor(vid, 200));
    if (pending.length) await LocalNotifications.cancel({ notifications: pending.map((n) => ({ id: n.id })) });
    const now = Date.now();
    const future = tasks.filter((t) => t.kind !== 'life' && t.when && t.when.getTime() > now && t.status !== 'overdue' && !(stored && t.dueDate == null)).slice(0, 60);
    const notifications = future.map((t, i) => {
      const at = new Date(t.when); at.setHours(s.hour, 0, 0, 0);
      return { id: idFor(vid, i), title: `${st.vehicle.name}: ${t.part.name}`, body: t.kind === 'inspect' ? `Inspection due${t.what ? `: ${t.what}` : ''}` : 'Service due', schedule: { at, allowWhileIdle: true }, extra: { partId: t.part.id } };
    }).filter((n) => n.schedule.at.getTime() > now);
    notifications.push(...seasonalNotifications(st, s.hour, now));
    if (notifications.length) await LocalNotifications.schedule({ notifications });
    return { ...d, scheduled: notifications.length };
  }
  return { ...d, scheduled: 0 };
}

// Seasonal prep reminders (ids n=190/191) and the storage battery/tire check (192).
function seasonalNotifications(st, hour, now) {
  const vid = st.vehicle.id, sea = st.seasonal;
  const out = [];
  const at = (iso) => { const d = new Date(iso + 'T12:00:00'); d.setHours(hour, 0, 0, 0); return d; };
  if (sea?.prefs.enabled && !st.vehicle.storage) {
    ['winter', 'summer'].forEach((k, i) => out.push({ id: idFor(vid, 190 + i), title: `${st.vehicle.name}: ${CHECKLISTS[k].label}`, body: `${CHECKLISTS[k].when}. ${CHECKLISTS[k].items.length} checks.`, schedule: { at: at(nextDate(sea.prefs[k])), allowWhileIdle: true }, extra: { tab: 'seasonal' } }));
  }
  if (st.vehicle.storage) {
    const days = sea?.prefs.storageCheckDays || 30;
    const d = new Date(new Date((st.vehicle.storage.lastCheck || st.vehicle.storage.since) + 'T12:00:00').getTime() + days * 864e5).toISOString().slice(0, 10);
    out.push({ id: idFor(vid, 192), title: `${st.vehicle.name}: storage check`, body: 'Check the battery tender and tire pressure, look for rodents.', schedule: { at: at(d), allowWhileIdle: true }, extra: { tab: 'seasonal' } });
  }
  return out.filter((n) => n.schedule.at.getTime() > now);
}

// Tapping a notification opens the part (or the Health tab).
export function initNotificationTaps(app) {
  if (!native()) return;
  LocalNotifications.addListener('localNotificationActionPerformed', (e) => {
    const pid = e.notification?.extra?.partId;
    if (pid && app.st) app.openPart(pid);
    else { if (e.notification?.extra?.tab === 'seasonal') app.healthView = 'seasonal'; app.showTab?.('health'); }
  }).catch(() => {});
}
