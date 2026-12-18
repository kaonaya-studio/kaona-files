// Target-size search and cancellation helpers, shared by the compressors.
// Pure functions (no DOM, no imports) so they can be tested on their own.

/** Quick choices offered next to the "max size" field, in MB. */
export const TARGET_MB_PRESETS: readonly number[] = [2, 5, 10, 20];
export const MIN_TARGET_MB = 0.1;
export const MAX_TARGET_MB = 2000;

/** "5", "5,5" or "5.5" -> megabytes, clamped; 0 when empty or not a number (target off). */
export function parseTargetMb(raw: string): number {
  const n = Number(String(raw ?? '').trim().replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(MAX_TARGET_MB, Math.max(MIN_TARGET_MB, n));
}

/** Megabytes (1 MB = 1 048 576 bytes, as shown by the file explorer) -> bytes; 0 when off. */
export function targetMbToBytes(mb: number): number {
  return Number.isFinite(mb) && mb > 0 ? Math.floor(mb * 1024 * 1024) : 0;
}

// ---------------------------------------------------------------- cancellation

export function createAbortError(): Error {
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
}

export function isAbortError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    ((err as { name?: string }).name === 'AbortError' ||
      (err as { code?: string }).code === 'canceled')
  );
}

export function throwIfAborted(signal?: AbortSignal | null): void {
  if (signal?.aborted) throw createAbortError();
}

// ---------------------------------------------------------------- target search

export interface SizedAttempt<T> {
  bytes: number;
  payload: T;
}

export interface TargetSearchResult<T> {
  /** Index of the tier the answer comes from (0 = best quality tier). */
  tier: number;
  quality: number;
  bytes: number;
  payload: T;
  /** True only when bytes <= targetBytes. */
  reachedTarget: boolean;
  /** Number of attempts made. */
  attempts: number;
}

export interface TargetSearchOptions<T> {
  targetBytes: number;
  /** Number of tiers, best first (for example decreasing resolutions). */
  tiers: number;
  /** Builds the output for a tier at a quality in 0..1 and returns its size. */
  attempt: (tier: number, quality: number) => Promise<SizedAttempt<T>>;
  minQuality?: number;
  maxQuality?: number;
  /** Bisection steps inside one tier, after the two ends have been tried. */
  stepsPerTier?: number;
  /** Hard cap on the number of attempts over all tiers. */
  maxAttempts?: number;
  signal?: AbortSignal | null;
  onAttempt?: (attempts: number) => void;
}

/**
 * Finds the best quality that fits under targetBytes: in each tier, tries the best quality, then
 * the worst, then bisects between them. The first tier whose worst quality fits wins; if no tier
 * can reach the target, the smallest output seen is returned with reachedTarget = false (never
 * reported as a success).
 */
export async function searchTargetSize<T>(opts: TargetSearchOptions<T>): Promise<TargetSearchResult<T>> {
  const minQ = opts.minQuality ?? 0.25;
  const maxQ = opts.maxQuality ?? 0.9;
  const stepsPerTier = opts.stepsPerTier ?? 4;
  const maxAttempts = opts.maxAttempts ?? 12;
  const target = opts.targetBytes;
  let attempts = 0;
  let smallest: TargetSearchResult<T> | null = null;

  const run = async (tier: number, quality: number): Promise<TargetSearchResult<T>> => {
    throwIfAborted(opts.signal);
    const r = await opts.attempt(tier, quality);
    attempts += 1;
    opts.onAttempt?.(attempts);
    const res: TargetSearchResult<T> = {
      tier,
      quality,
      bytes: r.bytes,
      payload: r.payload,
      reachedTarget: r.bytes <= target,
      attempts,
    };
    if (!smallest || res.bytes < smallest.bytes) smallest = res;
    return res;
  };
  const budgetLeft = () => attempts < maxAttempts;

  for (let tier = 0; tier < Math.max(1, opts.tiers); tier += 1) {
    if (!budgetLeft()) break;
    const best = await run(tier, maxQ);
    if (best.reachedTarget) return { ...best, attempts };
    if (!budgetLeft()) break;
    const worst = await run(tier, minQ);
    if (!worst.reachedTarget) continue;
    // maxQ is too big, minQ fits: bisect.
    let fit = worst;
    let lo = minQ;
    let hi = maxQ;
    for (let i = 0; i < stepsPerTier && budgetLeft() && hi - lo > 0.02; i += 1) {
      const mid = (lo + hi) / 2;
      const r = await run(tier, mid);
      if (r.reachedTarget) {
        if (r.bytes >= fit.bytes) fit = r;
        lo = mid;
      } else {
        hi = mid;
      }
    }
    return { ...fit, attempts };
  }
  const out = smallest as TargetSearchResult<T> | null;
  if (!out) throw new Error('No attempt was made.');
  return { ...out, reachedTarget: out.bytes <= target, attempts };
}

