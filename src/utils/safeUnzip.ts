import JSZip from 'jszip';

// Seule porte d'entrée ZIP des importeurs (EPUB, CBZ, DOCX, ODT, XLSX, PPTX, KEY).
// Ces fichiers arrivent par double-clic, glisser-déposer ou l'extension : ce sont des
// archives non fiables. Une archive de quelques centaines de Ko peut se décompresser en
// centaines de Mo (bombe de décompression) et faire tomber la fenêtre.
//
// Trois barrières :
// 1. Taille du fichier d'entrée (avant même de le lire en mémoire avec openSafeZipFile).
// 2. Avant toute décompression : lecture directe du répertoire central (notre propre
//    analyse, sans dépendre de JSZip) ; refus si trop d'entrées, une entrée trop grosse,
//    un total trop gros, un taux de compression anormal ou des entrées qui se chevauchent
//    (même bloc compressé nommé plusieurs fois). L'analyse imite celle de JSZip 3.10 :
//    dernier EOCD du fichier, ZIP64, décalage des octets ajoutés en tête, et lecture des
//    en-têtes centraux tant que la signature est là (JSZip ignore le nombre annoncé par
//    l'EOCD, donc on ne lui fait pas confiance non plus).
// 3. Pendant la décompression : lecture par morceaux (internalStream de JSZip) et coupure
//    dès que la taille annoncée, la limite par entrée ou le budget cumulé est dépassé.
//    Les octets réellement produits font foi, pas les tailles annoncées.
//
// Deux internes de JSZip 3.10 sont utilisés, faute d'API publique :
// - `file._data.uncompressedSize` (taille annoncée de l'objet qu'on va vraiment lire ;
//   si elle manque, on retombe sur la limite par entrée) ;
// - `file.internalStream(type)` (absent des types .d.ts, mais public dans le code).
// Si une future version les retire, la lecture échoue franchement (pas de lecture sans borne).

const MB = 1024 * 1024;

export interface SafeZipLimits {
  /** Taille maximale du fichier d'archive lui-même. */
  maxInputBytes: number;
  /** Taille décompressée maximale d'une entrée. */
  maxEntryBytes: number;
  /** Taille décompressée maximale de toute l'archive (annoncée), et budget de lecture cumulé. */
  maxTotalBytes: number;
  /** Nombre maximal d'entrées (dossiers compris). */
  maxEntries: number;
  /** Taux de compression maximal d'une entrée… */
  maxRatio: number;
  /** …appliqué seulement aux entrées de plus de tant d'octets décompressés. */
  ratioMinBytes: number;
}

export const SAFE_ZIP_LIMITS: Readonly<SafeZipLimits> = Object.freeze({
  maxInputBytes: 300 * MB,
  maxEntryBytes: 64 * MB,
  maxTotalBytes: 512 * MB,
  maxEntries: 20_000,
  maxRatio: 200,
  ratioMinBytes: 1 * MB,
});

export type UnsafeArchiveReason =
  | 'input-size'
  | 'entry-count'
  | 'entry-size'
  | 'total-size'
  | 'ratio'
  | 'overlap'
  | 'size-mismatch';

/** Archive refusée par sécurité. Le message est en français simple, prêt pour l'interface. */
export class UnsafeArchiveError extends Error {
  reason: UnsafeArchiveReason;
  constructor(reason: UnsafeArchiveReason, message: string) {
    super(message);
    this.name = 'UnsafeArchiveError';
    this.reason = reason;
  }
}

