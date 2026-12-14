// Start minimized, keep running in the background when the window is closed, hide from the
// Dock (macOS) or the taskbar (Windows, Linux) while minimized, and the tray / menu bar menu.
//
// The three preferences live in their own file, owned by the main process: they are needed
// before the window exists, and the renderer's settings file is rewritten whole by the window.
// Pure helpers only: main.cjs applies them to the window, the Dock and the tray.

const fs = require("node:fs");
const path = require("node:path");

const PREFS_FILE = "kaona-files-background.json";

const DEFAULT_PREFS = Object.freeze({
  startMinimized: false,
  closeToBackground: false,
  hideDockWhenMinimized: false,
});

function sanitizePrefs(raw) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return {
    startMinimized: src.startMinimized === true,
    closeToBackground: src.closeToBackground === true,
    hideDockWhenMinimized: src.hideDockWhenMinimized === true,
  };
}

function loadPrefs(userDataDir) {
  try {
    const raw = fs.readFileSync(path.join(userDataDir, PREFS_FILE), "utf8");
    return sanitizePrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function savePrefs(userDataDir, prefs) {
  const clean = sanitizePrefs(prefs);
  fs.writeFileSync(path.join(userDataDir, PREFS_FILE), JSON.stringify(clean, null, 2), "utf8");
  return clean;
}

/**
 * Hiding the window (close to background, hide when minimized) needs a tray icon the person can
 * always reach: Windows' notification area and macOS' menu bar. On Linux a tray may exist yet be
 * invisible (GNOME without AppIndicator), which would strand a hidden window: not offered there.
 */
function supportsBackground(platform = process.platform) {
  return platform === "win32" || platform === "darwin";
}

/** Start minimized never applies when the app was launched to open a file. */
function shouldStartHidden(prefs, { openingFiles = false } = {}) {
  return Boolean(prefs && prefs.startMinimized === true && !openingFiles);
}

/**
 * What a minimized (or started-minimized) window becomes:
 *  - "hide": out of sight, reachable from the tray / menu bar (and no Dock or taskbar entry);
 *  - "minimize": the usual minimized window.
 */
function minimizedPresentation(prefs, platform = process.platform) {
  return supportsBackground(platform) && prefs && prefs.hideDockWhenMinimized === true ? "hide" : "minimize";
}

/** Closing the window: kept in the background unless the app is quitting. */
function closeAction(prefs, { quitting = false, platform = process.platform } = {}) {
  if (quitting || !supportsBackground(platform)) return "close";
  return prefs && prefs.closeToBackground === true ? "hide" : "close";
}

// Tray / menu bar labels. The window pushes its language (kaona:locale); until then the
// system's language is used. Same 15 languages as the window.
const TRAY_STRINGS = {
  en: { open: "Open Kaona Files", settings: "Settings", quit: "Quit" },
  fr: { open: "Ouvrir Kaona Files", settings: "Paramètres", quit: "Quitter" },
  es: { open: "Abrir Kaona Files", settings: "Ajustes", quit: "Salir" },
  de: { open: "Kaona Files öffnen", settings: "Einstellungen", quit: "Beenden" },
  it: { open: "Apri Kaona Files", settings: "Impostazioni", quit: "Esci" },
  pt: { open: "Abrir o Kaona Files", settings: "Definições", quit: "Sair" },
  nl: { open: "Kaona Files openen", settings: "Instellingen", quit: "Afsluiten" },
  pl: { open: "Otwórz Kaona Files", settings: "Ustawienia", quit: "Zakończ" },
  tr: { open: "Kaona Files’ı aç", settings: "Ayarlar", quit: "Çık" },
  ru: { open: "Открыть Kaona Files", settings: "Настройки", quit: "Выйти" },
  ar: { open: "فتح Kaona Files", settings: "الإعدادات", quit: "إنهاء" },
  sv: { open: "Öppna Kaona Files", settings: "Inställningar", quit: "Avsluta" },
  ja: { open: "Kaona Files を開く", settings: "設定", quit: "終了" },
  ko: { open: "Kaona Files 열기", settings: "설정", quit: "종료" },
  zh: { open: "打开 Kaona Files", settings: "设置", quit: "退出" },
};

function trayLabels(locale) {
  const code = String(locale || "")
    .toLowerCase()
    .split(/[-_]/)[0];
  return TRAY_STRINGS[code] || TRAY_STRINGS.en;
}

/** Tray icon file for the platform: a monochrome Template image on macOS (light and dark menu bars). */
function trayIconPath(electronDir, platform = process.platform) {
  if (platform === "darwin") return path.join(electronDir, "tray", "trayTemplate.png");
  if (platform === "win32") return path.join(electronDir, "..", "build", "icon.ico");
  return path.join(electronDir, "..", "build", "icon.png");
}

module.exports = {
  PREFS_FILE,
  DEFAULT_PREFS,
  TRAY_STRINGS,
  sanitizePrefs,
  supportsBackground,
  loadPrefs,
  savePrefs,
  shouldStartHidden,
  minimizedPresentation,
  closeAction,
  trayLabels,
  trayIconPath,
};
