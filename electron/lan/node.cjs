'use strict';

// A kaona-lan/1 node: listening, pairing windows, sending and receiving (phase 1).
// No Electron dependency: every human decision (pairing, consent) and every system service
// (protected folders, free space, received-file mark) is injected, so two nodes run side by side
// in a plain Node test on loopback.

const EventEmitter = require('events');
const crypto = require('crypto');
const channel = require('./channel.cjs');
const pairing = require('./pairing.cjs');
const transfer = require('./transfer.cjs');
const { deviceIdShort, deviceIdText } = require('./x509.cjs');
const { displaySafe } = require('./paths.cjs');

const { LanError, sameId } = channel;
const PROTO = 'kaona-lan/1';

const NODE_LIMITS = Object.freeze({
  pairingTtlMs: 5 * 60 * 1000,
  pairingMaxFailures: 3,
  pairingPerMinutePerIp: 5,
  decisionMs: 60 * 1000,
  firstMessageMs: 10 * 1000,
  // each pairing message before the dialogs (pair, pair-commit, pair-reveal) must arrive within
  // this, whatever trickles in meanwhile; a miss counts as a failure
  pairingStepMs: 10 * 1000,
});

const LATE = Symbol('late');

const PLATFORMS = new Set(['windows', 'macos', 'linux', 'ios', 'android']);
const platformOf = (p) => (PLATFORMS.has(p) ? p : 'unknown');

function withTimeout(promise, ms, fallback) {
  let timer;
  return Promise.race([
    Promise.resolve(promise).finally(() => clearTimeout(timer)),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(fallback), ms);
    }),
  ]);
}

/**
 * opts: {
 *   identity: { keyPem, certPem, id },  peers: PeerStore,
 *   deviceName, platform,
 *   hooks: {
 *     confirmPairing({ mode, role, code, peerShortId, proposedName, platform }) => Promise<{ accept, nickname? }>,
 *     consentOffer(summary) => Promise<{ accept, destDir }>,
 *     isProtected(dir) => boolean, freeBytes?(dir), mark?(file),
 *   },
 *   limits?, channelLimits?, now?
 * }
 * Events: 'peers-changed', 'pairing-changed', 'receive-progress', 'received', 'error'.
 */
class LanNode extends EventEmitter {
  constructor({ identity, peers, deviceName = 'Kaona Files', platform = 'unknown', hooks, limits = {}, channelLimits = {}, now = Date.now }) {
    super();
    this.identity = identity;
    this.peers = peers;
    this.deviceName = displaySafe(deviceName, 60);
    this.platform = platformOf(platform);
    this.hooks = hooks;
    this.L = { ...NODE_LIMITS, ...limits };
    this.channelLimits = channelLimits;
    this.now = now;
    this.servers = [];
    this.addresses = [];
    this.conns = new Set();
    this.pairingWindow = null;
    this.pairAttempts = new Map(); // ip -> [timestamps]
    this.consentBusy = false; // one consent sheet at a time
    this.receivingFrom = new Set(); // one offer per peer
  }

  get id() {
    return this.identity.id;
  }

  info() {
    return {
      id: this.id.toString('hex'),
      idText: deviceIdText(this.id),
      shortId: deviceIdShort(this.id),
      persistent: this.identity.persistent !== false,
      listening: this.addresses.slice(),
      pairing: this.pairingWindow ? { mode: this.pairingWindow.mode, expiresAt: this.pairingWindow.expiresAt } : null,
    };
  }

  // ---- listening (only the given private addresses, random port) ----------------------
  async listen(hosts) {
    if (this.servers.length) return this.addresses;
    let port = 0;
    for (const host of hosts) {
      const server = channel.createServer({
        identity: this.identity,
        classify: (peerId, ip) => this.classify(peerId, ip),
        onConn: (conn, kind) => this.onIncoming(conn, kind),
        limits: this.channelLimits,
        now: this.now,
      });
      const ok = await new Promise((resolve) => {
        server.once('error', () => resolve(false));
        server.listen(port, host, () => resolve(true));
      });
      if (!ok) continue;
      if (!port) port = server.address().port;
      this.servers.push(server);
      this.addresses.push({ host, port });
    }
    if (!this.servers.length) throw new LanError('listen-failed');
    return this.addresses;
  }

