const { app, BrowserWindow, ipcMain, dialog, shell, Menu, Tray, safeStorage, nativeImage, globalShortcut } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const https = require('https');
const http = require('http');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');

let mainWindow = null;

// Shared Kaona window and IPC lock-down (electron/window-security.cjs, copied
// unchanged from Kaona Wheel). Installed before any IPC handler and before the first window:
//  - windows cannot navigate or redirect away from the app's own page, open new windows or
//    embed webviews;
//  - every ipcMain.handle / ipcMain.on refuses a caller that is not the app's own page.
const windowSecurity = require('./window-security.cjs');
const libraryFs = require('./library-fs.cjs');
const audioTags = require('./audio-tags.cjs');
const renameLibrary = require('./library-rename.cjs');
// Service addresses (update service, site, relay): from the environment, never written in the code.
const SERVICES = require('./services.cjs').loadServices();
const photoMeta = require('./photo-metadata.cjs');
const nameIndexLib = require('./name-index.cjs');
const duplicatesLib = require('./duplicates.cjs');
const protectedPaths = require('./protected-paths.cjs');
const zipLib = require('./zip.cjs');
const { createPairingThrottle, isUrlArgument, purgeZipTempDirs } = require('./local-guards.cjs');
const diskUsageLib = require('./disk-usage.cjs');
const epubLib = require('./epub.cjs');
const convertLib = require('./convert.cjs');
const cleanupLib = require('./cleanup.cjs');
const confirmDetail = require('./confirm-detail.cjs');
const trashPlan = require('./trash-plan.cjs');
const { createDriveConsent } = require('./library-consent.cjs');
const qrBridge = require('./qr-bridge.cjs');
const lanInterfaces = require('./lan/interfaces.cjs');
const lanMain = require('./lan-main.cjs');
const backgroundMode = require('./background-mode.cjs');
const { createGlobalShortcuts } = require('./global-shortcuts.cjs');
const { createKaonaAccount } = require('./kaona-account.cjs');
const IS_DEV = !app.isPackaged && process.env.NODE_ENV !== 'production';
const DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
const isAppPageUrl = windowSecurity.createAppPageMatcher({
  isDev: IS_DEV,
  devOrigin: new URL(DEV_SERVER_URL).origin,
  indexHtmlPath: path.join(__dirname, '../dist/index.html'),
});
windowSecurity.installNavigationGuards(app, isAppPageUrl);
windowSecurity.installIpcSenderGuard(ipcMain, isAppPageUrl);

// Stricter than the shared guard: the native API only answers the main frame of the main window
// (the print window and any subframe get nothing, even if they show an app page).
function isMainWindowMainFrame(event) {
  try {
    const frame = event && event.senderFrame;
    if (!frame || !mainWindow || mainWindow.isDestroyed()) return false;
    return event.sender === mainWindow.webContents && !frame.parent;
  } catch {
    return false;
  }
}

const registerIpcHandler = ipcMain.handle.bind(ipcMain);
ipcMain.handle = (channel, listener) =>
  registerIpcHandler(channel, (event, ...args) => {
    if (!isMainWindowMainFrame(event)) {
      throw new Error('Forbidden IPC sender');
    }
    return listener(event, ...args);
  });
let pendingStartupFiles = [];
const approvedDirectSaveFilePaths = new Set();

const SUPPORTED_EXT_REGEX = /\.(pdf|epub|fb2|cbz|md|markdown|mdx|txt|key|pptx|docx|odt|xlsx|csv|tsv|html?|png|jpe?g|webp|bmp)$/i;

/**
 * Checks for unsafe path constructs (UNC shares, device paths, null bytes)
 * that could trigger NTLM leakage or device bypass.
 */
function isUnsafePath(p) {
  if (!p || typeof p !== 'string') return true;
  const normalized = p.replace(/\\/g, '/');
  if (p.startsWith('\\\\') || normalized.startsWith('//') || p.includes('\0')) {
    return true;
  }
  return false;
}

function readSupportedFile(filePath, shouldApprove = false) {
  if (isUnsafePath(filePath)) return null;
  const arg = String(filePath).trim().replace(/^"+|"+$/g, '');
  if (!arg || !SUPPORTED_EXT_REGEX.test(arg)) return null;
  try {
    const resolved = path.resolve(arg);
    if (isUnsafePath(resolved)) return null;
    if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
      if (shouldApprove) {
        approvedDirectSaveFilePaths.add(resolved);
      }
      const ext = path.extname(resolved).toLowerCase().replace(/^\./, '');
      const bytes = fs.readFileSync(resolved);
      const isText = /^(md|markdown|mdx|txt|csv|tsv|html?)$/i.test(ext);
      return {
        name: path.basename(resolved),
        filePath: resolved,
        ext,
        bytes: new Uint8Array(bytes),
        textContent: isText ? bytes.toString('utf8') : undefined,
      };
    }
  } catch (err) {
    console.error('Failed to read file:', filePath, err);
  }
  return null;
}

function extractSupportedFilesFromArgv(argv, shouldApprove = true) {
  const results = [];
  if (!Array.isArray(argv)) return results;

  for (let i = 1; i < argv.length; i++) {
    const arg = String(argv[i] || '').trim().replace(/^"+|"+$/g, '');
    if (!arg || arg.startsWith('-') || isUrlArgument(arg)) continue;
    const item = readSupportedFile(arg, shouldApprove);
    if (item) results.push(item);
  }
  return results;
}

let cachedInstallerLanguage;
function readWindowsInstallerLanguage() {
  if (process.platform !== 'win32') return null;
  if (cachedInstallerLanguage !== undefined) return cachedInstallerLanguage;
  cachedInstallerLanguage = readWindowsInstallerLanguageFromRegistry();
  return cachedInstallerLanguage;
}

function readWindowsInstallerLanguageFromRegistry() {
  for (const regKey of ['HKCU\\Software\\Kaona Files', 'HKCU\\Software\\Kaona PDF']) {
    try {
      const out = execFileSync(
        'reg.exe',
        ['query', regKey, '/v', 'Install_Lang'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }
      );
      const match = out.match(/Install_Lang\s+REG_SZ\s+([^\r\n]+)/i);
      if (match && match[1]) return match[1].trim();
    } catch {
      // try next key
    }
  }
  return null;
}

// The installer already writes these keys. The app only re-registers when the
// exe moved or the version changed (marker in userData), or when the user asks (force), and
// then with ONE `reg import` instead of one reg.exe process per value.
function windowsAssociationsMarkerPath() {
  return path.join(app.getPath('userData'), 'windows-associations.json');
}

