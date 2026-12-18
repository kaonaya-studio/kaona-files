/**
 * Keyboard shortcuts the user attaches to commands (the ids of the command palette).
 * A shortcut works inside the app; ticking "Everywhere" makes it global, registered by the desktop shell.
 * No shortcut is global by default.
 */

export interface UserShortcut {
  combo: string;
  global: boolean;
}

export type GlobalStatus = 'ok' | 'taken' | 'invalid';

export interface CatalogCommand {
  id: string;
  title: string;
  category: string;
  /** Built-in shortcut text shown in the palette, if any. */
  shortcut?: string;
  disabled?: boolean;
  run: () => void;
}

const STORAGE_KEY = 'kaona:shortcuts:v1';
const MODS = ['Ctrl', 'Alt', 'Shift', 'Meta'] as const;

export const isMac = (): boolean =>
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || '');

// ─── Combos ────────────────────────────────────────────────────────────────

const KEY_ALIASES: Record<string, string> = {
  ' ': 'Space',
  spacebar: 'Space',
  arrowup: 'Up',
  arrowdown: 'Down',
  arrowleft: 'Left',
  arrowright: 'Right',
  esc: 'Escape',
  control: 'Ctrl',
  ctrl: 'Ctrl',
  alt: 'Alt',
  shift: 'Shift',
  meta: 'Meta',
  cmd: 'Meta',
  command: 'Meta',
  win: 'Meta',
  super: 'Meta',
  option: 'Alt',
  del: 'Delete',
  return: 'Enter',
  printscreen: 'PrintScreen',
  'impr. écran': 'PrintScreen',
};

function normaliseKeyName(key: string): string {
  const alias = KEY_ALIASES[key.toLowerCase()];
  if (alias) return alias;
  return key.length === 1 ? key.toUpperCase() : key;
}

/** The key of an event, independent of the keyboard layout for letters and digits. */
export function keyFromEvent(e: Pick<KeyboardEvent, 'key' | 'code'>): string {
  if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3);
  if (/^Digit[0-9]$/.test(e.code)) return e.code.slice(5);
  return normaliseKeyName(e.key);
}

const isModifierKey = (k: string) => k === 'Control' || k === 'Alt' || k === 'Shift' || k === 'Meta' || k === 'AltGraph';

/** "Ctrl+Shift+K" from an event; null while only modifiers are held. */
export function comboFromEvent(e: KeyboardEvent): string | null {
  if (isModifierKey(e.key) || e.key === 'Dead' || e.key === 'Process') return null;
  const parts: string[] = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  if (e.metaKey) parts.push('Meta');
  parts.push(keyFromEvent(e));
  return parts.join('+');
}

/** The modifiers currently held, for the live preview of the recorder. */
export function heldModifiers(e: KeyboardEvent): string[] {
  const parts: string[] = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  if (e.metaKey) parts.push('Meta');
  return parts;
}

/** Canonical form of a combo written by hand ("ctrl + o", "Ctrl O", "Cmd+⇧+2"). */
export function normaliseCombo(text: string): string | null {
  const raw = text.trim();
  if (!raw) return null;
  const tokens = raw.includes('+') && raw.length > 1 ? raw.split('+') : raw.split(/\s+/);
  const mods = new Set<string>();
  let key = '';
  for (let tok of tokens) {
    tok = tok.trim();
    if (!tok) {
      // "Ctrl++" : the plus sign is the key
      key = '+';
      continue;
    }
    const name = normaliseKeyName(tok);
    if ((MODS as readonly string[]).includes(name)) mods.add(name);
    else if (key) return null;
    else key = name;
  }
  if (!key) return null;
  return [...MODS.filter((m) => mods.has(m)), key].join('+');
}

export function comboParts(combo: string): { mods: string[]; key: string } {
  const idx = combo.lastIndexOf('+', combo.length - 2);
  if (idx < 0) return { mods: [], key: combo };
  return { mods: combo.slice(0, idx).split('+'), key: combo.slice(idx + 1) };
}

const isFunctionKey = (k: string) => /^F([1-9]|1[0-9]|2[0-4])$/.test(k);
const isLetterOrDigit = (k: string) => /^[A-Z0-9]$/.test(k);

// ─── Rules ─────────────────────────────────────────────────────────────────

export type RefusalCode =
  | 'needMod'
  | 'needModGlobal'
  | 'altGr'
  | 'option'
  | 'reserved'
  | 'escape';

