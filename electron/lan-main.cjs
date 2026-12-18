'use strict';

// Electron glue for kaona-lan/1 (phase 1, desktop). Everything a person decides goes
// through NATIVE dialogs owned by the main process (pairing code, consent sheet, destination
// folder): the renderer can ask to start things, never to accept a pairing or an offer.
//
// Nothing runs at startup: the node is created on the first IPC call,
// listens only while "Be visible", a pairing window or a share link is open (private addresses,
// random port), and the mDNS announcement stops by itself (10 minutes, or the share's end).
//
// Share links: the service's link (KAONA_SHARE_URL in services.cjs) plus a fragment that lets a Kaona app on the
// same network fetch the file directly. Opening a pasted link asks first, before any connection.

const fs = require('fs');
const path = require('path');
const { LanNode } = require('./lan/node.cjs');
const { loadIdentity, PeerStore } = require('./lan/store.cjs');
const { deviceIdShort } = require('./lan/x509.cjs');
const { parseAddress } = require('./lan/pairing.cjs');
const { displaySafe } = require('./lan/paths.cjs');
const mdns = require('./lan/mdns.cjs');
const lanInterfaces = require('./lan/interfaces.cjs');
const shareLink = require('./lan/share-link.cjs');
const { createR2Transport } = require('./share/share-client.cjs');
const { makeShareLink, linkAddresses, fetchFromService } = require('./share/lan-transport.cjs');
const { loadServices } = require('./services.cjs');

/** The share service's origin (KAONA_SHARE_URL, see services.cjs): https only, or a local test server. */
function shareOrigin(value = loadServices().shareUrl) {
  try {
    const u = new URL(String(value || '').trim());
    if (u.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(u.hostname)) return '';
    if (u.username || u.password) return '';
    return u.origin;
  } catch {
    return '';
  }
}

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
 * deps: { app, ipcMain, dialog, shell, safeStorage, clipboard?, getMainWindow, isProtected(dir) }
 * Returns { shutdown() } for before-quit.
 */
