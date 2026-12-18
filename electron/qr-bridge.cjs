'use strict';

// Wireless QR smartphone bridge (hardened session). No Electron dependency: the main
// process injects the page builder, the TweetNaCl module and the event sink, so the whole request
// handling runs in plain Node tests.
//
// What the bridge protects, and what it cannot:
// - every event is sealed (XSalsa20-Poly1305) with a per-session key that only travels inside
//   the QR code (URL fragment, never sent on the network): a PASSIVE listener on the Wi-Fi learns
//   nothing and cannot inject anything;
// - the page and nacl.js still arrive over plain HTTP, because no browser accepts a pinned TLS
//   certificate on a private IP. An ACTIVE attacker on the LAN (ARP spoofing, rogue access point)
//   can serve a modified page that reads the key from the fragment. This residual risk cannot be
//   fixed inside a browser; only the native app over kaona-lan/1 closes it. What this
//   module does is shrink the window and the blast radius:
//   * the session binds to the first device that proves the key, and nothing (page, script,
//     events) is served to any other address afterwards;
//   * short lifetimes: 5 min to connect, 15 min idle, 60 min at most, then the session ends;
//   * Host header pinned to the addresses we listen on (no DNS rebinding from a web page);
//   * only clients in the subnet of a listened interface are answered;
//   * bounded nonce memory, bounded concurrent uploads, rate limits per address, and the session
//     ends after repeated invalid sealed events.

const crypto = require('crypto');
const { normalizeIp, sameSubnet } = require('./lan/interfaces.cjs');

const QR_LIMITS = Object.freeze({
  pairWindowMs: 5 * 60 * 1000, // first sealed event must arrive within 5 min
  idleMs: 15 * 60 * 1000, // no valid event for 15 min: end
  maxLifetimeMs: 60 * 60 * 1000, // hard cap
  maxBodyBytes: 26 * 1024 * 1024,
  maxConcurrentBodies: 2,
  maxInvalid: 12, // invalid sealed events before the session is burnt
  maxEvents: 5000, // also bounds the replay set
  maxRequestsPerMinute: 120, // per client address
  maxTrackedClients: 64,
});

const ALLOWED_KINDS = new Set(['connected', 'signature', 'scan-photo', 'remote-nav', 'quick-note']);
const DATA_URL = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;