/** Combinations the editing surface or the system keeps for themselves. */
const RESERVED = new Set([
  'Ctrl+C', 'Ctrl+V', 'Ctrl+X', 'Ctrl+A', 'Ctrl+Z', 'Ctrl+Y', 'Ctrl+Shift+Z', 'Ctrl+W', 'Ctrl+Tab',
  'Meta+C', 'Meta+V', 'Meta+X', 'Meta+A', 'Meta+Z', 'Shift+Meta+Z', 'Meta+W', 'Meta+Q', 'Meta+H', 'Meta+M',
  'Alt+F4', 'Alt+Tab', 'Ctrl+Alt+Delete', 'Ctrl+Shift+Escape', 'Meta+L', 'Meta+D', 'Meta+E', 'Meta+R',
]);

export function refusalFor(combo: string, global: boolean, mac = isMac()): RefusalCode | null {
  const { mods, key } = comboParts(combo);
  if (key === 'Escape') return 'escape';
  const hasMod = mods.some((m) => m === 'Ctrl' || m === 'Alt' || m === 'Meta');
  if (global) {
    if (!hasMod) return 'needModGlobal';
  } else if (!hasMod && !isFunctionKey(key)) {
    return 'needMod';
  }
  if (mods.includes('Ctrl') && mods.includes('Alt') && !mods.includes('Meta') && isLetterOrDigit(key)) return 'altGr';
  if (mac && mods.includes('Alt') && !mods.includes('Ctrl') && !mods.includes('Meta') && isLetterOrDigit(key)) return 'option';
  if (RESERVED.has(combo)) return 'reserved';
  return null;
}

/** Combinations the app's own key handler already answers to. */
const APP_FIXED: Array<{ combo: string; name: string }> = [
  { combo: 'Ctrl+K', name: 'Command palette' },
  { combo: 'F1', name: 'Command palette' },
  { combo: 'F5', name: 'Presentation' },
  { combo: 'F11', name: 'Zen mode' },
  { combo: 'Ctrl+B', name: 'Sidebar' },
  { combo: 'Ctrl+P', name: 'Print' },
  { combo: 'Ctrl+O', name: 'Open' },
  { combo: 'Ctrl+S', name: 'Save' },
  { combo: 'Ctrl+Shift+S', name: 'Save as' },
  { combo: 'Ctrl+F', name: 'Search' },
  { combo: 'Ctrl+0', name: 'Fit width' },
  { combo: 'Ctrl+,', name: 'Settings' },
];

/** Default shortcuts of the other Kaona apps (kept distinct so none steals another's keys). */
export const SUITE_DEFAULTS: Array<{ combo: string; app: string; action: string }> = [
  { combo: 'Ctrl+Meta+Space', app: 'Kaona Flow', action: 'Hands-free' },
  { combo: 'PrintScreen', app: 'Kaona Capture', action: 'Capture' },
  { combo: 'Shift+PrintScreen', app: 'Kaona Capture', action: 'Record' },
  { combo: 'Ctrl+PrintScreen', app: 'Kaona Capture', action: 'Replay' },
  { combo: 'Shift+Meta+2', app: 'Kaona Capture', action: 'Capture' },
  { combo: 'Shift+Meta+7', app: 'Kaona Capture', action: 'Record' },
  { combo: 'Shift+Meta+8', app: 'Kaona Capture', action: 'Replay' },
  { combo: 'Alt+Space', app: 'Kaona Wheel', action: 'Wheel' },
];

export type Conflict =
  | { kind: 'app'; name: string }
  | { kind: 'suite'; app: string; action: string }
  | { kind: 'custom'; id: string; name: string };

/** What a combo would collide with, other than the command being edited. */
export function findConflict(
  combo: string,
  ownId: string,
  catalog: CatalogCommand[],
  all: Record<string, UserShortcut> = getAll()
): Conflict | null {
  for (const c of catalog) {
    if (c.id === ownId || !c.shortcut) continue;
    for (const part of c.shortcut.split(' / ')) {
      if (normaliseCombo(part) === combo) return { kind: 'app', name: c.title };
    }
  }
  for (const f of APP_FIXED) if (f.combo === combo) return { kind: 'app', name: f.name };
  for (const [id, s] of Object.entries(all)) {
    if (id !== ownId && s.combo === combo) {
      return { kind: 'custom', id, name: catalog.find((c) => c.id === id)?.title ?? id };
    }
  }
  const suite = SUITE_DEFAULTS.find((s) => s.combo === combo);
  if (suite) return { kind: 'suite', app: suite.app, action: suite.action };
  return null;
}

