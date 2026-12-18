// Startup / background / Dock / tray, the macOS "ghost window", the admin preview and the
// standards of the suite for the new strings (15 languages, no emoji).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ACCOUNT_STRINGS, ACCOUNT_STRING_KEYS, accountString } from '../src/i18n/accountStrings.ts';
import {
  PREVIEW_NON_ADMIN_KEY,
  isAdminView,
  readPreviewNonAdmin,
  showsAdminPreviewSwitch,
  writePreviewNonAdmin,
} from '../src/utils/adminPreview.ts';
import { KAONA_THEME_PALETTES, resolveAppearanceTokens } from '../src/utils/appearanceEngine.ts';
import { DEFAULT_APPEARANCE_PREFS } from '../src/types/pdf.ts';

const require = createRequire(import.meta.url);
const bg = require('../electron/background-mode.cjs');

const LANGS = ['en', 'fr', 'es', 'de', 'it', 'pt', 'nl', 'pl', 'tr', 'ru', 'ar', 'sv', 'ja', 'ko', 'zh'];
const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
// Pictographic emoji and the variation selector that turns a symbol into one.
const EMOJI_RE = /\p{Extended_Pictographic}|️/u;

test('préférences arrière-plan : valeurs strictes, fichier propre au processus principal', () => {
  assert.deepEqual(bg.sanitizePrefs(null), bg.DEFAULT_PREFS);
  assert.deepEqual(bg.sanitizePrefs({ startMinimized: 'yes', closeToBackground: 1, hideDockWhenMinimized: true, extra: true }), {
    startMinimized: false,
    closeToBackground: false,
    hideDockWhenMinimized: true,
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kf-bg-'));
  assert.deepEqual(bg.loadPrefs(dir), bg.DEFAULT_PREFS, 'no file: defaults');
  bg.savePrefs(dir, { startMinimized: true, closeToBackground: true });
  assert.deepEqual(bg.loadPrefs(dir), { startMinimized: true, closeToBackground: true, hideDockWhenMinimized: false });
  fs.writeFileSync(path.join(dir, bg.PREFS_FILE), '{broken');
  assert.deepEqual(bg.loadPrefs(dir), bg.DEFAULT_PREFS, 'damaged file: defaults');
});

test('démarrer réduit, fermer en arrière-plan, masquer du Dock : décisions', () => {
  const on = { startMinimized: true, closeToBackground: true, hideDockWhenMinimized: true };
  for (const platform of ['win32', 'darwin']) {
    assert.equal(bg.supportsBackground(platform), true);
    assert.equal(bg.closeAction(on, { platform }), 'hide');
    assert.equal(bg.minimizedPresentation(on, platform), 'hide');
  }
  // Linux: a tray may be invisible (GNOME without AppIndicator): never hide the window there.
  assert.equal(bg.supportsBackground('linux'), false);
  assert.equal(bg.closeAction(on, { platform: 'linux' }), 'close');
  assert.equal(bg.minimizedPresentation(on, 'linux'), 'minimize');
  assert.equal(bg.shouldStartHidden(on), true);
  assert.equal(bg.shouldStartHidden(on, { openingFiles: true }), false, 'never when opening a file');
  assert.equal(bg.shouldStartHidden(bg.DEFAULT_PREFS), false);
  assert.equal(bg.closeAction(on, { quitting: true, platform: 'win32' }), 'close', 'Quit and updates still quit');
  assert.equal(bg.closeAction(bg.DEFAULT_PREFS, { platform: 'win32' }), 'close');
  assert.equal(bg.minimizedPresentation(bg.DEFAULT_PREFS, 'darwin'), 'minimize');
});

test('tray : Ouvrir / Paramètres / Quitter en 15 langues, icône Template sur macOS', () => {
  assert.deepEqual(Object.keys(bg.TRAY_STRINGS), LANGS);
  for (const lang of LANGS) {
    const labels = bg.TRAY_STRINGS[lang];
    assert.deepEqual(Object.keys(labels), ['open', 'settings', 'quit'], lang);
    for (const v of Object.values(labels)) {
      assert.ok(v.trim().length > 0, lang);
      assert.doesNotMatch(v, EMOJI_RE, `${lang}: no emoji`);
    }
  }
  assert.equal(bg.trayLabels('fr-FR').settings, 'Paramètres');
  assert.equal(bg.trayLabels('pt_BR').quit, 'Sair');
  assert.equal(bg.trayLabels('xx').open, 'Open Kaona Files');

  const mac = bg.trayIconPath('/app/electron', 'darwin');
  assert.match(path.basename(mac), /Template\.png$/);
  for (const f of ['trayTemplate.png', 'trayTemplate@2x.png']) {
    assert.ok(fs.existsSync(new URL(`../electron/tray/${f}`, import.meta.url)), `${f} shipped under electron/`);
  }
  assert.equal(path.basename(bg.trayIconPath('/app/electron', 'win32')), 'icon.ico');
});

test('main : fenêtres auxiliaires hors de Mission Control, tray gardé, fenêtre ramenée partout', () => {
  const main = read('electron/main.cjs');
  const windows = [...main.matchAll(/new BrowserWindow\(\{([\s\S]*?)\n\s*\}\);/g)];
  assert.ok(windows.length >= 2);
  for (const [, opts] of windows) {
    if (/show:\s*false/.test(opts)) {
      assert.match(opts, /hiddenInMissionControl:\s*true/, 'every hidden window stays out of Mission Control');
    }
  }
  assert.match(main, /printWin\.hide\(\);/);
  assert.match(main, /setHiddenInMissionControl\(true\)/);
  assert.match(main, /^let tray = null;/m, 'module-level Tray reference');
  assert.match(main, /icon\.setTemplateImage\(true\)/);
  assert.match(main, /app\.dock\.hide\(\)/);
  assert.match(main, /setSkipTaskbar\(true\)/);
  // Dock click and a double-clicked file bring a hidden window back.
  assert.match(main, /app\.on\('activate', \(\) => \{\s*\/\/[^\n]*\n\s*if \(mainWindow && !mainWindow\.isDestroyed\(\)\) showMainWindow\(\);/);
  assert.match(main, /app\.on\('open-file'[\s\S]*?showMainWindow\(\);[\s\S]*?kaona:open-external-files/);
  assert.match(main, /app\.on\('before-quit', \(\) => \{\s*isQuitting = true;/);
  // Tray Quit asks the window first (unsaved documents), with a fallback if it does not answer.
  assert.match(main, /label: labels\.quit, click: \(\) => requestQuitFromTray\(\)/);
  assert.match(main, /wc\.send\('kaona:request-quit'\)/);
  assert.match(main, /quitFallbackTimer = setTimeout\(quitNow, 5000\)/);
  const app = read('src/App.tsx');
  assert.match(app, /onRequestQuit\?\.\(handleTrayQuitRequest\)/);
  assert.match(app, /kind: 'close-window', dirtyCount: dirtyTabs\.length, quit: true/);
});

test('SSO : jetons cantonnés au processus principal, préchargement sans jeton', () => {
  const preload = read('electron/preload.cjs');
  assert.match(preload, /account: \{/);
  assert.doesNotMatch(preload, /pollToken|Bearer/);
  const main = read('electron/main.cjs');
  assert.match(main, /createKaonaAccount\(/);
  assert.doesNotMatch(main, /kaona-session\.json/, 'never the session file of another Kaona app');
});

test('aperçu utilisateur standard : clé kaona:previewNonAdmin, interrupteur sur le vrai drapeau', () => {
  assert.equal(PREVIEW_NON_ADMIN_KEY, 'kaona:previewNonAdmin');
  const store = new Map();
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, v),
    removeItem: (k) => store.delete(k),
  };
  assert.equal(readPreviewNonAdmin(storage), false);
  writePreviewNonAdmin(storage, true);
  assert.equal(readPreviewNonAdmin(storage), true);
  assert.equal(isAdminView(true, false), true);
  assert.equal(isAdminView(true, true), false, 'preview hides admin tools');
  assert.equal(showsAdminPreviewSwitch(true), true, 'the switch stays to turn the preview off');
  assert.equal(isAdminView(false, false), false);
  assert.equal(isAdminView(undefined, false), false);
  assert.equal(showsAdminPreviewSwitch(false), false);
  writePreviewNonAdmin(storage, false);
  assert.equal(readPreviewNonAdmin(storage), false);
});

test('chaînes du compte et de l’arrière-plan : 15 langues, mêmes variables, aucun emoji', () => {
  assert.deepEqual(Object.keys(ACCOUNT_STRINGS), LANGS);
  const en = ACCOUNT_STRINGS.en;
  for (const lang of LANGS) {
    const dict = ACCOUNT_STRINGS[lang];
    assert.deepEqual(Object.keys(dict), ACCOUNT_STRING_KEYS, `${lang}: same keys`);
    for (const key of ACCOUNT_STRING_KEYS) {
      assert.ok(dict[key].trim().length > 0, `${lang}.${key}`);
      assert.deepEqual(placeholders(dict[key]), placeholders(en[key]), `${lang}.${key}: variables`);
      assert.doesNotMatch(dict[key], EMOJI_RE, `${lang}.${key}: no emoji`);
    }
  }
  assert.equal(accountString('fr', 'signedInAs', { name: 'a@b.c' }), 'Connecté en tant que a@b.c');
  assert.equal(accountString('fr', 'startMinimized'), 'Démarrer réduit');
  assert.equal(accountString('fr', 'closeToBackground'), 'Fermer garde en arrière-plan');
  assert.equal(accountString('fr', 'hideDock'), 'Masquer du Dock quand réduit');
});

test('interface : logo Kaona Files dans la sidebar, largeur par défaut, icône de mise à jour, thème teinté', () => {
  const app = read('src/App.tsx');
  const sidebarLogos = app.match(/<div className="brand px-1 pb-\d">\s*<img\s+src="\.\/app-icon\.png"/g) || [];
  assert.equal(sidebarLogos.length, 2, 'both sidebars show the Kaona Files icon');
  assert.match(app, /const DEFAULT_LEFT_SIDE_WIDTH = 264;/);
  assert.match(read('src/index.css'), /--k-side-w: 264px;/);
  assert.match(app, /k-winbtn k-winbtn--update/);
  assert.ok(app.includes('<WindowControls'), 'the window controls are drawn by WindowControls');
  assert.ok(
    app.indexOf('k-winbtn--update') < app.indexOf('<WindowControls'),
    'the update icon sits left of Minimize'
  );
  for (const file of ['src/components/KaonaAccountSettings.tsx', 'electron/background-mode.cjs', 'electron/kaona-account.cjs']) {
    assert.doesNotMatch(read(file), EMOJI_RE, `${file}: no emoji`);
  }
  // Default theme: a warm near-black and an olive glow from the icon (#9a9341).
  const glass = KAONA_THEME_PALETTES.glass;
  // What a new user actually gets: the default theme with the default appearance preferences.
  const tokens = resolveAppearanceTokens('glass', DEFAULT_APPEARANCE_PREFS);
  assert.equal(tokens.bgHex, glass.bg);
  assert.deepEqual(tokens.accent2Rgb, { r: 0x6f, g: 0x6a, b: 0x2e });
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(glass.bg.slice(i, i + 2), 16));
  assert.ok(r >= b && g >= b && r - b <= 6, 'background subtly warm, not blue');
  assert.equal(glass.accent2, '#6f6a2e');
});