/** Returns the parsed event, or null when `body` is not a valid, fresh sealed message. */
function openSealedQrEvent(nacl, body, key, seenNonces) {
  const nonceLength = nacl.secretbox.nonceLength;
  if (!Buffer.isBuffer(body) || body.length <= nonceLength + nacl.secretbox.overheadLength) return null;
  const nonce = new Uint8Array(body.subarray(0, nonceLength));
  const nonceHex = Buffer.from(nonce).toString('hex');
  if (seenNonces.has(nonceHex)) return null; // replay
  const opened = nacl.secretbox.open(new Uint8Array(body.subarray(nonceLength)), nonce, key);
  if (!opened) return null;
  seenNonces.add(nonceHex);
  try {
    const parsed = JSON.parse(Buffer.from(opened).toString('utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Only the fields the renderer knows, each type-checked and bounded. Null when invalid. */
function sanitizeQrEvent(parsed, now) {
  if (!parsed || !ALLOWED_KINDS.has(parsed.kind)) return null;
  let dataUrl;
  if (typeof parsed.dataUrl === 'string' && parsed.dataUrl.trim()) {
    if (!DATA_URL.test(parsed.dataUrl)) return null;
    dataUrl = parsed.dataUrl;
  }
  return {
    kind: parsed.kind,
    timestamp: now,
    dataUrl,
    inkColor: typeof parsed.inkColor === 'string' ? parsed.inkColor.slice(0, 32) : undefined,
    saveToVault: Boolean(parsed.saveToVault),
    scanTarget: parsed.scanTarget === 'append-page' ? 'append-page' : 'scan-modal',
    direction: parsed.direction === 'prev' ? 'prev' : 'next',
    noteText: typeof parsed.noteText === 'string' ? parsed.noteText.slice(0, 600) : undefined,
    userAgent: typeof parsed.userAgent === 'string' ? parsed.userAgent.slice(0, 180) : undefined,
  };
}

/**
 * One bridge session: token, key, binding, lifetimes, counters.
 * opts: { nacl, now?: () => ms, limits?: partial QR_LIMITS, randomBytes? }
 */
class QrBridgeSession {
  constructor({ nacl, now = Date.now, limits = {}, randomBytes = crypto.randomBytes }) {
    this.nacl = nacl;
    this.now = now;
    this.limits = { ...QR_LIMITS, ...limits };
    this.token = randomBytes(16).toString('hex');
    this.key = new Uint8Array(randomBytes(nacl.secretbox.keyLength));
    this.basePath = `/s/${this.token}`;
    this.createdAt = now();
    this.lastValidAt = null;
    this.boundIp = null;
    this.events = 0;
    this.invalid = 0;
    this.endedReason = null;
    this.seenNonces = new Set();
    this.inFlightBodies = 0;
    this.rate = new Map(); // ip -> { windowStart, count }
  }

  get keyFragment() {
    return `#k=${Buffer.from(this.key).toString('base64url')}`;
  }

  /** Null while the session may continue, else why it ended (and it stays ended). */
  checkExpiry() {
    if (this.endedReason) return this.endedReason;
    const t = this.now();
    const L = this.limits;
    if (t - this.createdAt >= L.maxLifetimeMs) this.endedReason = 'lifetime';
    else if (!this.boundIp && t - this.createdAt >= L.pairWindowMs) this.endedReason = 'pair-timeout';
    else if (this.boundIp && t - (this.lastValidAt || this.createdAt) >= L.idleMs) this.endedReason = 'idle';
    return this.endedReason;
  }

  end(reason) {
    if (!this.endedReason) this.endedReason = reason;
  }

  /** False when this address went over its request budget for the current minute. */
  allowRequest(ip) {
    const t = this.now();
    let r = this.rate.get(ip);
    if (!r || t - r.windowStart >= 60 * 1000) {
      if (!r && this.rate.size >= this.limits.maxTrackedClients) {
        for (const [k, v] of this.rate) if (t - v.windowStart >= 60 * 1000) this.rate.delete(k);
        if (this.rate.size >= this.limits.maxTrackedClients) return false;
      }
      r = { windowStart: t, count: 0 };
      this.rate.set(ip, r);
    }
    r.count += 1;
    return r.count <= this.limits.maxRequestsPerMinute;
  }

  /** True when `ip` may be served: anyone before binding, only the bound device after. */
  admits(ip) {
    return !this.boundIp || this.boundIp === ip;
  }

  /** Opens a sealed body from `ip`. Returns the sanitized event, or null (and counts the failure). */
  acceptSealed(ip, body) {
    if (this.events >= this.limits.maxEvents) {
      this.end('event-limit');
      return null;
    }
    const parsed = openSealedQrEvent(this.nacl, body, this.key, this.seenNonces);
    const ev = parsed ? sanitizeQrEvent(parsed, this.now()) : null;
    if (!ev) {
      this.invalid += 1;
      if (this.invalid >= this.limits.maxInvalid) this.end('too-many-invalid');
      return null;
    }
    if (!this.boundIp) this.boundIp = ip; // the first device that proves the key owns the session
    this.lastValidAt = this.now();
    this.events += 1;
    return ev;
  }
}

/**
 * The HTTP request handler of one session.
 * opts: {
 *   session: QrBridgeSession,
 *   listen: [{ ip, netmask }] the addresses served (Host header and subnet checks),
 *   port: () => number (known once listening),
 *   buildHtml: (token) => string, naclSource: () => Buffer,
 *   onEvent: (ev) => void, onEnded: (reason) => void,
 * }
 */
function createQrBridgeHandler({ session, listen, port, buildHtml, naclSource, onEvent, onEnded }) {
  let endedNotified = false;
  const notifyEnded = () => {
    if (endedNotified || !session.endedReason) return;
    endedNotified = true;
    try {
      onEnded(session.endedReason);
    } catch {
      // the sink must never break the server
    }
  };
  const send = (res, status, type, body, extra = {}) => {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra });
    res.end(body);
  };
  const json = (res, status, obj) => send(res, status, 'application/json', JSON.stringify(obj));
  const notFound = (res) => send(res, 404, 'text/plain; charset=utf-8', 'Session Kaona Files invalide ou expirée.', { Connection: 'close' });

  const hostAllowed = (req) => {
    const host = String(req.headers.host || '').toLowerCase();
    const p = port();
    return listen.some((l) => host === `${l.ip}:${p}`);
  };
  const subnetAllowed = (ip) => listen.some((l) => sameSubnet(ip, l.ip, l.netmask));

  return function handle(req, res) {
    const ip = normalizeIp(req.socket && req.socket.remoteAddress);
    if (session.checkExpiry()) {
      notifyEnded();
      req.resume();
      send(res, 410, 'text/plain; charset=utf-8', 'Session Kaona Files expirée : rouvrez le pont sur le PC.', { Connection: 'close' });
      return;
    }
    if (!subnetAllowed(ip) || !hostAllowed(req) || !session.admits(ip)) {
      req.resume();
      notFound(res);
      return;
    }
    if (!session.allowRequest(ip)) {
      req.resume();
      json(res, 429, { ok: false, error: 'Too many requests' });
      return;
    }

    const urlPath = String(req.url || '').split('?')[0];
    const base = session.basePath;

    if (req.method === 'GET' && urlPath === base) {
      send(res, 200, 'text/html; charset=utf-8', buildHtml(session.token), {
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy':
          "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      });
      return;
    }

    if (req.method === 'GET' && urlPath === `${base}/nacl.js`) {
      try {
        send(res, 200, 'text/javascript; charset=utf-8', naclSource());
      } catch {
        send(res, 500, 'text/plain; charset=utf-8', 'Unavailable');
      }
      return;
    }

    if (req.method === 'POST' && urlPath === `${base}/event`) {
      const L = session.limits;
      const declared = Number(req.headers['content-length']);
      if (Number.isFinite(declared) && declared > L.maxBodyBytes) {
        req.resume();
        json(res, 413, { ok: false, error: 'Payload too large' });
        return;
      }
      if (session.inFlightBodies >= L.maxConcurrentBodies) {
        req.resume();
        json(res, 429, { ok: false, error: 'Busy' });
        return;
      }
      session.inFlightBodies += 1;
      let released = false;
      const release = () => {
        if (!released) {
          released = true;
          session.inFlightBodies -= 1;
        }
      };
      const chunks = [];
      let received = 0;
      let aborted = false;
      req.on('data', (chunk) => {
        if (aborted) return;
        received += chunk.length;
        if (received > L.maxBodyBytes) {
          aborted = true;
          chunks.length = 0;
          release();
          json(res, 413, { ok: false, error: 'Payload too large' });
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('error', release);
      req.on('close', release);
      req.on('end', () => {
        release();
        if (aborted) return;
        // the session may have ended while the body was uploading
        if (session.checkExpiry() || !session.admits(ip)) {
          notifyEnded();
          notFound(res);
          return;
        }
        const ev = session.acceptSealed(ip, Buffer.concat(chunks));
        if (!ev) {
          json(res, 403, { ok: false, error: 'Invalid sealed event' });
          notifyEnded();
          return;
        }
        try {
          onEvent(ev);
        } catch {
          // ignore sink errors
        }
        json(res, 200, { ok: true });
      });
      return;
    }

    req.resume();
    notFound(res);
  };
}

module.exports = { QR_LIMITS, QrBridgeSession, createQrBridgeHandler, openSealedQrEvent, sanitizeQrEvent };
