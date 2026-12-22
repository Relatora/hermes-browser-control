import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import manifest from '../../src/manifest.json';
import { EXTENSION_ID } from '../../src/shared/extension-id.ts';

/** Chrome's own derivation: the first 128 bits of the key's SHA-256, written in the letters a-p. */
function chromeIdFor(key: string): string {
  const hash = createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex');
  return [...hash.slice(0, 32)]
    .map((digit) => String.fromCharCode(97 + Number.parseInt(digit, 16)))
    .join('');
}

describe('manifest', () => {
  it('pins the ID that the bridge trusts', () => {
    expect(chromeIdFor(manifest.key)).toBe(EXTENSION_ID);
  });
});
