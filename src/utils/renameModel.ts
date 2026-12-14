import type { AudioTagField } from '../types/pdf';
import { titleCase } from './audioTagModel.ts';

/**
 * Batch rename rules, applied in order to
 * the name without its extension. The Electron side checks everything again; this model
 * gives the live preview and the problems shown on each row.
 */

export type RenameRule =
  | { id: string; kind: 'template'; template: string }
  | { id: string; kind: 'replace'; find: string; replace: string; regex: boolean; matchCase: boolean }
  | { id: string; kind: 'insert'; text: string; where: 'start' | 'end' | 'after'; index: number }
  | { id: string; kind: 'remove'; from: 'start' | 'end'; count: number }
  | { id: string; kind: 'case'; mode: 'lower' | 'upper' | 'title' | 'sentence' }
  | {
      id: string;
      kind: 'number';
      start: number;
      step: number;
      pad: number;
      where: 'start' | 'end';
      separator: string;
      perFolder: boolean;
    }
  | { id: string; kind: 'clean'; trim: boolean; collapseSpaces: boolean; underscores: boolean; accents: boolean };

export type RenameRuleKind = RenameRule['kind'];
export type ExtensionMode = 'keep' | 'lower' | 'upper';

export type RenameProblem =
  | 'empty'
  | 'bad-char'
  | 'trailing'
  | 'reserved'
  | 'too-long'
  | 'duplicate'
  | 'exists'
  | 'bad-regex'
  | 'missing-tag';

export interface RenameSource {
  path: string;
  name: string;
  isDirectory: boolean;
  modified?: number;
  /** Audio tags, when a template uses them. */
  tags?: Partial<Record<AudioTagField, string>>;
}

export interface RenamePreview {
  path: string;
  oldName: string;
  newName: string;
  changed: boolean;
  problem?: RenameProblem;
}

let ruleSeq = 0;
export function newRule(kind: RenameRuleKind): RenameRule {
  const id = `r${Date.now().toString(36)}${(ruleSeq++).toString(36)}`;
  switch (kind) {
    case 'template':
      return { id, kind, template: '<name>' };
    case 'replace':
      return { id, kind, find: '', replace: '', regex: false, matchCase: false };
    case 'insert':
      return { id, kind, text: '', where: 'start', index: 0 };
    case 'remove':
      return { id, kind, from: 'start', count: 0 };
    case 'case':
      return { id, kind, mode: 'title' };
    case 'number':
      return { id, kind, start: 1, step: 1, pad: 2, where: 'start', separator: ' - ', perFolder: false };
    case 'clean':
      return { id, kind, trim: true, collapseSpaces: true, underscores: false, accents: false };
  }
}