function regFileString(v) {
  return `"${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

// regCommands use the `reg add` argument shapes below; turned into one .reg file.
function regCommandsToRegFile(regCommands) {
  const keys = new Map();
  for (const args of regCommands) {
    const key = args[1].replace(/^HKCU\\/, 'HKEY_CURRENT_USER\\');
    if (!keys.has(key)) keys.set(key, []);
    const lines = keys.get(key);
    const ve = args.indexOf('/ve') !== -1;
    const name = ve ? '@' : regFileString(args[args.indexOf('/v') + 1]);
    const t = args.indexOf('/t');
    if (t !== -1 && args[t + 1] === 'REG_NONE') {
      lines.push(`${name}=hex(0):`);
    } else {
      lines.push(`${name}=${regFileString(args[args.indexOf('/d') + 1])}`);
    }
  }
  let out = 'Windows Registry Editor Version 5.00\r\n';
  for (const [key, lines] of keys) out += `\r\n[${key}]\r\n${lines.join('\r\n')}\r\n`;
  return out;
}

function registerWindowsFileAssociations({ force = false } = {}) {
  if (process.platform !== 'win32') return false;
  // MSIX: the package manifest declares the file types and the kaona-pdf protocol, and
  // registry writes would only land in the package's private hive.
  if (process.windowsStore) return false;
  try {
    const exePath = process.execPath;
    // Only register when packaged or running as Kaona Files.exe / Kaona PDF.exe
    if (!app.isPackaged && !/Kaona (Files|PDF)\.exe$/i.test(exePath)) return false;

    const marker = { exe: exePath, version: app.getVersion() };
    if (!force) {
      try {
        const prev = JSON.parse(fs.readFileSync(windowsAssociationsMarkerPath(), 'utf8'));
        if (prev && prev.exe === marker.exe && prev.version === marker.version) return true;
      } catch {
        // no marker yet: register once
      }
    }

    const iconVal = `"${exePath}",0`;
    const openCmd = `"${exePath}" "%1"`;
    const installLang = readWindowsInstallerLanguage();
    const sysLocale = String(app.getLocale() || '').toLowerCase();
    const isFrench =
      installLang === '1036' ||
      installLang === '2060' ||
      (!installLang && sysLocale.startsWith('fr'));

    const openLabel = isFrench ? 'Ouvrir avec Kaona Files' : 'Open with Kaona Files';
    const mdTypeName = isFrench ? 'Document Markdown Kaona' : 'Kaona Markdown Document';
    const pdfTypeName = isFrench ? 'Document PDF Kaona' : 'Kaona Files Document';
    const keyTypeName = isFrench ? 'Présentation Apple Keynote (Kaona)' : 'Apple Keynote Presentation (Kaona)';

    const regCommands = [
      // ProgID for Markdown (.md, .markdown, .mdx)
      ['add', 'HKCU\\Software\\Classes\\KaonaPDF.Markdown', '/ve', '/d', mdTypeName, '/f'],
      ['add', 'HKCU\\Software\\Classes\\KaonaPDF.Markdown', '/v', 'FriendlyTypeName', '/d', mdTypeName, '/f'],
      ['add', 'HKCU\\Software\\Classes\\KaonaPDF.Markdown\\DefaultIcon', '/ve', '/d', iconVal, '/f'],
      ['add', 'HKCU\\Software\\Classes\\KaonaPDF.Markdown\\shell\\open', '/ve', '/d', openLabel, '/f'],
      ['add', 'HKCU\\Software\\Classes\\KaonaPDF.Markdown\\shell\\open', '/v', 'Icon', '/d', iconVal, '/f'],
      ['add', 'HKCU\\Software\\Classes\\KaonaPDF.Markdown\\shell\\open\\command', '/ve', '/d', openCmd, '/f'],

      // ProgID for PDF (.pdf)
      ['add', 'HKCU\\Software\\Classes\\KaonaPDF.Document', '/ve', '/d', pdfTypeName, '/f'],
      ['add', 'HKCU\\Software\\Classes\\KaonaPDF.Document', '/v', 'FriendlyTypeName', '/d', pdfTypeName, '/f'],
      ['add', 'HKCU\\Software\\Classes\\KaonaPDF.Document\\DefaultIcon', '/ve', '/d', iconVal, '/f'],
      ['add', 'HKCU\\Software\\Classes\\KaonaPDF.Document\\shell\\open', '/ve', '/d', openLabel, '/f'],
      ['add', 'HKCU\\Software\\Classes\\KaonaPDF.Document\\shell\\open', '/v', 'Icon', '/d', iconVal, '/f'],
      ['add', 'HKCU\\Software\\Classes\\KaonaPDF.Document\\shell\\open\\command', '/ve', '/d', openCmd, '/f'],

      // ProgID for Apple Keynote (.key) on Windows
      ['add', 'HKCU\\Software\\Classes\\KaonaPDF.Keynote', '/ve', '/d', keyTypeName, '/f'],
      ['add', 'HKCU\\Software\\Classes\\KaonaPDF.Keynote', '/v', 'FriendlyTypeName', '/d', keyTypeName, '/f'],
      ['add', 'HKCU\\Software\\Classes\\KaonaPDF.Keynote\\DefaultIcon', '/ve', '/d', iconVal, '/f'],
      ['add', 'HKCU\\Software\\Classes\\KaonaPDF.Keynote\\shell\\open', '/ve', '/d', openLabel, '/f'],
      ['add', 'HKCU\\Software\\Classes\\KaonaPDF.Keynote\\shell\\open', '/v', 'Icon', '/d', iconVal, '/f'],
      ['add', 'HKCU\\Software\\Classes\\KaonaPDF.Keynote\\shell\\open\\command', '/ve', '/d', openCmd, '/f'],

      // Register in OpenWithProgids & default class for .md, .markdown, .mdx, .pdf, .key
      ['add', 'HKCU\\Software\\Classes\\.md', '/ve', '/d', 'KaonaPDF.Markdown', '/f'],
      ['add', 'HKCU\\Software\\Classes\\.md\\OpenWithProgids', '/v', 'KaonaPDF.Markdown', '/t', 'REG_NONE', '/f'],
      ['add', 'HKCU\\Software\\Classes\\.markdown', '/ve', '/d', 'KaonaPDF.Markdown', '/f'],
      ['add', 'HKCU\\Software\\Classes\\.markdown\\OpenWithProgids', '/v', 'KaonaPDF.Markdown', '/t', 'REG_NONE', '/f'],
      ['add', 'HKCU\\Software\\Classes\\.mdx', '/ve', '/d', 'KaonaPDF.Markdown', '/f'],
      ['add', 'HKCU\\Software\\Classes\\.mdx\\OpenWithProgids', '/v', 'KaonaPDF.Markdown', '/t', 'REG_NONE', '/f'],
      ['add', 'HKCU\\Software\\Classes\\.pdf\\OpenWithProgids', '/v', 'KaonaPDF.Document', '/t', 'REG_NONE', '/f'],
      ['add', 'HKCU\\Software\\Classes\\.key', '/ve', '/d', 'KaonaPDF.Keynote', '/f'],
      ['add', 'HKCU\\Software\\Classes\\.key\\OpenWithProgids', '/v', 'KaonaPDF.Keynote', '/t', 'REG_NONE', '/f'],
      ['add', 'HKCU\\Software\\Classes\\.pptx\\OpenWithProgids', '/v', 'KaonaPDF.Keynote', '/t', 'REG_NONE', '/f'],

      // Register in Applications\Kaona Files.exe so Windows "Ouvrir avec" always shows Kaona Files with its icon
      ['add', 'HKCU\\Software\\Classes\\Applications\\Kaona Files.exe', '/v', 'FriendlyAppName', '/d', 'Kaona Files', '/f'],
      ['add', 'HKCU\\Software\\Classes\\Applications\\Kaona Files.exe\\DefaultIcon', '/ve', '/d', iconVal, '/f'],
      ['add', 'HKCU\\Software\\Classes\\Applications\\Kaona Files.exe\\shell\\open\\command', '/ve', '/d', openCmd, '/f'],
      ['add', 'HKCU\\Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes', '/v', '.md', '/d', '', '/f'],
      ['add', 'HKCU\\Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes', '/v', '.markdown', '/d', '', '/f'],
      ['add', 'HKCU\\Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes', '/v', '.mdx', '/d', '', '/f'],
      ['add', 'HKCU\\Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes', '/v', '.pdf', '/d', '', '/f'],
      ['add', 'HKCU\\Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes', '/v', '.txt', '/d', '', '/f'],
      ['add', 'HKCU\\Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes', '/v', '.key', '/d', '', '/f'],
      ['add', 'HKCU\\Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes', '/v', '.pptx', '/d', '', '/f'],
      ['add', 'HKCU\\Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes', '/v', '.docx', '/d', '', '/f'],
      ['add', 'HKCU\\Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes', '/v', '.odt', '/d', '', '/f'],
      ['add', 'HKCU\\Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes', '/v', '.xlsx', '/d', '', '/f'],
      ['add', 'HKCU\\Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes', '/v', '.csv', '/d', '', '/f'],
      ['add', 'HKCU\\Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes', '/v', '.epub', '/d', '', '/f'],
      ['add', 'HKCU\\Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes', '/v', '.fb2', '/d', '', '/f'],
      ['add', 'HKCU\\Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes', '/v', '.cbz', '/d', '', '/f'],

      // Custom URI protocol kaona-pdf:// for Chrome / Brave / Edge Extension handoff
      ['add', 'HKCU\\Software\\Classes\\kaona-pdf', '/ve', '/d', 'URL:Kaona Files Protocol', '/f'],
      ['add', 'HKCU\\Software\\Classes\\kaona-pdf', '/v', 'URL Protocol', '/d', '', '/f'],
      ['add', 'HKCU\\Software\\Classes\\kaona-pdf\\DefaultIcon', '/ve', '/d', iconVal, '/f'],
      ['add', 'HKCU\\Software\\Classes\\kaona-pdf\\shell\\open\\command', '/ve', '/d', openCmd, '/f'],

      // Capabilities & RegisteredApplications for Windows 10/11 Default Apps
      ['add', 'HKCU\\Software\\Kaona Files\\Capabilities', '/v', 'ApplicationName', '/d', 'Kaona Files', '/f'],
      ['add', 'HKCU\\Software\\Kaona Files\\Capabilities', '/v', 'ApplicationDescription', '/d', 'Kaona Files, PDF, EPUB, Slides & Markdown Studio', '/f'],
      ['add', 'HKCU\\Software\\Kaona Files\\Capabilities\\FileAssociations', '/v', '.md', '/d', 'KaonaPDF.Markdown', '/f'],
      ['add', 'HKCU\\Software\\Kaona Files\\Capabilities\\FileAssociations', '/v', '.markdown', '/d', 'KaonaPDF.Markdown', '/f'],
      ['add', 'HKCU\\Software\\Kaona Files\\Capabilities\\FileAssociations', '/v', '.mdx', '/d', 'KaonaPDF.Markdown', '/f'],
      ['add', 'HKCU\\Software\\Kaona Files\\Capabilities\\FileAssociations', '/v', '.pdf', '/d', 'KaonaPDF.Document', '/f'],
      ['add', 'HKCU\\Software\\Kaona Files\\Capabilities\\FileAssociations', '/v', '.epub', '/d', 'KaonaPDF.Document', '/f'],
      ['add', 'HKCU\\Software\\Kaona Files\\Capabilities\\FileAssociations', '/v', '.fb2', '/d', 'KaonaPDF.Document', '/f'],
      ['add', 'HKCU\\Software\\Kaona Files\\Capabilities\\FileAssociations', '/v', '.cbz', '/d', 'KaonaPDF.Document', '/f'],
      ['add', 'HKCU\\Software\\Kaona Files\\Capabilities\\FileAssociations', '/v', '.key', '/d', 'KaonaPDF.Keynote', '/f'],
      ['add', 'HKCU\\Software\\RegisteredApplications', '/v', 'Kaona Files', '/d', 'Software\\Kaona Files\\Capabilities', '/f'],
    ];

    const regDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-files-reg-'));
    try {
      const regFile = path.join(regDir, 'associations.reg');
      // UTF-16LE with BOM: the format reg.exe expects for "Version 5.00" (accents in labels).
      fs.writeFileSync(regFile, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(regCommandsToRegFile(regCommands), 'utf16le')]));
      execFileSync('reg.exe', ['import', regFile], { stdio: 'ignore', windowsHide: true });
    } finally {
      fs.rmSync(regDir, { recursive: true, force: true });
    }
    try {
      fs.writeFileSync(windowsAssociationsMarkerPath(), JSON.stringify(marker));
    } catch {
      // registered anyway; it will simply run again next start
    }
    return true;
  } catch (err) {
    console.error('Failed to register Windows file associations:', err);
    return false;
  }
}

function getVaultFilePath() {
  return path.join(app.getPath('userData'), 'kaona-signature-vault.json');
}

function getSettingsFilePath() {
  return path.join(app.getPath('userData'), 'kaona-pdf-settings.json');
}

function notifyWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('kaona:window-state', {
    isMaximized: mainWindow.isMaximized(),
    isFullScreen: mainWindow.isFullScreen(),
    isFocused: mainWindow.isFocused(),
  });
}

// ─── Background, Dock / taskbar and tray (electron/background-mode.cjs) ───
let tray = null; // module-level: a Tray left to the garbage collector disappears
let isQuitting = false;
let backgroundPrefs = { ...backgroundMode.DEFAULT_PREFS };
let uiLocale = '';

function trayLocale() {
  return uiLocale || app.getLocale();
}

/** Out of sight, reachable from the tray / menu bar; no Dock or taskbar entry. */
function hideMainWindowToBackground() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (process.platform === 'darwin') {
    try {
      mainWindow.setHiddenInMissionControl(true);
    } catch {}
  }
  // Hidden before the Dock goes (macOS): a window left minimized with no Dock is stranded.
  mainWindow.hide();
  if (process.platform === 'darwin') {
    if (backgroundPrefs.hideDockWhenMinimized && app.dock) app.dock.hide();
  } else {
    mainWindow.setSkipTaskbar(true);
  }
}

/** Brings the main window back from anywhere: minimized, hidden in the background, no Dock. */
async function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    if (app.isReady()) createWindow();
    return;
  }
  if (process.platform === 'darwin') {
    if (app.dock && typeof app.dock.isVisible === 'function' && !app.dock.isVisible()) {
      try {
        await app.dock.show();
      } catch {}
    }
    try {
      mainWindow.setHiddenInMissionControl(false);
    } catch {}
  } else {
    mainWindow.setSkipTaskbar(false);
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function rebuildTrayMenu() {
  if (!tray) return;
  const labels = backgroundMode.trayLabels(trayLocale());
  tray.setToolTip('Kaona Files');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: labels.open, click: () => showMainWindow() },
      {
        label: labels.settings,
        click: async () => {
          await showMainWindow();
          if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('kaona:open-settings');
        },
      },
      { type: 'separator' },
      { label: labels.quit, click: () => requestQuitFromTray() },
    ])
  );
}

function quitNow() {
  if (quitFallbackTimer) clearTimeout(quitFallbackTimer);
  quitFallbackTimer = null;
  isQuitting = true;
  app.quit();
}

// Tray "Quit": the window checks for unsaved documents first (same prompt as closing). It answers
// with kaona:app-quit (nothing to save, or the person chose) or kaona:win-show (it asks). A window
// that does not answer (still loading, hung) does not keep the app from quitting.
let quitFallbackTimer = null;
function requestQuitFromTray() {
  const wc = mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents : null;
  if (!wc || wc.isLoading() || wc.isCrashed()) {
    quitNow();
    return;
  }
  if (quitFallbackTimer) clearTimeout(quitFallbackTimer);
  quitFallbackTimer = setTimeout(quitNow, 5000);
  wc.send('kaona:request-quit');
}

function setupTray() {
  if (tray) return;
  try {
    const iconFile = backgroundMode.trayIconPath(__dirname);
    let icon = nativeImage.createFromPath(iconFile);
    if (process.platform === 'darwin') {
      // trayTemplate.png + trayTemplate@2x.png: black and alpha only, tinted by macOS.
      icon.setTemplateImage(true);
    } else if (process.platform !== 'win32' && !icon.isEmpty()) {
      icon = icon.resize({ width: 24, height: 24 });
    }
    tray = new Tray(icon);
    rebuildTrayMenu();
    // Windows / Linux: a click opens the window; macOS shows the menu (menu bar convention).
    if (process.platform !== 'darwin') {
      tray.on('click', () => showMainWindow());
    }
    tray.on('double-click', () => showMainWindow());
  } catch (err) {
    console.error('Tray unavailable:', err);
    tray = null;
  }
}

// Windows 10 draws no rounded corner on a frameless window and drops the native resize frame
// from a transparent one: the window is transparent, the page draws the rounded shape and its own
// resize handles (kaona:win-resize-*). Other systems keep an opaque window.
const ROUND_WINDOW = process.platform === 'win32';

function createWindow({ startHidden = false } = {}) {
  if (process.platform === 'darwin') {
    const macMenu = Menu.buildFromTemplate([
      { role: 'appMenu' },
      { role: 'editMenu' },
      { role: 'viewMenu' },
      { role: 'windowMenu' },
    ]);
    Menu.setApplicationMenu(macMenu);
  } else {
    Menu.setApplicationMenu(null);
  }

  const iconFileName =
    process.platform === 'win32'
      ? 'icon.ico'
      : process.platform === 'darwin'
      ? 'icon.icns'
      : 'icon.png';
  const iconPath = path.join(__dirname, '../build', iconFileName);

  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 980,
    minHeight: 640,
    frame: false,
    titleBarStyle: 'hidden',
    title: 'Kaona Files',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    ...(ROUND_WINDOW
      ? { transparent: true, backgroundColor: '#00000000', hasShadow: false }
      : { backgroundColor: '#0d0d09' }),
    autoHideMenuBar: true,
    show: !startHidden,
    webPreferences: windowSecurity.secureWebPreferences(path.join(__dirname, 'preload.cjs')),
  });

  if (startHidden) {
    // Started minimized: hidden with the tray as the way back, or a plain minimized window.
    if (backgroundMode.minimizedPresentation(backgroundPrefs) === 'hide') {
      hideMainWindowToBackground();
    } else {
      mainWindow.once('ready-to-show', () => {
        if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
          mainWindow.showInactive();
          mainWindow.minimize();
        }
      });
    }
  }

  // Closing keeps the app in the background when asked (Settings), unless it is quitting
  // (tray Quit, Cmd+Q, an update being installed).
  mainWindow.on('close', (event) => {
    if (backgroundMode.closeAction(backgroundPrefs, { quitting: isQuitting }) === 'hide') {
      event.preventDefault();
      hideMainWindowToBackground();
    }
  });
  mainWindow.on('minimize', () => {
    if (backgroundMode.minimizedPresentation(backgroundPrefs) === 'hide') {
      hideMainWindowToBackground();
    }
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  const isDev = IS_DEV;
  const devUrl = DEV_SERVER_URL;

  if (isDev) {
    mainWindow.loadURL(devUrl).catch(() => {
      mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
    });
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  // In-app navigation is blocked by windowSecurity.installNavigationGuards (only the app's own
  // page is allowed; the former guard here let any file:// URL through).

  mainWindow.on('maximize', notifyWindowState);
  mainWindow.on('unmaximize', notifyWindowState);
  mainWindow.on('enter-full-screen', notifyWindowState);
  mainWindow.on('leave-full-screen', notifyWindowState);
  mainWindow.on('focus', notifyWindowState);
  mainWindow.on('blur', notifyWindowState);
  mainWindow.on('resized', notifyWindowState);

  // Whitelist allowed protocols for external URLs
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (['https:', 'http:', 'mailto:', 'tel:'].includes(parsed.protocol)) {
        shell.openExternal(url);
      }
    } catch {}
    return { action: 'deny' };
  });
}

// Resize by the page's own handles: begin keeps the bounds and the pointer position, move
// applies the pointer's travel to the edges being dragged.
let winResize = null;
ipcMain.on('kaona:win-resize-begin', (_e, edge, screenX, screenY) => {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isMaximized()) return;
  if (typeof edge !== 'string' || !/^(n|s|e|w|ne|nw|se|sw)$/.test(edge)) return;
  winResize = { edge, x: Number(screenX) || 0, y: Number(screenY) || 0, bounds: mainWindow.getBounds() };
});
ipcMain.on('kaona:win-resize-move', (_e, screenX, screenY) => {
  if (!winResize || !mainWindow || mainWindow.isDestroyed()) return;
  const { edge, bounds: b } = winResize;
  const dx = (Number(screenX) || 0) - winResize.x;
  const dy = (Number(screenY) || 0) - winResize.y;
  const [minW, minH] = mainWindow.getMinimumSize();
  let { x, y, width, height } = b;
  if (edge.includes('e')) width = Math.max(minW, b.width + dx);
  if (edge.includes('s')) height = Math.max(minH, b.height + dy);
  if (edge.includes('w')) {
    width = Math.max(minW, b.width - dx);
    x = b.x + (b.width - width);
  }
  if (edge.includes('n')) {
    height = Math.max(minH, b.height - dy);
    y = b.y + (b.height - height);
  }
  mainWindow.setBounds({ x, y, width, height });
});
ipcMain.on('kaona:win-resize-end', () => {
  winResize = null;
});

// Window Controls IPC (matching Kaona Player)
ipcMain.handle('kaona:win-minimize', () => {
  if (mainWindow) mainWindow.minimize();
});

ipcMain.handle('kaona:win-toggle-maximize', () => {
  if (!mainWindow) return false;
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
  } else {
    mainWindow.maximize();
  }
  notifyWindowState();
  return mainWindow.isMaximized();
});

ipcMain.handle('kaona:app-quit', () => {
  quitNow();
});

// The window has unsaved documents and asks the person: show it, and stop the quit fallback.
ipcMain.handle('kaona:win-show', async () => {
  if (quitFallbackTimer) clearTimeout(quitFallbackTimer);
  quitFallbackTimer = null;
  await showMainWindow();
});

ipcMain.handle('kaona:win-close', () => {
  if (mainWindow) mainWindow.close();
});

// Global shortcuts the user attached to commands: registered here, only the command id goes back to the page.
const userGlobalShortcuts = createGlobalShortcuts({
  globalShortcut,
  onFire: async (id) => {
    await showMainWindow();
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('kaona:global-shortcut', id);
  },
});
ipcMain.handle('kaona:set-global-shortcuts', (_event, list) => userGlobalShortcuts.apply(list));

ipcMain.handle('kaona:win-state', () => {
  if (!mainWindow) {
    return { isMaximized: false, isFullScreen: false, isFocused: true };
  }
  return {
    isMaximized: mainWindow.isMaximized(),
    isFullScreen: mainWindow.isFullScreen(),
    isFocused: mainWindow.isFocused(),
  };
});

// Save PDF or Image/ZIP via native dialog
ipcMain.handle('kaona:save-pdf', async (_event, { buffer, defaultName, filters }) => {
  if (!mainWindow) return { canceled: true };
  const result = await dialog.showSaveDialog(mainWindow, {
    title: 'Kaona Files',
    defaultPath: defaultName || 'document-kaona.pdf',
    filters: filters || [{ name: 'Document PDF', extensions: ['pdf'] }],
  });
  if (result.canceled || !result.filePath) {
    return { canceled: true };
  }
  const resolvedSave = path.resolve(result.filePath);
  fs.writeFileSync(resolvedSave, Buffer.from(buffer));
  approvedDirectSaveFilePaths.add(resolvedSave);
  return { canceled: false, filePath: resolvedSave };
});

// Atomic direct save in-place (Ctrl+S) onto an already opened or previously saved file
ipcMain.handle('kaona:save-file-direct', async (_event, { filePath, buffer }) => {
  try {
    if (!filePath || typeof filePath !== 'string' || !buffer) {
      return { ok: false, error: 'Invalid direct save payload' };
    }
    if (isUnsafePath(filePath)) {
      return { ok: false, error: 'Unsafe file path rejected' };
    }
    const resolved = path.resolve(filePath);
    if (isUnsafePath(resolved)) {
      return { ok: false, error: 'Unsafe file path rejected' };
    }
    if (!approvedDirectSaveFilePaths.has(resolved)) {
      return { ok: false, error: 'File path not authorized for direct save' };
    }
    if (!/\.pdf$/i.test(resolved)) {
      return { ok: false, error: 'Direct overwrite is restricted to .pdf files' };
    }
    const dir = path.dirname(resolved);
    const tmpPath = path.join(
      dir,
      `.kaona_tmp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.pdf`
    );
    fs.writeFileSync(tmpPath, Buffer.from(buffer));
    fs.renameSync(tmpPath, resolved);
    return { ok: true, filePath: resolved };
  } catch (err) {
    return {
      ok: false,
      error: String(err && err.message ? err.message : err),
    };
  }
});

// Native System Print Dialog with crisp high-DPI page images
ipcMain.handle('kaona:print-pages', async (_event, payload) => {
  const { pageDataUrls, title, landscape, copies, scaleMode } = payload || {};
  if (!Array.isArray(pageDataUrls) || pageDataUrls.length === 0) {
    return { ok: false, error: 'No pages to print' };
  }

  // Validate every page data URL format to prevent script/markup injection
  for (const src of pageDataUrls) {
    if (
      typeof src !== 'string' ||
      !/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(src)
    ) {
      return { ok: false, error: 'Invalid print page image format' };
    }
  }

  let printWin = null;
  let tmpDir = null;
  try {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona_print_'));
    printWin = new BrowserWindow({
      width: 900,
      height: 1100,
      show: false,
      // Never shown: kept out of Mission Control and the window list (macOS "ghost window").
      hiddenInMissionControl: true,
      skipTaskbar: true,
      title: title || 'Kaona Files',
      webPreferences: windowSecurity.secureWebPreferences(undefined),
    });
    printWin.hide();

    const fitCss =
      scaleMode === 'actual-100'
        ? 'width: auto; height: auto; max-width: 100%; max-height: 100%;'
        : 'width: 100%; height: 100%; object-fit: contain;';

    const pagesHtml = pageDataUrls
      .map(
        (src, idx) =>
          `<div class="sheet${idx < pageDataUrls.length - 1 ? ' brk' : ''}"><img src="${src}" alt="Page ${
            idx + 1
          }" /></div>`
      )
      .join('\n');

    const htmlDoc = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline';" />
<title>${String(title || 'Document Kaona Files').replace(/[<>&"]/g, '')}</title>
<style>
  @page {
    size: ${landscape ? 'landscape' : 'auto'};
    margin: 0mm;
  }
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff;
  }
  .sheet {
    width: 100vw;
    height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    page-break-inside: avoid;
  }
  .brk {
    page-break-after: always;
    break-after: page;
  }
  img {
    display: block;
    ${fitCss}
  }
</style>
</head>
<body>
${pagesHtml}
</body>
</html>`;

    const tmpHtmlPath = path.join(tmpDir, 'print_job.html');
    fs.writeFileSync(tmpHtmlPath, htmlDoc, 'utf8');

    await printWin.loadFile(tmpHtmlPath);
    // Small settle delay so all embedded dataURLs finish decoding before spooling
    await new Promise((r) => setTimeout(r, 180));

    const printResult = await new Promise((resolve) => {
      printWin.webContents.print(
        {
          silent: false,
          printBackground: true,
          copies: Math.max(1, Math.min(99, Number(copies) || 1)),
          landscape: Boolean(landscape),
        },
        (success, failureReason) => {
          resolve({
            ok: Boolean(success),
            canceled: failureReason === 'cancelled' || failureReason === 'Print job canceled',
            error: success ? undefined : failureReason,
          });
        }
      );
    });

    return printResult;
  } catch (err) {
    return {
      ok: false,
      error: String(err && err.message ? err.message : err),
    };
  } finally {
    if (printWin && !printWin.isDestroyed()) {
      printWin.close();
    }
    if (tmpDir) {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {}
    }
  }
});

// OS-backed encryption at rest. Uses the asynchronous safeStorage API (the synchronous one is
// deprecated in Electron 45 and removed in 46). Data written earlier with the synchronous API is
// still readable: decryptStringAsync accepts it.
async function isDiskEncryptionAvailable() {
  try {
    if (safeStorage && typeof safeStorage.isAsyncEncryptionAvailable === 'function') {
      return Boolean(await safeStorage.isAsyncEncryptionAvailable());
    }
  } catch {
    // fall through
  }
  return false;
}

// Returns the bytes to write: encrypted when the OS keystore is available, plain UTF-8 otherwise.
async function encryptForDisk(text) {
  if (await isDiskEncryptionAvailable()) {
    return safeStorage.encryptStringAsync(text);
  }
  return Buffer.from(text, 'utf8');
}

// Returns { text, encrypted, shouldReEncrypt }. Falls back to reading the bytes as plain UTF-8
// (legacy files, or no OS keystore), and throws only when neither works.
async function decryptFromDisk(raw) {
  if (await isDiskEncryptionAvailable()) {
    try {
      const out = await safeStorage.decryptStringAsync(raw);
      return { text: out.result, encrypted: true, shouldReEncrypt: Boolean(out.shouldReEncrypt) };
    } catch {
      // not encrypted with this keystore: try plain text below
    }
  }
  return { text: raw.toString('utf8'), encrypted: false, shouldReEncrypt: false };
}

// Persistent Signature Vault (Encrypted at rest via safeStorage)
ipcMain.handle('kaona:load-vault', async () => {
  try {
    const file = getVaultFilePath();
    if (!fs.existsSync(file)) return null;
    const raw = fs.readFileSync(file);
    if (!raw || raw.length === 0) return null;

    const { text, encrypted, shouldReEncrypt } = await decryptFromDisk(raw);
    const items = JSON.parse(text);
    // Legacy plaintext file, or rotated key: rewrite it encrypted with the current key
    if ((!encrypted || shouldReEncrypt) && (await isDiskEncryptionAvailable())) {
      try {
        fs.writeFileSync(file, await encryptForDisk(JSON.stringify(items, null, 2)));
      } catch {
        // keep the readable copy
      }
    }
    return items;
  } catch (err) {
    console.error('Failed to read vault:', err);
  }
  return null;
});

ipcMain.handle('kaona:save-vault', async (_event, items) => {
  try {
    const file = getVaultFilePath();
    const jsonStr = JSON.stringify(items, null, 2);
    fs.writeFileSync(file, await encryptForDisk(jsonStr));
    return { ok: true, path: file };
  } catch (err) {
    console.error('Failed to save vault:', err);
    return { ok: false };
  }
});

// Persistent App & Export Settings
ipcMain.handle('kaona:load-settings', async () => {
  try {
    const file = getSettingsFilePath();
    if (fs.existsSync(file)) {
      return JSON.parse(fs.readFileSync(file, 'utf-8'));
    }
  } catch {
    // ignore
  }
  return null;
});

ipcMain.handle('kaona:save-settings', async (_event, data) => {
  try {
    const file = getSettingsFilePath();
    fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf-8');
    return { ok: true };
  } catch {
    return { ok: false };
  }
});

ipcMain.handle('kaona:platform-info', async () => {
  const systemLocale = app.getLocale();
  const preferredLanguages =
    typeof app.getPreferredSystemLanguages === 'function'
      ? app.getPreferredSystemLanguages()
      : [systemLocale];
  const installerLanguage = readWindowsInstallerLanguage();
  return {
    platform: process.platform,
    arch: process.arch,
    version: app.getVersion(),
    userDataPath: app.getPath('userData'),
    systemLocale,
    preferredLanguages,
    installerLanguage,
    // Microsoft Store (MSIX) build: the Store installs updates
    windowsStore: Boolean(process.windowsStore),
  };
});

ipcMain.handle('kaona:get-auto-launch', async () => {
  try {
    if (process.platform === 'win32' || process.platform === 'darwin') {
      const st = app.getLoginItemSettings();
      return { ok: true, enabled: Boolean(st && st.openAtLogin) };
    }
    return { ok: true, enabled: false };
  } catch {
    return { ok: false, enabled: false };
  }
});

ipcMain.handle('kaona:set-auto-launch', async (_event, enabled) => {
  try {
    const next = Boolean(enabled);
    if (process.platform === 'win32' || process.platform === 'darwin') {
      app.setLoginItemSettings({
        openAtLogin: next,
        path: process.execPath,
      });
    }
    return { ok: true, enabled: next };
  } catch (err) {
    return { ok: false, enabled: false, error: String(err && err.message ? err.message : err) };
  }
});

// ─── Background, Dock and tray preferences (Settings > App) ───
ipcMain.handle('kaona:background-get', async () => ({
  ok: true,
  prefs: { ...backgroundPrefs },
  platform: process.platform,
  trayAvailable: Boolean(tray),
  supportsBackground: backgroundMode.supportsBackground(),
}));

ipcMain.handle('kaona:background-set', async (_event, patch) => {
  try {
    const next = backgroundMode.sanitizePrefs({ ...backgroundPrefs, ...(patch && typeof patch === 'object' ? patch : {}) });
    backgroundPrefs = backgroundMode.savePrefs(app.getPath('userData'), next);
    return { ok: true, prefs: { ...backgroundPrefs } };
  } catch (err) {
    return { ok: false, prefs: { ...backgroundPrefs }, error: String(err && err.message ? err.message : err) };
  }
});

// The window's language (kaona:locale), for the tray / menu bar menu.
ipcMain.handle('kaona:set-ui-locale', async (_event, locale) => {
  const code = String(locale || '').slice(0, 12);
  if (/^[a-z]{2}(?:[-_][A-Za-z]{2,4})?$/.test(code) && code !== uiLocale) {
    uiLocale = code;
    rebuildTrayMenu();
  }
  return { ok: true };
});

// ─── Kaona ID: "Sign in with your browser", electron/kaona-account.cjs ───
// The session token and the poll token stay in this process: the window gets the state only.
let kaonaAccount = null;

function setupKaonaAccount() {
  if (kaonaAccount) return kaonaAccount;
  const plat = process.platform === 'win32' ? 'Windows' : process.platform === 'darwin' ? 'macOS' : 'Linux';
  kaonaAccount = createKaonaAccount({
    userDataDir: app.getPath('userData'),
    safeStorage,
    apiBase: SERVICES.api,
    approvePage: SERVICES.approvePage,
    openExternal: (url) => shell.openExternal(url),
    deviceName: () => `Kaona Files (${plat} · ${os.hostname() || 'PC'})`.slice(0, 80),
    onChange: (state) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('kaona:account-changed', state);
    },
  });
  kaonaAccount.load().catch(() => {});
  return kaonaAccount;
}

ipcMain.handle('kaona:account-state', async () => setupKaonaAccount().getState());
// Asked when the person opens the account settings: the only /v1/auth/me before the 5-minute delay.
ipcMain.handle('kaona:account-refresh', async () => setupKaonaAccount().refresh());
ipcMain.handle('kaona:account-browser-start', async (_event, locale) => {
  const res = await setupKaonaAccount().startBrowserSignIn(locale === 'fr' ? 'fr' : 'en');
  return { ok: Boolean(res && res.ok), state: kaonaAccount.getState() };
});
ipcMain.handle('kaona:account-browser-cancel', async () => {
  setupKaonaAccount().cancelBrowserSignIn();
  return { ok: true, state: kaonaAccount.getState() };
});
ipcMain.handle('kaona:account-browser-reopen', async () => {
  const res = await setupKaonaAccount().reopenBrowserSignIn();
  return { ok: Boolean(res && res.ok), state: kaonaAccount.getState() };
});
ipcMain.handle('kaona:account-sign-out', async () => {
  const res = await setupKaonaAccount().signOut();
  return { ok: true, revoked: res.revoked, state: res.state };
});

// ─── Kaona Update Check & Auto-Install (matching Kaona Player) ───
function fetchJson(url) {
  return new Promise((resolve, reject) => {
    const client = url.startsWith('https') ? https : http;
    const req = client.get(url, { timeout: 8000 }, (res) => {
      if (res.statusCode === 204 || res.statusCode === 404) {
        res.resume();
        return resolve(null);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode}`));
      }
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (raw += chunk));
      res.on('end', () => {
        try {
          resolve(JSON.parse(raw));
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Délai dépassé'));
    });
  });
}

