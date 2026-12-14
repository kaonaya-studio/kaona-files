'use strict';

// Electron glue for kaona-lan/1 (phase 1, desktop). Everything a person decides goes
// through NATIVE dialogs owned by the main process (pairing code, consent sheet, destination
// folder): the renderer can ask to start things, never to accept a pairing or an offer.
//
// Nothing runs at startup: the node is created on the first IPC call,
// listens only while "Be visible" or a pairing window is open (private addresses, random
// port), and the mDNS announcement stops by itself after 10 minutes.

const path = require('path');
const { LanNode } = require('./lan/node.cjs');
const { loadIdentity, PeerStore } = require('./lan/store.cjs');
const { deviceIdShort } = require('./lan/x509.cjs');
const { parseAddress } = require('./lan/pairing.cjs');
const { displaySafe } = require('./lan/paths.cjs');
const mdns = require('./lan/mdns.cjs');
const lanInterfaces = require('./lan/interfaces.cjs');

const PLATFORM = { win32: 'windows', darwin: 'macos', linux: 'linux' }[process.platform] || 'unknown';
const PLATFORM_LABEL = { windows: 'PC Windows', macos: 'Mac', linux: 'PC Linux', ios: 'iPhone / iPad', android: 'Android', unknown: 'Appareil' };
const VISIBLE_MS = 10 * 60 * 1000;

function formatBytes(n) {
  if (n < 1024) return `${n} o`;
  const units = ['Ko', 'Mo', 'Go', 'To'];
  let v = n;
  let i = -1;
  do {
    v /= 1024;
    i += 1;
  } while (v >= 1024 && i < units.length - 1);
  return `${v.toFixed(v < 10 ? 1 : 0).replace('.', ',')} ${units[i]}`;
}

const groupCode = (code) => code.replace(/(\d{3})(?=\d)/g, '$1 ');

/**
 * deps: { app, ipcMain, dialog, shell, safeStorage, getMainWindow, isProtected(dir) }
 * Returns { shutdown() } for before-quit.
 */
