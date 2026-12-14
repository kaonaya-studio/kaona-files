// Chromium / Brave / Edge / Vivaldi Manifest V3 Extension Bridge for Kaona Files

export interface ExtensionSourceRequest {
  sourceUrl: string;
  explicitFileName?: string;
  /** Per-install key proving the viewer URL was built by the extension itself */
  navKey?: string;
}

export interface FetchedExtensionDocument {
  ok: true;
  bytes: Uint8Array;
  fileName: string;
  ext: string;
  sourceUrl: string;
  contentType: string;
}

export interface FetchedExtensionError {
  ok: false;
  errorCode: 'FILE_SCHEME_NOT_ALLOWED' | 'AUTH_OR_HTML_RESPONSE' | 'NETWORK_ERROR';
  message: string;
  sourceUrl: string;
}

type ChromeRuntimeLike = {
  id?: string;
  getManifest?: () => { version?: string };
  sendMessage?: (
    message: Record<string, unknown>,
    callback?: (response: Record<string, unknown> | undefined) => void
  ) => void;
};

type ChromeStorageLike = {
  local?: { get?: (key: string) => Promise<Record<string, unknown>> };
};

type ChromeTabsLike = {
  create?: (props: { url: string }) => void;
  getCurrent?: (callback: (tab?: { id?: number }) => void) => void;
  update?: (tabId: number, props: { url: string }) => void;
};

function getChromeApi(): {
  runtime?: ChromeRuntimeLike;
  tabs?: ChromeTabsLike;
  storage?: ChromeStorageLike;
} | null {
  const g = globalThis as unknown as {
    chrome?: { runtime?: ChromeRuntimeLike; tabs?: ChromeTabsLike; storage?: ChromeStorageLike };
  };
  return g.chrome || null;
}

export function isBrowserExtensionRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  if (
    window.location.protocol === 'chrome-extension:' ||
    window.location.protocol === 'moz-extension:'
  ) {
    return true;
  }
  const c = getChromeApi();
  return Boolean(c?.runtime?.id && !window.kaonaDesktop);
}

export function getExtensionManifestVersion(): string | null {
  try {
    const c = getChromeApi();
    return c?.runtime?.getManifest?.()?.version || null;
  } catch {
    return null;
  }
}

/**
 * Parses either:
 * 1) `?kaona_src=<encodeURIComponent(url)>&kaona_name=<encodeURIComponent(name)>&kaona_k=<key>`
 * 2) `#kaona_k=<key>&kaona_raw_src=<unencoded full URL from declarativeNetRequest regexSubstitution \0>`
 *    (legacy: `#kaona_raw_src=<url>` without key)
 */