// Update hosts allowed to serve installers (HTTPS only, no redirects followed).
// Empty when KAONA_UPDATE_HOSTS is not set: every address is then refused.
const UPDATE_ALLOWED_HOST_SUFFIXES = SERVICES.updateHosts;
// Ed25519 public key (PEM) of the Kaona Electron suite (shared by its apps,
// hex c8a7c653…389a). The private key lives offline on the build machine (file named by
// KAONA_UPDATE_SIGNING_KEY) and scripts/sign-update.mjs writes
// "<installer>.sig" (128 lowercase hex) next to each installer (upload it as
// "<published name>.sig"). An update is only installed when that signature covers
//   kaona-files-update:v2:version:<x.y.z>:sha256:<hex>
// (The app key stops the shared suite key from replaying another app's
// package, the version stops replaying an older one; see updateSignaturePayload). The file
// name is left out on purpose: kaona-api renames installers.
const UPDATE_SIGNING_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAyKfGU9toXMcmyW8x/ge6vj8YSWzCvFfQAYdLw1T1OJo=
-----END PUBLIC KEY-----`;
const UPDATE_SIGNATURE_CONTEXT = 'kaona-files-update:v2';
const UPDATE_SIGNATURE_MAX_BYTES = 4096;
const UPDATE_MAX_BYTES = 800 * 1024 * 1024;

// Last offer validated by the main process: the renderer can only ask to install THIS one.
let lastUpdateOffer = null;
// Why the last offer cannot be installed ('signature' when its Ed25519 signature is missing or wrong).
let lastUpdateRefusal = '';

function compareSemver(a, b) {
  const pa = String(a || '').split(/[.+-]/).slice(0, 3).map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '').split(/[.+-]/).slice(0, 3).map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

function isAllowedUpdateUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ''));
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return UPDATE_ALLOWED_HOST_SUFFIXES.some((suf) => host === suf || host.endsWith(`.${suf}`));
  } catch {
    return false;
  }
}

function normalizeSha512(raw) {
  const v = String(raw || '').trim();
  if (/^[a-f0-9]{128}$/i.test(v)) return v.toLowerCase();
  try {
    const buf = Buffer.from(v, 'base64');
    if (buf.length === 64) return buf.toString('hex');
  } catch {
    // ignore
  }
  return null;
}

// Same payload as scripts/sign-update.mjs.
function updateSignaturePayload(offer) {
  return Buffer.from(
    `${UPDATE_SIGNATURE_CONTEXT}:version:${offer.version}:${offer.algo}:${offer.digest}`,
    'utf8'
  );
}

function verifyUpdateSignature(offer, signatureHex) {
  // Fail closed: no key, no automatic install.
  if (!UPDATE_SIGNING_PUBLIC_KEY_PEM) return false;
  // The build signs the sha256 digest (the update API's `signature: "sha256:<hex>"`), and the
  // download is then checked against that same digest before the installer runs.
  if (offer.algo !== 'sha256' || !/^[a-f0-9]{64}$/.test(offer.digest)) return false;
  const raw = String(signatureHex || '').trim().toLowerCase();
  if (!/^[a-f0-9]{128}$/.test(raw)) return false;
  const sig = Buffer.from(raw, 'hex');
  try {
    return crypto.verify(null, updateSignaturePayload(offer), crypto.createPublicKey(UPDATE_SIGNING_PUBLIC_KEY_PEM), sig);
  } catch {
    return false;
  }
}

// "<installer>.sig" next to the installer, on the same allowed HTTPS host, no redirects.
function fetchUpdateSignature(installerUrl) {
  return new Promise((resolve) => {
    let sigUrl;
    try {
      const u = new URL(installerUrl);
      u.pathname += '.sig';
      sigUrl = u.toString();
    } catch {
      return resolve('');
    }
    if (!isAllowedUpdateUrl(sigUrl)) return resolve('');
    const req = https.get(sigUrl, { timeout: 8000 }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        return resolve('');
      }
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        raw += chunk;
        if (raw.length > UPDATE_SIGNATURE_MAX_BYTES) {
          res.destroy();
          resolve('');
        }
      });
      res.on('end', () => resolve(raw.trim()));
      res.on('error', () => resolve(''));
    });
    req.on('error', () => resolve(''));
    req.on('timeout', () => {
      req.destroy();
      resolve('');
    });
  });
}

ipcMain.handle('kaona:check-update', async () => {
  const currentVersion = app.getVersion();
  // Microsoft Store (MSIX) build: the Store installs updates, never this updater.
  if (process.windowsStore) {
    return { available: false, currentVersion, storeManaged: true };
  }
  const target =
    process.platform === 'win32'
      ? 'windows'
      : process.platform === 'darwin'
      ? 'darwin'
      : 'linux';
  const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
  const apiBase = SERVICES.api;
  if (!apiBase) {
    return { available: false, currentVersion, offlineOrUnpublished: true, message: 'Update service not configured' };
  }
  if (app.isPackaged && !/^https:\/\//i.test(apiBase)) {
    return { available: false, currentVersion, offlineOrUnpublished: true, message: 'Insecure update API' };
  }
  // Linux: the AppImage runtime sets APPIMAGE; otherwise the app came from the .deb. kaona-api
  // then offers the same kind of package (linux-x86_64-deb, else linux-x86_64 = AppImage).
  const bundle = target === 'linux' ? `?bundle=${process.env.APPIMAGE ? 'appimage' : 'deb'}` : '';
  const endpoint = `${apiBase.replace(/\/+$/, '')}/v1/updates/pdf/${target}/${arch}/${encodeURIComponent(
    currentVersion
  )}${bundle}`;

  try {
    const data = await fetchJson(endpoint);
    lastUpdateOffer = null;
    lastUpdateRefusal = '';
    // Only strictly newer versions are offered (no downgrade).
    if (!data || !data.version || compareSemver(data.version, currentVersion) <= 0) {
      return { available: false, currentVersion };
    }
    const url = String(data.url || '');
    // Digest of the installer: `signature: "sha256:<hex>"` (the convention the Kaona update API
    // already uses for non-Tauri apps such as Kaona Capture) or an explicit `sha512` field.
    const sha256Match = /^sha256:([a-f0-9]{64})$/i.exec(String(data.signature || '').trim());
    const sha512 = normalizeSha512(data.sha512);
    const digest = sha512
      ? { algo: 'sha512', hex: sha512 }
      : sha256Match
      ? { algo: 'sha256', hex: sha256Match[1].toLowerCase() }
      : null;
    if (isAllowedUpdateUrl(url) && digest) {
      const offer = { version: String(data.version), url, algo: digest.algo, digest: digest.hex };
      const signature = UPDATE_SIGNING_PUBLIC_KEY_PEM
        ? data.ed25519 || (await fetchUpdateSignature(url))
        : '';
      if (verifyUpdateSignature(offer, signature)) {
        lastUpdateOffer = offer;
      } else {
        lastUpdateRefusal = 'signature';
      }
    }
    return {
      available: true,
      currentVersion,
      version: data.version,
      notes: data.notes || '',
      pubDate: data.pub_date || '',
      url,
    };
  } catch (err) {
    return {
      available: false,
      currentVersion,
      offlineOrUnpublished: true,
      message: err.message || String(err),
    };
  }
});

// The renderer payload is ignored on purpose: only the offer validated in check-update can be installed.
ipcMain.handle('kaona:install-update', async () => {
  if (process.windowsStore) {
    return { ok: false, storeManaged: true, error: 'Kaona Files is updated by the Microsoft Store.' };
  }
  const offer = lastUpdateOffer;
  if (!offer) {
    return {
      ok: false,
      error:
        lastUpdateRefusal === 'signature'
          ? 'Mise à jour non signée par Kaonaya (signature Ed25519 absente ou invalide) : installation automatique refusée.'
          : 'Mise à jour non vérifiable (empreinte de l’installeur absente du serveur) : installation automatique refusée.',
    };
  }

  const urlPathLower = offer.url.split('?')[0].toLowerCase();
  const ext =
    process.platform === 'win32'
      ? '.exe'
      : process.platform === 'darwin'
      ? urlPathLower.endsWith('.zip')
        ? '.zip'
        : '.dmg'
      : urlPathLower.endsWith('.deb')
      ? '.deb'
      : '.AppImage';
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-pdf-update-'));
  const tempFile = path.join(tempDir, `KaonaPDF-update-setup${ext}`);

  try {
    const digestHex = await new Promise((resolve, reject) => {
      const hash = crypto.createHash(offer.algo);
      const fileStream = fs.createWriteStream(tempFile);
      https
        .get(offer.url, (res) => {
          if (res.statusCode !== 200) {
            res.resume();
            fileStream.close();
            return reject(new Error(`HTTP ${res.statusCode}`));
          }
          const total = parseInt(res.headers['content-length'] || '0', 10) || 0;
          let received = 0;
          res.on('data', (chunk) => {
            received += chunk.length;
            if (received > UPDATE_MAX_BYTES) {
              res.destroy(new Error('Update too large'));
              return;
            }
            hash.update(chunk);
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('kaona:update-progress', {
                phase: 'downloading',
                received,
                total,
                percent: total > 0 ? Math.min(100, Math.round((received / total) * 100)) : undefined,
                version: offer.version,
              });
            }
          });
          res.on('error', reject);
          res.pipe(fileStream);
          fileStream.on('finish', () => fileStream.close(() => resolve(hash.digest('hex'))));
          fileStream.on('error', reject);
        })
        .on('error', reject);
    });

    if (digestHex !== offer.digest) {
      throw new Error('Empreinte du fichier téléchargé invalide : installation annulée.');
    }
  } catch (err) {
    fs.rmSync(tempDir, { recursive: true, force: true });
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }

  // Launch NSIS installer silently and relaunch
  if (process.platform === 'win32') {
    const child = spawn(tempFile, ['/S'], {
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
    app.quit();
  } else {
    shell.openPath(tempFile);
  }
  return { ok: true };
});

// ─── External File Opening (.MD / .PDF) & Windows File Associations IPC ───
ipcMain.handle('kaona:consume-startup-files', async () => {
  const files = pendingStartupFiles;
  pendingStartupFiles = [];
  return files;
});

ipcMain.handle('kaona:read-file-path', async (_event, filePath) => {
  if (!filePath || typeof filePath !== 'string' || isUnsafePath(filePath)) return null;
  // Reading a file path does NOT add it to approvedDirectSaveFilePaths!
  return readSupportedFile(filePath, false);
});

ipcMain.handle('kaona:associate-files-windows', async (_event, options = {}) => {
  const registered = registerWindowsFileAssociations({ force: true });
  if (process.platform === 'win32' && options && options.openDefaultAppsSettings) {
    try {
      // Create a tiny sample .md file in temp and invoke Windows "Open With" dialog so user can check "Always use Kaona Files" in 1 click
      const sampleMdPath = path.join(os.tmpdir(), 'Kaona-Association.md');
      if (!fs.existsSync(sampleMdPath)) {
        fs.writeFileSync(sampleMdPath, '# Kaona Files Markdown Association\n', 'utf8');
      }
      const child = spawn('rundll32.exe', ['shell32.dll,OpenAs_RunDLL', sampleMdPath], {
        detached: true,
        stdio: 'ignore',
      });
      child.unref();
    } catch {
      shell.openExternal('ms-settings:defaultapps').catch(() => {});
    }
  }
  return {
    ok: registered,
    message: registered
      ? 'Kaona Files est enregistré dans Windows pour ouvrir les fichiers .md et .pdf !'
      : 'Associations enregistrées.',
  };
});

// ============================================================================
// BATCH STUDIO: Direct Folder Output IPC (strictly scoped to user-chosen dirs)
// ============================================================================
const approvedBatchOutputDirs = new Set();

ipcMain.handle('kaona:choose-directory', async () => {
  if (!mainWindow) return { canceled: true };
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Kaona Files',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || !result.filePaths || !result.filePaths[0]) {
    return { canceled: true };
  }
  const chosen = path.resolve(result.filePaths[0]);
  approvedBatchOutputDirs.add(chosen);
  return { canceled: false, dirPath: chosen };
});

// Browser extension tutorial (Settings). The installed apps (NSIS, MSIX, dmg, AppImage) do not
// ship the extension: it keeps its own version and would add a second copy of the 68 MB web
// bundle. Only a source checkout has the unpacked folders (`npm run dist:extension` writes
// release/chrome-extension and release/firefox-extension); everywhere else the tutorial sends
// the user to the official download page, which lists the Chrome and Firefox zips with their
// SHA-256.
const EXTENSION_DOWNLOAD_URL = SERVICES.downloadsUrl;

function localExtensionFolders() {
  if (app.isPackaged) return null;
  const root = app.getAppPath();
  const chromePath = path.resolve(root, 'release', 'chrome-extension');
  if (!fs.existsSync(path.join(chromePath, 'manifest.json'))) return null;
  const firefoxPath = path.resolve(root, 'release', 'firefox-extension');
  return {
    chromePath,
    firefoxPath: fs.existsSync(path.join(firefoxPath, 'manifest.json')) ? firefoxPath : null,
  };
}

ipcMain.handle('kaona:get-extension-paths', async () => {
  const local = localExtensionFolders();
  return {
    chromePath: local ? local.chromePath : null,
    firefoxPath: local ? local.firefoxPath : null,
    exists: Boolean(local),
    downloadUrl: EXTENSION_DOWNLOAD_URL,
    port: 47832,
  };
});

ipcMain.handle('kaona:open-extension-folder', async () => {
  const local = localExtensionFolders();
  if (!local) return { ok: false, error: 'missing' };
  await shell.openPath(local.chromePath);
  return { ok: true, path: local.chromePath };
});

// Fixed address only: the page cannot pass a URL of its own.
ipcMain.handle('kaona:open-extension-download', async () => {
  if (!EXTENSION_DOWNLOAD_URL) return { ok: false, error: 'not-configured' };
  await shell.openExternal(EXTENSION_DOWNLOAD_URL);
  return { ok: true };
});

ipcMain.handle('kaona:write-output-file', async (_event, payload) => {
  try {
    if (!payload || typeof payload.dirPath !== 'string' || typeof payload.fileName !== 'string') {
      return { ok: false, error: 'Invalid output payload' };
    }
    const resolvedDir = path.resolve(payload.dirPath);
    if (!approvedBatchOutputDirs.has(resolvedDir)) {
      return { ok: false, error: 'Unapproved output directory' };
    }
    const safeBaseName = path
      .basename(payload.fileName)
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
      .trim();
    if (!safeBaseName) {
      return { ok: false, error: 'Invalid file name' };
    }
    const targetPath = path.join(resolvedDir, safeBaseName);
    fs.writeFileSync(targetPath, Buffer.from(payload.buffer));
    return { ok: true, filePath: targetPath };
  } catch (err) {
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }
});

// ============================================================================
// LIBRARY: file explorer (listing only inside the home folder, local drives and
// folders the user added; see electron/library-fs.cjs for the rules)
// ============================================================================
function getLibraryFoldersFile() {
  return path.join(app.getPath('userData'), 'library-folders.json');
}

let libraryDrivesCache = { at: 0, drives: [] };
async function getLibraryDrives() {
  if (Date.now() - libraryDrivesCache.at > 10000) {
    libraryDrivesCache = { at: Date.now(), drives: await libraryFs.listDrives() };
  }
  return libraryDrivesCache.drives;
}

function getLibraryStandardFolders() {
  return libraryFs.standardFolders((key) => app.getPath(key));
}

// A drive becomes a root only after a yes in a native dialog (electron/library-consent.cjs).
const driveConsent = createDriveConsent({
  file: () => path.join(app.getPath('userData'), 'library-drives.json'),
  listDrives: () => getLibraryDrives(),
  baseRoots: () => [
    os.homedir(),
    // Known folders count as roots: Pictures or Music may be redirected to a network drive (UNC).
    ...getLibraryStandardFolders().map((s) => s.path),
    ...libraryFs.readAddedFolders(getLibraryFoldersFile()),
  ],
  seed: () => readIndexScope().drives,
  ask: async (drive) => {
    // Never a dialog out of nowhere: with the window hidden (started in the background), the
    // answer is no and the question comes back when the user opens the folder.
    if (!mainWindow || !mainWindow.isVisible()) return false;
    const fr = /^fr/i.test(app.getLocale());
    const confirm = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      buttons: fr ? ['Autoriser', 'Annuler'] : ['Allow', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
      title: 'Kaona Files',
      message: fr ? `Autoriser Kaona Files à parcourir ${drive.path} ?` : `Allow Kaona Files to browse ${drive.path}?`,
      detail: fr
        ? 'La Library pourra lister et ouvrir les fichiers de ce lecteur. Le choix est mémorisé sur cet ordinateur ; rien n’est envoyé.'
        : 'The Library will be able to list and open the files of this drive. The choice is remembered on this computer; nothing is sent.',
    });
    return confirm.response === 0;
  },
});

function getLibraryRootPaths() {
  return driveConsent.roots();
}

async function resolveLibraryPath(requested) {
  if (typeof requested !== 'string') return null;
  return libraryFs.resolveInsideRoots(requested, await getLibraryRootPaths());
}

ipcMain.handle('kaona:library-roots', async () => {
  libraryDrivesCache.at = 0;
  const home = os.homedir();
  return {
    cleanup: cleanupLib.isAvailable(process),
    home: { id: 'home', kind: 'home', name: path.basename(home) || home, path: home },
    standard: getLibraryStandardFolders(),
    drives: await getLibraryDrives(),
    added: libraryFs
      .readAddedFolders(getLibraryFoldersFile())
      .map((p) => ({ id: `folder:${p}`, kind: 'folder', name: path.basename(p) || p, path: p })),
  };
});

ipcMain.handle('kaona:library-add-folder', async () => {
  if (!mainWindow) return { canceled: true };
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Kaona Files',
    properties: ['openDirectory'],
  });
  if (result.canceled || !result.filePaths || !result.filePaths[0]) return { canceled: true };
  const chosen = path.resolve(result.filePaths[0]);
  // Picked by the user in the system dialog: a network folder (UNC) is accepted here.
  if (libraryFs.hasUnsafeSyntax(chosen, { allowUnc: true })) {
    return { canceled: false, error: 'unsupported-path' };
  }
  const file = getLibraryFoldersFile();
  libraryFs.writeAddedFolders(file, [...libraryFs.readAddedFolders(file), chosen]);
  return {
    canceled: false,
    folder: { id: `folder:${chosen}`, kind: 'folder', name: path.basename(chosen) || chosen, path: chosen },
  };
});

ipcMain.handle('kaona:library-remove-folder', async (_event, folderPath) => {
  if (typeof folderPath !== 'string') return { ok: false };
  const file = getLibraryFoldersFile();
  const kept = libraryFs.readAddedFolders(file).filter((p) => p !== folderPath);
  libraryFs.writeAddedFolders(file, kept);
  return { ok: true };
});

ipcMain.handle('kaona:library-list', async (_event, payload = {}) => {
  const dir = await driveConsent.resolve(payload.dirPath);
  if (!dir) return { ok: false, error: 'not-allowed' };
  try {
    const listed = await libraryFs.listDirectory(dir, { showHidden: Boolean(payload.showHidden) });
    return { ok: true, dirPath: dir, ...listed };
  } catch (err) {
    return { ok: false, error: err && err.code === 'EPERM' ? 'no-access' : String(err && err.code || err) };
  }
});

let librarySearchGeneration = 0;
ipcMain.handle('kaona:library-search', async (_event, payload = {}) => {
  const generation = ++librarySearchGeneration;
  const dir = await resolveLibraryPath(payload.dirPath);
  if (!dir) return { ok: false, error: 'not-allowed' };
  const found = await libraryFs.searchNames(dir, payload.query, {
    shouldStop: () => generation !== librarySearchGeneration,
  });
  if (generation !== librarySearchGeneration) return { ok: false, error: 'superseded' };
  return { ok: true, ...found };
});

ipcMain.handle('kaona:library-read', async (_event, filePath) => {
  const resolved = await driveConsent.resolve(filePath);
  if (!resolved) return null;
  try {
    // Read only; never approved for direct saving.
    return libraryFs.readDocumentPayload(resolved, SUPPORTED_EXT_REGEX);
  } catch {
    return null;
  }
});

ipcMain.handle('kaona:library-reveal', async (_event, filePath) => {
  const resolved = await resolveLibraryPath(filePath);
  if (!resolved) return { ok: false };
  // Shows the item in Explorer / Finder; never opens or runs it.
  shell.showItemInFolder(resolved);
  return { ok: true };
});

ipcMain.handle('kaona:library-thumbnail', async (_event, payload = {}) => {
  if (process.platform === 'linux') return null;
  const resolved = await resolveLibraryPath(payload.filePath);
  // Image, PDF and media types only, checked here too, not only in the page.
  if (!resolved || !libraryFs.canThumbnail(resolved)) return null;
  try {
    const size = Math.max(32, Math.min(512, Number(payload.size) || 256));
    const image = await nativeImage.createThumbnailFromPath(resolved, { width: size, height: size });
    return image.isEmpty() ? null : image.toDataURL();
  } catch {
    return null;
  }
});

// ============================================================================
// AUDIO TAGS (batch editing of MP3 / FLAC found in the Library).
// The page sends paths and the changed fields, never file bytes (except a cover image);
// every path must be inside a Library root; a batch write needs one native confirmation.
// ============================================================================
const TAGS_MAX_FILES = 5000;

async function resolveTaggablePath(p) {
  const resolved = await resolveLibraryPath(p);
  if (!resolved || !audioTags.formatOf(resolved)) return null;
  return resolved;
}

async function mapWithConcurrency(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    })
  );
  return out;
}

ipcMain.handle('kaona:tags-read', async (_event, payload = {}) => {
  const paths = Array.isArray(payload.paths) ? payload.paths.slice(0, TAGS_MAX_FILES) : [];
  return mapWithConcurrency(paths, 4, async (p) => {
    const resolved = await resolveTaggablePath(p);
    if (!resolved) return { path: p, ok: false, error: 'not-allowed' };
    try {
      return { path: p, ok: true, ...audioTags.describe(await audioTags.inspectFile(resolved)) };
    } catch (err) {
      return { path: p, ok: false, error: (err && err.code) || 'read-failed', message: err && err.message };
    }
  });
});

ipcMain.handle('kaona:tags-cover', async (_event, filePath) => {
  const resolved = await resolveTaggablePath(filePath);
  if (!resolved) return null;
  try {
    return audioTags.describe(await audioTags.inspectFile(resolved), true).cover || null;
  } catch {
    return null;
  }
});

ipcMain.handle('kaona:tags-write', async (event, payload = {}) => {
  const items = Array.isArray(payload.items) ? payload.items.slice(0, TAGS_MAX_FILES) : [];
  if (items.length === 0 || !mainWindow) return { canceled: true, results: [] };
  const fr = /^fr/i.test(app.getLocale());
  // Resolved before the dialog, so that it shows the folders that will really be written.
  const { allowed } = await confirmDetail.resolveAll(items, resolveTaggablePath, (item) => item && item.path);
  const shown = new Map(allowed.map((a) => [a.item, a.resolved]));
  if (allowed.length) {
    const confirm = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      buttons: fr ? ['Modifier', 'Annuler'] : ['Modify', 'Cancel'],
      defaultId: 0,
      cancelId: 1,
      title: 'Kaona Files',
      message: fr
        ? `Modifier les tags de ${allowed.length} fichier(s) audio ?`
        : `Modify the tags of ${allowed.length} audio file(s)?`,
      detail: `${confirmDetail.folderSummary(allowed.map((a) => a.resolved))}\n\n${
        fr
          ? "Seuls les champs modifiés sont écrits. Le son n'est pas touché : chaque fichier est vérifié avant d'être remplacé."
          : 'Only the changed fields are written. The audio is not touched: each file is checked before it is replaced.'
      }`,
    });
    if (confirm.response !== 0) return { canceled: true, results: [] };
  }

  const results = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i] || {};
    const resolved = shown.get(items[i]);
    // Resolved again: a folder swapped while the dialog was open is not what was confirmed.
    if (!resolved || (await resolveTaggablePath(item.path)) !== resolved) {
      results.push({ path: item.path, ok: false, error: 'not-allowed' });
    } else {
      try {
        const info = await audioTags.writeTags(resolved, item.patch || {});
        results.push({ path: item.path, ok: true, ...audioTags.describe(info) });
      } catch (err) {
        results.push({ path: item.path, ok: false, error: (err && err.code) || 'write-failed', message: err && err.message });
      }
    }
    if (!event.sender.isDestroyed()) {
      event.sender.send('kaona:tags-progress', { done: i + 1, total: items.length });
    }
  }
  return { canceled: false, results };
});

// ============================================================================
// BATCH RENAME in the Library.
// The page sends { path, newName } pairs; this side resolves every source inside the
// Library roots, refuses links and roots, plans the whole batch (no overwrite, extension
// kept) and asks for one native confirmation. The last batch can be undone; the undo
// takes no paths from the page.
// ============================================================================
const RENAME_MAX_ITEMS = 5000;
let lastRenameJournal = null; // [{ from, to }] of the last successful batch

function renameCaseInsensitive() {
  return process.platform === 'win32' || process.platform === 'darwin';
}

function samePathKey(a, b) {
  const ci = renameCaseInsensitive();
  const ka = path.resolve(a);
  const kb = path.resolve(b);
  return ci ? ka.toLowerCase() === kb.toLowerCase() : ka === kb;
}

/** Builds rename ops from requested sources; returns { ops, conflicts }. */
async function buildRenameOps(pairs) {
  const roots = await getLibraryRootPaths();
  const ops = [];
  const conflicts = [];
  for (const pair of pairs) {
    const requested = pair && typeof pair.path === 'string' ? pair.path : '';
    const newName = pair && typeof pair.newName === 'string' ? pair.newName : '';
    const resolved = requested ? await libraryFs.resolveInsideRoots(requested, roots) : null;
    if (!resolved) {
      conflicts.push({ path: requested, error: 'not-allowed' });
      continue;
    }
    let stat;
    try {
      // Never follow a link: renaming it through its real path would rename the target.
      stat = await fs.promises.lstat(path.resolve(requested));
    } catch {
      conflicts.push({ path: requested, error: 'not-found' });
      continue;
    }
    if (stat.isSymbolicLink() || !samePathKey(path.basename(resolved), path.basename(path.resolve(requested)))) {
      conflicts.push({ path: requested, error: 'link' });
      continue;
    }
    const ci = renameCaseInsensitive();
    // A root, or a folder holding one (Music on a network drive, an added folder), keeps its name.
    if (roots.some((r) => samePathKey(r, resolved) || samePathKey(r, requested) || renameLibrary.isInside(path.resolve(r), resolved, ci))) {
      conflicts.push({ path: requested, error: 'root' });
      continue;
    }
    if (path.basename(resolved) === newName) continue; // unchanged
    ops.push({ requested, from: resolved, to: path.join(path.dirname(resolved), newName), isDirectory: stat.isDirectory() });
  }
  return { ops, conflicts };
}

async function listingsFor(ops) {
  const listings = new Map();
  for (const op of ops) {
    const dir = path.dirname(op.from);
    if (listings.has(dir)) continue;
    try {
      listings.set(dir, await fs.promises.readdir(dir));
    } catch {
      // Left out: planRename reports 'no-listing' for this folder.
    }
  }
  return listings;
}

async function runRenameBatch(event, ops, confirmText) {
  const plan = renameLibrary.planRename(ops, await listingsFor(ops), { caseInsensitive: renameCaseInsensitive() });
  if (plan.conflicts.length > 0) {
    return {
      ok: false,
      conflicts: plan.conflicts.map((c) => ({ path: ops[c.index].requested || ops[c.index].from, error: c.error })),
    };
  }
  // The dialog names what it renames: it is the gate, whatever the page sent.
  const SAMPLE = 6;
  const dirs = [...new Set(ops.map((op) => path.dirname(op.from)))];
  const sample = ops
    .slice(0, SAMPLE)
    .map((op) => `${path.basename(op.from)}${op.isDirectory ? path.sep : ''}  →  ${path.basename(op.to)}`);
  if (ops.length > SAMPLE) sample.push(`… (+${ops.length - SAMPLE})`);
  // Several folders: each one is named, with how many items it holds.
  const where = dirs.length === 1
    ? dirs[0]
    : `${dirs.length} ${confirmText.folders}\n${confirmDetail.folderSummary(ops.map((op) => op.from), { names: 0 })}`;
  const confirm = await dialog.showMessageBox(mainWindow, {
    type: 'question',
    buttons: confirmText.buttons,
    defaultId: 0,
    cancelId: 1,
    title: 'Kaona Files',
    message: confirmText.message,
    detail: `${where}\n\n${sample.join('\n')}\n\n${confirmText.detail}`,
  });
  if (confirm.response !== 0) return { ok: false, canceled: true };
  const res = await renameLibrary.executeSteps(plan.steps, {
    onStep: (done, total) => {
      if (!event.sender.isDestroyed()) event.sender.send('kaona:rename-progress', { done, total });
    },
  });
  if (!res.ok) {
    return { ok: false, error: res.error, failedPath: res.failedStep && res.failedStep.from, rollbackFailed: res.rollbackFailed };
  }
  const journal = ops.map((op) => ({ from: op.from, to: op.to }));
  followRenamedApprovals(journal);
  return { ok: true, journal, renamed: ops.map((op) => ({ path: op.requested || op.from, newPath: op.to })) };
}

ipcMain.handle('kaona:library-rename', async (event, payload = {}) => {
  if (!mainWindow) return { ok: false, canceled: true };
  const pairs = Array.isArray(payload.items) ? payload.items : [];
  if (pairs.length === 0) return { ok: false, error: 'empty' };
  if (pairs.length > RENAME_MAX_ITEMS) return { ok: false, error: 'too-many' };
  const { ops, conflicts } = await buildRenameOps(pairs);
  if (conflicts.length > 0) return { ok: false, conflicts };
  if (ops.length === 0) return { ok: true, renamed: [] };
  const fr = /^fr/i.test(app.getLocale());
  const res = await runRenameBatch(event, ops, {
    buttons: fr ? ['Renommer', 'Annuler'] : ['Rename', 'Cancel'],
    folders: fr ? 'dossiers' : 'folders',
    message: fr ? `Renommer ${ops.length} élément(s) ?` : `Rename ${ops.length} item(s)?`,
    detail: fr
      ? "Aucun fichier n'est écrasé. Vous pourrez annuler ce renommage tant que Kaona Files reste ouvert."
      : 'No file is overwritten. You can undo this rename while Kaona Files stays open.',
  });
  if (res.ok) lastRenameJournal = res.journal;
  delete res.journal;
  return res;
});

ipcMain.handle('kaona:library-rename-last', async () => ({ count: lastRenameJournal ? lastRenameJournal.length : 0 }));

ipcMain.handle('kaona:library-rename-undo', async (event) => {
  if (!mainWindow || !lastRenameJournal) return { ok: false, error: 'nothing' };
  // Reverse the journal kept on this side; every current path is checked again.
  const pairs = lastRenameJournal.map((j) => ({ path: j.to, newName: path.basename(j.from) }));
  const { ops, conflicts } = await buildRenameOps(pairs);
  if (conflicts.length > 0) return { ok: false, conflicts };
  const fr = /^fr/i.test(app.getLocale());
  const res = await runRenameBatch(event, ops, {
    buttons: fr ? ['Rétablir', 'Annuler'] : ['Restore', 'Cancel'],
    folders: fr ? 'dossiers' : 'folders',
    message: fr ? `Rétablir les anciens noms de ${ops.length} élément(s) ?` : `Restore the previous names of ${ops.length} item(s)?`,
    detail: fr ? "Aucun fichier n'est écrasé." : 'No file is overwritten.',
  });
  if (res.ok) lastRenameJournal = null;
  delete res.journal;
  return res;
});

// ============================================================================
// PHOTO METADATA: remove the location (or all metadata) before sharing.
// JPEG, PNG, WebP, HEIC. Copies next to the originals by default; replacing needs the same
// native confirmation. Every output is parsed again and must show no location, with the
// image bytes unchanged (electron/photo-metadata.cjs), then decoded once more here.
// ============================================================================
const PHOTO_MAX_FILES = 5000;

async function resolvePhotoPath(p) {
  const resolved = await resolveLibraryPath(p);
  if (!resolved || !photoMeta.formatOf(resolved)) return null;
  return resolved;
}

function photoError(err) {
  return (err && err.code) || 'failed';
}

/** Second, independent check for formats Chromium decodes: same pixels size as the original. */
function decodeCheck() {
  return async (out, format, original) => {
    if (format !== 'jpeg' && format !== 'png') return;
    const before = nativeImage.createFromBuffer(original);
    if (before.isEmpty()) return; // not decodable here (CMYK…): the byte checks stand alone
    const after = nativeImage.createFromBuffer(out);
    const a = before.getSize();
    const b = after.getSize();
    if (after.isEmpty() || a.width !== b.width || a.height !== b.height) {
      throw new photoMeta.MetaError('verify-decode');
    }
  };
}

ipcMain.handle('kaona:photometa-inspect', async (_event, payload = {}) => {
  const paths = Array.isArray(payload.paths) ? payload.paths.slice(0, PHOTO_MAX_FILES) : [];
  return mapWithConcurrency(paths, 4, async (p) => {
    const resolved = await resolvePhotoPath(p);
    if (!resolved) return { path: p, ok: false, error: 'not-allowed' };
    try {
      return { path: p, ok: true, report: await photoMeta.inspectFile(resolved) };
    } catch (err) {
      return { path: p, ok: false, error: photoError(err) };
    }
  });
});

ipcMain.handle('kaona:photometa-clean', async (event, payload = {}) => {
  if (!mainWindow) return { canceled: true, results: [] };
  const paths = Array.isArray(payload.paths) ? payload.paths.slice(0, PHOTO_MAX_FILES) : [];
  const mode = payload.mode === 'all' ? 'all' : 'location';
  const replace = payload.output === 'replace';
  const suffix = typeof payload.suffix === 'string' ? payload.suffix : '';
  const keepDate = payload.keepDate !== false;
  if (paths.length === 0) return { canceled: true, results: [] };
  if (!replace && (!suffix || renameLibrary.validateName(`x${suffix}.jpg`))) return { canceled: true, error: 'bad-suffix', results: [] };

  const fr = /^fr/i.test(app.getLocale());
  const what = mode === 'all'
    ? (fr ? 'toutes les métadonnées (orientation' + (keepDate ? ' et date de prise de vue' : '') + ' gardées)' : 'all metadata (orientation' + (keepDate ? ' and date taken' : '') + ' kept)')
    : (fr ? 'la position (GPS, ville, pays)' : 'the location (GPS, city, country)');
  const { allowed } = await confirmDetail.resolveAll(paths, resolvePhotoPath);
  const shown = new Map(allowed.map((a) => [a.item, a.resolved]));
  if (!allowed.length) return { canceled: false, results: paths.map((p) => ({ path: p, ok: false, error: 'not-allowed' })) };
  const confirm = await dialog.showMessageBox(mainWindow, {
    type: replace ? 'warning' : 'question',
    buttons: fr ? [replace ? 'Remplacer les originaux' : 'Créer les copies', 'Annuler'] : [replace ? 'Replace originals' : 'Create copies', 'Cancel'],
    defaultId: replace ? 1 : 0,
    cancelId: 1,
    title: 'Kaona Files',
    message: fr ? `Retirer ${what} de ${allowed.length} photo(s) ?` : `Remove ${what} from ${allowed.length} photo(s)?`,
    detail: `${confirmDetail.folderSummary(allowed.map((a) => a.resolved))}\n\n${
      replace
        ? fr
          ? 'Les originaux seront remplacés. L’image elle-même n’est pas touchée : chaque fichier est vérifié avant de remplacer l’original.'
          : 'The originals will be replaced. The image itself is not touched: each file is checked before it replaces the original.'
        : fr
          ? `Une copie « …${suffix} » est créée à côté de chaque photo ; les originaux ne changent pas.`
          : `A copy "…${suffix}" is created next to each photo; the originals do not change.`
    }`,
  });
  if (confirm.response !== 0) return { canceled: true, results: [] };

  const results = [];
  for (let i = 0; i < paths.length; i += 1) {
    const requested = paths[i];
    try {
      const resolved = shown.get(requested);
      if (!resolved || (await resolvePhotoPath(requested)) !== resolved) throw new photoMeta.MetaError('not-allowed');
      const st = await fs.promises.lstat(path.resolve(String(requested)));
      if (st.isSymbolicLink()) throw new photoMeta.MetaError('link');
      const ext = path.extname(resolved);
      const output = replace
        ? { kind: 'replace' }
        : { kind: 'copy', name: `${path.basename(resolved, ext)}${suffix}${ext}` };
      if (output.kind === 'copy' && renameLibrary.validateName(output.name)) throw new photoMeta.MetaError('bad-suffix');
      const res = await photoMeta.cleanFile(resolved, mode, output, { keepDate, checkImage: decodeCheck() });
      results.push({ path: requested, ok: true, outPath: res.outPath, changed: res.changed });
    } catch (err) {
      results.push({ path: requested, ok: false, error: photoError(err) });
    }
    if (!event.sender.isDestroyed()) event.sender.send('kaona:photometa-progress', { done: i + 1, total: paths.length });
  }
  return { canceled: false, results };
});

// ============================================================================
// SEARCH EVERYWHERE: a name index of the Library, kept on this
// computer only (userData/name-index.bin). By default: the home folder, the known folders
// (Music on a network drive…) and the added folders; whole drives only when the user turns them on.
// Rebuilt in the background when older than an hour or when the folders change.
// ============================================================================
const INDEX_MAX_AGE_MS = 60 * 60 * 1000;
const indexState = {
  index: null,
  loaded: false,
  building: false,
  generation: 0,
  progress: 0,
  error: null,
};

function getIndexFile() {
  return path.join(app.getPath('userData'), 'name-index.bin');
}
function getIndexScopeFile() {
  return path.join(app.getPath('userData'), 'index-scope.json');
}

function readIndexScope() {
  try {
    const data = JSON.parse(fs.readFileSync(getIndexScopeFile(), 'utf8'));
    return { drives: Array.isArray(data.drives) ? data.drives.filter((d) => typeof d === 'string') : [] };
  } catch {
    return { drives: [] };
  }
}

async function getIndexRoots() {
  const drives = (await getLibraryDrives()).filter((d) => driveConsent.isApproved(d.path));
  const enabled = new Set(readIndexScope().drives.map((d) => d.toLowerCase()));
  return nameIndexLib.topRoots([
    os.homedir(),
    ...getLibraryStandardFolders().map((s) => s.path),
    ...libraryFs.readAddedFolders(getLibraryFoldersFile()),
    ...drives.filter((d) => enabled.has(d.path.toLowerCase())).map((d) => d.path),
  ]);
}

function sendIndexProgress() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('kaona:index-progress', indexStatusPayload());
  }
}

function indexStatusPayload() {
  const idx = indexState.index;
  return {
    building: indexState.building,
    progress: indexState.progress,
    count: idx ? idx.size : 0,
    builtAt: idx ? idx.builtAt : 0,
    roots: idx ? idx.roots : [],
    error: indexState.error,
  };
}

async function loadIndexOnce() {
  if (indexState.loaded) return;
  indexState.loaded = true;
  try {
    indexState.index = nameIndexLib.NameIndex.deserialize(await fs.promises.readFile(getIndexFile()));
  } catch {
    indexState.index = null; // none yet, or an older format: rebuilt below
  }
}

async function rebuildIndex() {
  if (indexState.building) return;
  const generation = ++indexState.generation;
  indexState.building = true;
  indexState.progress = 0;
  indexState.error = null;
  sendIndexProgress();
  try {
    const next = new nameIndexLib.NameIndex();
    const done = await next.build(await getIndexRoots(), {
      shouldStop: () => generation !== indexState.generation,
      onProgress: (n) => {
        indexState.progress = n;
        sendIndexProgress();
      },
    });
    if (done) {
      indexState.index = next;
      const file = getIndexFile();
      const tmp = `${file}.${process.pid}.tmp`;
      await fs.promises.writeFile(tmp, next.serialize());
      await fs.promises.rename(tmp, file);
    }
  } catch (err) {
    indexState.error = String((err && err.code) || err);
  } finally {
    indexState.building = false;
    sendIndexProgress();
  }
}

/** Starts a background rebuild when the index is missing, old, or covers other folders. */
async function refreshIndexIfStale() {
  await loadIndexOnce();
  const idx = indexState.index;
  const roots = await getIndexRoots();
  const sameRoots =
    idx && idx.roots.length === roots.length && roots.every((r) => idx.roots.some((x) => x.toLowerCase() === r.toLowerCase()));
  if (!idx || !sameRoots || Date.now() - idx.builtAt > INDEX_MAX_AGE_MS) rebuildIndex();
}

ipcMain.handle('kaona:index-status', async () => {
  await refreshIndexIfStale();
  return indexStatusPayload();
});

ipcMain.handle('kaona:index-rebuild', async () => {
  await loadIndexOnce();
  rebuildIndex();
  return indexStatusPayload();
});

ipcMain.handle('kaona:index-scope-get', async () => {
  const enabled = new Set(readIndexScope().drives.map((d) => d.toLowerCase()));
  const drives = await getLibraryDrives();
  return {
    always: nameIndexLib.topRoots([
      os.homedir(),
      ...getLibraryStandardFolders().map((s) => s.path),
      ...libraryFs.readAddedFolders(getLibraryFoldersFile()),
    ]),
    drives: drives.map((d) => ({ path: d.path, name: d.name, enabled: enabled.has(d.path.toLowerCase()) })),
    skipped: [...nameIndexLib.SKIP_DIRS],
  };
});

ipcMain.handle('kaona:index-scope-set', async (_event, payload = {}) => {
  const drives = await getLibraryDrives();
  const wanted = new Set((Array.isArray(payload.drives) ? payload.drives : []).map((d) => String(d).toLowerCase()));
  // Only drives that exist now can be turned on, and a new one needs the same yes as browsing it.
  const kept = [];
  for (const drive of drives.filter((d) => wanted.has(d.path.toLowerCase()))) {
    if (await driveConsent.request(drive)) kept.push(drive.path);
  }
  await fs.promises.writeFile(getIndexScopeFile(), JSON.stringify({ drives: kept }, null, 2));
  indexState.generation += 1; // stops a running build
  indexState.building = false;
  rebuildIndex();
  return { ok: true, drives: kept };
});

ipcMain.handle('kaona:index-search', async (_event, payload = {}) => {
  await refreshIndexIfStale();
  const idx = indexState.index;
  if (!idx) return { ok: true, entries: [], total: 0, building: indexState.building };
  const query = typeof payload.query === 'string' ? payload.query.slice(0, 500) : '';
  const limit = Math.max(1, Math.min(2000, Number(payload.limit) || 500));
  const found = idx.search(query, { limit });
  // A folder removed from the Library since the index was built is left out.
  const roots = await getLibraryRootPaths();
  const inside = (p) => roots.some((r) => libraryFs.sameOrInside(p, r));
  const results = found.results.filter((r) => inside(r.path));
  // Sizes and dates for the results shown only (stat on demand, short time budget).
  const deadline = Date.now() + 2000;
  const entries = await mapWithConcurrency(results, 16, async (r) => {
    const entry = { name: r.name, path: r.path, isDirectory: r.isDirectory, ext: r.isDirectory ? '' : libraryFs.extOf(r.name) };
    if (Date.now() < deadline) {
      try {
        const st = await fs.promises.stat(r.path);
        entry.size = st.isDirectory() ? undefined : st.size;
        entry.modified = st.mtimeMs;
      } catch {
        entry.missing = true; // deleted since the last indexing
      }
    }
    return entry;
  });
  return {
    ok: true,
    entries: entries.filter((e) => !e.missing),
    total: found.total,
    truncated: found.total > results.length,
    building: indexState.building,
    builtAt: idx.builtAt,
  };
});

// System and application folders (electron/protected-paths.cjs): the duplicates finder does not
// look into them, and neither it nor the disk map sends a file from them to the Recycle Bin.
function protectedEnv() {
  const env = process.env;
  return {
    platform: process.platform,
    home: os.homedir(),
    systemRoot: env.SystemRoot || env.windir,
    programFiles: [env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramW6432],
    programData: env.ProgramData,
    appData: env.APPDATA,
    localAppData: env.LOCALAPPDATA,
    appDirs: [app.isPackaged ? path.dirname(app.getPath('exe')) : null, app.getPath('userData')],
  };
}

// ============================================================================
// EXACT DUPLICATES: a folder and its subfolders, grouped by content (SHA-256).
// Removal only moves files to the Recycle Bin (shell.trashItem, restorable), after one
// native confirmation; each file and the copy kept are hashed again right before, and
// one file of every group always stays.
// ============================================================================
let dupGeneration = 0;
// Files of the last scan, by identifier: the page can only name those.
let dupIndex = null;

ipcMain.handle('kaona:dup-scan', async (event, payload = {}) => {
  const generation = ++dupGeneration;
  const dir = await resolveLibraryPath(payload.dirPath);
  if (!dir) return { ok: false, error: 'not-allowed' };
  const penv = protectedEnv();
  if (protectedPaths.isProtectedPath(dir, penv)) return { ok: false, error: 'protected' };
  let last = 0;
  const res = await duplicatesLib.findDuplicates(dir, {
    skipDir: (p) => protectedPaths.isProtectedPath(p, penv),
    shouldStop: () => generation !== dupGeneration,
    onProgress: (p) => {
      const now = Date.now();
      if (now - last < 150 || event.sender.isDestroyed()) return;
      last = now;
      event.sender.send('kaona:dup-progress', p);
    },
  });
  if (!res) return { ok: false, error: 'stopped' };
  const indexed = trashPlan.indexDuplicates(res.groups);
  dupIndex = indexed.byId;
  return { ok: true, dirPath: dir, ...res, groups: indexed.groups };
});

ipcMain.handle('kaona:dup-cancel', async () => {
  dupGeneration += 1;
  return { ok: true };
});

async function resolveDupFile(p) {
  const resolved = await resolveLibraryPath(p);
  if (!resolved) return null;
  const st = await fs.promises.lstat(path.resolve(String(p))).catch(() => null);
  if (!st || !st.isFile() || st.isSymbolicLink()) return null;
  return resolved;
}

ipcMain.handle('kaona:dup-trash', async (_event, payload = {}) => {
  if (!mainWindow) return { canceled: true, results: [] };
  const plan = trashPlan.duplicateSelection(dupIndex, Array.isArray(payload.groups) ? payload.groups.slice(0, 20000) : []);
  if (!plan || !plan.length) return { canceled: true, error: plan ? undefined : 'stale', results: [] };
  const penv = protectedEnv();
  const resolveRemovable = async (p) => {
    const resolved = await resolveDupFile(p);
    return resolved && !protectedPaths.isProtectedPath(resolved, penv) ? resolved : null;
  };
  // Resolved before the dialog: it counts the files where they really are.
  const { allowed, refused } = await confirmDetail.resolveAll(plan.flatMap((g) => g.remove), resolveRemovable);
  const shown = new Map(allowed.map((a) => [a.item, a.resolved]));
  const count = allowed.length;
  if (count === 0) return { canceled: false, results: refused.map((p) => ({ path: p, ok: false, error: 'not-allowed' })) };
  const fr = /^fr/i.test(app.getLocale());
  const confirm = await dialog.showMessageBox(mainWindow, {
    type: 'question',
    buttons: fr ? ['Mettre à la corbeille', 'Annuler'] : ['Move to Recycle Bin', 'Cancel'],
    defaultId: 0,
    cancelId: 1,
    title: 'Kaona Files',
    message: fr ? `Mettre ${count} doublon(s) à la corbeille ?` : `Move ${count} duplicate(s) to the Recycle Bin?`,
    detail: `${confirmDetail.folderSummary(allowed.map((a) => a.resolved))}\n\n${
      fr
        ? 'Une copie de chaque fichier est gardée. Chaque doublon est revérifié (contenu identique) juste avant ; vous pourrez le restaurer depuis la corbeille.'
        : 'One copy of each file is kept. Each duplicate is checked again (same content) right before; you can restore it from the Recycle Bin.'
    }`,
  });
  if (confirm.response !== 0) return { canceled: true, results: [] };

  const results = [];
  for (const g of plan) {
    const keep = await resolveDupFile(g.keep);
    let keepHash = null;
    try {
      keepHash = keep ? await duplicatesLib.hashFile(keep) : null;
    } catch {
      keepHash = null;
    }
    for (const r of g.remove) {
      try {
        if (!keepHash) throw Object.assign(new Error('keep-missing'), { code: 'keep-missing' });
        const resolved = await resolveRemovable(r);
        if (!resolved || resolved !== shown.get(r)) throw Object.assign(new Error('not-allowed'), { code: 'not-allowed' });
        if (resolved.toLowerCase() === keep.toLowerCase()) throw Object.assign(new Error('same-file'), { code: 'same-file' });
        if ((await duplicatesLib.hashFile(resolved)) !== keepHash) throw Object.assign(new Error('changed'), { code: 'changed' });
        await shell.trashItem(resolved);
        results.push({ path: r, ok: true });
      } catch (err) {
        results.push({ path: r, ok: false, error: (err && err.code) || 'failed' });
      }
    }
  }
  return { canceled: false, results };
});

// ============================================================================
// ZIP ARCHIVES: browse without extracting, extract next to the archive (a new folder,
// nothing overwritten), open a supported file from inside (read only), create a ZIP from
// the selection (never overwrites). electron/zip.cjs: no dependency, ZIP64, CRC checked.
// ============================================================================
async function resolveZipPath(p) {
  const resolved = await resolveLibraryPath(p);
  if (!resolved || path.extname(resolved).toLowerCase() !== '.zip') return null;
  return resolved;
}

async function freeSiblingName(dir, base) {
  for (let i = 1; i < 1000; i += 1) {
    const name = i === 1 ? base : `${base} (${i})`;
    try {
      await fs.promises.lstat(path.join(dir, name));
    } catch {
      return name;
    }
  }
  return null;
}

ipcMain.handle('kaona:zip-list', async (_event, filePath) => {
  const resolved = await resolveZipPath(filePath);
  if (!resolved) return { ok: false, error: 'not-allowed' };
  try {
    const entries = await zipLib.listZip(resolved);
    return {
      ok: true,
      entries: entries.map(({ name, dir, size, compressedSize, encrypted, mtimeMs, method }) => ({
        name,
        dir,
        size,
        compressedSize,
        encrypted,
        mtimeMs,
        supported: method === 0 || method === 8,
      })),
    };
  } catch (err) {
    return { ok: false, error: (err && err.code) || 'failed' };
  }
});

// One extraction or creation at a time; "Cancel" in the page stops the one running.
let zipGeneration = 0;
const ZIP_FREE_MARGIN = 200 * 1024 * 1024;
const humanSize = (n) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1024 ** 2))} MB`);

