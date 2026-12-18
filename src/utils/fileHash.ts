/**
 * SHA-256 fingerprint of a file, computed on the device with WebCrypto (iOS WKWebView and Android
 * WebView both serve the app from a secure origin), and its comparison with an expected value.
 * Nothing goes on the network. Hashing is not encryption, so this stays within the App Store export rules.
 */

/** WebCrypto digests a whole buffer at once: past this size the phone could run out of memory. */
export const MAX_HASH_BYTES = 512 * 1024 * 1024;

const HEX_64 = /^[0-9a-f]{64}$/;

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
  return out;
}

export async function sha256Hex(data: Uint8Array | ArrayBuffer): Promise<string> {
  const view = data instanceof Uint8Array ? data : new Uint8Array(data);
  // A copy keeps the digest on exactly these bytes even if the view sits inside a larger buffer
  const exact = view.byteOffset === 0 && view.byteLength === view.buffer.byteLength ? view : view.slice();
  const digest = await crypto.subtle.digest('SHA-256', exact as unknown as ArrayBuffer);
  return bytesToHex(new Uint8Array(digest));
}

/** The first 64-hex-digit run of pasted text, in lower case ("sha256sum" lines and "SHA256: …" labels work); null if none. */
export function extractSha256(input: string): string | null {
  const m = input.match(/(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/i);
  return m ? m[0].toLowerCase() : null;
}

export type HashComparison = 'empty' | 'invalid' | 'match' | 'mismatch';

/** Compares a pasted fingerprint with the one computed here. */
export function compareSha256(expected: string, actual: string): HashComparison {
  if (!expected.trim()) return 'empty';
  const e = extractSha256(expected);
  if (!e) return 'invalid';
  return e === actual.trim().toLowerCase() ? 'match' : 'mismatch';
}