// ---------------------------------------------------------------- video

/**
 * Video bitrate (bits per second) that should fit targetBytes for a clip of durationSec, once the
 * audio track and a container margin are taken out. Never below minBps so the picture stays usable.
 */
export function videoBitrateForTarget(
  targetBytes: number,
  durationSec: number,
  { audioBps = 96_000, margin = 0.92, minBps = 120_000, maxBps = 40_000_000 } = {},
): number {
  if (!(targetBytes > 0) || !(durationSec > 0)) return 0;
  const totalBps = (targetBytes * 8 * margin) / durationSec;
  return Math.round(Math.min(maxBps, Math.max(minBps, totalBps - audioBps)));
}

// ---------------------------------------------------------------- clipboard

export interface ClipboardLike {
  files?: ArrayLike<File> | null;
  items?: ArrayLike<{ kind: string; type: string; getAsFile: () => File | null }> | null;
}

/** Pasted files are held to the same limit as the files of the compressor's file picker. */
export const MAX_PASTED_FILES = 50;
export const MAX_PASTED_FILE_BYTES = 2 * 1024 * 1024 * 1024;

/** Extension to give a pasted screenshot that has no name (clipboard images are "image.png"). */
function extensionForMime(mime: string): string {
  const m = /^image\/(png|jpeg|webp|gif|bmp|avif)$/i.exec(mime || '');
  if (!m) return 'png';
  return m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase();
}

/**
 * Real files held by a paste event: `files` first (files copied in the explorer), then file items
 * (screenshots). Text is never read here, so a pasted path is never opened. Duplicates are
 * dropped, empty or oversized files are refused, and nameless images get a dated name.
 */
export function extractPastedFiles(
  data: ClipboardLike | null | undefined,
  opts: { now?: Date; maxFiles?: number; maxBytes?: number; makeFile?: (src: File, name: string) => File } = {},
): { files: File[]; skipped: number } {
  const maxFiles = opts.maxFiles ?? MAX_PASTED_FILES;
  const maxBytes = opts.maxBytes ?? MAX_PASTED_FILE_BYTES;
  const now = opts.now ?? new Date();
  const stamp = now.toISOString().slice(0, 19).replace(/[-:T]/g, '');
  const raw: File[] = [];
  if (data?.files) raw.push(...Array.from(data.files));
  if (data?.items) {
    for (const it of Array.from(data.items)) {
      if (it.kind !== 'file') continue;
      const f = it.getAsFile();
      if (f) raw.push(f);
    }
  }
  const seen = new Set<string>();
  const files: File[] = [];
  let skipped = 0;
  let n = 0;
  for (const f of raw) {
    const key = `${f.name}|${f.size}|${f.type}|${f.lastModified}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (f.size <= 0 || f.size > maxBytes || files.length >= maxFiles) {
      skipped += 1;
      continue;
    }
    const generic = !f.name || /^image\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name);
    if (generic) {
      n += 1;
      const name = `Clipboard-${stamp}${n > 1 ? `-${n}` : ''}.${extensionForMime(f.type)}`;
      files.push(opts.makeFile ? opts.makeFile(f, name) : new File([f], name, { type: f.type, lastModified: f.lastModified }));
    } else {
      files.push(f);
    }
  }
  return { files, skipped };
}