ipcMain.handle('kaona:zip-cancel', async () => {
  zipGeneration += 1;
  return { ok: true };
});

ipcMain.handle('kaona:zip-extract', async (event, payload = {}) => {
  if (!mainWindow) return { ok: false, error: 'no-window' };
  const resolved = await resolveZipPath(payload.path);
  if (!resolved) return { ok: false, error: 'not-allowed' };
  const generation = ++zipGeneration;
  const dir = path.dirname(resolved);
  const folderName = await freeSiblingName(dir, path.basename(resolved, path.extname(resolved)));
  if (!folderName) return { ok: false, error: 'exists' };
  const target = path.join(dir, folderName);
  const names = Array.isArray(payload.names) ? payload.names.filter((n) => typeof n === 'string') : null;
  try {
    // What the archive says it holds, before a single byte is written: an archive bomb is
    // refused ('zip-overlap'), the total must fit on the disk, and a very large or very
    // compressed archive is confirmed in a native dialog.
    const plan = await zipLib.planExtraction(resolved, { names });
    let free = Infinity;
    try {
      const st = await fs.promises.statfs(dir);
      free = st.bavail * st.bsize;
    } catch {
      free = Infinity; // unknown (some network shares): the "disk full" stop below still applies
    }
    if (plan.bytes + ZIP_FREE_MARGIN > free) return { ok: false, error: 'no-space' };
    if (zipLib.warnExtraction(plan)) {
      const fr = /^fr/i.test(app.getLocale());
      const confirm = await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        buttons: fr ? ['Extraire', 'Annuler'] : ['Extract', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
        title: 'Kaona Files',
        message: fr
          ? `Extraire ${humanSize(plan.bytes)} (${plan.files} fichiers) ?`
          : `Extract ${humanSize(plan.bytes)} (${plan.files} files)?`,
        detail: fr
          ? `${path.basename(resolved)} pèse ${humanSize(plan.packed)} et occupera ${humanSize(plan.bytes)} une fois extraite, dans « ${folderName} ».${
              Number.isFinite(free) ? ` Place libre sur ce disque : ${humanSize(free)}.` : ''
            }`
          : `${path.basename(resolved)} is ${humanSize(plan.packed)} and will take ${humanSize(plan.bytes)} once extracted, in “${folderName}”.${
              Number.isFinite(free) ? ` Free space on this disk: ${humanSize(free)}.` : ''
            }`,
      });
      if (confirm.response !== 0) return { ok: false, error: 'stopped' };
    }
    if (generation !== zipGeneration) return { ok: false, error: 'stopped' };
    // Not recursive: the folder was free a moment ago, and something that took its place is not ours.
    await fs.promises.mkdir(target);
    const res = await zipLib.extractZip(resolved, target, {
      names,
      maxBytes: plan.bytes,
      shouldStop: () => generation !== zipGeneration,
      onProgress: (p) => !event.sender.isDestroyed() && event.sender.send('kaona:zip-progress', p),
    });
    return { ok: true, target, written: res.written.length, skipped: res.skipped, stopped: res.stopped };
  } catch (err) {
    return { ok: false, error: (err && err.code) || 'failed' };
  }
});