  async stopListening() {
    const servers = this.servers;
    this.servers = [];
    this.addresses = [];
    this.closePairing();
    await Promise.all(servers.map((s) => new Promise((r) => s.close(() => r()))));
  }

  async close() {
    for (const c of this.conns) c.destroy();
    this.conns.clear();
    await this.stopListening();
  }

  track(conn) {
    this.conns.add(conn);
    conn.socket.once('close', () => this.conns.delete(conn));
    return conn;
  }

  /** A known peer, or an unknown key while a pairing window is open, else nothing. */
  classify(peerId) {
    if (sameId(peerId, this.id)) return null;
    if (this.peers.find(peerId)) return 'peer';
    if (this.pairingOpen()) return 'pairing';
    return null;
  }

  // ---- pairing windows ------------------------------------------------------------------------
  pairingOpen() {
    const w = this.pairingWindow;
    if (!w) return false;
    if (this.now() >= w.expiresAt) {
      this.closePairing();
      return false;
    }
    return true;
  }

  /** Opens a pairing window: mode 'qr' (returns the URI to show) or 'code'. Single use. */
  openPairing(mode = 'qr') {
    if (!this.addresses.length) throw new LanError('not-listening');
    if (mode !== 'qr' && mode !== 'code') throw new LanError('bad-mode');
    const expiresAt = this.now() + this.L.pairingTtlMs;
    const secret = crypto.randomBytes(16); // 128 bits, CSPRNG
    this.pairingWindow = { mode, secret, expiresAt, failures: 0, busy: false };
    this.emit('pairing-changed', this.info().pairing);
    const out = { mode, expiresAt };
    if (mode === 'qr') out.uri = pairing.buildPairUri({ id: this.id, addresses: this.addresses, secret, expiresAt });
    return out;
  }

  closePairing() {
    if (!this.pairingWindow) return;
    this.pairingWindow.secret.fill(0);
    this.pairingWindow = null;
    this.emit('pairing-changed', null);
  }

  pairingFailure() {
    const w = this.pairingWindow;
    if (!w) return;
    w.failures += 1;
    if (w.failures >= this.L.pairingMaxFailures) this.closePairing();
  }

  /**
   * The next pairing message of `type`, within L.pairingStepMs (an absolute deadline, unlike the
   * idle timer that each trickled byte resets), and only while `w` is still the open window: a
   * window closed or expired meanwhile has a zero-filled secret that must never be used.
   */
  async pairStep(conn, w, type) {
    let timer;
    const late = new Promise((resolve) => {
      timer = setTimeout(() => resolve(LATE), this.L.pairingStepMs);
    });
    try {
      const msg = await Promise.race([conn.next(type), late]);
      if (msg === LATE) throw new LanError('pairing-timeout');
      if (!this.pairingOpen() || this.pairingWindow !== w) throw new LanError('no-pairing-window');
      return msg;
    } finally {
      clearTimeout(timer);
    }
  }

  pairingRateOk(ip) {
    const t = this.now();
    const list = (this.pairAttempts.get(ip) || []).filter((x) => t - x < 60 * 1000);
    list.push(t);
    this.pairAttempts.set(ip, list);
    return list.length <= this.L.pairingPerMinutePerIp;
  }

  async decide(promise) {
    try {
      const d = await withTimeout(promise, this.L.decisionMs, { accept: false });
      return d && d.accept === true ? d : { accept: false };
    } catch {
      return { accept: false };
    }
  }

  /** Both people said yes: store the peer under the local nickname (never the peer's name). */
  storePeer(peerId, nickname, platform) {
    const peer = this.peers.add({ id: peerId, nickname: nickname || `Appareil ${deviceIdShort(peerId)}`, platform: platformOf(platform) });
    this.emit('peers-changed');
    return peer;
  }

