import { describe, it, expect } from 'vitest';
import { encryptJson, decryptJson, newKey, b64url, unb64url } from '../src/share/crypto.js';

describe('share link crypto', () => {
  it('round-trips JSON through AES-GCM', async () => {
    const key = newKey();
    const doc = { vin: '1FAFP404X1F000000', notes: 'idle surge ✓', n: [1, 2, 3] };
    const text = await encryptJson(doc, key);
    expect(text).toMatch(/^v1\.[zp]\./);
    expect(text).not.toContain('idle surge');
    expect(await decryptJson(text, key)).toEqual(doc);
  });
  it('fails with the wrong key', async () => {
    const text = await encryptJson({ a: 1 }, newKey());
    await expect(decryptJson(text, newKey())).rejects.toThrow();
  });
  it('rejects unknown formats', async () => {
    await expect(decryptJson('v9.p.AAAA', newKey())).rejects.toThrow('Unknown share format');
  });
  it('base64url round-trips without padding or URL-unsafe chars', () => {
    const bytes = Uint8Array.from({ length: 64 }, (_, i) => (i * 37) & 255);
    const s = b64url(bytes);
    expect(s).not.toMatch(/[+/=]/);
    expect(unb64url(s)).toEqual(bytes);
  });
});