function registerLan({ app, ipcMain, dialog, shell, safeStorage, getMainWindow, isProtected }) {
  let node = null;
  let nodePromise = null;
  let advertiser = null;
  let visibleUntil = null;
  let visibleTimer = null;
  const receivedDirs = new Set();
  let sending = 0;

  const win = () => {
    const w = getMainWindow();
    return w && !w.isDestroyed() ? w : null;
  };
  const emit = (payload) => {
    const w = win();
    if (w) w.webContents.send('kaona:lan-event', payload);
  };
  const front = () => {
    const w = win();
    if (w) {
      if (w.isMinimized()) w.restore();
      w.show();
      w.focus();
    }
    return w;
  };
  const box = (opts) => {
    const w = front();
    return w ? dialog.showMessageBox(w, opts) : dialog.showMessageBox(opts);
  };

  async function secretStore() {
    let available = false;
    try {
      available = Boolean(safeStorage && (await safeStorage.isAsyncEncryptionAvailable()));
    } catch {
      available = false;
    }
    return {
      available,
      protect: (text) => safeStorage.encryptStringAsync(text),
      unprotect: async (buf) => (await safeStorage.decryptStringAsync(buf)).result,
    };
  }

  function getNode() {
    if (node) return Promise.resolve(node);
    if (!nodePromise) {
      nodePromise = (async () => {
        const dir = path.join(app.getPath('userData'), 'kaona-lan');
        const identity = await loadIdentity(path.join(dir, 'identity.json'), await secretStore());
        const peers = new PeerStore(path.join(dir, 'peers.json'));
        node = new LanNode({
          identity,
          peers,
          // no host name on the wire: whoever connects during a pairing window would learn it,
          // and the peer never uses it anyway (the nickname is chosen locally)
          deviceName: 'Kaona Files',
          platform: PLATFORM,
          hooks: { confirmPairing, consentOffer, isProtected },
        });
        node.on('peers-changed', () => emit({ kind: 'status' }));
        node.on('pairing-changed', () => emit({ kind: 'status' }));
        node.on('receive-progress', (p) => emit({ kind: 'receive-progress', doneBytes: p.doneBytes, totalBytes: p.totalBytes }));
        node.on('received', (r) => {
          if (r.destDir) receivedDirs.add(r.destDir);
          emit({ kind: 'received', files: r.files ? r.files.length : 0, destDir: r.destDir || null, error: r.error || r.reason || null, accepted: Boolean(r.accepted) });
          maybeStopListening();
        });
        node.on('error', () => {});
        return node;
      })();
    }
    return nodePromise;
  }

  // ---- human decisions (native dialogs) --------------------------------------------------------
  async function confirmPairing(req) {
    // the platform is what the peer claims, shown for context only: the code is the check
    const named = `Type annoncé : ${PLATFORM_LABEL[req.platform] || 'appareil inconnu'}.\n`;
    const how =
      req.mode === 'code'
        ? 'Comparez ce code avec celui affiché sur l’autre appareil. N’appairez que s’ils sont identiques, et confirmez aussi sur l’autre appareil.'
        : 'Vérifiez que l’autre appareil affiche le même code.';
    const r = await box({
      type: 'question',
      buttons: ['Refuser', 'Appairer'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
      title: 'Kaona Files — Appairer un appareil',
      message: `Appairer l’appareil ${req.peerShortId} ?`,
      detail: `${named}\nCode : ${groupCode(req.code)}\n\n${how}\n\nUn appareil appairé pourra vous proposer des fichiers ; chaque envoi vous sera demandé.`,
    });
    if (r.response !== 1) return { accept: false };
    // LAN: the name shown later is chosen here, never the one the peer sent
    return { accept: true, nickname: `${PLATFORM_LABEL[req.platform] || 'Appareil'} ${req.peerShortId}` };
  }

  async function consentOffer(s) {
    const what = [s.files ? `${s.files} fichier${s.files > 1 ? 's' : ''}` : null, s.dirs ? `${s.dirs} dossier${s.dirs > 1 ? 's' : ''}` : null].filter(Boolean).join(' et ');
    const more = s.count > s.names.length ? `\n… et ${s.count - s.names.length} autre(s)` : '';
    const r = await box({
      type: 'question',
      buttons: ['Refuser', 'Choisir le dossier et accepter'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
      title: 'Kaona Files — Réception de fichiers',
      message: `« ${s.peer.nickname} » veut vous envoyer ${what} (${formatBytes(s.totalBytes)}).`,
      detail: `${s.names.join('\n')}${more}\n\nAppareil : ${s.peer.shortId}\nRien n’est écrit tant que vous n’acceptez pas. Aucun fichier existant ne sera remplacé.`,
    });
    if (r.response !== 1) return { accept: false };
    const w = front();
    const pick = await (w ? dialog.showOpenDialog(w, pickOpts()) : dialog.showOpenDialog(pickOpts()));
    if (pick.canceled || !pick.filePaths || !pick.filePaths[0]) return { accept: false };
    return { accept: true, destDir: pick.filePaths[0] };
  }
  const pickOpts = () => ({
    title: 'Dossier de réception',
    defaultPath: app.getPath('downloads'),
    properties: ['openDirectory', 'createDirectory'],
    buttonLabel: 'Recevoir ici',
  });

  // ---- visibility (listening + mDNS) -----------------------------------------------------------
  async function ensureListening() {
    const n = await getNode();
    if (n.addresses.length) return n;
    const targets = lanInterfaces.listListenAddresses();
    if (!targets.length) throw Object.assign(new Error('no-lan'), { code: 'no-lan' });
    await n.listen(targets.map((t) => t.ip));
    return n;
  }

  function maybeStopListening() {
    if (!node || visibleUntil || node.pairingOpen() || node.receivingFrom.size) return;
    node.stopListening().catch(() => {});
    emit({ kind: 'status' });
  }

  function stopVisible(reason) {
    if (advertiser) advertiser.stop(reason);
    advertiser = null;
    visibleUntil = null;
    clearTimeout(visibleTimer);
    visibleTimer = null;
    maybeStopListening();
    emit({ kind: 'status', visibleEnded: reason || 'stopped' });
  }

  async function startVisible() {
    const n = await ensureListening();
    if (advertiser) return;
    // each interface with its own netmask: the responder answers only its own link
    const nets = lanInterfaces.listPrivateLanInterfaces();
    const ips = [...new Set(n.addresses.map((a) => a.host))].map((ip) => ({ ip, netmask: (nets.find((x) => x.ip === ip) || {}).netmask }));
    advertiser = new mdns.Advertiser({ ips, port: n.addresses[0].port, maxMs: VISIBLE_MS, onStop: () => {} });
    await advertiser.start();
    visibleUntil = Date.now() + VISIBLE_MS;
    visibleTimer = setTimeout(() => stopVisible('timeout'), VISIBLE_MS);
    if (visibleTimer.unref) visibleTimer.unref();
  }

  async function status() {
    const n = await getNode();
    const info = n.info();
    return {
      ok: true,
      device: { idText: info.idText, shortId: info.shortId, persistent: info.persistent, unreadable: Boolean(n.identity.unreadable), name: n.deviceName },
      listening: info.listening.map((a) => `${a.host}:${a.port}`),
      visibleUntil,
      pairing: info.pairing,
      peers: n.peers.list().map((p) => ({
        id: p.id,
        nickname: p.nickname,
        platform: p.platform,
        pairedAt: p.pairedAt,
        shortId: deviceIdShort(Buffer.from(p.id, 'hex')),
        autoAccept: p.autoAccept,
      })),
    };
  }

  const fail = (err) => ({ ok: false, error: String((err && (err.code || err.message)) || err).slice(0, 80) });
  const handle = (channel, fn) =>
    ipcMain.handle(channel, async (_event, payload = {}) => {
      try {
        return await fn(payload && typeof payload === 'object' ? payload : {});
      } catch (err) {
        return fail(err);
      }
    });

  handle('kaona:lan-status', () => status());

  handle('kaona:lan-visible', async ({ on }) => {
    if (on) await startVisible();
    else stopVisible('stopped');
    return status();
  });

  handle('kaona:lan-pair-start', async ({ mode }) => {
    const n = await ensureListening();
    const w = n.openPairing(mode === 'code' ? 'code' : 'qr');
    setTimeout(() => {
      if (!n.pairingOpen()) maybeStopListening();
    }, w.expiresAt - Date.now() + 500).unref?.();
    return { ok: true, mode: w.mode, uri: w.uri || null, expiresAt: w.expiresAt, addresses: n.addresses.map((a) => `${a.host}:${a.port}`) };
  });

  handle('kaona:lan-pair-cancel', async () => {
    const n = await getNode();
    n.closePairing();
    maybeStopListening();
    return status();
  });

  handle('kaona:lan-pair-uri', async ({ uri }) => {
    const n = await getNode();
    const peer = await n.pairFromUri(String(uri || '').trim());
    return { ok: true, peerId: peer.id };
  });

  handle('kaona:lan-pair-code', async ({ address }) => {
    const n = await getNode();
    const addr = parseAddress(String(address || '').trim());
    if (!addr) return { ok: false, error: 'bad-address' };
    const peer = await n.pairWithCode(addr);
    return { ok: true, peerId: peer.id };
  });

  handle('kaona:lan-discover', async () => {
    const ips = lanInterfaces.listListenAddresses().map((t) => t.ip);
    if (!ips.length) return { ok: false, error: 'no-lan' };
    const found = await mdns.browse({ ips, ms: 2500 });
    return { ok: true, addresses: found.map((a) => `${a.host}:${a.port}`) };
  });

  handle('kaona:lan-send', async ({ peerId, kind, address }) => {
    const n = await getNode();
    const peer = n.peers.get(String(peerId || ''));
    if (!peer) return { ok: false, error: 'not-paired' };
    const w = front();
    const opts = {
      title: `Envoyer à ${peer.nickname}`,
      properties: kind === 'folder' ? ['openDirectory'] : ['openFile', 'multiSelections'],
      buttonLabel: 'Envoyer',
    };
    const pick = await (w ? dialog.showOpenDialog(w, opts) : dialog.showOpenDialog(opts));
    if (pick.canceled || !pick.filePaths || !pick.filePaths.length) return { ok: false, error: 'canceled' };
    // candidate addresses: typed by the person, last known, then mDNS. None is trusted: the
    // peer's key decides.
    const candidates = [];
    const typed = parseAddress(String(address || '').trim());
    if (typed) candidates.push(typed);
    const last = peer.lastAddress && parseAddress(peer.lastAddress);
    if (last) candidates.push(last);
    const ips = lanInterfaces.listListenAddresses().map((t) => t.ip);
    if (ips.length) candidates.push(...(await mdns.browse({ ips, ms: 2000 })));
    const seen = new Set();
    const unique = candidates.filter((c) => {
      const k = `${c.host}:${c.port}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (!unique.length) return { ok: false, error: 'peer-not-found' };
    sending += 1;
    try {
      const r = await n.send(peer.id, unique, pick.filePaths, {
        onProgress: (p) => emit({ kind: 'send-progress', peerId: peer.id, doneBytes: p.doneBytes, totalBytes: p.totalBytes }),
      });
      return { ok: true, accepted: r.accepted, rejected: r.rejected || null, sent: r.sent.length, skipped: r.skipped.length };
    } finally {
      sending -= 1;
    }
  });

  handle('kaona:lan-rename', async ({ peerId, nickname }) => {
    const n = await getNode();
    const name = displaySafe(String(nickname || '').trim(), 60);
    if (!name || !n.peers.update(String(peerId || ''), { nickname: name })) return { ok: false, error: 'not-found' };
    return status();
  });

  handle('kaona:lan-revoke', async ({ peerId }) => {
    const n = await getNode();
    const peer = n.peers.get(String(peerId || ''));
    if (!peer) return { ok: false, error: 'not-found' };
    const r = await box({
      type: 'warning',
      buttons: ['Annuler', 'Révoquer'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
      title: 'Kaona Files — Révoquer un appareil',
      message: `Révoquer « ${peer.nickname} » ?`,
      detail: 'Les connexions en cours avec cet appareil sont coupées. Il faudra l’appairer de nouveau pour échanger des fichiers.',
    });
    if (r.response !== 1) return status();
    n.revoke(peer.id);
    return status();
  });

  handle('kaona:lan-auto-accept', async ({ peerId, enabled }) => {
    const n = await getNode();
    const peer = n.peers.get(String(peerId || ''));
    if (!peer) return { ok: false, error: 'not-found' };
    if (!enabled) {
      n.peers.update(peer.id, { autoAccept: { enabled: false, dir: null } });
      return status();
    }
    const w = front();
    const pick = await (w ? dialog.showOpenDialog(w, pickOpts()) : dialog.showOpenDialog(pickOpts()));
    if (pick.canceled || !pick.filePaths || !pick.filePaths[0]) return status();
    const dir = pick.filePaths[0];
    if (isProtected(dir)) return { ok: false, error: 'protected' };
    const r = await box({
      type: 'warning',
      buttons: ['Annuler', 'Accepter automatiquement'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
      title: 'Kaona Files — Acceptation automatique',
      message: `Accepter sans demander les envois de « ${peer.nickname} » ?`,
      detail: `Ils seront enregistrés dans :\n${dir}\n\nAucun fichier existant n’est remplacé. Vous pouvez désactiver ce réglage à tout moment.`,
    });
    if (r.response === 1) n.peers.update(peer.id, { autoAccept: { enabled: true, dir } });
    return status();
  });

  handle('kaona:lan-open-received', async ({ destDir }) => {
    // only a folder this session actually received into
    if (typeof destDir !== 'string' || !receivedDirs.has(destDir)) return { ok: false };
    await shell.openPath(destDir);
    return { ok: true };
  });

  return {
    async shutdown() {
      stopVisible('quit');
      if (node) await node.close().catch(() => {});
    },
    get busy() {
      return sending > 0;
    },
  };
}

module.exports = { registerLan, formatBytes };
