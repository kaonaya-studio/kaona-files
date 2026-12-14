/**
 * SHA-256 fingerprint of a file, computed on the device with WebCrypto (iOS WKWebView and Android
 * WebView both serve the app from a secure origin), and the two fixed lookup pages of the desktop
 * version: VirusTotal and Hybrid Analysis. Only the fingerprint goes into the address,
 * never the file. Hashing is not encryption, so this stays within the App Store export rules.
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

export type HashLookupService = 'virustotal' | 'hybrid-analysis';

/** The page of a fingerprint on one of the two fixed services; null for anything but 64 hex digits. */
export function hashLookupUrl(service: HashLookupService, hash: string): string | null {
  const h = hash.trim().toLowerCase();
  if (!HEX_64.test(h)) return null;
  if (service === 'virustotal') return `https://www.virustotal.com/gui/file/${h}`;
  if (service === 'hybrid-analysis') return `https://hybrid-analysis.com/sample/${h}`;
  return null;
}
