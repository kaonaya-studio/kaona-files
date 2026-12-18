// Global shortcuts the user attached to commands. The page sends {id, combo}; only the id goes back.

const MOD_TO_ACCEL = { Ctrl: 'Control', Alt: 'Alt', Shift: 'Shift', Meta: 'Super' };
const NAMED_KEYS = new Set([
  'Space', 'Up', 'Down', 'Left', 'Right', 'Home', 'End', 'PageUp', 'PageDown', 'Insert', 'Delete',
  'Enter', 'Backspace', 'Tab', 'PrintScreen',
]);
const PUNCTUATION = new Set([',', '.', '/', ';', "'", '[', ']', '\\', '-', '=', '`']);
const ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const MAX_SHORTCUTS = 64;

function isKey(key) {
  return (
    /^[A-Z0-9]$/.test(key) ||
    /^F([1-9]|1[0-9]|2[0-4])$/.test(key) ||
    NAMED_KEYS.has(key) ||
    PUNCTUATION.has(key)
  );
}

/** "Ctrl+Shift+K" to an Electron accelerator, or null when the combo is not a plain one. */
function toAccelerator(combo) {
  if (typeof combo !== 'string' || combo.length > 40) return null;
  const idx = combo.lastIndexOf('+', combo.length - 2);
  const mods = idx < 0 ? [] : combo.slice(0, idx).split('+');
  const key = idx < 0 ? combo : combo.slice(idx + 1);
  if (!isKey(key) || !mods.length) return null; // a global shortcut always has a modifier
  const seen = new Set();
  for (const m of mods) {
    if (!MOD_TO_ACCEL[m] || seen.has(m)) return null;
    seen.add(m);
  }
  if (seen.has('Ctrl') && seen.has('Alt') && !seen.has('Meta') && /^[A-Z0-9]$/.test(key)) return null; // AltGr
  return [...mods.map((m) => MOD_TO_ACCEL[m]), key].join('+');
}

function createGlobalShortcuts({ globalShortcut, onFire }) {
  let registered = [];

  function clear() {
    for (const accel of registered) {
      try {
        globalShortcut.unregister(accel);
      } catch {
        // already gone
      }
    }
    registered = [];
  }

  /** Replaces the whole registration; returns { results: { [id]: 'ok' | 'taken' | 'invalid' } }. */
  function apply(list) {
    clear();
    const results = {};
    if (!Array.isArray(list)) return { results };
    const used = new Set();
    for (const item of list.slice(0, MAX_SHORTCUTS)) {
      const id = item && typeof item.id === 'string' ? item.id : '';
      if (!ID_PATTERN.test(id)) continue;
      const accel = toAccelerator(item.combo);
      if (!accel || used.has(accel)) {
        results[id] = 'invalid';
        continue;
      }
      let ok = false;
      try {
        ok = globalShortcut.register(accel, () => onFire(id));
      } catch {
        ok = false;
      }
      if (ok) {
        used.add(accel);
        registered.push(accel);
        results[id] = 'ok';
      } else {
        results[id] = 'taken';
      }
    }
    return { results };
  }

  return { apply, clear };
}

module.exports = { toAccelerator, createGlobalShortcuts };