function fmtMb(bytes: number): string {
  const mb = bytes / MB;
  return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} Mo`;
}

function makeError(reason: UnsafeArchiveReason, limits: SafeZipLimits): UnsafeArchiveError {
  const n = (v: number) => v.toLocaleString('fr-FR');
  const messages: Record<UnsafeArchiveReason, string> = {
    'input-size': `Archive refusée : le fichier dépasse ${fmtMb(limits.maxInputBytes)}.`,
    'entry-count': `Archive refusée : elle contient plus de ${n(limits.maxEntries)} éléments.`,
    'entry-size': `Archive refusée : un de ses fichiers dépasse ${fmtMb(limits.maxEntryBytes)} une fois décompressé.`,
    'total-size': `Archive refusée : son contenu décompressé dépasse ${fmtMb(limits.maxTotalBytes)}.`,
    ratio: `Archive refusée : un de ses fichiers est compressé plus de ${n(limits.maxRatio)} fois, c'est le signe d'une bombe de décompression.`,
    overlap: 'Archive refusée : plusieurs de ses fichiers partagent les mêmes données, c\'est le signe d\'une bombe de décompression.',
    'size-mismatch': 'Archive refusée : un de ses fichiers est plus gros une fois décompressé que la taille annoncée.',
  };
  return new UnsafeArchiveError(reason, messages[reason]);
}

function refuse(reason: UnsafeArchiveReason, limits: SafeZipLimits): never {
  throw makeError(reason, limits);
}

function corrupt(): never {
  throw new Error('Archive illisible ou endommagée.');
}

/** Refuse un fichier d'archive trop gros, à appeler avant de le lire en mémoire. */
export function assertArchiveInputSize(size: number, limits: SafeZipLimits = SAFE_ZIP_LIMITS): void {
  if (!(size <= limits.maxInputBytes)) refuse('input-size', limits);
}

// --- 2. Analyse du répertoire central, avant toute décompression -------------------------

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const SIG_EOCD64 = 0x06064b50;
const SIG_EOCD64_LOC = 0x07064b50;
const U16 = 0xffff;
const U32 = 0xffffffff;

interface CentralEntry {
  size: number;
  compressedSize: number;
  offset: number;
}

function lastIndexOfSig(view: DataView, sig: number, from: number): number {
  for (let i = Math.min(from, view.byteLength - 4); i >= 0; i -= 1) {
    if (view.getUint32(i, true) === sig) return i;
  }
  return -1;
}

function u64(view: DataView, at: number): number {
  const lo = view.getUint32(at, true);
  const hi = view.getUint32(at + 4, true);
  return hi * 0x1_0000_0000 + lo;
}

/**
 * Lit et vérifie le répertoire central. Lève UnsafeArchiveError dès qu'une limite est
 * dépassée (le compte d'entrées est vérifié en marchant, avant d'en lire davantage).
 */
export function inspectZipCentralDirectory(
  bytes: Uint8Array,
  limits: SafeZipLimits = SAFE_ZIP_LIMITS
): { entries: number; totalBytes: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const len = bytes.byteLength;
  if (len < 22) corrupt();

  const eocd = lastIndexOfSig(view, SIG_EOCD, len - 22);
  if (eocd < 0 || eocd + 22 > len) corrupt();
  let declaredCount = view.getUint16(eocd + 10, true);
  let cdSize = view.getUint32(eocd + 12, true);
  let cdOffset = view.getUint32(eocd + 16, true);
  let expectedEnd = cdOffset + cdSize;

  const zip64 =
    view.getUint16(eocd + 4, true) === U16 ||
    view.getUint16(eocd + 6, true) === U16 ||
    view.getUint16(eocd + 8, true) === U16 ||
    declaredCount === U16 ||
    cdSize === U32 ||
    cdOffset === U32;
  if (zip64) {
    const loc = lastIndexOfSig(view, SIG_EOCD64_LOC, len - 20);
    if (loc < 0 || loc + 20 > len) corrupt();
    let rec = u64(view, loc + 8);
    if (!(rec + 56 <= len && view.getUint32(rec, true) === SIG_EOCD64)) {
      rec = lastIndexOfSig(view, SIG_EOCD64, len - 56);
      if (rec < 0 || rec + 56 > len) corrupt();
    }
    const recSize = u64(view, rec + 4);
    declaredCount = u64(view, rec + 32);
    cdSize = u64(view, rec + 40);
    cdOffset = u64(view, rec + 48);
    expectedEnd = cdOffset + cdSize + 20 + 12 + recSize;
  }
  if (declaredCount > limits.maxEntries) refuse('entry-count', limits);

  // Octets ajoutés en tête (comme JSZip : le « zéro » du lecteur est décalé).
  const extra = eocd - expectedEnd;
  if (extra < 0) corrupt();
  const shift = extra;

  const entries: CentralEntry[] = [];
  let totalBytes = 0;
  let p = cdOffset + shift;
  // Comme JSZip : on lit tant que la signature d'en-tête central est présente.
  while (p + 46 <= len && view.getUint32(p, true) === SIG_CENTRAL) {
    if (entries.length >= limits.maxEntries) refuse('entry-count', limits);
    let compressedSize = view.getUint32(p + 20, true);
    let size = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    let offset = view.getUint32(p + 42, true);
    let x = p + 46 + nameLen;
    const xEnd = x + extraLen;
    if (xEnd + commentLen > len) corrupt();
    while (x + 4 <= xEnd) {
      const id = view.getUint16(x, true);
      const fieldLen = view.getUint16(x + 2, true);
      if (id === 0x0001) {
        let q = x + 4;
        const qEnd = Math.min(x + 4 + fieldLen, xEnd);
        if (size === U32 && q + 8 <= qEnd) (size = u64(view, q)), (q += 8);
        if (compressedSize === U32 && q + 8 <= qEnd) (compressedSize = u64(view, q)), (q += 8);
        if (offset === U32 && q + 8 <= qEnd) offset = u64(view, q);
      }
      x += 4 + fieldLen;
    }

    // Sizes alone are not refused here: a Keynote or PowerPoint may hold a large video the importer
    // never reads. The per-entry and total caps apply when an entry is actually read (readRaw), and
    // the ratio catches bombs up front.
    if (size > limits.ratioMinBytes && size > compressedSize * limits.maxRatio) refuse('ratio', limits);
    totalBytes += size;

    const local = offset + shift;
    if (local + 30 + compressedSize > len || view.getUint32(local, true) !== SIG_LOCAL) corrupt();
    entries.push({ size, compressedSize, offset: local });
    p = xEnd + commentLen;
  }
  if (declaredCount !== 0 && entries.length === 0) corrupt();

  // Deux entrées ne doivent jamais partager d'octets (bombe « à chevauchement »).
  const spans = entries
    .map((e) => [e.offset, e.offset + 30 + e.compressedSize] as const)
    .sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < spans.length; i += 1) {
    if (spans[i][0] < spans[i - 1][1]) refuse('overlap', limits);
  }

  return { entries: entries.length, totalBytes };
}

// --- 3. Lecture par morceaux, coupée dès que la borne est dépassée --------------------------

interface StreamLike {
  on(event: 'data', cb: (chunk: Uint8Array) => void): StreamLike;
  on(event: 'end', cb: () => void): StreamLike;
  on(event: 'error', cb: (e: Error) => void): StreamLike;
  resume(): StreamLike;
  pause(): StreamLike;
}

interface ZipObjectInternals {
  dir: boolean;
  _data?: { uncompressedSize?: unknown };
  internalStream?: (type: 'uint8array') => StreamLike;
}

function declaredSizeOf(file: JSZip.JSZipObject): number | null {
  const size = (file as unknown as ZipObjectInternals)._data?.uncompressedSize;
  return typeof size === 'number' && Number.isFinite(size) && size >= 0 ? size : null;
}

/**
 * Décompresse une entrée en refusant de produire plus de `cap` octets. Le gestionnaire
 * `data` compte les octets reçus : au premier dépassement il cesse d'accumuler, jette ce
 * qu'il avait, rejette et met la chaîne JSZip en pause. Le bloc compressé en cours (16 Ko
 * d'entrée, soit au plus ~16 Mo de sortie) se termine encore, mais ses morceaux sont ignorés.
 */
function readBounded(
  file: JSZip.JSZipObject,
  cap: number,
  overflow: () => UnsafeArchiveError
): Promise<Uint8Array> {
  const internals = file as unknown as ZipObjectInternals;
  if (typeof internals.internalStream !== 'function') {
    return Promise.reject(new Error('Lecture d’archive impossible (version de JSZip non prise en charge).'));
  }
  const stream = internals.internalStream.call(file, 'uint8array');
  return new Promise<Uint8Array>((resolve, reject) => {
    let chunks: Uint8Array[] = [];
    let total = 0;
    let done = false;
    const stop = (err: Error) => {
      done = true;
      chunks = [];
      // pause() est l'arrêt public de JSZip : le DataWorker ne lit plus de bloc compressé.
      // (Ne pas appeler worker.error() interne : la chaîne nettoyée plante ensuite au tick
      // suivant, dans une tâche asynchrone hors de notre portée.)
      try {
        stream.pause();
      } catch {
        // déjà arrêté
      }
      reject(err);
    };
    stream.on('data', (chunk: Uint8Array) => {
      if (done) return;
      total += chunk.length;
      if (total > cap) {
        stop(overflow());
        return;
      }
      chunks.push(chunk);
    });
    stream.on('error', (e: Error) => {
      if (done) return;
      done = true;
      chunks = [];
      reject(e);
    });
    stream.on('end', () => {
      if (done) return;
      done = true;
      // Toujours une copie exacte (comme .async('uint8array')) : un morceau de JSZip peut
      // être une vue sur l'archive entière ou sur un tampon d'inflate plus grand.
      const out = new Uint8Array(total);
      let at = 0;
      for (const c of chunks) {
        out.set(c, at);
        at += c.length;
      }
      chunks = [];
      resolve(out);
    });
    stream.resume();
  });
}

// --- API pour les importeurs ----------------------------------------------------------------

export interface SafeZip {
  /** Noms des fichiers de l'archive (sans les dossiers), dans l'ordre de JSZip. */
  list(): string[];
  /** Vrai si un fichier (pas un dossier) porte exactement ce nom. */
  has(name: string): boolean;
  /** Nom exact d'un fichier, en ignorant la casse si demandé ; null s'il n'existe pas. */
  find(name: string, ignoreCase?: boolean): string | null;
  /** Contenu texte (UTF-8) d'un fichier, borné. */
  readText(name: string): Promise<string>;
  /** Contenu binaire d'un fichier, borné. */
  readBytes(name: string): Promise<Uint8Array>;
}

/**
 * Ouvre une archive non fiable. Tout est vérifié avant la moindre décompression ; chaque
 * lecture est ensuite bornée par la taille annoncée, la limite par entrée et un budget
 * cumulé sur toute la vie de l'objet.
 */
export async function openSafeZip(
  data: Uint8Array | ArrayBuffer,
  limitsOverride?: Partial<SafeZipLimits>
): Promise<SafeZip> {
  const limits: SafeZipLimits = { ...SAFE_ZIP_LIMITS, ...limitsOverride };
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  assertArchiveInputSize(bytes.byteLength, limits);
  inspectZipCentralDirectory(bytes, limits);

  const zip = await JSZip.loadAsync(bytes);

  // Deuxième contrôle, sur ce que JSZip a réellement construit (noms dédoublonnés, etc.).
  const files = new Map<string, JSZip.JSZipObject>();
  let declaredTotal = 0;
  let count = 0;
  for (const [name, obj] of Object.entries(zip.files)) {
    count += 1;
    if (count > limits.maxEntries) refuse('entry-count', limits);
    if (obj.dir) continue;
    const size = declaredSizeOf(obj);
    if (size !== null) declaredTotal += size;
    files.set(name, obj);
  }

  let used = 0; // octets réservés ou produits, sur toute la vie de l'archive
  const lowerIndex = new Map<string, string>();
  for (const name of files.keys()) {
    const k = name.toLowerCase();
    if (!lowerIndex.has(k)) lowerIndex.set(k, name);
  }

  const readRaw = async (name: string): Promise<Uint8Array> => {
    const file = files.get(name);
    if (!file) throw new Error(`Fichier introuvable dans l’archive : ${name}`);
    const declared = declaredSizeOf(file);
    const entryCap = declared === null ? limits.maxEntryBytes : Math.min(declared, limits.maxEntryBytes);
    const remaining = limits.maxTotalBytes - used;
    if (declared !== null && declared > remaining) refuse('total-size', limits);
    const cap = Math.min(entryCap, remaining);
    used += cap; // réservation, corrigée à la fin
    let out: Uint8Array | null = null;
    try {
      out = await readBounded(file, cap, () => {
        if (declared !== null && cap === declared) return makeError('size-mismatch', limits);
        if (cap === remaining) return makeError('total-size', limits);
        return makeError('entry-size', limits);
      });
      return out;
    } finally {
      used -= cap;
      if (out) used += out.byteLength;
    }
  };

  return {
    list: () => Array.from(files.keys()),
    has: (name) => files.has(name),
    find: (name, ignoreCase = false) => {
      if (files.has(name)) return name;
      return ignoreCase ? lowerIndex.get(name.toLowerCase()) ?? null : null;
    },
    readBytes: (name) => readRaw(name),
    readText: async (name) => new TextDecoder('utf-8').decode(await readRaw(name)),
  };
}

/** Comme openSafeZip, mais refuse un fichier trop gros avant de le lire en mémoire. */
export async function openSafeZipFile(
  file: Blob,
  limitsOverride?: Partial<SafeZipLimits>
): Promise<SafeZip> {
  const limits: SafeZipLimits = { ...SAFE_ZIP_LIMITS, ...limitsOverride };
  assertArchiveInputSize(file.size, limits);
  return openSafeZip(await file.arrayBuffer(), limits);
}
