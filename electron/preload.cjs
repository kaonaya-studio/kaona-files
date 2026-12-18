const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kaonaDesktop', {
  isDesktop: true,
  minimizeWindow: () => ipcRenderer.invoke('kaona:win-minimize'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('kaona:win-toggle-maximize'),
  closeWindow: () => ipcRenderer.invoke('kaona:win-close'),
  getWindowState: () => ipcRenderer.invoke('kaona:win-state'),
  // Resize handles drawn by the page (the window is transparent on Windows).
  resizeWindowBegin: (edge, x, y) => ipcRenderer.send('kaona:win-resize-begin', edge, x, y),
  resizeWindowMove: (x, y) => ipcRenderer.send('kaona:win-resize-move', x, y),
  resizeWindowEnd: () => ipcRenderer.send('kaona:win-resize-end'),
  setGlobalShortcuts: (list) => ipcRenderer.invoke('kaona:set-global-shortcuts', list),
  onGlobalShortcut: (cb) => {
    const listener = (_event, id) => cb(id);
    ipcRenderer.on('kaona:global-shortcut', listener);
    return () => ipcRenderer.removeListener('kaona:global-shortcut', listener);
  },
  onWindowStateChange: (cb) => {
    const listener = (_event, state) => cb(state);
    ipcRenderer.on('kaona:window-state', listener);
    return () => ipcRenderer.removeListener('kaona:window-state', listener);
  },
  savePdf: (buffer, defaultName, filters) =>
    ipcRenderer.invoke('kaona:save-pdf', { buffer, defaultName, filters }),
  saveFileDirect: (filePath, buffer) =>
    ipcRenderer.invoke('kaona:save-file-direct', { filePath, buffer }),
  printPages: (payload) => ipcRenderer.invoke('kaona:print-pages', payload),
  loadVault: () => ipcRenderer.invoke('kaona:load-vault'),
  saveVault: (items) => ipcRenderer.invoke('kaona:save-vault', items),
  loadSettings: () => ipcRenderer.invoke('kaona:load-settings'),
  saveSettings: (data) => ipcRenderer.invoke('kaona:save-settings', data),
  getAutoLaunch: () => ipcRenderer.invoke('kaona:get-auto-launch'),
  setAutoLaunch: (enabled) => ipcRenderer.invoke('kaona:set-auto-launch', Boolean(enabled)),
  getPlatformInfo: () => ipcRenderer.invoke('kaona:platform-info'),
  // Start minimized, keep in the background, hide from the Dock / taskbar (main owns these)
  getBackgroundPrefs: () => ipcRenderer.invoke('kaona:background-get'),
  setBackgroundPrefs: (patch) => ipcRenderer.invoke('kaona:background-set', patch),
  setUiLocale: (locale) => ipcRenderer.invoke('kaona:set-ui-locale', String(locale || '')),
  // Tray "Quit": the window checks unsaved documents, then quits or shows itself to ask
  quitApp: () => ipcRenderer.invoke('kaona:app-quit'),
  showWindow: () => ipcRenderer.invoke('kaona:win-show'),
  onRequestQuit: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('kaona:request-quit', listener);
    return () => ipcRenderer.removeListener('kaona:request-quit', listener);
  },
  onOpenSettings: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('kaona:open-settings', listener);
    return () => ipcRenderer.removeListener('kaona:open-settings', listener);
  },
  // Kaona ID: state only, never a token
  account: {
    getState: () => ipcRenderer.invoke('kaona:account-state'),
    refresh: () => ipcRenderer.invoke('kaona:account-refresh'),
    startBrowserSignIn: (locale) => ipcRenderer.invoke('kaona:account-browser-start', String(locale || '')),
    cancelBrowserSignIn: () => ipcRenderer.invoke('kaona:account-browser-cancel'),
    reopenBrowserSignIn: () => ipcRenderer.invoke('kaona:account-browser-reopen'),
    signOut: () => ipcRenderer.invoke('kaona:account-sign-out'),
    onChange: (cb) => {
      const listener = (_event, state) => cb(state);
      ipcRenderer.on('kaona:account-changed', listener);
      return () => ipcRenderer.removeListener('kaona:account-changed', listener);
    },
  },
  checkUpdate: () => ipcRenderer.invoke('kaona:check-update'),
  installUpdate: (info) => ipcRenderer.invoke('kaona:install-update', info),
  onUpdateProgress: (cb) => {
    const listener = (_event, progress) => cb(progress);
    ipcRenderer.on('kaona:update-progress', listener);
    return () => ipcRenderer.removeListener('kaona:update-progress', listener);
  },
  consumeStartupFiles: () => ipcRenderer.invoke('kaona:consume-startup-files'),
  readFileFromPath: (filePath) => ipcRenderer.invoke('kaona:read-file-path', filePath),
  onOpenExternalFiles: (cb) => {
    const listener = (_event, files) => cb(files);
    ipcRenderer.on('kaona:open-external-files', listener);
    return () => ipcRenderer.removeListener('kaona:open-external-files', listener);
  },
  associateFilesWindows: (options) =>
    ipcRenderer.invoke('kaona:associate-files-windows', options),
  startQrBridge: () => ipcRenderer.invoke('kaona:qr-bridge-start'),
  stopQrBridge: () => ipcRenderer.invoke('kaona:qr-bridge-stop'),
  onQrBridgeEvent: (cb) => {
    const listener = (_event, payload) => cb(payload);
    ipcRenderer.on('kaona:qr-bridge-event', listener);
    return () => ipcRenderer.removeListener('kaona:qr-bridge-event', listener);
  },
  // kaona-lan/1: the renderer starts actions; pairing and consent are native dialogs in main
  lan: {
    status: () => ipcRenderer.invoke('kaona:lan-status'),
    setVisible: (on) => ipcRenderer.invoke('kaona:lan-visible', { on: Boolean(on) }),
    startPairing: (mode) => ipcRenderer.invoke('kaona:lan-pair-start', { mode }),
    cancelPairing: () => ipcRenderer.invoke('kaona:lan-pair-cancel'),
    pairWithUri: (uri) => ipcRenderer.invoke('kaona:lan-pair-uri', { uri: String(uri || '') }),
    pairWithCode: (address) => ipcRenderer.invoke('kaona:lan-pair-code', { address: String(address || '') }),
    discover: () => ipcRenderer.invoke('kaona:lan-discover'),
    send: (peerId, kind, address) =>
      ipcRenderer.invoke('kaona:lan-send', { peerId: String(peerId || ''), kind: kind === 'folder' ? 'folder' : 'files', address: address ? String(address) : '' }),
    rename: (peerId, nickname) => ipcRenderer.invoke('kaona:lan-rename', { peerId: String(peerId || ''), nickname: String(nickname || '') }),
    revoke: (peerId) => ipcRenderer.invoke('kaona:lan-revoke', { peerId: String(peerId || '') }),
    setAutoAccept: (peerId, enabled) => ipcRenderer.invoke('kaona:lan-auto-accept', { peerId: String(peerId || ''), enabled: Boolean(enabled) }),
    openReceived: (destDir) => ipcRenderer.invoke('kaona:lan-open-received', { destDir: String(destDir || '') }),
    copyPairLink: () => ipcRenderer.invoke('kaona:lan-pair-copy'),
    createShareLink: (opts) =>
      ipcRenderer.invoke('kaona:lan-share-create', {
        localOnly: Boolean(opts && opts.localOnly),
        single: Boolean(opts && opts.single),
        withAddress: Boolean(opts && opts.withAddress),
      }),
    closeShare: (key) => ipcRenderer.invoke('kaona:lan-share-close', { key: String(key || '') }),
    receiveLink: (url) => ipcRenderer.invoke('kaona:lan-link-receive', { url: String(url || '').slice(0, 4096) }),
    onEvent: (cb) => {
      const listener = (_event, payload) => cb(payload);
      ipcRenderer.on('kaona:lan-event', listener);
      return () => ipcRenderer.removeListener('kaona:lan-event', listener);
    },
  },
  chooseOutputDirectory: () => ipcRenderer.invoke('kaona:choose-directory'),
  writeFileToDirectory: (payload) => ipcRenderer.invoke('kaona:write-output-file', payload),
  pickLocalFiles: (options) => ipcRenderer.invoke('kaona:pick-local-files', options),
  renameLocalFiles: (operations) => ipcRenderer.invoke('kaona:rename-local-files', operations),
  installTrustedCertificate: (payload, legacyCommonName) =>
    ipcRenderer.invoke(
      'kaona:install-trusted-cert',
      payload && typeof payload === 'object' && 'cerBytes' in payload
        ? payload
        : { cerBytes: payload, commonName: legacyCommonName || 'Kaona PAdES' }
    ),
  library: {
    roots: () => ipcRenderer.invoke('kaona:library-roots'),
    addFolder: () => ipcRenderer.invoke('kaona:library-add-folder'),
    removeFolder: (folderPath) => ipcRenderer.invoke('kaona:library-remove-folder', folderPath),
    list: (dirPath, options = {}) =>
      ipcRenderer.invoke('kaona:library-list', { dirPath, showHidden: Boolean(options.showHidden) }),
    search: (dirPath, query) => ipcRenderer.invoke('kaona:library-search', { dirPath, query }),
    read: (filePath) => ipcRenderer.invoke('kaona:library-read', filePath),
    reveal: (filePath) => ipcRenderer.invoke('kaona:library-reveal', filePath),
    thumbnail: (filePath, size) => ipcRenderer.invoke('kaona:library-thumbnail', { filePath, size }),
    rename: (items) => ipcRenderer.invoke('kaona:library-rename', { items }),
    renameLast: () => ipcRenderer.invoke('kaona:library-rename-last'),
    renameUndo: () => ipcRenderer.invoke('kaona:library-rename-undo'),
    usageScan: (dirPath) => ipcRenderer.invoke('kaona:usage-scan', { dirPath }),
    usageLevel: (id) => ipcRenderer.invoke('kaona:usage-level', id),
    usageCancel: () => ipcRenderer.invoke('kaona:usage-cancel'),
    usageTrash: (scanId, ids) => ipcRenderer.invoke('kaona:usage-trash', { scanId, ids }),
    cleanupScan: () => ipcRenderer.invoke('kaona:cleanup-scan'),
    cleanupRun: (ids) => ipcRenderer.invoke('kaona:cleanup-run', { ids }),
    onCleanupProgress: (callback) => {
      const listener = (_event, p) => callback(p);
      ipcRenderer.on('kaona:cleanup-progress', listener);
      return () => ipcRenderer.removeListener('kaona:cleanup-progress', listener);
    },
    onUsageProgress: (cb) => {
      const listener = (_event, p) => cb(p);
      ipcRenderer.on('kaona:usage-progress', listener);
      return () => ipcRenderer.removeListener('kaona:usage-progress', listener);
    },
    convertInfo: () => ipcRenderer.invoke('kaona:convert-info'),
    chooseFfmpeg: () => ipcRenderer.invoke('kaona:convert-choose-ffmpeg'),
    resetFfmpeg: () => ipcRenderer.invoke('kaona:convert-reset-ffmpeg'),
    openFfmpegNotice: (which) => ipcRenderer.invoke('kaona:ffmpeg-notice', which === 'source' ? 'source' : 'license'),
    convert: (items) => ipcRenderer.invoke('kaona:convert-run', { items }),
    cancelConvert: () => ipcRenderer.invoke('kaona:convert-cancel'),
    onConvertProgress: (cb) => {
      const listener = (_event, p) => cb(p);
      ipcRenderer.on('kaona:convert-progress', listener);
      return () => ipcRenderer.removeListener('kaona:convert-progress', listener);
    },
    hashFile: (filePath) => ipcRenderer.invoke('kaona:hash-file', filePath),
    onHashProgress: (cb) => {
      const listener = (_event, p) => cb(p);
      ipcRenderer.on('kaona:hash-progress', listener);
      return () => ipcRenderer.removeListener('kaona:hash-progress', listener);
    },
    zipList: (filePath) => ipcRenderer.invoke('kaona:zip-list', filePath),
    zipExtract: (filePath, names) => ipcRenderer.invoke('kaona:zip-extract', { path: filePath, names }),
    zipOpenEntry: (filePath, name) => ipcRenderer.invoke('kaona:zip-open-entry', { path: filePath, name }),
    zipCreate: (paths, name) => ipcRenderer.invoke('kaona:zip-create', { paths, name }),
    zipCancel: () => ipcRenderer.invoke('kaona:zip-cancel'),
    onZipProgress: (cb) => {
      const listener = (_event, p) => cb(p);
      ipcRenderer.on('kaona:zip-progress', listener);
      return () => ipcRenderer.removeListener('kaona:zip-progress', listener);
    },
    duplicates: (dirPath) => ipcRenderer.invoke('kaona:dup-scan', { dirPath }),
    cancelDuplicates: () => ipcRenderer.invoke('kaona:dup-cancel'),
    trashDuplicates: (groups) => ipcRenderer.invoke('kaona:dup-trash', { groups }),
    onDuplicatesProgress: (cb) => {
      const listener = (_event, p) => cb(p);
      ipcRenderer.on('kaona:dup-progress', listener);
      return () => ipcRenderer.removeListener('kaona:dup-progress', listener);
    },
    indexStatus: () => ipcRenderer.invoke('kaona:index-status'),
    indexRebuild: () => ipcRenderer.invoke('kaona:index-rebuild'),
    indexSearch: (query, limit) => ipcRenderer.invoke('kaona:index-search', { query, limit }),
    indexScope: () => ipcRenderer.invoke('kaona:index-scope-get'),
    setIndexScope: (drives) => ipcRenderer.invoke('kaona:index-scope-set', { drives }),
    onIndexProgress: (cb) => {
      const listener = (_event, status) => cb(status);
      ipcRenderer.on('kaona:index-progress', listener);
      return () => ipcRenderer.removeListener('kaona:index-progress', listener);
    },
    onRenameProgress: (cb) => {
      const listener = (_event, progress) => cb(progress);
      ipcRenderer.on('kaona:rename-progress', listener);
      return () => ipcRenderer.removeListener('kaona:rename-progress', listener);
    },
  },
  photos: {
    inspect: (paths) => ipcRenderer.invoke('kaona:photometa-inspect', { paths }),
    clean: (options) => ipcRenderer.invoke('kaona:photometa-clean', options),
    onProgress: (cb) => {
      const listener = (_event, progress) => cb(progress);
      ipcRenderer.on('kaona:photometa-progress', listener);
      return () => ipcRenderer.removeListener('kaona:photometa-progress', listener);
    },
  },
  books: {
    read: (paths) => ipcRenderer.invoke('kaona:epub-read', { paths }),
    cover: (filePath) => ipcRenderer.invoke('kaona:epub-cover', filePath),
    write: (items) => ipcRenderer.invoke('kaona:epub-write', { items }),
    onProgress: (cb) => {
      const listener = (_event, p) => cb(p);
      ipcRenderer.on('kaona:epub-progress', listener);
      return () => ipcRenderer.removeListener('kaona:epub-progress', listener);
    },
  },
  tags: {
    read: (paths) => ipcRenderer.invoke('kaona:tags-read', { paths }),
    cover: (filePath) => ipcRenderer.invoke('kaona:tags-cover', filePath),
    write: (items) => ipcRenderer.invoke('kaona:tags-write', { items }),
    onProgress: (cb) => {
      const listener = (_event, progress) => cb(progress);
      ipcRenderer.on('kaona:tags-progress', listener);
      return () => ipcRenderer.removeListener('kaona:tags-progress', listener);
    },
  },
  getExtensionPaths: () => ipcRenderer.invoke('kaona:get-extension-paths'),
  openExtensionFolder: () => ipcRenderer.invoke('kaona:open-extension-folder'),
  openExtensionDownload: () => ipcRenderer.invoke('kaona:open-extension-download'),
});