export function parseExtensionSourceRequest(): ExtensionSourceRequest | null {
  if (typeof window === 'undefined') return null;

  try {
    const searchParams = new URLSearchParams(window.location.search);
    const querySrc = searchParams.get('kaona_src');
    if (querySrc && /^(https?|file|blob):/i.test(querySrc.trim())) {
      const explicitFileName = searchParams.get('kaona_name') || undefined;
      return {
        sourceUrl: querySrc.trim(),
        explicitFileName: explicitFileName ? explicitFileName.trim() : undefined,
        navKey: searchParams.get('kaona_k') || undefined,
      };
    }

    const hash = window.location.hash || '';
    // The raw URL is unencoded and may itself contain `&` or `#`: only the fixed prefix is parsed
    const keyedRaw = hash.match(/^#kaona_k=([a-f0-9]{1,64})&kaona_raw_src=([\s\S]+)$/i);
    if (keyedRaw) {
      const rawUrl = keyedRaw[2].trim();
      if (rawUrl && /^(https?|file):/i.test(rawUrl)) {
        return { sourceUrl: rawUrl, navKey: keyedRaw[1] };
      }
    }
    if (hash.startsWith('#kaona_raw_src=')) {
      const rawUrl = hash.slice('#kaona_raw_src='.length).trim();
      if (rawUrl && /^(https?|file):/i.test(rawUrl)) {
        return { sourceUrl: rawUrl };
      }
    }

    if (hash.startsWith('#kaona_src=')) {
      const hashParams = new URLSearchParams(hash.slice(1));
      const encodedSrc = hashParams.get('kaona_src');
      if (encodedSrc && /^(https?|file|blob):/i.test(encodedSrc.trim())) {
        return {
          sourceUrl: encodedSrc.trim(),
          explicitFileName: hashParams.get('kaona_name') || undefined,
          navKey: hashParams.get('kaona_k') || undefined,
        };
      }
    }
  } catch {
    // Ignore malformed URL parameters
  }

  return null;
}

/**
 * True when the viewer URL carries this install's navigation key, i.e. it was built by the
 * extension (redirect rule, context menu, popup). A web page that crafts the viewer URL cannot
 * know the key; the caller must then ask the user before fetching with their session.
 * Outside the extension there is no ambient cross-site session to protect: always true.
 */
export async function isTrustedExtensionNavigation(req: ExtensionSourceRequest): Promise<boolean> {
  if (!isBrowserExtensionRuntime()) return true;
  if (/^blob:/i.test(req.sourceUrl)) return true;
  if (!req.navKey) return false;
  try {
    const stored = await getChromeApi()?.storage?.local?.get?.('kaona_ext_nav_key');
    const expected = stored ? stored['kaona_ext_nav_key'] : null;
    return typeof expected === 'string' && expected.length >= 32 && expected === req.navKey;
  } catch {
    return false;
  }
}

export function formatCompactWebSourceLabel(url: string): {
  host: string;
  shortPath: string;
  isLocalFile: boolean;
} {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'file:') {
      const segments = decodeURIComponent(parsed.pathname).split('/').filter(Boolean);
      const last = segments[segments.length - 1] || 'document.pdf';
      return {
        host: 'Fichier local',
        shortPath: last,
        isLocalFile: true,
      };
    }
    const host = parsed.hostname.replace(/^www\./i, '');
    const segments = decodeURIComponent(parsed.pathname).split('/').filter(Boolean);
    const lastSeg = segments[segments.length - 1] || 'document.pdf';
    return {
      host,
      shortPath: lastSeg.length > 34 ? `${lastSeg.slice(0, 31)}…` : lastSeg,
      isLocalFile: false,
    };
  } catch {
    return {
      host: 'Web',
      shortPath: 'document.pdf',
      isLocalFile: false,
    };
  }
}

function parseContentDispositionFileName(headerVal: string | null): string | null {
  if (!headerVal) return null;
  // RFC 5987 filename*=UTF-8''...
  const utf8Match = headerVal.match(/filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;\r\n]+)/i);
  if (utf8Match?.[1]) {
    try {
      const decoded = decodeURIComponent(utf8Match[1].trim().replace(/^"+|"+$/g, ''));
      if (decoded) return sanitizeFileName(decoded);
    } catch {
      // Fallback to standard filename=
    }
  }

  const quotedMatch = headerVal.match(/filename\s*=\s*"([^"]+)"/i);
  if (quotedMatch?.[1]) {
    return sanitizeFileName(quotedMatch[1]);
  }

  const plainMatch = headerVal.match(/filename\s*=\s*([^;\s\r\n]+)/i);
  if (plainMatch?.[1]) {
    return sanitizeFileName(plainMatch[1].replace(/^"+|"+$/g, ''));
  }

  return null;
}

