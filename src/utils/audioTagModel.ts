import type { AudioTagField, AudioTagInfo } from '../types/pdf';

export const TAG_FIELDS: AudioTagField[] = [
  'title',
  'artist',
  'album',
  'albumArtist',
  'year',
  'track',
  'disc',
  'genre',
  'composer',
  'comment',
];

export const TAGGABLE_EXT = new Set(['mp3', 'flac']);

export type FieldPatch = Partial<Record<AudioTagField, string>>;

/** Value shared by every file, or `mixed` when they differ. */
export function mergeFields(infos: AudioTagInfo[]): Record<AudioTagField, { value: string; mixed: boolean }> {
  const out = {} as Record<AudioTagField, { value: string; mixed: boolean }>;
  for (const f of TAG_FIELDS) {
    const values = new Set(infos.filter((i) => i.ok).map((i) => i.fields?.[f] ?? ''));
    out[f] = values.size <= 1 ? { value: [...values][0] ?? '', mixed: false } : { value: '', mixed: true };
  }
  return out;
}

/**
 * What to write: per-file values from the tools, then the fields edited for everyone on top.
 * A file whose values would not change is left out.
 */
export function buildWriteItems(
  infos: AudioTagInfo[],
  perFile: Record<string, FieldPatch>,
  common: FieldPatch
): Array<{ path: string; fields: FieldPatch }> {
  const items: Array<{ path: string; fields: FieldPatch }> = [];
  for (const info of infos) {
    if (!info.ok) continue;
    const wanted: FieldPatch = { ...(perFile[info.path] || {}), ...common };
    const fields: FieldPatch = {};
    for (const [k, v] of Object.entries(wanted) as Array<[AudioTagField, string]>) {
      const next = (v ?? '').trim();
      if (next !== (info.fields?.[k] ?? '').trim()) fields[k] = next;
    }
    if (Object.keys(fields).length > 0) items.push({ path: info.path, fields });
  }
  return items;
}

// DJ, USA, AC/DC, R&B: kept as written. Longer all-caps words (SIDE) are title-cased.
const SMALL_ACRONYM = /^(?:[A-Z]{2,3}|(?=[A-Z0-9&./-]*[&./-])[A-Z0-9&./-]{2,6})$/;

/** "the dark SIDE of the moon" -> "The Dark SIDE Of The Moon" (short all-caps words kept: DJ, AC/DC). */
export function titleCase(s: string): string {
  return s.replace(/[^\s()[\]{}"«»_-]+/gu, (word) => {
    if (SMALL_ACRONYM.test(word)) return word;
    const lower = word.toLocaleLowerCase();
    return lower.charAt(0).toLocaleUpperCase() + lower.slice(1);
  });
}

export function cleanSpaces(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

/** Track numbers in the given order: "01/12" style when `pad`, else "1/12". */
export function numberTracks(paths: string[], pad = true): Record<string, FieldPatch> {
  const total = paths.length;
  const width = pad ? Math.max(2, String(total).length) : 1;
  const out: Record<string, FieldPatch> = {};
  paths.forEach((p, i) => {
    out[p] = { track: `${String(i + 1).padStart(width, '0')}/${total}` };
  });
  return out;
}

const TOKEN_FIELDS: Record<string, AudioTagField | null> = {
  title: 'title',
  artist: 'artist',
  album: 'album',
  albumartist: 'albumArtist',
  year: 'year',
  track: 'track',
  disc: 'disc',
  genre: 'genre',
  composer: 'composer',
  skip: null,
};

/**
 * Reads tags from a file name with a pattern such as "%track% - %artist% - %title%".
 * Returns null when the name does not match. The extension is ignored.
 */
export function fieldsFromFilename(fileName: string, pattern: string): FieldPatch | null {
  const base = fileName.replace(/\.[^.]+$/, '');
  const fields: Array<AudioTagField | null> = [];
  let regex = '^';
  let last = 0;
  const tokenRe = /%([a-z]+)%/gi;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(pattern))) {
    const key = m[1].toLowerCase();
    if (!(key in TOKEN_FIELDS)) return null;
    regex += escapeRegex(pattern.slice(last, m.index));
    regex += key === 'track' || key === 'disc' || key === 'year' ? '\\s*(\\d+(?:\\s*/\\s*\\d+)?)\\s*' : '(.+?)';
    fields.push(TOKEN_FIELDS[key]);
    last = m.index + m[0].length;
  }
  if (fields.length === 0) return null;
  regex += `${escapeRegex(pattern.slice(last))}$`;
  const match = new RegExp(regex, 'u').exec(base);
  if (!match) return null;
  const out: FieldPatch = {};
  fields.forEach((f, i) => {
    if (!f) return;
    const v = cleanSpaces(match[i + 1].replace(/_/g, ' '));
    if (v) out[f] = f === 'track' || f === 'disc' ? v.replace(/\s+/g, '') : v;
  });
  return out;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
