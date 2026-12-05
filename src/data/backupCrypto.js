// Encrypted offline backup: the full backup JSON (photos and receipts
// included), gzipped, encrypted with AES-256-GCM under a key derived from a
// passphrase (PBKDF2-SHA-256, 600,000 iterations). Independent of GitHub sync:
// the file can live on Drive, a USB stick or email and is useless without the
// passphrase. Lose the passphrase and the backup can't be opened.
const te = new TextEncoder();
export const FORMAT = 'encrypted-backup-1';
const ITER = 600000;

const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function gzip(bytes, dir) {
  if (typeof CompressionStream === 'undefined') return null;
  const s = new Blob([bytes]).stream().pipeThrough(dir === 'c' ? new CompressionStream('gzip') : new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

async function deriveKey(pass, salt, iter) {
  const base = await crypto.subtle.importKey('raw', te.encode(pass.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

// plainBlob: the normal backup JSON blob. Returns an encrypted JSON blob.
export async function encryptBackup(plainBlob, pass) {
  if (!pass || pass.length < 8) throw new Error('Use a passphrase of at least 8 characters');
  let bytes = new Uint8Array(await plainBlob.arrayBuffer());
  const z = await gzip(bytes, 'c');
  if (z) bytes = z;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pass, salt, ITER);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
  const env = { app: 'garage-health', format: FORMAT, createdAt: new Date().toISOString(), kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: ITER, salt: b64(salt) }, cipher: { name: 'AES-GCM', iv: b64(iv) }, gzip: !!z, data: b64(ct) };
  return new Blob([JSON.stringify(env)], { type: 'application/json' });
}

export const isEncrypted = (obj) => obj?.app === 'garage-health' && obj.format === FORMAT;

// Returns the plain backup object.
export async function decryptBackup(env, pass) {
  const key = await deriveKey(pass, unb64(env.kdf.salt), env.kdf.iterations);
  let bytes;
  try {
    bytes = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(env.cipher.iv) }, key, unb64(env.data)));
  } catch {
    throw new Error('Wrong passphrase, or the file is damaged');
  }
  if (env.gzip) bytes = await gzip(bytes, 'd');
  return JSON.parse(new TextDecoder().decode(bytes));
}