ipcMain.handle('kaona:zip-open-entry', async (_event, payload = {}) => {
  const resolved = await resolveZipPath(payload.path);
  if (!resolved || typeof payload.name !== 'string') return null;
  const base = path.basename(payload.name.replace(/\\/g, '/'));
  if (!SUPPORTED_EXT_REGEX.test(base) || !zipLib.safeRelative(base)) return null;
  try {
    // Built from memory: no clear copy of the archive's content is left on the disk.
    // No file path, so the document is never approved for saving.
    return libraryFs.documentPayload(base, await zipLib.readEntry(resolved, payload.name), SUPPORTED_EXT_REGEX);
  } catch {
    return null;
  }
});

ipcMain.handle('kaona:zip-create', async (event, payload = {}) => {
  if (!mainWindow) return { ok: false, error: 'no-window' };
  const items = Array.isArray(payload.paths) ? payload.paths.slice(0, 5000) : [];
  const resolvedItems = [];
  for (const p of items) {
    const r = await resolveLibraryPath(p);
    if (!r) return { ok: false, error: 'not-allowed' };
    resolvedItems.push(r);
  }
  if (!resolvedItems.length) return { ok: false, error: 'empty' };
  const dir = path.dirname(resolvedItems[0]);
  const wanted = typeof payload.name === 'string' ? payload.name.trim() : '';
  const name = /\.zip$/i.test(wanted) ? wanted : `${wanted}.zip`;
  if (!wanted || renameLibrary.validateName(name)) return { ok: false, error: 'bad-name' };
  const zipPath = path.join(dir, name);
  const generation = ++zipGeneration;
  try {
    const res = await zipLib.createZip(zipPath, resolvedItems, {
      shouldStop: () => generation !== zipGeneration,
      onProgress: (p) => !event.sender.isDestroyed() && event.sender.send('kaona:zip-progress', p),
    });
    return { ok: true, path: zipPath, entries: res.entries, bytes: res.bytes, total: res.total };
  } catch (err) {
    return { ok: false, error: (err && err.code) || 'failed' };
  }
});