function registerLan({ app, ipcMain, dialog, shell, safeStorage, clipboard, getMainWindow, isProtected }) {
  let node = null;
  let shareAdvertiser = null;
  let shareAdvertisedTags = '';
  let shareTimer = null;
  let r2 = null;
  let copiedPairUri = null;
  let pairUri = null; // the link of the open QR pairing window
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
        node.on('pairing-changed', () => {
          emit({ kind: 'status' });
          // a pairing that ended (done, cancelled or expired) no longer needs the port, nor its
          // link in the clipboard
          if (!node.pairingOpen()) {
            clearCopiedPairUri();
            maybeStopListening();
          }
        });
        node.on('receive-progress', (p) => emit({ kind: 'receive-progress', doneBytes: p.doneBytes, totalBytes: p.totalBytes }));
        node.on('received', (r) => {
          if (r.destDir) receivedDirs.add(r.destDir);
          emit({ kind: 'received', files: r.files ? r.files.length : 0, destDir: r.destDir || null, error: r.error || r.reason || null, accepted: Boolean(r.accepted) });
          maybeStopListening();
        });
        node.on('shares-changed', () => {
          refreshShares();
          emit({ kind: 'status' });
        });
        node.on('share-fetched', () => emit({ kind: 'share-fetched' }));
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
      title: 'Kaona Files',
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
      title: 'Kaona Files',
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
    if (!node || visibleUntil || node.pairingOpen() || node.receivingFrom.size || node.activeShares().length) return;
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

  // ---- share links: the sender ---------------------------------------------------------------
  /** The service transport, its installation token sealed like the identity (memory only without a keystore). */
  function getR2() {
    if (r2) return r2;
    const dir = path.join(app.getPath('userData'), 'kaona-lan');
    const tokenPath = path.join(dir, 'share-install.json');
    let memoryToken = null;
    r2 = createR2Transport({
      origin: () => shareOrigin(),
      fetch: (...args) => fetch(...args),
      fs,
      statePath: path.join(dir, 'share-uploads.json'),
      loadToken: async () => {
        const store = await secretStore();
        if (!store.available) return memoryToken;
        try {
          const raw = JSON.parse(fs.readFileSync(tokenPath, 'utf8'));
          return await store.unprotect(Buffer.from(String(raw.token), 'base64'));
        } catch {
          return null;
        }
      },
      saveToken: async (token) => {
        const store = await secretStore();
        if (!store.available) {
          memoryToken = token;
          return;
        }
        if (!token) {
          fs.rmSync(tokenPath, { force: true });
          return;
        }
        fs.mkdirSync(dir, { recursive: true });
        const sealed = Buffer.from(await store.protect(token)).toString('base64');
        fs.writeFileSync(`${tokenPath}.tmp`, JSON.stringify({ token: sealed }));
        fs.renameSync(`${tokenPath}.tmp`, tokenPath);
      },
      // large files go in parts only with an administrator grant, which Kaona Files does not ask
      adminGrant: async () => null,
    });
    return r2;
  }

  function stopShareAdvert() {
    if (shareAdvertiser) shareAdvertiser.stop('share-ended');
    shareAdvertiser = null;
    shareAdvertisedTags = '';
  }

  /** Keeps the port and the mDNS record (one tag per open share) while shares are open. */
  function refreshShares() {
    if (!node) return;
    const shares = node.activeShares();
    if (!shares.length) {
      clearInterval(shareTimer);
      shareTimer = null;
      stopShareAdvert();
      maybeStopListening();
      return;
    }
    if (!shareTimer) {
      // expiry is checked as time passes, not only when someone asks
      shareTimer = setInterval(() => {
        refreshShares();
        emit({ kind: 'status' });
      }, 30 * 1000);
      if (shareTimer.unref) shareTimer.unref();
    }
    const newest = shares.slice().sort((a, b) => b.expiresAt - a.expiresAt).slice(0, 16);
    const tags = newest.map((sh) => shareLink.discoveryTag(sh.token));
    const key = tags.slice().sort().join(',');
    if (key === shareAdvertisedTags || !node.addresses.length) return;
    stopShareAdvert();
    const nets = lanInterfaces.listPrivateLanInterfaces();
    const ips = [...new Set(node.addresses.map((a) => a.host))].map((ip) => ({ ip, netmask: (nets.find((x) => x.ip === ip) || {}).netmask }));
    shareAdvertiser = new mdns.Advertiser({ ips, port: node.addresses[0].port, tags, maxMs: Math.max(1000, newest[0].expiresAt - Date.now()) });
    shareAdvertisedTags = key;
    shareAdvertiser.start().catch(() => {});
  }

  // ---- share links: the receiver -------------------------------------------------------------
  /** Name and size shown, then the folder: { accept, destDir }. */
  async function confirmLinkFile({ name, size }) {
    const r = await box({
      type: 'question',
      buttons: ['Refuser', 'Choisir le dossier…'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
      title: 'Kaona Files',
      message: `Recevoir « ${displaySafe(name, 120)} » (${formatBytes(size)}) ?`,
      detail: 'Ce fichier vient d’un lien de partage. Il sera marqué comme venu d’Internet. N’ouvrez que des fichiers de personnes que vous connaissez.',
    });
    if (r.response !== 1) return { accept: false };
    const w = front();
    const pick = await (w ? dialog.showOpenDialog(w, pickOpts()) : dialog.showOpenDialog(pickOpts()));
    if (pick.canceled || !pick.filePaths || !pick.filePaths[0]) return { accept: false };
    if (isProtected(pick.filePaths[0])) return { accept: false };
    return { accept: true, destDir: pick.filePaths[0] };
  }

  function clearCopiedPairUri() {
    if (!copiedPairUri || !clipboard) return;
    try {
      if (clipboard.readText() === copiedPairUri) clipboard.clear();
    } catch {
      // nothing to clear
    }
    copiedPairUri = null;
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
      shareOn: Boolean(shareOrigin()),
      shares: n.listShares().map((sh) => ({ key: sh.key, name: displaySafe(sh.name, 120), size: sh.size, expiresAt: sh.expiresAt, remaining: sh.remaining, single: sh.single, fetched: sh.fetches.length })),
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
    pairUri = w.uri || null;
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

  // The pairing link is copied by the main process, which removes it from the clipboard once the
  // pairing window ends.
  handle('kaona:lan-pair-copy', async () => {
    const n = await getNode();
    const uri = n.pairingOpen() && n.pairingWindow && n.pairingWindow.mode === 'qr' ? pairUri : null;
    if (!uri || !clipboard) return { ok: false };
    clipboard.writeText(uri);
    copiedPairUri = uri;
    return { ok: true };
  });

  handle('kaona:lan-share-create', async ({ localOnly, single, withAddress }) => {
    const origin = shareOrigin();
    if (!origin) return { ok: false, error: 'share_off' };
    const w = front();
    const opts = { title: 'Partager un fichier par lien', properties: ['openFile'], buttonLabel: 'Créer le lien' };
    const pick = await (w ? dialog.showOpenDialog(w, opts) : dialog.showOpenDialog(opts));
    if (pick.canceled || !pick.filePaths || !pick.filePaths[0]) return { ok: false, error: 'canceled' };
    const n = await ensureListening();
    const res = await makeShareLink(
      { path: pick.filePaths[0] },
      {
        node: n,
        r2: getR2(),
        origin,
        localOnly: localOnly === true,
        single: single === true,
        // only when the person asks: for networks where discovery is blocked
        addresses: withAddress === true ? n.addresses : [],
        onProgress: ({ sent, total }) => emit({ kind: 'send-progress', doneBytes: sent, totalBytes: total }),
      }
    );
    refreshShares();
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true, url: res.url, localOnly: res.localOnly, expiresIn: res.expiresIn || null, r2Error: res.r2Error || null, directExpiresAt: res.direct.expiresAt };
  });

  handle('kaona:lan-share-close', async ({ key }) => {
    const n = await getNode();
    n.closeShare(String(key || ''));
    refreshShares();
    return status();
  });

  handle('kaona:lan-link-receive', async ({ url }) => {
    const origin = shareOrigin();
    if (!origin) return { ok: false, error: 'share_off' };
    const parsed = shareLink.parseShareLink(String(url || ''), { origin });
    if (!parsed) return { ok: false, error: 'bad-link' };
    // the link comes from someone else: nothing is looked up on the network before a yes
    const ask = await box({
      type: 'question',
      buttons: ['Annuler', 'Récupérer'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
      title: 'Kaona Files',
      message: 'Récupérer le fichier de ce lien ?',
      detail:
        'Kaona Files cherche d’abord, sur ce réseau local, l’appareil qui a créé le lien. S’il n’y est pas, le fichier est téléchargé depuis le service de partage. Qui a le lien a le fichier : n’ouvrez que des liens de personnes que vous connaissez.',
    });
    if (ask.response !== 1) return { ok: false, error: 'canceled' };

    // one question, whichever path asks first: a slow answer is not asked again by the other
    let pending = null;
    const confirm = (req) => {
      if (!pending) pending = confirmLinkFile(req);
      return pending;
    };
    const done = (file) => {
      receivedDirs.add(path.dirname(file));
      emit({ kind: 'received', files: 1, destDir: path.dirname(file), error: null, accepted: true });
      return { ok: true, via: 'lan', destDir: path.dirname(file) };
    };

    const listen = lanInterfaces.listListenAddresses();
    const locals = listen.map((t) => ({ ip: t.ip, netmask: t.netmask }));
    if (locals.length) {
      const where = await linkAddresses(parsed, { locals, browse: ({ tag }) => mdns.browse({ ips: locals.map((l) => l.ip), ms: 2500, tag }) });
      if (where.length) {
        const n = await getNode();
        try {
          const got = await n.fetchShare(parsed, where, {
            locals,
            confirm,
            onProgress: (p) => emit({ kind: 'receive-progress', doneBytes: p.doneBytes, totalBytes: p.totalBytes }),
          });
          return done(got.file);
        } catch (err) {
          const code = err && err.code;
          // a file that is not the one named, or of a refused type: never fetched again elsewhere
          if (code === 'link-hash-mismatch' || code === 'type-refused') return { ok: false, error: code };
          if (pending && (await pending).accept !== true) return { ok: false, error: 'canceled' };
        }
      }
    }
    const res = await fetchFromService(parsed, { fetch: (...a) => fetch(...a), confirm, isProtected });
    if (!res.ok) return { ok: false, error: res.error === 'declined' ? 'canceled' : res.error };
    const out = done(res.file);
    return { ...out, via: 'r2' };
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
      title: 'Kaona Files',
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
      title: 'Kaona Files',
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
      clearInterval(shareTimer);
      stopShareAdvert();
      clearCopiedPairUri();
      if (node) await node.close().catch(() => {});
    },
    get busy() {
      return sending > 0;
    },
  };
}

module.exports = { registerLan, formatBytes, shareOrigin };