  /** The final exchange of both modes: each side says yes or no, both must say yes. */
  async finishPairing(conn, localDecision) {
    conn.setIdle(this.L.decisionMs + 15 * 1000);
    const [mine, theirs] = await Promise.all([
      localDecision.then(async (d) => {
        await conn.send({ t: 'pair-confirm', ok: d.accept }).catch(() => {});
        return d;
      }),
      withTimeout(conn.next('pair-confirm'), this.L.decisionMs + 10 * 1000, { ok: false }).catch(() => ({ ok: false })),
    ]);
    conn.setIdle();
    return mine.accept === true && theirs.ok === true ? mine : null;
  }

  // ---- incoming connections -------------------------------------------------------------------
  onIncoming(conn, kind) {
    this.track(conn);
    this.handleIncoming(conn, kind).catch((err) => {
      this.emit('error', err);
      conn.destroy();
    });
  }

  async handleIncoming(conn, kind) {
    const hello = await withTimeout(conn.next('hello'), this.L.firstMessageMs, null);
    if (!hello || hello.proto !== PROTO) throw new LanError('bad-hello');
    const peer = kind === 'peer' ? this.peers.find(conn.peerId) : null;
    if (hello.op === 'send') {
      if (!peer) throw new LanError('not-paired');
      await conn.send({ t: 'hello', proto: PROTO, caps: [] });
      return this.receive(conn, peer);
    }
    if (hello.op === 'pair-qr' || hello.op === 'pair-code') {
      const w = this.pairingWindow;
      const mode = hello.op === 'pair-qr' ? 'qr' : 'code';
      if (!this.pairingOpen() || w.mode !== mode || w.busy) throw new LanError('no-pairing-window');
      if (!this.pairingRateOk(conn.remoteIp)) throw new LanError('rate-limited');
      w.busy = true;
      try {
        await conn.send({ t: 'hello', proto: PROTO, caps: [] });
        if (mode === 'qr') await this.acceptQrPairing(conn, w);
        else await this.acceptCodePairing(conn, w);
      } catch (err) {
        // stalled, malformed, cut or out of time: one failure for this window, counted here only
        // (three close it), and the connection goes at once so the window is free again
        conn.destroy(err instanceof LanError ? err : new LanError('pairing-error'));
        if (this.pairingWindow === w) this.pairingFailure();
        throw err;
      } finally {
        if (this.pairingWindow === w) w.busy = false;
      }
      return undefined;
    }
    throw new LanError('bad-op');
  }

  async acceptQrPairing(conn, w) {
    const msg = await this.pairStep(conn, w, 'pair');
    const expected = pairing.pairMac(w.secret, this.id, conn.peerId);
    if (!pairing.hexEquals(msg.mac, expected)) {
      this.pairingFailure();
      await conn.send({ t: 'pair-confirm', ok: false, reason: 'bad-secret' }).catch(() => {});
      conn.end();
      return;
    }
    await conn.send({ t: 'pair-ok', name: this.deviceName, platform: this.platform });
    const decision = this.decide(
      this.hooks.confirmPairing({
        mode: 'qr',
        role: 'receiver',
        code: pairing.shortCode(this.id, conn.peerId),
        peerShortId: deviceIdShort(conn.peerId),
        proposedName: displaySafe(msg.name, 60),
        platform: platformOf(msg.platform),
      })
    );
    const agreed = await this.finishPairing(conn, decision);
    if (!agreed) {
      if (this.pairingWindow === w) this.pairingFailure();
      conn.end();
      return;
    }
    if (this.pairingWindow === w) this.closePairing(); // single use
    this.storePeer(conn.peerId, agreed.nickname, msg.platform);
    conn.end();
  }