// ============================================================================
// DISK MAP: what takes the space in a folder or a drive.
// The tree stays here; the page asks for one level at a time. Large files can go to the
// Recycle Bin (restorable) after one native confirmation.
// ============================================================================
const usageState = { tree: null, generation: 0 };

ipcMain.handle('kaona:usage-scan', async (event, payload = {}) => {
  const generation = ++usageState.generation;
  const dir = await resolveLibraryPath(payload.dirPath);
  if (!dir) return { ok: false, error: 'not-allowed' };
  let last = 0;
  const started = Date.now();
  const tree = await diskUsageLib.scanUsage(dir, {
    shouldStop: () => generation !== usageState.generation,
    onProgress: (p) => {
      const now = Date.now();
      if (now - last < 200 || event.sender.isDestroyed()) return;
      last = now;
      event.sender.send('kaona:usage-progress', p);
    },
  });
  if (!tree) return { ok: false, error: 'stopped' };
  usageState.tree = tree;
  usageState.scanId = generation;
  const penv = protectedEnv();
  // System and application files are shown, but marked: the page offers no checkbox for them.
  const largest = tree.largest(100).map((f) => ({ ...f, protected: protectedPaths.isProtectedPath(f.path, penv) }));
  return { ok: true, scanId: generation, level: tree.level(0), largest, errors: tree.errors, seconds: (Date.now() - started) / 1000 };
});

ipcMain.handle('kaona:usage-level', async (_event, id) => {
  if (!usageState.tree || !Number.isInteger(id)) return null;
  return usageState.tree.level(id);
});

ipcMain.handle('kaona:usage-cancel', async () => {
  usageState.generation += 1;
  return { ok: true };
});

ipcMain.handle('kaona:usage-trash', async (_event, payload = {}) => {
  if (!mainWindow) return { canceled: true, results: [] };
  // Node identifiers of the last scan, never paths from the page.
  const ids = Array.isArray(payload.ids) ? payload.ids.slice(0, 1000) : [];
  const picked = trashPlan.usageSelection(usageState.tree, usageState.scanId, payload.scanId, ids);
  if (!picked || !picked.length) return { canceled: true, error: picked ? undefined : 'stale', results: [] };
  const penv = protectedEnv();
  const resolveRemovable = async (p) => {
    const resolved = await resolveLibraryPath(p);
    const st = resolved ? await fs.promises.lstat(path.resolve(p)) : null;
    if (!st || !st.isFile() || st.isSymbolicLink()) return null;
    return protectedPaths.isProtectedPath(resolved, penv) ? null : resolved;
  };
  const { allowed, refused } = await confirmDetail.resolveAll(picked, resolveRemovable, (f) => f.path);
  const results = refused.map((f) => ({ id: f.id, path: f.path, ok: false, error: 'not-allowed' }));
  if (!allowed.length) return { canceled: false, results };
  const fr = /^fr/i.test(app.getLocale());
  const confirm = await dialog.showMessageBox(mainWindow, {
    type: 'question',
    buttons: fr ? ['Mettre à la corbeille', 'Annuler'] : ['Move to Recycle Bin', 'Cancel'],
    defaultId: 0,
    cancelId: 1,
    title: 'Kaona Files',
    message: fr ? `Mettre ${allowed.length} fichier(s) à la corbeille ?` : `Move ${allowed.length} file(s) to the Recycle Bin?`,
    detail: `${confirmDetail.folderSummary(allowed.map((a) => a.resolved))}\n\n${
      fr ? 'Vous pourrez les restaurer depuis la corbeille.' : 'You can restore them from the Recycle Bin.'
    }`,
  });
  if (confirm.response !== 0) return { canceled: true, results: [] };
  for (const { item, resolved } of allowed) {
    try {
      // Checked again: a parent folder swapped while the dialog was open changes the real path.
      if ((await resolveRemovable(item.path)) !== resolved) throw Object.assign(new Error('changed'), { code: 'changed' });
      await shell.trashItem(resolved);
      results.push({ id: item.id, path: item.path, ok: true });
    } catch (err) {
      results.push({ id: item.id, path: item.path, ok: false, error: (err && err.code) || 'failed' });
    }
  }
  return { canceled: false, results };
});

// ============================================================================
// BOOKS: EPUB metadata (Calibre series fields included) and cover. Writing edits only the package file
// (and the cover), copies every other entry byte for byte, checks the new book, keeps its
// date, and needs one native confirmation per batch.
// ============================================================================
async function resolveEpubPath(p) {
  const resolved = await resolveLibraryPath(p);
  if (!resolved || path.extname(resolved).toLowerCase() !== '.epub') return null;
  return resolved;
}

ipcMain.handle('kaona:epub-read', async (_event, payload = {}) => {
  const paths = Array.isArray(payload.paths) ? payload.paths.slice(0, 5000) : [];
  return mapWithConcurrency(paths, 4, async (p) => {
    const resolved = await resolveEpubPath(p);
    if (!resolved) return { path: p, ok: false, error: 'not-allowed' };
    try {
      const { fields, cover } = await epubLib.readEpub(resolved);
      return { path: p, ok: true, fields, hasCover: Boolean(cover) };
    } catch (err) {
      return { path: p, ok: false, error: (err && err.code) || 'read-failed' };
    }
  });
});

ipcMain.handle('kaona:epub-cover', async (_event, filePath) => {
  const resolved = await resolveEpubPath(filePath);
  if (!resolved) return null;
  try {
    return await epubLib.coverDataUrl(resolved);
  } catch {
    return null;
  }
});

ipcMain.handle('kaona:epub-write', async (event, payload = {}) => {
  const items = Array.isArray(payload.items) ? payload.items.slice(0, 5000) : [];
  if (!items.length || !mainWindow) return { canceled: true, results: [] };
  const fr = /^fr/i.test(app.getLocale());
  const { allowed } = await confirmDetail.resolveAll(items, resolveEpubPath, (i) => i && i.path);
  const shown = new Map(allowed.map((a) => [a.item, a.resolved]));
  if (!allowed.length) return { canceled: false, results: items.map((i) => ({ path: i && i.path, ok: false, error: 'not-allowed' })) };
  const confirm = await dialog.showMessageBox(mainWindow, {
    type: 'question',
    buttons: fr ? ['Modifier', 'Annuler'] : ['Modify', 'Cancel'],
    defaultId: 0,
    cancelId: 1,
    title: 'Kaona Files',
    message: fr ? `Modifier les informations de ${allowed.length} livre(s) ?` : `Modify the information of ${allowed.length} book(s)?`,
    detail: `${confirmDetail.folderSummary(allowed.map((a) => a.resolved))}\n\n${
      fr
        ? 'Seuls les champs modifiés et la couverture changent ; le texte du livre est recopié tel quel et chaque livre est vérifié avant de remplacer l’original.'
        : 'Only the changed fields and the cover change; the text of the book is copied as is and each book is checked before it replaces the original.'
    }`,
  });
  if (confirm.response !== 0) return { canceled: true, results: [] };
  const results = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i] || {};
    try {
      const resolved = shown.get(items[i]);
      if (!resolved || (await resolveEpubPath(item.path)) !== resolved) throw Object.assign(new Error('not-allowed'), { code: 'not-allowed' });
      const st = await fs.promises.lstat(path.resolve(String(item.path)));
      if (st.isSymbolicLink()) throw Object.assign(new Error('link'), { code: 'link' });
      const patch = {};
      for (const k of ['title', 'authors', 'language', 'publisher', 'date', 'description', 'subjects', 'series', 'seriesIndex']) {
        if (item.patch && item.patch[k] !== undefined) patch[k] = item.patch[k];
      }
      const cover = item.cover && item.cover.data ? { data: Buffer.from(item.cover.data) } : null;
      const fields = await epubLib.writeEpub(resolved, patch, cover);
      results.push({ path: item.path, ok: true, fields });
    } catch (err) {
      results.push({ path: item.path, ok: false, error: (err && err.code) || 'write-failed' });
    }
    if (!event.sender.isDestroyed()) event.sender.send('kaona:epub-progress', { done: i + 1, total: items.length });
  }
  return { canceled: false, results };
});

// ============================================================================
// v2.3.0: LOCAL FILE PICKER, SAFE IN-PLACE BATCH RENAMER & OS TRUST CERT INSTALL
// ============================================================================
const approvedPickedRenamePaths = new Set();

/** After a Library batch rename, an approval follows its file (none is ever added). */
function followRenamedApprovals(journal) {
  for (const set of [approvedDirectSaveFilePaths, approvedPickedRenamePaths]) {
    for (const approved of [...set]) {
      for (const { from, to } of journal) {
        let next = null;
        if (samePathKey(approved, from)) next = to;
        else if (renameLibrary.isInside(approved, from, renameCaseInsensitive())) {
          next = path.join(to, path.relative(from, approved));
        }
        if (next) {
          set.delete(approved);
          set.add(next);
          break;
        }
      }
    }
  }
}

ipcMain.handle('kaona:pick-local-files', async (_event, options = {}) => {
  if (!mainWindow) return { canceled: true };
  const extensions =
    Array.isArray(options.extensions) && options.extensions.length > 0
      ? options.extensions
      : ['pdf', 'png', 'jpg', 'jpeg', 'webp'];
  const result = await dialog.showOpenDialog(mainWindow, {
    title: options.title || 'Kaona Files',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Documents & Factures', extensions }],
  });
  if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
    return { canceled: true };
  }
  const files = [];
  for (const fp of result.filePaths) {
    const resolved = path.resolve(fp);
    approvedPickedRenamePaths.add(resolved);
    approvedDirectSaveFilePaths.add(resolved);
    const extracted = extractSupportedFilesFromArgv(['kaona', resolved]);
    if (extracted.length > 0) {
      files.push(extracted[0]);
    }
  }
  return { canceled: false, files };
});

ipcMain.handle('kaona:rename-local-files', async (_event, operations) => {
  if (!Array.isArray(operations) || operations.length === 0) {
    return { ok: false, renamedCount: 0, results: [] };
  }
  const results = [];
  let renamedCount = 0;

  for (const op of operations) {
    const oldRaw = op && typeof op.oldPath === 'string' ? op.oldPath : '';
    const newBaseRaw = op && typeof op.newBaseName === 'string' ? op.newBaseName : '';
    if (!oldRaw || !newBaseRaw || isUnsafePath(oldRaw) || isUnsafePath(newBaseRaw)) {
      results.push({ oldPath: oldRaw, ok: false, error: 'Invalid or unsafe rename parameters' });
      continue;
    }
    try {
      const resolvedOld = path.resolve(oldRaw);
      if (isUnsafePath(resolvedOld)) {
        results.push({ oldPath: oldRaw, ok: false, error: 'Unsafe source path' });
        continue;
      }
      if (
        !approvedPickedRenamePaths.has(resolvedOld) &&
        !approvedDirectSaveFilePaths.has(resolvedOld)
      ) {
        results.push({
          oldPath: resolvedOld,
          ok: false,
          error: 'Path not authorized by user file selection',
        });
        continue;
      }
      if (!fs.existsSync(resolvedOld)) {
        results.push({ oldPath: resolvedOld, ok: false, error: 'Source file not found' });
        continue;
      }
      const parentDir = path.dirname(resolvedOld);
      const safeBase = path
        .basename(newBaseRaw)
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
        .trim();
      if (!safeBase) {
        results.push({ oldPath: resolvedOld, ok: false, error: 'Invalid target filename' });
        continue;
      }

      // Enforce that renaming strictly preserves original file extension
      const oldExt = path.extname(resolvedOld).toLowerCase();
      const newExt = path.extname(safeBase).toLowerCase();
      if (oldExt !== newExt) {
        results.push({
          oldPath: resolvedOld,
          ok: false,
          error: `Renaming must strictly preserve original file extension (${oldExt})`,
        });
        continue;
      }
      const resolvedNew = path.join(parentDir, safeBase);
      if (resolvedNew === resolvedOld) {
        results.push({ oldPath: resolvedOld, newPath: resolvedNew, ok: true });
        renamedCount++;
        continue;
      }
      if (fs.existsSync(resolvedNew)) {
        results.push({
          oldPath: resolvedOld,
          ok: false,
          error: 'Target filename already exists in folder',
        });
        continue;
      }
      fs.renameSync(resolvedOld, resolvedNew);
      approvedPickedRenamePaths.delete(resolvedOld);
      approvedPickedRenamePaths.add(resolvedNew);
      if (approvedDirectSaveFilePaths.has(resolvedOld)) {
        approvedDirectSaveFilePaths.delete(resolvedOld);
        approvedDirectSaveFilePaths.add(resolvedNew);
      }
      renamedCount++;
      results.push({ oldPath: resolvedOld, newPath: resolvedNew, ok: true });
    } catch (err) {
      results.push({
        oldPath: oldRaw,
        ok: false,
        error: String(err && err.message ? err.message : err),
      });
    }
  }

  return { ok: renamedCount > 0, renamedCount, results };
});

// ============================================================================
// FILE FINGERPRINT (SHA-256), computed here from a Library file. The renderer compares it with
// an expected value; nothing goes on the network.
// ============================================================================
ipcMain.handle('kaona:hash-file', async (event, filePath) => {
  const resolved = await resolveLibraryPath(filePath);
  if (!resolved) return { ok: false, error: 'not-allowed' };
  try {
    const st = await fs.promises.stat(resolved);
    if (!st.isFile()) return { ok: false, error: 'not-a-file' };
    const hash = crypto.createHash('sha256');
    let done = 0;
    let last = 0;
    for await (const chunk of fs.createReadStream(resolved)) {
      hash.update(chunk);
      done += chunk.length;
      const now = Date.now();
      if (now - last > 150 && !event.sender.isDestroyed()) {
        last = now;
        event.sender.send('kaona:hash-progress', { done, total: st.size });
      }
    }
    return { ok: true, sha256: hash.digest('hex'), size: st.size };
  } catch (err) {
    return { ok: false, error: (err && err.code) || 'failed' };
  }
});

// ============================================================================
// CONVERTER (ffmpeg). Kept outside the Library block on purpose: it starts a program.
// ffmpeg comes from the app's resources (bundled) or from PATH; arguments come from the fixed
// presets of electron/convert.cjs only (no shell); every input must be inside the Library;
// outputs are new files next to the inputs (nothing is overwritten).
// ============================================================================
const convertState = { control: null, canceled: false };

// "Use another ffmpeg": chosen in a native dialog (never a path typed in the page), checked to be
// a working ffmpeg, stored in userData. It goes before the bundled one, so the LGPL ffmpeg can be
// replaced even inside the read-only Store package.
function ffmpegChoicePath() {
  return path.join(app.getPath('userData'), 'ffmpeg-choice.json');
}

// The chosen program is only used while it is the one that was chosen.
async function ffmpegLookup() {
  const choice = await convertLib.checkFfmpegChoice(ffmpegChoicePath());
  return {
    custom: choice.changed ? null : choice.path,
    changedPath: choice.changed ? choice.path : null,
    sha256: choice.sha256,
    resourcesPath: process.resourcesPath,
    appPath: app.getAppPath(),
  };
}

async function convertInfo() {
  const lookup = await ffmpegLookup();
  const found = convertLib.locateFfmpeg(lookup);
  const notice = Boolean(convertLib.bundledFfmpegNotice(lookup));
  const { custom, changedPath } = lookup;
  if (!found) return { ffmpeg: false, presets: [], source: null, path: null, custom, changedPath, notice };
  const encoders = await convertLib.readEncoders(found.path, found.source === 'custom' ? lookup.sha256 : '');
  return {
    ffmpeg: true,
    presets: convertLib.availablePresets(encoders),
    source: found.source,
    path: found.source === 'bundled' ? null : found.path,
    custom,
    changedPath,
    notice,
  };
}

ipcMain.handle('kaona:convert-info', () => convertInfo());

ipcMain.handle('kaona:convert-choose-ffmpeg', async () => {
  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const result = await dialog.showOpenDialog(mainWindow, {
    title: exe,
    properties: ['openFile'],
    filters: process.platform === 'win32' ? [{ name: 'ffmpeg', extensions: ['exe'] }] : [],
  });
  if (result.canceled || !result.filePaths[0]) return { ok: false, error: 'canceled', info: await convertInfo() };
  const chosen = result.filePaths[0];
  // A working ffmpeg lists its encoders; anything else (renamed program, broken build) is refused.
  const sha256 = convertLib.isFfmpegName(chosen) ? await convertLib.hashProgram(chosen).catch(() => null) : null;
  if (!sha256 || (await convertLib.readEncoders(chosen, sha256)).size === 0) {
    return { ok: false, error: 'not-ffmpeg', info: await convertInfo() };
  }
  fs.writeFileSync(ffmpegChoicePath(), JSON.stringify({ path: chosen, sha256 }));
  return { ok: true, info: await convertInfo() };
});

ipcMain.handle('kaona:convert-reset-ffmpeg', async () => {
  fs.rmSync(ffmpegChoicePath(), { force: true });
  return { ok: true, info: await convertInfo() };
});

// Opens the licence or the source notice shipped with the bundled ffmpeg (fixed files only).
ipcMain.handle('kaona:ffmpeg-notice', async (_event, which) => {
  const notice = convertLib.bundledFfmpegNotice(await ffmpegLookup());
  const file = notice && (which === 'source' ? notice.source : notice.license);
  if (!file) return { ok: false };
  const err = await shell.openPath(file);
  return { ok: !err };
});

ipcMain.handle('kaona:convert-cancel', async () => {
  convertState.canceled = true;
  if (convertState.control && convertState.control.cancel) convertState.control.cancel();
  return { ok: true };
});