function sanitizeFileName(raw: string): string {
  const cleaned = raw
    .replace(/[\\/:*?"<>|\u0000-\u001F]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'Document.pdf';
}

function hasPdfMagicHeader(bytes: Uint8Array): boolean {
  // PDF spec allows "%PDF-" anywhere within the first 1024 bytes
  const limit = Math.min(bytes.length - 5, 1024);
  for (let i = 0; i <= limit; i++) {
    if (
      bytes[i] === 0x25 && // %
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x44 && // D
      bytes[i + 3] === 0x46 && // F
      bytes[i + 4] === 0x2d // -
    ) {
      return true;
    }
  }
  return false;
}

function hasZipMagicHeader(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 && // P
    bytes[1] === 0x4b && // K
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

function looksLikeHtmlLoginOrError(bytes: Uint8Array, contentType: string): boolean {
  if (/text\/html|application\/xhtml/i.test(contentType) && !hasPdfMagicHeader(bytes)) {
    return true;
  }
  if (bytes.length > 0 && !hasPdfMagicHeader(bytes) && !hasZipMagicHeader(bytes)) {
    const head = new TextDecoder('utf-8', { fatal: false })
      .decode(bytes.subarray(0, Math.min(bytes.length, 512)))
      .trimStart()
      .toLowerCase();
    if (head.startsWith('<!doctype html') || head.startsWith('<html')) {
      return true;
    }
  }
  return false;
}

function inferFileNameAndExt(
  sourceUrl: string,
  explicitName: string | undefined,
  contentDisposition: string | null,
  contentType: string,
  bytes: Uint8Array
): { fileName: string; ext: string } {
  const SUPPORTED =
    /\.(pdf|epub|fb2|cbz|md|markdown|mdx|txt|key|pptx|docx|odt|xlsx|csv)$/i;

  let candidate =
    parseContentDispositionFileName(contentDisposition) ||
    (explicitName ? sanitizeFileName(explicitName) : null);

  if (!candidate) {
    try {
      const u = new URL(sourceUrl);
      const segs = decodeURIComponent(u.pathname).split('/').filter(Boolean);
      const last = segs[segs.length - 1];
      if (last) {
        candidate = sanitizeFileName(last);
      }
    } catch {
      candidate = 'Document.pdf';
    }
  }

  if (!candidate) candidate = 'Document.pdf';

  let extMatch = candidate.match(SUPPORTED);
  if (!extMatch) {
    if (hasPdfMagicHeader(bytes) || /application\/(x-)?pdf/i.test(contentType)) {
      candidate = `${candidate}.pdf`;
    } else if (/epub/i.test(contentType)) {
      candidate = `${candidate}.epub`;
    } else if (/markdown/i.test(contentType)) {
      candidate = `${candidate}.md`;
    } else {
      candidate = `${candidate}.pdf`;
    }
    extMatch = candidate.match(SUPPORTED);
  }

  const ext = (extMatch ? extMatch[1] : 'pdf').toLowerCase();
  return { fileName: candidate, ext };
}

function fetchFileUrlViaXhr(fileUrl: string): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', fileUrl, true);
    xhr.responseType = 'arraybuffer';
    xhr.onload = () => {
      if ((xhr.status === 0 || xhr.status === 200) && xhr.response) {
        const bytes = new Uint8Array(xhr.response as ArrayBuffer);
        if (bytes.byteLength > 0) {
          resolve(bytes);
          return;
        }
      }
      reject(new Error(`XHR file load failed (status ${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('XHR file:// access denied or file missing'));
    xhr.send();
  });
}

function sendExtensionMessage(
  payload: Record<string, unknown>
): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    const c = getChromeApi();
    if (!c?.runtime?.sendMessage) {
      resolve(null);
      return;
    }
    try {
      c.runtime.sendMessage(payload, (res) => {
        resolve(res || null);
      });
    } catch {
      resolve(null);
    }
  });
}

function decodeBase64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i) & 0xff;
  }
  return out;
}

export async function fetchExtensionSourceDocument(
  req: ExtensionSourceRequest
): Promise<FetchedExtensionDocument | FetchedExtensionError> {
  const { sourceUrl, explicitFileName } = req;

  // 1. Local file:// URL handling
  if (/^file:/i.test(sourceUrl)) {
    try {
      let bytes: Uint8Array;
      try {
        const r = await fetch(sourceUrl);
        const buf = await r.arrayBuffer();
        bytes = new Uint8Array(buf);
        if (bytes.byteLength === 0) {
          throw new Error('Empty file response');
        }
      } catch {
        bytes = await fetchFileUrlViaXhr(sourceUrl);
      }

      const { fileName, ext } = inferFileNameAndExt(
        sourceUrl,
        explicitFileName,
        null,
        '',
        bytes
      );
      return {
        ok: true,
        bytes,
        fileName,
        ext,
        sourceUrl,
        contentType: ext === 'pdf' ? 'application/pdf' : 'application/octet-stream',
      };
    } catch {
      return {
        ok: false,
        errorCode: 'FILE_SCHEME_NOT_ALLOWED',
        message:
          'Activez « Autoriser l’accès aux URL de fichiers » dans les détails de l’extension Kaona Files pour ouvrir directement les fichiers locaux (file://).',
        sourceUrl,
      };
    }
  }

  // 2. HTTP / HTTPS / Blob URL handling (with credentials + SameSite=Strict background fallback)
  try {
    const res = await fetch(sourceUrl, {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers: {
        Accept: 'application/pdf,application/epub+zip,application/octet-stream,*/*;q=0.9',
      },
    });

    const contentType = res.headers.get('content-type') || '';
    const contentDisposition = res.headers.get('content-disposition');
    const bytes = res.ok ? new Uint8Array(await res.arrayBuffer()) : new Uint8Array(0);

    if (res.ok && bytes.byteLength > 0 && !looksLikeHtmlLoginOrError(bytes, contentType)) {
      const { fileName, ext } = inferFileNameAndExt(
        res.url || sourceUrl,
        explicitFileName,
        contentDisposition,
        contentType,
        bytes
      );
      return {
        ok: true,
        bytes,
        fileName,
        ext,
        sourceUrl,
        contentType,
      };
    }

    // Fallback: ask background Service Worker to attach SameSite=Strict cookies via scoped session rule
    const fallback = await sendExtensionMessage({
      type: 'KAONA_FETCH_WITH_STRICT_COOKIES',
      url: sourceUrl,
    });

    if (fallback && fallback.ok === true && typeof fallback.base64 === 'string') {
      const strictBytes = decodeBase64ToBytes(fallback.base64);
      const strictType = String(fallback.contentType || '');
      const strictDisp =
        typeof fallback.contentDisposition === 'string'
          ? fallback.contentDisposition
          : null;

      if (
        strictBytes.byteLength > 0 &&
        !looksLikeHtmlLoginOrError(strictBytes, strictType)
      ) {
        const { fileName, ext } = inferFileNameAndExt(
          sourceUrl,
          explicitFileName,
          strictDisp,
          strictType,
          strictBytes
        );
        return {
          ok: true,
          bytes: strictBytes,
          fileName,
          ext,
          sourceUrl,
          contentType: strictType,
        };
      }
    }

    return {
      ok: false,
      errorCode: 'AUTH_OR_HTML_RESPONSE',
      message:
        'Ce lien nécessite une session active ou a renvoyé une page web au lieu d’un fichier PDF.',
      sourceUrl,
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      message:
        err instanceof Error
          ? err.message
          : 'Impossible de récupérer ce document depuis le navigateur.',
      sourceUrl,
    };
  }
}

export function openExtensionDetailsSettings(): void {
  const c = getChromeApi();
  const extId = c?.runtime?.id;
  if (extId && c?.tabs?.create) {
    c.tabs.create({ url: `chrome://extensions/?id=${extId}` });
  }
}

export async function openUrlInNativeBrowserViewer(url: string): Promise<void> {
  const c = getChromeApi();
  if (c?.runtime?.sendMessage) {
    const res = await sendExtensionMessage({
      type: 'KAONA_OPEN_NATIVE_VIEWER',
      url,
    });
    if (res && res.ok) return;
  }
  window.location.href = url;
}

const DESKTOP_LOOPBACK_ORIGIN = 'http://127.0.0.1:47832';
const DESKTOP_PAIR_TOKEN_KEY = 'kaona:desktop-pair-token';

export type DesktopLinkState = 'absent' | 'needs-pairing' | 'ready';

function readDesktopPairToken(): string | null {
  try {
    const v = localStorage.getItem(DESKTOP_PAIR_TOKEN_KEY);
    return v && /^[a-f0-9]{64}$/.test(v) ? v : null;
  } catch {
    return null;
  }
}

function writeDesktopPairToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(DESKTOP_PAIR_TOKEN_KEY, token);
    else localStorage.removeItem(DESKTOP_PAIR_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function hmacSha256Hex(keyText: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(keyText),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return bytesToHex(new Uint8Array(sig));
}

async function pairingCodeFromToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const hex = bytesToHex(new Uint8Array(digest));
  return String(parseInt(hex.slice(0, 8), 16) % 1000000).padStart(6, '0');
}

/**
 * Probes the desktop app. When this extension is already paired, the answer must carry a valid
 * HMAC proof over a fresh nonce: another program listening on the port cannot produce it.
 */
export async function probeDesktopApp(): Promise<DesktopLinkState> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 600);
  try {
    const nonce = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
    const r = await fetch(`${DESKTOP_LOOPBACK_ORIGIN}/kaona-extension-ping?nonce=${nonce}`, {
      method: 'GET',
      signal: ctrl.signal,
      cache: 'no-store',
    });
    if (!r.ok) return 'absent';
    const data = (await r.json().catch(() => null)) as {
      app?: string;
      paired?: boolean;
      proof?: string;
    } | null;
    if (!data || (data.app !== 'Kaona PDF' && data.app !== 'Kaona Files')) return 'absent';

    const token = readDesktopPairToken();
    if (token && data.paired && typeof data.proof === 'string') {
      const expected = await hmacSha256Hex(token, nonce);
      if (expected === data.proof.toLowerCase()) return 'ready';
    }
    return 'needs-pairing';
  } catch {
    return 'absent';
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * One-time pairing: the desktop app asks the user to approve this extension and shows a
 * verification code; the user confirms here that both codes match before the token is kept.
 */
async function pairWithDesktopApp(): Promise<{ ok: boolean; error?: string }> {
  try {
    const r = await fetch(`${DESKTOP_LOOPBACK_ORIGIN}/kaona-extension-pair`, {
      method: 'POST',
      cache: 'no-store',
    });
    if (r.status === 403) {
      return { ok: false, error: 'Association refusée dans l’application Kaona Files Bureau.' };
    }
    if (!r.ok) return { ok: false, error: `Association impossible (HTTP ${r.status}).` };
    const data = (await r.json().catch(() => null)) as { token?: string } | null;
    const token = data && typeof data.token === 'string' ? data.token : '';
    if (!/^[a-f0-9]{64}$/.test(token)) {
      return { ok: false, error: 'Réponse d’association invalide.' };
    }
    const code = await pairingCodeFromToken(token);
    const confirmed = window.confirm(
      `Association avec Kaona Files Bureau\n\nCode de vérification : ${code.slice(0, 3)} ${code.slice(
        3
      )}\n\nL’application Kaona Files Bureau vient-elle d’afficher exactement ce code ?\nSi vous n’avez vu aucun code dans l’application, cliquez sur Annuler.`
    );
    if (!confirmed) {
      return { ok: false, error: 'Association annulée : le code n’a pas été confirmé.' };
    }
    writeDesktopPairToken(token);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Échec de l’association locale',
    };
  }
}

function triggerCustomProtocolWakeup(uri: string): void {
  const iframe = document.createElement('iframe');
  iframe.style.display = 'none';
  iframe.src = uri;
  document.body.appendChild(iframe);
  window.setTimeout(() => {
    iframe.remove();
  }, 2500);
}

export async function handoffDocumentToDesktopApp(params: {
  bytes: Uint8Array;
  fileName: string;
  ext: string;
}): Promise<{ ok: boolean; error?: string }> {
  let state = await probeDesktopApp();

  if (state === 'absent') {
    triggerCustomProtocolWakeup('kaona-pdf://wakeup');
    for (let attempt = 0; attempt < 10; attempt++) {
      await new Promise((r) => window.setTimeout(r, 450));
      state = await probeDesktopApp();
      if (state !== 'absent') break;
    }
  }

  if (state === 'absent') {
    return {
      ok: false,
      error:
        'Application Kaona Files Bureau non détectée sur cet ordinateur. Installez ou lancez Kaona Files Desktop.',
    };
  }

  if (state === 'needs-pairing') {
    const paired = await pairWithDesktopApp();
    if (!paired.ok) return paired;
    // The document is only sent once the desktop app has proven it holds the new token
    state = await probeDesktopApp();
    if (state !== 'ready') {
      writeDesktopPairToken(null);
      return {
        ok: false,
        error: 'L’application Kaona Files Bureau n’a pas pu être vérifiée. Transfert annulé.',
      };
    }
  }

  try {
    const payload = new Uint8Array(params.bytes.byteLength);
    payload.set(params.bytes);
    const r = await fetch(`${DESKTOP_LOOPBACK_ORIGIN}/kaona-extension-handoff`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-Kaona-Auth-Token': readDesktopPairToken() || '',
        'X-Kaona-Filename': encodeURIComponent(params.fileName || 'Document.pdf'),
        'X-Kaona-Ext': encodeURIComponent(params.ext || 'pdf'),
      },
      body: payload,
    });
    if (r.status === 401) {
      // Pairing was removed on the desktop side: forget ours so the next attempt pairs again
      writeDesktopPairToken(null);
      return { ok: false, error: 'Association expirée. Réessayez pour associer à nouveau.' };
    }
    if (!r.ok) {
      return { ok: false, error: `HTTP ${r.status}` };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Échec de transfert local',
    };
  }
}
