/**
 * How the extension and the bridge prove to each other that they know the same pairing code.
 *
 * The code itself never travels. Each side makes up a random challenge, and answers the other's
 * with an HMAC over both. A program that merely sits on the port learns nothing it could use, and
 * an answer recorded earlier does not fit the next challenge.
 */

export type BridgeRole = 'extension' | 'peer';

export function newChallenge(): string {
  return toHex(crypto.getRandomValues(new Uint8Array(32)));
}

export interface Challenges {
  server: string;
  client: string;
}

/** `side` keeps the two proofs apart, so that one cannot be sent back as the other. */
export async function prove(
  code: string,
  side: BridgeRole | 'server',
  challenges: Challenges,
): Promise<string> {
  const signature = await crypto.subtle.sign('HMAC', await keyFor(code), message(side, challenges));
  return toHex(new Uint8Array(signature));
}

export async function verify(
  code: string,
  side: BridgeRole | 'server',
  challenges: Challenges,
  proof: unknown,
): Promise<boolean> {
  if (typeof proof !== 'string' || !/^[0-9a-f]{64}$/.test(proof)) return false;
  // `subtle.verify` compares in constant time.
  return crypto.subtle.verify(
    'HMAC',
    await keyFor(code),
    fromHex(proof),
    message(side, challenges),
  );
}

function keyFor(code: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(code),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

const message = (side: string, { server, client }: Challenges) =>
  new TextEncoder().encode(`hermes-browser-control/1:${side}:${server}:${client}`);

const toHex = (bytes: Uint8Array) =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

const fromHex = (hex: string) =>
  Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