  async acceptCodePairing(conn, w) {
    const commit = await this.pairStep(conn, w, 'pair-commit');
    if (typeof commit.c !== 'string' || !/^[0-9a-f]{64}$/i.test(commit.c)) throw new LanError('bad-commit');
    const nr = crypto.randomBytes(32);
    await conn.send({ t: 'pair-nonce', nr: nr.toString('hex'), name: this.deviceName, platform: this.platform });
    const reveal = await this.pairStep(conn, w, 'pair-reveal');
    const ns = typeof reveal.ns === 'string' && /^[0-9a-f]{64}$/i.test(reveal.ns) ? Buffer.from(reveal.ns, 'hex') : null;
    if (!ns || !pairing.hexEquals(commit.c.toLowerCase(), pairing.commitment(ns, conn.peerId, this.id))) {
      throw new LanError('bad-reveal'); // counted once by handleIncoming
    }
    const decision = this.decide(
      this.hooks.confirmPairing({
        mode: 'code',
        role: 'receiver',
        code: pairing.sasCode(conn.peerId, this.id, ns, nr),
        peerShortId: deviceIdShort(conn.peerId),
        proposedName: displaySafe(commit.name, 60),
        platform: platformOf(commit.platform),
      })
    );
    const agreed = await this.finishPairing(conn, decision);
    if (!agreed) {
      if (this.pairingWindow === w) this.pairingFailure();
      conn.end();
      return;
    }
    if (this.pairingWindow === w) this.closePairing();
    this.storePeer(conn.peerId, agreed.nickname, commit.platform);
    conn.end();
  }

