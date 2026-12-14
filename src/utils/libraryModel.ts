import type { LibraryEntry, LibraryRoot } from '../types/pdf';

/** Types Kaona Files opens itself (same list as SUPPORTED_EXT_REGEX in electron/main.cjs). */
export const LIBRARY_OPENABLE_EXT = new Set([
  'pdf', 'epub', 'fb2', 'cbz', 'md', 'markdown', 'mdx', 'txt', 'key', 'pptx', 'docx', 'odt',
  'xlsx', 'csv', 'tsv', 'html', 'htm', 'png', 'jpg', 'jpeg', 'webp', 'bmp',
]);

/** Types the OS usually draws a thumbnail for. */
export const LIBRARY_THUMB_EXT = new Set([
  'png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'heic', 'tif', 'tiff', 'avif',
  'pdf', 'mp4', 'mov', 'mkv', 'avi', 'webm', 'mp3', 'flac', 'm4a',
]);

export type LibrarySortKey = 'name' | 'size' | 'modified' | 'type';

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function sortEntries(
  entries: LibraryEntry[],
  key: LibrarySortKey,
  descending = false
): LibraryEntry[] {
  const dir = descending ? -1 : 1;
  return [...entries].sort((a, b) => {
    // Folders always first, whatever the order.
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
    let cmp = 0;
    if (key === 'size') cmp = (a.size ?? -1) - (b.size ?? -1);
    else if (key === 'modified') cmp = (a.modified ?? 0) - (b.modified ?? 0);
    else if (key === 'type') cmp = collator.compare(a.ext, b.ext);
    if (cmp === 0) cmp = collator.compare(a.name, b.name);
    return cmp * dir;
  });
}

function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Every word of the query must appear in the name (case and accent insensitive). */
export function filterEntries(entries: LibraryEntry[], query: string): LibraryEntry[] {
  const terms = fold(query.trim()).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return entries;
  return entries.filter((e) => {
    const name = fold(e.name);
    return terms.every((t) => name.includes(t));
  });
}

function isWindowsPath(p: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(p) || p.includes('\\');
}

function trimSep(p: string): string {
  if (/^[a-zA-Z]:[\\/]?$/.test(p)) return `${p.slice(0, 2)}\\`;
  if (p === '/') return p;
  return p.replace(/[\\/]+$/, '');
}

export function isSameOrInside(child: string, parent: string): boolean {
  const win = isWindowsPath(parent) || isWindowsPath(child);
  const norm = (s: string) => {
    const t = trimSep(s).replace(/\//g, win ? '\\' : '/');
    return win ? t.toLowerCase() : t;
  };
  const c = norm(child);
  const p = norm(parent);
  if (c === p) return true;
  const sep = win ? '\\' : '/';
  return c.startsWith(p.endsWith(sep) ? p : p + sep);
}

/** The root that contains `dirPath` most closely (longest path), if any. */
export function findRootFor(dirPath: string, roots: LibraryRoot[]): LibraryRoot | null {
  let best: LibraryRoot | null = null;
  for (const root of roots) {
    if (root.kind === 'standard') continue; // shortcuts, not roots
    if (isSameOrInside(dirPath, root.path) && (!best || root.path.length > best.path.length)) {
      best = root;
    }
  }
  return best;
}

export interface Crumb {
  label: string;
  path: string;
}

/** Breadcrumb from the containing root down to `dirPath`. */
export function buildBreadcrumb(dirPath: string, root: LibraryRoot | null, rootLabel: string): Crumb[] {
  if (!root) return [{ label: dirPath, path: dirPath }];
  const win = isWindowsPath(root.path) || isWindowsPath(dirPath);
  const sep = win ? '\\' : '/';
  const rootPath = trimSep(root.path);
  const crumbs: Crumb[] = [{ label: rootLabel, path: rootPath }];
  const rest = trimSep(dirPath).slice(rootPath.length).split(/[\\/]+/).filter(Boolean);
  let acc = rootPath;
  for (const part of rest) {
    acc = acc.endsWith(sep) ? acc + part : acc + sep + part;
    crumbs.push({ label: part, path: acc });
  }
  return crumbs;
}

/** Parent folder, or null at a root. */
export function parentPath(dirPath: string, root: LibraryRoot | null): string | null {
  if (!root) return null;
  const current = trimSep(dirPath);
  if (trimSep(root.path).toLowerCase() === current.toLowerCase()) return null;
  const idx = Math.max(current.lastIndexOf('\\'), current.lastIndexOf('/'));
  if (idx < 0) return null;
  const parent = current.slice(0, idx);
  if (/^[a-zA-Z]:$/.test(parent)) return `${parent}\\`;
  return parent || '/';
}

/** Selection after a click: plain, Ctrl/Cmd (toggle) or Shift (range from the anchor). */
export function nextSelection(
  ordered: string[],
  current: Set<string>,
  anchor: string | null,
  clicked: string,
  mods: { toggle: boolean; range: boolean }
): { selection: Set<string>; anchor: string } {
  if (mods.range && anchor && ordered.includes(anchor)) {
    const a = ordered.indexOf(anchor);
    const b = ordered.indexOf(clicked);
    const [from, to] = a < b ? [a, b] : [b, a];
    const range = new Set(ordered.slice(from, to + 1));
    if (mods.toggle) for (const p of current) range.add(p);
    return { selection: range, anchor };
  }
  if (mods.toggle) {
    const next = new Set(current);
    if (next.has(clicked)) next.delete(clicked);
    else next.add(clicked);
    return { selection: next, anchor: clicked };
  }
  return { selection: new Set([clicked]), anchor: clicked };
}

export function formatBytes(bytes?: number): string {
  if (bytes == null) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}