// ─── Store ─────────────────────────────────────────────────────────────────

let cache: Record<string, UserShortcut> | null = null;
let catalog: CatalogCommand[] = [];
let globalStatus: Record<string, GlobalStatus> = {};
const listeners = new Set<() => void>();
let version = 0;

function read(): Record<string, UserShortcut> {
  if (cache) return cache;
  const out: Record<string, UserShortcut> = {};
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') as Record<string, Partial<UserShortcut>>;
    for (const [id, s] of Object.entries(parsed)) {
      const combo = typeof s?.combo === 'string' ? normaliseCombo(s.combo) : null;
      if (combo) out[id] = { combo, global: s.global === true };
    }
  } catch {
    // unreadable storage: start empty
  }
  cache = out;
  return out;
}

function emit() {
  version += 1;
  listeners.forEach((l) => l());
}

export function getAll(): Record<string, UserShortcut> {
  return read();
}

export function setShortcut(id: string, shortcut: UserShortcut): void {
  const next = { ...read(), [id]: { combo: shortcut.combo, global: shortcut.global } };
  cache = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // storage full: kept for this session
  }
  emit();
  void syncGlobal();
}

export function removeShortcut(id: string): void {
  const next = { ...read() };
  delete next[id];
  cache = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // storage full: kept for this session
  }
  const status = { ...globalStatus };
  delete status[id];
  globalStatus = status;
  emit();
  void syncGlobal();
}

export function setCatalog(list: CatalogCommand[]): void {
  catalog = list;
  emit();
}
export const getCatalog = (): CatalogCommand[] => catalog;
export const getGlobalStatus = (): Record<string, GlobalStatus> => globalStatus;

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export const getVersion = (): number => version;

export function runCommand(id: string): boolean {
  const cmd = catalog.find((c) => c.id === id);
  if (!cmd || cmd.disabled) return false;
  cmd.run();
  return true;
}

/** Command bound to a combo for in-app use (global ones are fired by the desktop shell). */
export function commandForCombo(combo: string): CatalogCommand | null {
  for (const [id, s] of Object.entries(read())) {
    if (s.global || s.combo !== combo) continue;
    return catalog.find((c) => c.id === id) ?? null;
  }
  return null;
}

// ─── Global shortcuts (desktop shell) ──────────────────────────────────────

export const hasGlobalSupport = (): boolean =>
  typeof window !== 'undefined' && typeof window.kaonaDesktop?.setGlobalShortcuts === 'function';

let syncing: Promise<void> | null = null;
let syncAgain = false;

/** Sends the global list to the desktop shell and keeps what it answers for the settings screen. */
export async function syncGlobal(): Promise<void> {
  if (!hasGlobalSupport()) return;
  if (syncing) {
    syncAgain = true;
    return;
  }
  syncing = (async () => {
    do {
      syncAgain = false;
      const list = Object.entries(read())
        .filter(([, s]) => s.global)
        .map(([id, s]) => ({ id, combo: s.combo }));
      try {
        const res = await window.kaonaDesktop!.setGlobalShortcuts!(list);
        globalStatus = (res && res.results) || {};
      } catch {
        globalStatus = Object.fromEntries(list.map((l) => [l.id, 'invalid' as GlobalStatus]));
      }
      emit();
    } while (syncAgain);
  })().finally(() => {
    syncing = null;
  });
  await syncing;
}

let globalHooked = false;
/** Registers the saved global shortcuts and listens for the shell firing them. */
export function startGlobalShortcuts(): void {
  if (globalHooked || !hasGlobalSupport()) return;
  globalHooked = true;
  window.kaonaDesktop!.onGlobalShortcut?.((id: string) => {
    runCommand(id);
  });
  void syncGlobal();
}

/** A combo as written on the keys of this platform ("Ctrl+Meta+K" shows "Ctrl+Win+K"). */
export function displayCombo(combo: string, mac = isMac()): string {
  const { mods, key } = comboParts(combo);
  const name = (k: string) =>
    k === 'Meta' ? (mac ? 'Cmd' : 'Win') : k === 'PrintScreen' ? 'Prt Sc' : k === 'Escape' ? 'Esc' : k;
  return [...mods, key].map(name).join('+');
}

export const RECORD_EVENT = 'kaona:record-shortcut';
/** Opens the recorder for a command, from anywhere (settings, context menu). */
export function openRecorder(id: string): void {
  window.dispatchEvent(new CustomEvent(RECORD_EVENT, { detail: id }));
}
