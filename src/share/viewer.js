// Read-only viewer for share links: share.html#g=<gist id>&k=<key>.
// Fetches the encrypted gist, decrypts in the browser, renders. No edit paths.
import { decryptJson } from './crypto.js';
import { renderSheet, SHEET_CSS, attachZoom } from './render.js';

const msg = document.getElementById('msg');
const out = document.getElementById('out');
const style = document.createElement('style');
style.textContent = SHEET_CSS;
document.head.appendChild(style);

async function load() {
  const q = new URLSearchParams(location.hash.slice(1));
  const id = q.get('g');
  const key = q.get('k');
  if (!id || !key) throw new Error('This link is incomplete. Ask the owner to send it again.');
  const r = await fetch(`https://api.github.com/gists/${encodeURIComponent(id)}`, { headers: { Accept: 'application/vnd.github+json' } });
  if (r.status === 404) throw new Error('This share was revoked by the owner or the link is wrong.');
  if (!r.ok) throw new Error(`Could not load the share (GitHub ${r.status}). Try again in a minute.`);
  const g = await r.json();
  const names = Object.keys(g.files).filter((n) => /^part-\d+\.txt$/.test(n)).sort();
  let text = '';
  for (const n of names) {
    const f = g.files[n];
    text += f.truncated ? await (await fetch(f.raw_url)).text() : f.content;
  }
  const data = await decryptJson(text, key);
  if (data.app !== 'garage-health-share') throw new Error('Not a Garage Health share.');
  document.title = `${data.h.vehicle.name || 'Vehicle'} · shared sheet`;
  out.innerHTML = renderSheet(data.h, { media: data.media, mediaRefs: data.mediaRefs });
  attachZoom(out);
  msg.remove();
}

load().catch((e) => { msg.textContent = e.name === 'OperationError' ? 'The link key does not match this share.' : e.message || String(e); });