ipcMain.handle('kaona:convert-run', async (event, payload = {}) => {
  const lookup = await ffmpegLookup();
  const found = convertLib.locateFfmpeg(lookup);
  if (!found) return { ok: false, error: 'no-ffmpeg', results: [] };
  const ffmpeg = found.path;
  const items = Array.isArray(payload.items) ? payload.items.slice(0, 2000) : [];
  const encoders = await convertLib.readEncoders(ffmpeg, found.source === 'custom' ? lookup.sha256 : '');
  convertState.canceled = false;
  const results = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i] || {};
    if (convertState.canceled) {
      results.push({ path: item.path, ok: false, error: 'canceled' });
      continue;
    }
    try {
      const resolved = await resolveLibraryPath(item.path);
      if (!resolved) throw Object.assign(new Error('not-allowed'), { code: 'not-allowed' });
      const ext = path.extname(resolved).slice(1).toLowerCase();
      if (!convertLib.targetsFor(ext, encoders).includes(item.preset)) throw Object.assign(new Error('bad-preset'), { code: 'bad-preset' });
      convertState.control = {};
      const send = (fraction) =>
        !event.sender.isDestroyed() && event.sender.send('kaona:convert-progress', { index: i, total: items.length, fraction });
      send(0);
      const res = await convertLib.convertFile(resolved, item.preset, { ffmpeg, encoders, onProgress: send, control: convertState.control });
      results.push({ path: item.path, ok: true, outPath: res.outPath });
    } catch (err) {
      results.push({ path: item.path, ok: false, error: (err && err.code) || 'failed' });
    } finally {
      convertState.control = null;
    }
  }
  return { ok: true, results };
});

ipcMain.handle('kaona:install-trusted-cert', async (_event, payload) => {
  try {
    const cerBytes = payload && payload.cerBytes ? Buffer.from(payload.cerBytes) : null;
    const commonName = String((payload && payload.commonName) || 'Kaona_PAdES')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 48);
    if (!cerBytes || cerBytes.length < 64) {
      return { ok: false, installed: false, error: 'Certificat .cer invalide.' };
    }

    // Parse certificate and strictly reject CA root certificates!
    let x509;
    try {
      x509 = new crypto.X509Certificate(cerBytes);
    } catch {
      return { ok: false, installed: false, error: 'Format de certificat X.509 invalide.' };
    }

    if (x509.ca) {
      return {
        ok: false,
        installed: false,
        error: 'Installation refusée : les certificats d’Autorité de Certification (CA: TRUE) ne peuvent pas être installés.',
      };
    }

    // The certificate comes from the page, so the user confirms it in a native dialog
    const confirmOptions = {
      type: 'warning',
      buttons: ['Ajouter', 'Refuser'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
      title: 'Kaona Files',
      message: 'Ajouter ce certificat à vos certificats de confiance ?',
      detail:
        `Sujet :\n${String(x509.subject).slice(0, 400)}\n\n` +
        `Empreinte SHA-256 :\n${x509.fingerprint256}\n\n` +
        'N’acceptez que si vous venez de le demander dans Kaona Files.',
    };
    const choice =
      mainWindow && !mainWindow.isDestroyed()
        ? await dialog.showMessageBox(mainWindow, confirmOptions)
        : await dialog.showMessageBox(confirmOptions);
    if (choice.response !== 0) {
      return { ok: false, installed: false, error: 'Installation du certificat annulée.' };
    }

    // Own temp folder; the file is only deleted when Kaona Files itself finished importing it
    const tmpCerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-cert-'));
    const tmpCer = path.join(tmpCerDir, `${commonName}.cer`);
    fs.writeFileSync(tmpCer, cerBytes);

    if (process.platform === 'win32') {
      try {
        // Install in user's AddressBook (Trusted People), NEVER in Root!
        execFileSync('certutil.exe', ['-user', '-addstore', 'AddressBook', tmpCer], {
          windowsHide: true,
          stdio: 'pipe',
        });
      } finally {
        fs.rmSync(tmpCerDir, { recursive: true, force: true });
      }
      return {
        ok: true,
        installed: true,
        message:
          `Certificat feuille ajouté au magasin « Autres personnes » de Windows (AddressBook). Dans Adobe Acrobat (Édition > Préférences > Signatures > Vérification > Autres), activez la validation des certificats Windows pour afficher le bandeau vert.`,
      };
    }

    // macOS / Linux: the OS certificate tool reads the file after we return, so it must stay on disk
    const openError = await shell.openPath(tmpCer);
    if (openError) {
      return {
        ok: true,
        installed: false,
        message: `Certificat enregistré (${tmpCer}) — importez-le dans vos certificats de confiance.`,
      };
    }
    return {
      ok: true,
      installed: true,
      message:
        process.platform === 'darwin'
          ? 'Certificat ouvert dans Trousseau d’accès macOS : ajoutez-le à vos certificats de confiance de session.'
          : `Certificat enregistré (${tmpCer}) — importez-le dans vos certificats de confiance.`,
    };
  } catch (err) {
    return {
      ok: false,
      installed: false,
      error: String(err && err.message ? err.message : err),
    };
  }
});

// ============================================================================
// FREE UP SPACE. Outside the Library block on purpose: the places are fixed
// system folders (temp, crash dumps, error reports, browser and developer caches) chosen in
// electron/cleanup.cjs, never paths sent by the page. Everything goes to the Recycle Bin.
// ============================================================================
const cleanupState = { cats: null, plan: null, maxItemBytes: Infinity };

ipcMain.handle('kaona:cleanup-scan', async () => {
  // Never tried inside the MSIX package (redirected AppData), so not offered there.
  if (!cleanupLib.isAvailable(process)) return { ok: false, error: 'unavailable', categories: [] };
  const cats = cleanupLib.categories({
    platform: process.platform,
    tempDir: app.getPath('temp'),
    localAppData: process.env.LOCALAPPDATA,
    appData: app.getPath('appData'),
    // A temp folder that holds one of these is not a temp folder (TEMP pointed at a work drive,
    // or not set at all: Windows then answers with the profile folder).
    keepOut: [os.homedir(), app.getPath('userData'), ...['documents', 'desktop', 'downloads', 'pictures', 'music', 'videos'].map((n) => {
      try {
        return app.getPath(n);
      } catch {
        return null;
      }
    })],
  });
  // Windows sizes the Recycle Bin at about 5 % of a large disk by default. An item above that
  // could be deleted for good instead of recycled, so it is left out.
  let maxItemBytes = Infinity;
  try {
    const st = await fs.promises.statfs(process.env.LOCALAPPDATA || app.getPath('temp'));
    maxItemBytes = st.blocks * st.bsize * 0.05;
  } catch {
    maxItemBytes = 4 * 1024 ** 3;
  }
  const { categories, plan } = await cleanupLib.scanCleanup(cats, { maxItemBytes });
  cleanupState.maxItemBytes = maxItemBytes;
  cleanupState.cats = cats;
  cleanupState.plan = plan;
  return { ok: true, categories };
});

ipcMain.handle('kaona:cleanup-run', async (event, payload = {}) => {
  if (!cleanupLib.isAvailable(process) || !mainWindow || !cleanupState.cats) return { canceled: true, results: [] };
  const known = new Set(cleanupState.cats.map((c) => c.id));
  const ids = Array.isArray(payload.ids) ? payload.ids.filter((id) => typeof id === 'string' && known.has(id)) : [];
  if (!ids.length) return { canceled: true, results: [] };
  const count = ids.reduce((n, id) => n + (cleanupState.plan.get(id) || []).length, 0);
  const bytes = ids.reduce((n, id) => n + (cleanupState.plan.get(id) || []).reduce((m, it) => m + (it.size || 0), 0), 0);
  const fr = /^fr/i.test(app.getLocale());
  // The bin may already hold other things, so the warning comes at half its usual size: when it
  // is full, Windows removes its oldest items for good to make room.
  const overflow = bytes > cleanupState.maxItemBytes / 2
    ? fr
      ? '\n\nC’est beaucoup pour la corbeille : si elle se remplit, Windows supprime définitivement ses plus anciens éléments (ceux que vous y aviez mis avant) pour faire de la place. Videz-la d’abord si elle contient des choses à garder.'
      : '\n\nThis is a lot for the Recycle Bin: when it fills up, Windows permanently removes its oldest items (what you put there before) to make room. Empty it first if it holds things you want to keep.'
    : '';
  // The folders are named: the user sees where the items come from before anything moves.
  const folders = cleanupLib.summarizePlan(cleanupState.plan, ids);
  const folderLines = folders.slice(0, 12).map((f) => {
    if (!f.names.length) return f.dir;
    const more = f.count > f.names.length ? ', …' : '';
    return `${f.dir} — ${f.count} (${f.names.join(', ')}${more})`;
  });
  if (folders.length > 12) folderLines.push(`… (+${folders.length - 12})`);
  const confirm = await dialog.showMessageBox(mainWindow, {
    type: 'question',
    buttons: fr ? ['Mettre à la corbeille', 'Annuler'] : ['Move to Recycle Bin', 'Cancel'],
    defaultId: 0,
    cancelId: 1,
    title: 'Kaona Files',
    message: fr ? `Mettre ${count} élément(s) à la corbeille ?` : `Move ${count} item(s) to the Recycle Bin?`,
    detail: `${folderLines.join('\n')}\n\n${
      fr
        ? 'Fichiers temporaires et caches. Vous pourrez les restaurer depuis la corbeille ; la place est libérée quand vous la videz.'
        : 'Temporary files and caches. You can restore them from the Recycle Bin; the space is freed when you empty it.'
    }${overflow}`,
  });
  if (confirm.response !== 0) return { canceled: true, results: [] };
  const results = await cleanupLib.runCleanup(cleanupState.cats, cleanupState.plan, ids, {
    trash: (p) => shell.trashItem(p),
    onProgress: (p) => !event.sender.isDestroyed() && event.sender.send('kaona:cleanup-progress', p),
  });
  cleanupState.cats = null;
  cleanupState.plan = null;
  return { canceled: false, results };
});

// ============================================================================
// WIRELESS QR SMARTPHONE BRIDGE (100% Local Wi-Fi LAN — Zero Cloud)
// ============================================================================
let activeQrBridge = null; // { servers, session, expiryTimer }

// The session logic (sealed events, binding to the first device, lifetimes,
// Host and subnet checks, rate limits) lives in qr-bridge.cjs, testable without Electron.
// TweetNaCl: the same vendored file is loaded here and served to the phone page.
const QR_NACL_FILE = path.join(__dirname, 'vendor', 'nacl-fast.min.js');
let qrNaclModule = null;
function getQrNacl() {
  if (!qrNaclModule) qrNaclModule = require(QR_NACL_FILE);
  return qrNaclModule;
}

function buildQrMobileWebHtml(token) {
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no" />
<title>Kaona Files</title>
<style>
  :root {
    --bg: #0b0c0f;
    --card: #13151b;
    --border: rgba(255,255,255,0.11);
    --fg: #f4f4f6;
    --muted: #9ca3af;
    --accent: #e5e7eb;
  }
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  body {
    margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: var(--bg); color: var(--fg); padding: 14px 14px 36px;
  }
  .hdr { display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; }
  .brand { font-size: 15px; font-weight: 700; letter-spacing: -0.02em; }
  .pill { font-size: 11px; padding: 4px 9px; border-radius: 999px; background: rgba(16,185,129,0.14); color: #6ee7b7; border: 1px solid rgba(16,185,129,0.3); }
  .tabs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; background: #111318; padding: 4px; border-radius: 12px; border: 1px solid var(--border); margin-bottom: 14px; }
  .tab { border: 0; background: transparent; color: var(--muted); font-size: 12px; font-weight: 600; padding: 9px 6px; border-radius: 9px; cursor: pointer; }
  .tab.active { background: #222631; color: var(--fg); }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 16px; padding: 14px; }
  .pad-wrap { background: #ffffff; border-radius: 12px; overflow: hidden; position: relative; touch-action: none; border: 1px solid rgba(255,255,255,0.2); }
  canvas { display: block; width: 100%; height: 215px; touch-action: none; }
  .guide { position: absolute; left: 18px; right: 18px; bottom: 44px; border-bottom: 1px dashed #cbd5e1; pointer-events: none; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
  .swatches { display: flex; gap: 8px; align-items: center; }
  .sw { width: 26px; height: 26px; border-radius: 999px; border: 2px solid transparent; cursor: pointer; }
  .sw.active { border-color: #ffffff; transform: scale(1.1); }
  .btn { border: 1px solid var(--border); background: #1d2029; color: var(--fg); font-size: 13px; font-weight: 600; padding: 11px 14px; border-radius: 11px; cursor: pointer; }
  .btn-primary { background: #f4f4f6; color: #09090b; border-color: #f4f4f6; width: 100%; margin-top: 12px; font-size: 14px; padding: 13px; }
  .btn-primary:disabled { opacity: 0.45; }
  .chk { display: flex; align-items: center; gap: 7px; font-size: 12px; color: var(--muted); margin-top: 10px; }
  .toast { margin-top: 12px; padding: 10px 12px; border-radius: 10px; font-size: 12px; display: none; background: rgba(16,185,129,0.15); border: 1px solid rgba(16,185,129,0.32); color: #a7f3d0; text-align: center; }
  .hidden { display: none !important; }
  input[type="text"], textarea { width: 100%; background: #0e1015; border: 1px solid var(--border); color: var(--fg); border-radius: 10px; padding: 10px 12px; font-size: 13px; }
  .nav-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 14px; }
  .preview-img { width: 100%; max-height: 240px; object-fit: contain; border-radius: 10px; margin-top: 10px; background: #090a0d; }
</style>
</head>
<body>
  <div class="hdr">
    <div class="brand">Kaona Files · Mobile Bridge</div>
    <div class="pill">Réseau Local Direct</div>
  </div>

  <div class="tabs">
    <button class="tab active" onclick="switchTab('sign', this)">Signature</button>
    <button class="tab" onclick="switchTab('scan', this)">Scan A4</button>
    <button class="tab" onclick="switchTab('remote', this)">Télécommande</button>
  </div>

  <div id="pane-sign" class="card">
    <div style="font-size:12px;color:var(--muted);margin-bottom:8px;">Signez au doigt ou au stylet ci-dessous :</div>
    <div class="pad-wrap">
      <canvas id="sigCanvas"></canvas>
      <div class="guide"></div>
    </div>
    <div class="row">
      <div class="swatches">
        <button class="sw active" style="background:#09090b" onclick="setInk('#09090b', this)" aria-label="Noir"></button>
        <button class="sw" style="background:#1d4ed8" onclick="setInk('#1d4ed8', this)" aria-label="Bleu"></button>
        <button class="sw" style="background:#b91c1c" onclick="setInk('#b91c1c', this)" aria-label="Rouge"></button>
      </div>
      <button class="btn" onclick="clearPad()">Effacer</button>
    </div>
    <label class="chk">
      <input type="checkbox" id="saveVaultChk" checked />
      Enregistrer aussi dans mon coffre PC
    </label>
    <button class="btn btn-primary" onclick="sendSignature()">Envoyer la signature sur le PDF</button>
  </div>

  <div id="pane-scan" class="card hidden">
    <div style="font-size:12px;color:var(--muted);margin-bottom:10px;">Prenez en photo un document papier ou choisissez une image :</div>
    <input type="file" id="camInput" accept="image/*" capture="environment" style="display:none" onchange="onPhotoPicked(event)" />
    <button class="btn btn-primary" style="margin-top:0" onclick="document.getElementById('camInput').click()">Prendre une photo A4</button>
    <img id="scanPreview" class="preview-img hidden" alt="Aperçu" />
    <div id="scanActions" class="hidden">
      <label class="chk">
        <input type="radio" name="scanTarget" value="scan-modal" checked />
        Ouvrir l’atelier Scan A4 (recadrage 4 coins & N&B)
      </label>
      <label class="chk">
        <input type="radio" name="scanTarget" value="append-page" />
        Ajouter directement comme nouvelle page A4
      </label>
      <button class="btn btn-primary" onclick="sendScanPhoto()">Transférer vers Kaona Files</button>
    </div>
  </div>

  <div id="pane-remote" class="card hidden">
    <div style="font-size:12px;color:var(--muted);margin-bottom:8px;">Contrôler la page active sur votre PC :</div>
    <div class="nav-grid">
      <button class="btn" style="padding:18px" onclick="sendNav('prev')">← Page préc.</button>
      <button class="btn" style="padding:18px" onclick="sendNav('next')">Page suiv. →</button>
    </div>
    <div style="font-size:12px;color:var(--muted);margin-bottom:6px;">Envoyer une note / mention rapide sur la page :</div>
    <textarea id="quickNoteInput" rows="2" placeholder="Ex : Lu et approuvé, Vérifié le..."></textarea>
    <button class="btn btn-primary" onclick="sendQuickNote()">Poser cette note sur la page</button>
  </div>

  <div id="toast" class="toast"></div>

<script src="/s/${token}/nacl.js"></script>
<script>
  const ENDPOINT = '/s/${token}/event';

  // The session key comes from the QR code (URL fragment), never from the network
  function readSessionKey() {
    try {
      const m = /[#&]k=([A-Za-z0-9_-]+)/.exec(location.hash || '');
      if (!m || typeof nacl === 'undefined') return null;
      const bin = atob(m[1].split('-').join('+').split('_').join('/'));
      if (bin.length !== nacl.secretbox.keyLength) return null;
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    } catch (e) {
      return null;
    }
  }
  const SESSION_KEY = readSessionKey();
  let inkColor = '#09090b';
  let hasStrokes = false;
  let preparedScanDataUrl = null;

  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.style.display = 'block';
    clearTimeout(window.__t);
    window.__t = setTimeout(() => { el.style.display = 'none'; }, 2600);
  }

  async function postEvent(body) {
    if (!SESSION_KEY) {
      showToast('Lien incomplet : rescannez le code QR affiché sur le PC.');
      throw new Error('missing session key');
    }
    const plain = new TextEncoder().encode(JSON.stringify(body));
    const nonce = new Uint8Array(nacl.secretbox.nonceLength);
    crypto.getRandomValues(nonce);
    const box = nacl.secretbox(plain, nonce, SESSION_KEY);
    const sealed = new Uint8Array(nonce.length + box.length);
    sealed.set(nonce, 0);
    sealed.set(box, nonce.length);
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: sealed,
    });
    if (!res.ok) {
      showToast('Envoi refusé : rescannez le code QR affiché sur le PC.');
      throw new Error('HTTP ' + res.status);
    }
    return res.json();
  }

  if (SESSION_KEY) {
    postEvent({ kind: 'connected', userAgent: navigator.userAgent }).catch(() => {});
  } else {
    window.addEventListener('load', () => {
      const pill = document.querySelector('.pill');
      if (pill) pill.textContent = 'Lien incomplet';
      showToast('Lien incomplet : rescannez le code QR affiché sur le PC.');
    });
  }

  function switchTab(id, btn) {
    ['sign', 'scan', 'remote'].forEach(k => {
      document.getElementById('pane-' + k).classList.toggle('hidden', k !== id);
    });
    document.querySelectorAll('.tab').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    if (id === 'sign') resizeCanvas();
  }

  const canvas = document.getElementById('sigCanvas');
  const ctx = canvas.getContext('2d');
  let drawing = false;
  let lastPt = null;

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return;
    const dpr = Math.min(window.devicePixelRatio || 2, 3);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.scale(dpr, dpr);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    hasStrokes = false;
  }
  window.addEventListener('load', resizeCanvas);

  function getPt(e) {
    const r = canvas.getBoundingClientRect();
    const t = e.touches ? e.touches[0] : e;
    return { x: t.clientX - r.left, y: t.clientY - r.top };
  }

  canvas.addEventListener('pointerdown', e => {
    e.preventDefault();
    drawing = true;
    hasStrokes = true;
    lastPt = getPt(e);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(lastPt.x, lastPt.y);
    ctx.lineTo(lastPt.x + 0.1, lastPt.y + 0.1);
    ctx.stroke();
  });
  canvas.addEventListener('pointermove', e => {
    if (!drawing) return;
    e.preventDefault();
    const pt = getPt(e);
    const midX = (lastPt.x + pt.x) / 2;
    const midY = (lastPt.y + pt.y) / 2;
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(lastPt.x, lastPt.y);
    ctx.quadraticCurveTo(lastPt.x, lastPt.y, midX, midY);
    ctx.stroke();
    lastPt = pt;
  });
  window.addEventListener('pointerup', () => { drawing = false; });

  function setInk(c, btn) {
    inkColor = c;
    document.querySelectorAll('.sw').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
  }

  function clearPad() {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    hasStrokes = false;
  }

  function cropSignatureTransparentPng() {
    const w = canvas.width, h = canvas.height;
    const data = ctx.getImageData(0, 0, w, h).data;
    let minX = w, minY = h, maxX = 0, maxY = 0, found = false;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (data[(y * w + x) * 4 + 3] > 16) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
          found = true;
        }
      }
    }
    if (!found) return null;
    const pad = 18;
    minX = Math.max(0, minX - pad);
    minY = Math.max(0, minY - pad);
    maxX = Math.min(w - 1, maxX + pad);
    maxY = Math.min(h - 1, maxY + pad);
    const cw = Math.max(24, maxX - minX + 1);
    const ch = Math.max(24, maxY - minY + 1);
    const out = document.createElement('canvas');
    out.width = cw; out.height = ch;
    out.getContext('2d').drawImage(canvas, minX, minY, cw, ch, 0, 0, cw, ch);
    return out.toDataURL('image/png');
  }

  async function sendSignature() {
    if (!hasStrokes) { showToast('Dessinez votre signature avant d’envoyer.'); return; }
    const dataUrl = cropSignatureTransparentPng();
    if (!dataUrl) return;
    const saveToVault = document.getElementById('saveVaultChk').checked;
    await postEvent({ kind: 'signature', dataUrl, inkColor, saveToVault });
    showToast('Signature envoyée : validez-la sur le PC.');
  }

  function onPhotoPicked(ev) {
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 2200;
        let w = img.width, h = img.height;
        if (Math.max(w, h) > maxSide) {
          const r = maxSide / Math.max(w, h);
          w = Math.round(w * r); h = Math.round(h * r);
        }
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        preparedScanDataUrl = c.toDataURL('image/jpeg', 0.88);
        const prev = document.getElementById('scanPreview');
        prev.src = preparedScanDataUrl;
        prev.classList.remove('hidden');
        document.getElementById('scanActions').classList.remove('hidden');
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  async function sendScanPhoto() {
    if (!preparedScanDataUrl) return;
    const targetEl = document.querySelector('input[name="scanTarget"]:checked');
    const scanTarget = targetEl ? targetEl.value : 'scan-modal';
    await postEvent({ kind: 'scan-photo', dataUrl: preparedScanDataUrl, scanTarget });
    showToast('Photo A4 transmise à Kaona Files !');
  }

  async function sendNav(direction) {
    await postEvent({ kind: 'remote-nav', direction });
  }

  async function sendQuickNote() {
    const inp = document.getElementById('quickNoteInput');
    const noteText = (inp.value || '').trim();
    if (!noteText) return;
    await postEvent({ kind: 'quick-note', noteText });
    inp.value = '';
    showToast('Note posée sur la page active !');
  }
</script>
</body>
</html>`;
}

function stopQrBridgeServer() {
  if (activeQrBridge) {
    if (activeQrBridge.expiryTimer) clearInterval(activeQrBridge.expiryTimer);
    for (const srv of activeQrBridge.servers || []) {
      try {
        srv.close();
        if (typeof srv.closeAllConnections === 'function') srv.closeAllConnections();
      } catch {
        // ignore
      }
    }
  }
  activeQrBridge = null;
}

function notifyQrBridgeEnded(reason) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('kaona:qr-bridge-event', { kind: 'session-ended', reason, timestamp: Date.now() });
  }
}

ipcMain.handle('kaona:qr-bridge-start', async () => {
  try {
    stopQrBridgeServer();
    // Private LAN addresses only (never 0.0.0.0, never a public or VPN address);
    // without one, the bridge does not start rather than fall back to an exposed interface.
    const targets = lanInterfaces.listListenAddresses();
    if (!targets.length) {
      return { ok: false, error: 'Aucun réseau Wi-Fi ou Ethernet local détecté.' };
    }
    const session = new qrBridge.QrBridgeSession({ nacl: getQrNacl() });
    let port = 0;
    let bridgeRef = null;
    const handler = qrBridge.createQrBridgeHandler({
      session,
      listen: targets,
      port: () => port,
      buildHtml: buildQrMobileWebHtml,
      naclSource: () => fs.readFileSync(QR_NACL_FILE),
      onEvent: (ev) => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('kaona:qr-bridge-event', ev);
      },
      onEnded: (reason) => {
        // after the current response is written
        setImmediate(() => {
          if (activeQrBridge !== bridgeRef) return;
          notifyQrBridgeEnded(reason);
          stopQrBridgeServer();
        });
      },
    });

    const server = http.createServer(handler);
    server.headersTimeout = 15000;
    server.requestTimeout = 120000;
    port = await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, targets[0].ip, () => {
        const addr = server.address();
        resolve(typeof addr === 'object' && addr ? addr.port : 0);
      });
    });

    // One listener per address, same port, so every URL offered to the user works.
    const servers = [server];
    const reachable = [targets[0]];
    for (const item of targets.slice(1)) {
      const extra = http.createServer(handler);
      extra.headersTimeout = 15000;
      extra.requestTimeout = 120000;
      const bound = await new Promise((resolve) => {
        extra.once('error', () => resolve(false));
        extra.listen(port, item.ip, () => resolve(true));
      });
      if (bound) {
        servers.push(extra);
        reachable.push(item);
      }
    }

    // The session ends by itself (5 min to connect, 15 min idle, 60 min at most).
    const expiryTimer = setInterval(() => {
      const reason = session.checkExpiry();
      if (reason && activeQrBridge === bridgeRef) {
        notifyQrBridgeEnded(reason);
        stopQrBridgeServer();
      }
    }, 5000);
    expiryTimer.unref?.();
    bridgeRef = { servers, session, expiryTimer };
    activeQrBridge = bridgeRef;

    const interfaces = reachable.map((item) => ({
      name: item.name,
      ip: item.ip,
      url: `http://${item.ip}:${port}${session.basePath}${session.keyFragment}`,
    }));

    return {
      ok: true,
      port,
      token: session.token,
      primaryUrl: interfaces[0].url,
      interfaces,
      expiresInMs: session.limits.pairWindowMs,
    };
  } catch (err) {
    return {
      ok: false,
      error: String(err && err.message ? err.message : err),
    };
  }
});