const BAD_CHARS = /[<>:"/\\|?*\u0000-\u001F]/;
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i;

/** Same rules as validateName in electron/library-rename.cjs. */
export function validateName(name: string): RenameProblem | null {
  if (!name || name === '.' || name === '..') return 'empty';
  if (BAD_CHARS.test(name)) return 'bad-char';
  if (/[. ]$/.test(name) || /^ /.test(name)) return 'trailing';
  if (RESERVED.test(name)) return 'reserved';
  if (name.length > 255) return 'too-long';
  return null;
}

/** Splits "Song.final.mp3" into "Song.final" + ".mp3"; folders and dotfiles keep the whole name. */
export function splitName(name: string, isDirectory: boolean): { stem: string; ext: string } {
  if (isDirectory) return { stem: name, ext: '' };
  const i = name.lastIndexOf('.');
  if (i <= 0) return { stem: name, ext: '' };
  return { stem: name.slice(0, i), ext: name.slice(i) };
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Makes a tag value usable in a file name ("AC/DC" → "AC-DC", "Live: Paris" → "Live - Paris"). */
export function safeTokenValue(value: string): string {
  return value
    .replace(/[\\/]/g, '-')
    .replace(/\s*:\s*/g, ' - ')
    .replace(/[<>"|?*\u0000-\u001F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const TAG_TOKENS: Record<string, AudioTagField> = {
  artist: 'artist',
  title: 'title',
  album: 'album',
  albumartist: 'albumArtist',
  year: 'year',
  track: 'track',
  disc: 'disc',
  genre: 'genre',
  composer: 'composer',
};

export const TEMPLATE_TOKENS = ['<name>', '<n>', '<n:3>', '<parent>', '<date>', '<artist>', '<title>', '<album>', '<albumartist>', '<track>', '<year>', '<disc>', '<genre>'];

/** True when a rule needs the files' audio tags. */
export function rulesNeedTags(rules: RenameRule[]): boolean {
  return rules.some(
    (r) => r.kind === 'template' && /<(artist|title|album|albumartist|year|track|disc|genre|composer)>/i.test(r.template)
  );
}

function pad(n: number, width: number): string {
  const sign = n < 0 ? '-' : '';
  return sign + String(Math.abs(n)).padStart(Math.max(0, width), '0');
}

function parentName(p: string): string {
  const parts = p.split(/[\\/]+/).filter(Boolean);
  return parts.length >= 2 ? parts[parts.length - 2] : '';
}

function dirOf(p: string): string {
  const i = Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/'));
  return i >= 0 ? p.slice(0, i) : '';
}

function isoDate(ms?: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1, 2)}-${pad(d.getDate(), 2)}`;
}

function applyTemplate(template: string, stem: string, src: RenameSource, index: number): { value: string; missing: boolean } {
  let missing = false;
  const value = template.replace(/<([a-z]+)(?::(\d{1,2}))?>/gi, (whole, rawName: string, width?: string) => {
    const name = rawName.toLowerCase();
    if (name === 'name') return stem;
    if (name === 'n') return pad(index + 1, width ? Number(width) : 1);
    if (name === 'parent') return parentName(src.path);
    if (name === 'date') return isoDate(src.modified);
    const field = TAG_TOKENS[name];
    if (!field) return whole; // unknown token: left as is, so the name is reported invalid
    let v = (src.tags?.[field] || '').trim();
    if (field === 'track' || field === 'disc') {
      const num = parseInt(v.split('/')[0], 10);
      v = Number.isFinite(num) ? (field === 'track' ? pad(num, width ? Number(width) : 2) : String(num)) : '';
    }
    if (!v) missing = true;
    return safeTokenValue(v);
  });
  return { value, missing };
}

function changeCase(s: string, mode: 'lower' | 'upper' | 'title' | 'sentence'): string {
  if (mode === 'lower') return s.toLocaleLowerCase();
  if (mode === 'upper') return s.toLocaleUpperCase();
  if (mode === 'title') return titleCase(s);
  const lower = s.toLocaleLowerCase();
  const i = lower.search(/\p{L}/u);
  return i < 0 ? lower : lower.slice(0, i) + lower.charAt(i).toLocaleUpperCase() + lower.slice(i + 1);
}

function compileReplace(rule: Extract<RenameRule, { kind: 'replace' }>): RegExp | null | 'bad' {
  if (!rule.find) return null;
  try {
    return new RegExp(rule.regex ? rule.find : escapeRegex(rule.find), rule.matchCase ? 'gu' : 'giu');
  } catch {
    return 'bad';
  }
}

/**
 * Computes the new names.
 * @param existingByDir names already in each folder (lower-cased keys are compared), used
 *   to flag collisions with files that are not part of the batch.
 */
export function applyRules(
  sources: RenameSource[],
  rules: RenameRule[],
  extMode: ExtensionMode,
  existingByDir?: Map<string, string[]>
): RenamePreview[] {
  const compiled = new Map<string, RegExp | null | 'bad'>();
  for (const r of rules) if (r.kind === 'replace') compiled.set(r.id, compileReplace(r));
  const folderCounters = new Map<string, number>();

  const previews: RenamePreview[] = sources.map((src, index) => {
    const { stem: origStem, ext: origExt } = splitName(src.name, src.isDirectory);
    let stem = origStem;
    let problem: RenameProblem | undefined;
    const dir = dirOf(src.path).toLowerCase();
    const folderIndex = folderCounters.get(dir) ?? 0;
    folderCounters.set(dir, folderIndex + 1);

    for (const rule of rules) {
      switch (rule.kind) {
        case 'template': {
          const res = applyTemplate(rule.template, stem, src, index);
          stem = res.value;
          if (res.missing) problem = problem || 'missing-tag';
          break;
        }
        case 'replace': {
          const re = compiled.get(rule.id);
          if (re === 'bad') problem = problem || 'bad-regex';
          else if (re) stem = stem.replace(re, rule.replace);
          break;
        }
        case 'insert': {
          if (!rule.text) break;
          if (rule.where === 'start') stem = rule.text + stem;
          else if (rule.where === 'end') stem = stem + rule.text;
          else {
            const chars = Array.from(stem);
            const at = Math.max(0, Math.min(chars.length, Math.floor(rule.index) || 0));
            stem = chars.slice(0, at).join('') + rule.text + chars.slice(at).join('');
          }
          break;
        }
        case 'remove': {
          const count = Math.max(0, Math.floor(rule.count) || 0);
          if (!count) break;
          const chars = Array.from(stem);
          stem = (rule.from === 'start' ? chars.slice(count) : chars.slice(0, Math.max(0, chars.length - count))).join('');
          break;
        }
        case 'case':
          stem = changeCase(stem, rule.mode);
          break;
        case 'number': {
          const i = rule.perFolder ? folderIndex : index;
          const value = pad((Number(rule.start) || 0) + i * (Number(rule.step) || 1), Math.min(10, Math.max(0, rule.pad || 0)));
          stem = rule.where === 'start' ? value + rule.separator + stem : stem + rule.separator + value;
          break;
        }
        case 'clean': {
          if (rule.underscores) stem = stem.replace(/_+/g, ' ');
          if (rule.accents) stem = stem.normalize('NFD').replace(/\p{M}+/gu, '').normalize('NFC');
          if (rule.collapseSpaces) stem = stem.replace(/\s{2,}/g, ' ');
          if (rule.trim) stem = stem.trim();
          break;
        }
      }
    }

    const ext = extMode === 'lower' ? origExt.toLowerCase() : extMode === 'upper' ? origExt.toUpperCase() : origExt;
    const newName = stem + ext;
    const changed = newName !== src.name;
    if (changed && !problem) problem = validateName(newName) || undefined;
    if (changed && stem.length === 0) problem = 'empty';
    return { path: src.path, oldName: src.name, newName, changed, problem: changed ? problem : undefined };
  });

  // Collisions, ignoring case (Windows, macOS): inside the batch, and with files left alone.
  const key = (dir: string, name: string) => `${dir.toLowerCase()}|${name.normalize('NFC').toLowerCase()}`;
  const sourceKeys = new Set(previews.map((p) => key(dirOf(p.path), p.oldName)));
  const targets = new Map<string, number[]>();
  previews.forEach((p, i) => {
    const k = key(dirOf(p.path), p.newName);
    targets.set(k, [...(targets.get(k) || []), i]);
  });
  for (const idxs of targets.values()) {
    if (idxs.length > 1) for (const i of idxs) if (previews[i].changed && !previews[i].problem) previews[i].problem = 'duplicate';
  }
  if (existingByDir) {
    const existing = new Set<string>();
    for (const [dir, names] of existingByDir) for (const n of names) existing.add(key(dir, n));
    for (const p of previews) {
      if (!p.changed || p.problem) continue;
      const k = key(dirOf(p.path), p.newName);
      if (existing.has(k) && !sourceKeys.has(k)) p.problem = 'exists';
    }
  }
  return previews;
}