  // ---- outgoing pairing -----------------------------------------------------------------------
  async connectAny(addresses, opts) {
    let lastErr = new LanError('no-address');
    for (const a of addresses) {
      try {
        return this.track(await channel.connect({ identity: this.identity, host: a.host, port: a.port, limits: this.channelLimits, ...opts }));
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr;
  }

  /** Pairs with the device that shows `uri` (scanned or pasted). Resolves the stored peer. */
  async pairFromUri(uri) {
    const offer = pairing.parsePairUri(uri, this.now());
    if (!offer) throw new LanError('bad-pair-uri');
    if (sameId(offer.id, this.id)) throw new LanError('self');
    // the server must hold the key named in the QR, whatever address answered (anti-MITM)
    const conn = await this.connectAny(offer.addresses, { expectedId: offer.id });
    try {
      await conn.send({ t: 'hello', proto: PROTO, op: 'pair-qr', caps: [] });
      await conn.next('hello');
      await conn.send({ t: 'pair', mac: pairing.pairMac(offer.secret, offer.id, this.id).toString('hex'), name: this.deviceName, platform: this.platform });
      conn.setIdle(this.L.decisionMs + 15 * 1000);
      const ok = await conn.next(['pair-ok', 'pair-confirm']);
      if (ok.t !== 'pair-ok') throw new LanError('pairing-refused', typeof ok.reason === 'string' ? ok.reason.slice(0, 32) : '');
      const decision = this.decide(
        this.hooks.confirmPairing({
          mode: 'qr',
          role: 'scanner',
          code: pairing.shortCode(offer.id, this.id),
          peerShortId: deviceIdShort(offer.id),
          proposedName: displaySafe(ok.name, 60),
          platform: platformOf(ok.platform),
        })
      );
      const agreed = await this.finishPairing(conn, decision);
      if (!agreed) throw new LanError('pairing-declined');
      const peer = this.storePeer(offer.id, agreed.nickname, ok.platform);
      this.peers.update(peer.id, { lastAddress: `${conn.socket.remoteAddress}:${conn.socket.remotePort}`.replace(/^::ffff:/, '') });
      return this.peers.get(peer.id);
    } finally {
      conn.end();
    }
  }

  /** Pairs by comparison code with the device listening at `address` (PC ↔ PC). */
  async pairWithCode(address) {
    const addr = typeof address === 'string' ? pairing.parseAddress(address) : address;
    if (!addr) throw new LanError('bad-address');
    // identity unknown yet: nothing is trusted until both people compare the codes
    const conn = await this.connectAny([addr], { acceptAnyId: true });
    try {
      if (sameId(conn.peerId, this.id)) throw new LanError('self');
      const idR = conn.peerId;
      await conn.send({ t: 'hello', proto: PROTO, op: 'pair-code', caps: [] });
      await conn.next('hello');
      const ns = crypto.randomBytes(32);
      await conn.send({ t: 'pair-commit', c: pairing.commitment(ns, this.id, idR).toString('hex'), name: this.deviceName, platform: this.platform });
      const nonce = await conn.next('pair-nonce');
      if (typeof nonce.nr !== 'string' || !/^[0-9a-f]{64}$/i.test(nonce.nr)) throw new LanError('bad-nonce');
      const nr = Buffer.from(nonce.nr, 'hex');
      await conn.send({ t: 'pair-reveal', ns: ns.toString('hex') });
      const decision = this.decide(
        this.hooks.confirmPairing({
          mode: 'code',
          role: 'initiator',
          code: pairing.sasCode(this.id, idR, ns, nr),
          peerShortId: deviceIdShort(idR),
          proposedName: displaySafe(nonce.name, 60),
          platform: platformOf(nonce.platform),
        })
      );
      const agreed = await this.finishPairing(conn, decision);
      if (!agreed) throw new LanError('pairing-declined');
      const peer = this.storePeer(idR, agreed.nickname, nonce.platform);
      this.peers.update(peer.id, { lastAddress: `${addr.host}:${addr.port}` });
      return this.peers.get(peer.id);
    } finally {
      conn.end();
    }
  }

  // ---- transfers ------------------------------------------------------------------------------
  /**
   * Sends `paths` to the paired peer `peerIdHex`, trying `addresses` (from mDNS, the last known
   * address or a manual entry) until one proves the peer's key.
   */
  async send(peerIdHex, addresses, paths, { onProgress, isCanceled } = {}) {
    const peer = this.peers.get(peerIdHex);
    if (!peer) throw new LanError('not-paired');
    const listing = transfer.enumerateForSend(paths);
    if (!listing.entries.length) throw new LanError('nothing-to-send');
    const conn = await this.connectAny(addresses, { expectedId: Buffer.from(peer.id, 'hex') });
    try {
      await conn.send({ t: 'hello', proto: PROTO, op: 'send', caps: [] });
      await conn.next('hello');
      const result = await transfer.sendOffer(conn, listing, { onProgress, isCanceled });
      this.peers.update(peer.id, { lastAddress: `${String(conn.socket.remoteAddress).replace(/^::ffff:/, '')}:${conn.socket.remotePort}` });
      return { ...result, skipped: listing.skipped };
    } finally {
      conn.destroy();
    }
  }

  async receive(conn, peer) {
    const key = peer.id;
    if (this.receivingFrom.has(key)) {
      const offer = await conn.next('offer');
      await conn.send({ t: 'reject', offerId: String(offer.offerId || '').slice(0, 64), reason: 'busy' });
      conn.end();
      return;
    }
    this.receivingFrom.add(key);
    try {
      const result = await transfer.receiveOffer(conn, {
        peer: { id: peer.id, nickname: peer.nickname, shortId: deviceIdShort(Buffer.from(peer.id, 'hex')) },
        consent: (summary) => this.consent(peer, summary),
        isProtected: this.hooks.isProtected,
        freeBytes: this.hooks.freeBytes,
        mark: this.hooks.mark,
        onProgress: (p) => this.emit('receive-progress', { peer: peer.id, ...p }),
      });
      this.emit('received', { peer: peer.id, ...result });
    } finally {
      this.receivingFrom.delete(key);
    }
  }

  async consent(peer, summary) {
    // Auto-accept only when the person enabled it for this peer and this folder
    const current = this.peers.get(peer.id);
    if (current && current.autoAccept.enabled && current.autoAccept.dir) return { accept: true, destDir: current.autoAccept.dir };
    if (this.consentBusy) return { accept: false, reason: 'busy' };
    this.consentBusy = true;
    try {
      return await this.decide(this.hooks.consentOffer(summary));
    } finally {
      this.consentBusy = false;
    }
  }

  /** Forget the peer and cut its open connections at once. */
  revoke(peerIdHex) {
    const id = Buffer.from(String(peerIdHex), 'hex');
    const had = this.peers.remove(String(peerIdHex));
    for (const c of this.conns) if (sameId(c.peerId, id)) c.destroy();
    if (had) this.emit('peers-changed');
    return had;
  }
}

module.exports = { LanNode, NODE_LIMITS, PROTO };
