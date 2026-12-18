// AES-GCM 256 for read-only share links. The key lives only in the link's
// #fragment, which browsers never send to a server, so GitHub stores ciphertext.
const te = new TextEncoder();
const td = new TextDecoder();

const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const b64url = (u8) => b64(u8).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64url = (s) => unb64(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));

export function newKey() { return b64url(crypto.getRandomValues(new Uint8Array(32))); }

async function importKey(k) { return crypto.subtle.importKey('raw', unb64url(k), 'AES-GCM', false, ['encrypt', 'decrypt']); }

// gzip when available (Chrome/Android WebView 80+), else plain.
async function gz(bytes, dir) {
  if (typeof CompressionStream === 'undefined') return null;
  const s = new Blob([bytes]).stream().pipeThrough(dir === 'c' ? new CompressionStream('gzip') : new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

// Returns base64 text: "v1." + (z|p) + "." + base64(iv + ciphertext)
export async function encryptJson(obj, key) {
  let bytes = te.encode(JSON.stringify(obj));
  const z = await gz(bytes, 'c');
  const mode = z ? 'z' : 'p';
  if (z) bytes = z;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await importKey(key), bytes));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv); out.set(ct, iv.length);
  return `v1.${mode}.${b64(out)}`;
}

export async function decryptJson(text, key) {
  const [v, mode, body] = text.trim().split('.');
  if (v !== 'v1') throw new Error('Unknown share format');
  const all = unb64(body);
  let bytes = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, await importKey(key), all.slice(12)));
  if (mode === 'z') bytes = await gz(bytes, 'd');
  return JSON.parse(td.decode(bytes));
}
