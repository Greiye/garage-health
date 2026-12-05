// Read-only sharing for a mechanic.
//  1. Share link: the shop sheet, service history and photos, encrypted with
//     AES-GCM and stored as a secret GitHub gist. The key is only in the link's
//     #fragment. The viewer page (share.html on GitHub Pages) decrypts it in the
//     browser. Nothing in it can be edited; revoke = delete the gist.
//  2. Share file: the same sheet as one self-contained HTML file (works offline,
//     send by text, email or USB).
import { db, getSetting, setSetting } from './db.js';
import { buildHandoff } from './handoff.js';
import { encryptJson, newKey } from '../share/crypto.js';
import { sheetDocument } from '../share/render.js';
import { getConfig as getSyncConfig } from '../sync/githubSync.js';

export const VIEWER_URL = 'https://greiye.github.io/garage-health/share.html';
const CHUNK = 900_000; // gist API returns file contents inline up to 1 MB each

const toDataURL = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });

async function shrinkImage(blob, maxPx) {
  try {
    const bmp = await createImageBitmap(blob);
    const s = Math.min(1, maxPx / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    return c.toDataURL('image/jpeg', 0.72);
  } catch { return blob.size < 1.5e6 ? toDataURL(blob) : null; }
}

// Media for the share: photos downscaled; audio/video only under a size cap.
export async function collectMedia(st, h, { maxPx = 1280, maxClip = 4e6, video = true, budget = 20e6 } = {}) {
  const atts = await db.attachments.where({ vehicleId: st.vehicle.id }).toArray();
  const svc = new Set(h.services.map((s) => s.id));
  const sym = new Set(h.symptoms.map((s) => s.id));
  const media = {};
  const mediaRefs = {};
  let used = 0;
  let skipped = 0;
  for (const a of atts) {
    let ref = null;
    if (a.serviceId != null && svc.has(a.serviceId)) ref = `service:${a.serviceId}`;
    else if (a.symptomId != null && sym.has(a.symptomId)) ref = `symptom:${a.symptomId}`;
    else if (a.kind === 'belt') ref = 'belt';
    if (!ref || !(a.blob instanceof Blob)) continue;
    const type = a.type || a.blob.type || '';
    let data = null;
    if (type.startsWith('image/')) data = await shrinkImage(a.blob, maxPx);
    else if ((type.startsWith('audio/') || (video && type.startsWith('video/'))) && a.blob.size <= maxClip) data = await toDataURL(a.blob);
    else if (type === 'application/pdf' && a.blob.size <= 1.5e6) data = await toDataURL(a.blob);
    if (!data || used + data.length > budget) { skipped++; continue; }
    used += data.length;
    media[a.id] = { type: data.slice(5, data.indexOf(';')) || type, name: a.name || '', data };
    (mediaRefs[ref] ||= []).push(a.id);
  }
  return { media, mediaRefs, skipped };
}

export async function buildSharePayload(st, { note = '', link = true } = {}) {
  const h = await buildHandoff(st, { note, servicesN: Infinity, sessionsN: 12 });
  const m = await collectMedia(st, h, link ? { maxPx: 1280, maxClip: 3e6, video: false, budget: 12e6 } : { maxPx: 1600, maxClip: 25e6, video: true, budget: 80e6 });
  return { app: 'garage-health-share', v: 1, h, media: m.media, mediaRefs: m.mediaRefs, skipped: m.skipped };
}

export async function shareFile(st, opts) {
  const p = await buildSharePayload(st, { ...opts, link: false });
  const html = sheetDocument(p.h, { media: p.media, mediaRefs: p.mediaRefs });
  return { blob: new Blob([html], { type: 'text/html' }), skipped: p.skipped };
}

// ---------- share links (secret gists) ----------
const sharesKey = (vid) => `shares:${vid}`;
export const listShares = (vid) => getSetting(sharesKey(vid), []);

export async function shareToken() {
  const own = await getSetting('shareToken');
  if (own) return own;
  return (await getSyncConfig())?.token || null;
}
export const saveShareToken = (t) => setSetting('shareToken', t || null);

async function gist(method, path, token, body) {
  const r = await fetch(`https://api.github.com/gists${path}`, {
    method, cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 404 && method === 'DELETE') return null;
  if (!r.ok) {
    const msg = (await r.json().catch(() => ({}))).message || r.statusText;
    if (r.status === 401 || r.status === 403 || r.status === 404) throw new Error(`GitHub refused the gist (${r.status} ${msg}). The token needs the account permission "Gists: Read and write" (fine-grained) or the "gist" scope (classic).`);
    throw new Error(`GitHub ${r.status}: ${msg}`);
  }
  return r.status === 204 ? null : r.json();
}

function chunkFiles(text) {
  const files = {};
  const n = Math.max(1, Math.ceil(text.length / CHUNK));
  for (let i = 0; i < n; i++) files[`part-${String(i).padStart(3, '0')}.txt`] = { content: text.slice(i * CHUNK, (i + 1) * CHUNK) };
  return files;
}

export const linkFor = (s) => `${VIEWER_URL}#g=${s.id}&k=${s.key}`;

// Create a new link, or refresh an existing one with current data (same URL).
export async function publishShare(st, { note = '', share = null } = {}) {
  const token = await shareToken();
  if (!token) throw new Error('Add a GitHub token with Gists permission first.');
  const key = share?.key || newKey();
  const payload = await buildSharePayload(st, { note, link: true });
  const text = await encryptJson({ app: payload.app, v: payload.v, h: payload.h, media: payload.media, mediaRefs: payload.mediaRefs }, key);
  const files = chunkFiles(text);
  const vid = st.vehicle.id;
  let list = await listShares(vid);
  let row;
  if (share) {
    // Drop chunk files that no longer exist (payload got smaller).
    const cur = await gist('GET', `/${share.id}`, token);
    for (const name of Object.keys(cur.files || {})) if (!files[name]) files[name] = null;
    await gist('PATCH', `/${share.id}`, token, { files });
    row = { ...share, updatedAt: new Date().toISOString(), bytes: text.length, note };
    list = list.map((s) => (s.id === share.id ? row : s));
  } else {
    const g = await gist('POST', '', token, { description: 'Garage Health shared vehicle sheet (encrypted)', public: false, files });
    row = { id: g.id, key, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), bytes: text.length, note };
    list = [...list, row];
  }
  await setSetting(sharesKey(vid), list);
  return { share: row, skipped: payload.skipped };
}

export async function revokeShare(vid, share) {
  const token = await shareToken();
  if (!token) throw new Error('No GitHub token on this device.');
  await gist('DELETE', `/${share.id}`, token);
  await setSetting(sharesKey(vid), (await listShares(vid)).filter((s) => s.id !== share.id));
}