ipcMain.handle('kaona:qr-bridge-stop', async () => {
  stopQrBridgeServer();
  return { ok: true };
});

// ============================================================================
// LAN TRANSFER kaona-lan/1 (TLS 1.3 mutual, pinned, paired by QR or code; electron/lan/)
// Created on first use only: nothing listens or announces at startup.
// ============================================================================
const lanController = lanMain.registerLan({
  app,
  ipcMain,
  dialog,
  shell,
  safeStorage,
  clipboard: require('electron').clipboard,
  getMainWindow: () => mainWindow,
  isProtected: (p) => protectedPaths.isProtectedPath(p, protectedEnv()),
});

let extensionHandoffServer = null;

// Per-extension pairing. An extension must be approved once by the user (native dialog
// with a verification code) before it can hand documents off; the shared token then lets each
// side prove itself to the other (HMAC challenge on ping, token on handoff).
const EXTENSION_ORIGIN_REGEX = /^(chrome-extension|moz-extension|safari-web-extension):\/\/[a-z0-9-]{8,64}$/i;
let pairedExtensionTokens = null; // { [origin]: tokenHex }
let extensionPairingInProgress = false;
const pairingThrottle = createPairingThrottle();

function getExtensionPairingFilePath() {
  return path.join(app.getPath('userData'), 'kaona-extension-pairing.bin');
}

// Synchronous accessor: the cache is filled by preloadPairedExtensionTokens() before the
// loopback server starts listening.
function loadPairedExtensionTokens() {
  if (!pairedExtensionTokens) pairedExtensionTokens = {};
  return pairedExtensionTokens;
}

async function preloadPairedExtensionTokens() {
  if (pairedExtensionTokens) return pairedExtensionTokens;
  const loaded = {};
  try {
    const file = getExtensionPairingFilePath();
    if (fs.existsSync(file)) {
      const raw = fs.readFileSync(file);
      const { text } = await decryptFromDisk(raw);
      const parsed = JSON.parse(text);
      for (const [origin, token] of Object.entries(parsed || {})) {
        if (EXTENSION_ORIGIN_REGEX.test(origin) && /^[a-f0-9]{64}$/.test(String(token))) {
          loaded[origin] = String(token);
        }
      }
    }
  } catch {
    // unreadable file: start with no paired extension
  }
  if (!pairedExtensionTokens) pairedExtensionTokens = loaded;
  return pairedExtensionTokens;
}

let pairedExtensionTokensWrite = Promise.resolve();
function savePairedExtensionTokens() {
  // Writes are chained so two pairings in a row cannot land out of order
  pairedExtensionTokensWrite = pairedExtensionTokensWrite
    .then(async () => {
      const text = JSON.stringify(pairedExtensionTokens || {});
      fs.writeFileSync(getExtensionPairingFilePath(), await encryptForDisk(text));
    })
    .catch((err) => {
      console.error('Failed to persist extension pairing:', err);
    });
  return pairedExtensionTokensWrite;
}

function pairingCodeFromToken(tokenHex) {
  const digest = crypto.createHash('sha256').update(tokenHex, 'utf8').digest('hex');
  return String(parseInt(digest.slice(0, 8), 16) % 1000000).padStart(6, '0');
}

function safeTokenEquals(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  return ba.length === bb.length && ba.length > 0 && crypto.timingSafeEqual(ba, bb);
}

async function startExtensionHandoffLoopbackServer() {
  if (extensionHandoffServer) return;
  await preloadPairedExtensionTokens();
  if (extensionHandoffServer) return;
  try {
    const srv = http.createServer((req, res) => {
      // Validate Host header strictly to prevent DNS rebinding attacks
      const host = String(req.headers.host || '');
      if (host !== '127.0.0.1:47832' && host !== 'localhost:47832') {
        res.writeHead(403);
        res.end('Forbidden host');
        return;
      }

      const origin = String(req.headers.origin || '');
      if (!EXTENSION_ORIGIN_REGEX.test(origin)) {
        res.writeHead(403);
        res.end('Forbidden origin');
        return;
      }

      const corsHeaders = {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers':
          'Content-Type, X-Kaona-Filename, X-Kaona-Ext, X-Kaona-Source-Url, X-Kaona-Auth-Token',
        Vary: 'Origin',
      };
      const sendJson = (status, body) => {
        res.writeHead(status, { ...corsHeaders, 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
      };

      let reqUrl;
      try {
        reqUrl = new URL(String(req.url || '/'), 'http://127.0.0.1:47832');
      } catch {
        res.writeHead(400);
        res.end();
        return;
      }

      if (req.method === 'OPTIONS') {
        res.writeHead(204, corsHeaders);
        res.end();
        return;
      }

      const storedToken = loadPairedExtensionTokens()[origin] || null;

      // Ping: never discloses the token. A paired extension gets an HMAC proof over its nonce,
      // so it can tell the real desktop app from another program listening on this port.
      if (req.method === 'GET' && reqUrl.pathname === '/kaona-extension-ping') {
        const nonce = String(reqUrl.searchParams.get('nonce') || '');
        const body = { ok: true, app: 'Kaona PDF', paired: Boolean(storedToken) };
        if (storedToken && /^[a-f0-9]{32,128}$/i.test(nonce)) {
          body.proof = crypto.createHmac('sha256', storedToken).update(nonce, 'utf8').digest('hex');
        }
        sendJson(200, body);
        return;
      }

      // Pairing: one request at a time, always confirmed by the user in a native dialog.
      if (req.method === 'POST' && reqUrl.pathname === '/kaona-extension-pair') {
        req.resume();
        if (extensionPairingInProgress) {
          sendJson(429, { ok: false, error: 'Pairing already in progress' });
          return;
        }
        // A refused extension cannot bring the dialog back at will. Same answer as a
        // refusal, which installed extensions already know how to show.
        if (!pairingThrottle.allows(origin)) {
          sendJson(403, { ok: false, error: 'Pairing refused' });
          return;
        }
        extensionPairingInProgress = true;
        const token = crypto.randomBytes(32).toString('hex');
        const code = pairingCodeFromToken(token);
        const extensionId = origin.replace(/^[a-z-]+:\/\//i, '');
        const dialogOptions = {
          type: 'question',
          buttons: ['Autoriser', 'Refuser'],
          defaultId: 1,
          cancelId: 1,
          noLink: true,
          title: 'Kaona Files',
          message: storedToken
            ? 'Cette extension est déjà associée à Kaona Files. La réassocier ?'
            : 'Autoriser cette extension de navigateur à envoyer des documents à Kaona Files ?',
          detail:
            `Extension : ${extensionId}\n\n` +
            `Code de vérification : ${code.slice(0, 3)} ${code.slice(3)}\n\n` +
            'N’autorisez que si vous venez de cliquer sur « Ouvrir dans l’app Kaona Files Bureau » ' +
            'et que l’extension affiche le même code.',
        };
        const hasWindow = mainWindow && !mainWindow.isDestroyed();
        if (hasWindow) {
          showMainWindow();
        }
        (hasWindow
          ? dialog.showMessageBox(mainWindow, dialogOptions)
          : dialog.showMessageBox(dialogOptions)
        )
          .then((result) => {
            if (result.response !== 0) {
              pairingThrottle.refuse(origin);
              sendJson(403, { ok: false, error: 'Pairing refused' });
              return;
            }
            pairingThrottle.accept(origin);
            loadPairedExtensionTokens()[origin] = token;
            savePairedExtensionTokens();
            sendJson(200, { ok: true, token });
          })
          .catch(() => sendJson(500, { ok: false, error: 'Pairing failed' }))
          .finally(() => {
            extensionPairingInProgress = false;
          });
        return;
      }

      if (req.method === 'POST' && reqUrl.pathname === '/kaona-extension-handoff') {
        // Only an extension paired by the user, presenting its own token, may hand off a document
        const clientToken = String(req.headers['x-kaona-auth-token'] || '');
        if (!storedToken || !safeTokenEquals(clientToken, storedToken)) {
          req.resume();
          sendJson(401, { ok: false, error: 'Unauthorized handoff token' });
          return;
        }

        const chunks = [];
        let totalBytes = 0;
        const MAX_BYTES = 120 * 1024 * 1024;

        req.on('data', (chunk) => {
          totalBytes += chunk.length;
          if (totalBytes > MAX_BYTES) {
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });

        req.on('end', () => {
          try {
            const buf = Buffer.concat(chunks);
            const rawName = decodeURIComponent(
              String(req.headers['x-kaona-filename'] || 'Document.pdf')
            );
            const safeName = path.basename(rawName).replace(/[\\/:*?"<>|]+/g, '_') || 'Document.pdf';
            const rawExt = decodeURIComponent(String(req.headers['x-kaona-ext'] || 'pdf'))
              .toLowerCase()
              .replace(/[^a-z0-9]/g, '');
            const ext = rawExt || 'pdf';

            // Ensure handed-off file type is within supported document formats
            if (!SUPPORTED_EXT_REGEX.test(`doc.${ext}`)) {
              sendJson(400, { ok: false, error: 'Unsupported file extension' });
              return;
            }

            const payload = [
              {
                name: safeName,
                filePath: '',
                ext,
                bytes: new Uint8Array(buf),
              },
            ];

            if (mainWindow && !mainWindow.isDestroyed()) {
              showMainWindow();
              mainWindow.webContents.send('kaona:open-external-files', payload);
            } else {
              pendingStartupFiles.push(...payload);
              createWindow();
            }

            sendJson(200, { ok: true });
          } catch (err) {
            sendJson(500, { ok: false, error: String(err) });
          }
        });
        return;
      }

      res.writeHead(404, corsHeaders);
      res.end();
    });

    srv.on('error', () => {
      // Port already bound or unavailable; ignore gracefully
    });

    srv.listen(47832, '127.0.0.1', () => {
      extensionHandoffServer = srv;
    });
  } catch {
    // Ignore loopback bind failure
  }
}

app.on('before-quit', () => {
  isQuitting = true;
  userGlobalShortcuts.clear();
  convertLib.stopAll();
  if (kaonaAccount) kaonaAccount.dispose();
  stopQrBridgeServer();
  lanController.shutdown().catch(() => {});
  if (extensionHandoffServer) {
    try {
      extensionHandoffServer.close();
    } catch {
      // Ignore
    }
    extensionHandoffServer = null;
  }
});

// Single-instance lock so double-clicking a .md or .pdf in Windows Explorer opens it in the active Kaona Files window
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    const hadWindow = Boolean(mainWindow && !mainWindow.isDestroyed());
    const openedFiles = extractSupportedFilesFromArgv(commandLine);
    // A window created just now has no page yet: it reads the queue once loaded.
    if (!hadWindow) pendingStartupFiles.push(...openedFiles);
    showMainWindow();
    if (openedFiles.length > 0 && hadWindow) {
      mainWindow.webContents.send('kaona:open-external-files', openedFiles);
    }
  });

  app.on('open-url', (event) => {
    event.preventDefault();
    if (mainWindow && !mainWindow.isDestroyed()) {
      showMainWindow();
    } else if (app.isReady()) {
      createWindow();
    }
  });

  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    const openedFiles = extractSupportedFilesFromArgv(['kaona', filePath]);
    if (openedFiles.length > 0) {
      if (mainWindow && !mainWindow.isDestroyed()) {
        showMainWindow();
        mainWindow.webContents.send('kaona:open-external-files', openedFiles);
      } else {
        pendingStartupFiles.push(...openedFiles);
      }
    }
  });

  // Copies of documents opened from an archive. Only the instance that holds the lock
  // cleans up, at start (after a crash) and when it really quits.
  const purgeZipCopies = () => purgeZipTempDirs(app.getPath('temp'));
  app.on('will-quit', purgeZipCopies);

  app.whenReady().then(() => {
    purgeZipCopies();
    if (process.platform === 'win32') {
      app.setAppUserModelId('fr.lucasmoreau.kaona.pdf');
      registerWindowsFileAssociations();
    }
    if (app.isPackaged) {
      app.setAsDefaultProtocolClient('kaona-pdf');
    }

    startExtensionHandoffLoopbackServer().catch((err) => {
      console.error('Extension handoff server failed to start:', err);
    });

    const initialFiles = extractSupportedFilesFromArgv(process.argv);
    if (initialFiles.length > 0) {
      pendingStartupFiles.push(...initialFiles);
    }

    // Copies left by versions that wrote one to open a document from an archive.
    zipLib.sweepTempCopies(app.getPath('temp')).catch(() => {});

    backgroundPrefs = backgroundMode.loadPrefs(app.getPath('userData'));
    createWindow({
      startHidden: backgroundMode.shouldStartHidden(backgroundPrefs, {
        openingFiles: pendingStartupFiles.length > 0,
      }),
    });
    setupTray();
    setupKaonaAccount();

    app.on('activate', () => {
      // Dock click (macOS): a window hidden in the background comes back too.
      if (mainWindow && !mainWindow.isDestroyed()) showMainWindow();
      else if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
