// The wireless QR bridge session, served over a real HTTP server on loopback.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { QrBridgeSession, createQrBridgeHandler } = require('../electron/qr-bridge.cjs');
const lanIf = require('../electron/lan/interfaces.cjs');
const nacl = require('../electron/vendor/nacl-fast.min.js');

const MIN = 60 * 1000;

function seal(key, obj) {
  const nonce = crypto.randomBytes(nacl.secretbox.nonceLength);
  const box = nacl.secretbox(new TextEncoder().encode(JSON.stringify(obj)), new Uint8Array(nonce), key);
  return Buffer.concat([nonce, Buffer.from(box)]);
}

async function startBridge(limits = {}) {
  const clock = { t: 1_000_000 };
  const session = new QrBridgeSession({ nacl, now: () => clock.t, limits });
  const events = [];
  const ended = [];
  let port = 0;
  const handler = createQrBridgeHandler({
    session,
    listen: [{ ip: '127.0.0.1', netmask: '255.0.0.0' }],
    port: () => port,
    buildHtml: (token) => `<html>${token}</html>`,
    naclSource: () => Buffer.from('/* nacl */'),
    onEvent: (ev) => events.push(ev),
    onEnded: (r) => ended.push(r),
  });
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
  const req = (method, path, { body, host, localAddress, headers = {} } = {}) =>
    new Promise((resolve, reject) => {
      const r = http.request(
        { host: '127.0.0.1', port, method, path, localAddress, agent: false, headers: { Host: host || `127.0.0.1:${port}`, ...headers } },
        (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
        }
      );
      r.on('error', reject);
      if (body) r.write(body);
      r.end();
    });
  const close = () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); });
  return { session, clock, events, ended, req, close, base: session.basePath, port: () => port };
}

test('qr bridge: a sealed event from the key holder is delivered, sanitized', async () => {
  const b = await startBridge();
  try {
    const page = await b.req('GET', b.base);
    assert.equal(page.status, 200);
    const r = await b.req('POST', `${b.base}/event`, { body: seal(b.session.key, { kind: 'quick-note', noteText: 'x'.repeat(2000), evil: '<script>' }) });
    assert.equal(r.status, 200);
    assert.equal(b.events.length, 1);
    assert.equal(b.events[0].kind, 'quick-note');
    assert.equal(b.events[0].noteText.length, 600);
    assert.equal('evil' in b.events[0], false);
    assert.equal(b.session.boundIp, '127.0.0.1');
  } finally {
    await b.close();
  }
});

test('qr bridge: plaintext, wrong key, replay, bad kind and bad data URL are refused', async () => {
  const b = await startBridge();
  try {
    const plain = await b.req('POST', `${b.base}/event`, { body: JSON.stringify({ kind: 'connected' }) });
    assert.equal(plain.status, 403);
    const wrongKey = await b.req('POST', `${b.base}/event`, { body: seal(new Uint8Array(32), { kind: 'connected' }) });
    assert.equal(wrongKey.status, 403);
    const sealed = seal(b.session.key, { kind: 'connected' });
    assert.equal((await b.req('POST', `${b.base}/event`, { body: sealed })).status, 200);
    assert.equal((await b.req('POST', `${b.base}/event`, { body: sealed })).status, 403, 'replay');
    assert.equal((await b.req('POST', `${b.base}/event`, { body: seal(b.session.key, { kind: 'open-url' }) })).status, 403);
    const badUrl = seal(b.session.key, { kind: 'signature', dataUrl: 'javascript:alert(1)' });
    assert.equal((await b.req('POST', `${b.base}/event`, { body: badUrl })).status, 403);
    assert.equal(b.events.length, 1);
  } finally {
    await b.close();
  }
});

test('qr bridge: wrong token path and foreign Host header get nothing (DNS rebinding)', async () => {
  const b = await startBridge();
  try {
    assert.equal((await b.req('GET', '/s/0000')).status, 404);
    assert.equal((await b.req('GET', b.base, { host: 'evil.example' })).status, 404);
    assert.equal((await b.req('GET', b.base, { host: `localhost:${b.port()}` })).status, 404);
    assert.equal((await b.req('GET', `${b.base}/nacl.js`, { host: 'evil.example' })).status, 404);
  } finally {
    await b.close();
  }
});

test('qr bridge: once bound, another address gets neither page, script nor events', async (t) => {
  const b = await startBridge();
  try {
    assert.equal((await b.req('POST', `${b.base}/event`, { body: seal(b.session.key, { kind: 'connected' }) })).status, 200);
    let other;
    try {
      other = await b.req('GET', b.base, { localAddress: '127.0.0.2' });
    } catch (err) {
      t.skip(`no second loopback address here (${err.code})`);
      return;
    }
    assert.equal(other.status, 404);
    assert.equal((await b.req('GET', `${b.base}/nacl.js`, { localAddress: '127.0.0.2' })).status, 404);
    const stolen = await b.req('POST', `${b.base}/event`, { body: seal(b.session.key, { kind: 'quick-note', noteText: 'x' }), localAddress: '127.0.0.2' });
    assert.equal(stolen.status, 404, 'even with the key');
    assert.equal(b.events.length, 1);
    // the bound phone can still reload its page
    assert.equal((await b.req('GET', b.base)).status, 200);
  } finally {
    await b.close();
  }
});

test('qr bridge: unit binding without sockets', () => {
  const s = new QrBridgeSession({ nacl });
  assert.equal(s.admits('192.168.5.10'), true);
  assert.ok(s.acceptSealed('192.168.5.10', seal(s.key, { kind: 'connected' })));
  assert.equal(s.admits('192.168.5.10'), true);
  assert.equal(s.admits('192.168.5.1'), false);
});

test('qr bridge: 5 min to connect, then the session ends by itself', async () => {
  const b = await startBridge();
  try {
    assert.equal((await b.req('GET', b.base)).status, 200);
    b.clock.t += 5 * MIN;
    assert.equal((await b.req('GET', b.base)).status, 410);
    assert.deepEqual(b.ended, ['pair-timeout']);
    // and it stays ended, even with a valid sealed event
    assert.equal((await b.req('POST', `${b.base}/event`, { body: seal(b.session.key, { kind: 'connected' }) })).status, 410);
    assert.equal(b.events.length, 0);
    assert.deepEqual(b.ended, ['pair-timeout'], 'notified once');
  } finally {
    await b.close();
  }
});

test('qr bridge: idle 15 min and 60 min lifetime', async () => {
  const clock1 = { t: 0 };
  const s1 = new QrBridgeSession({ nacl, now: () => clock1.t });
  s1.acceptSealed('192.168.5.1', seal(s1.key, { kind: 'connected' }));
  clock1.t = 14 * MIN;
  assert.equal(s1.checkExpiry(), null);
  clock1.t = 14 * MIN + 15 * MIN;
  assert.equal(s1.checkExpiry(), 'idle');

  const clock2 = { t: 0 };
  const s2 = new QrBridgeSession({ nacl, now: () => clock2.t });
  for (let m = 0; m < 60; m += 10) {
    clock2.t = m * MIN;
    assert.ok(s2.acceptSealed('192.168.5.1', seal(s2.key, { kind: 'remote-nav', direction: 'next' })));
    assert.equal(s2.checkExpiry(), null);
  }
  clock2.t = 60 * MIN;
  assert.equal(s2.checkExpiry(), 'lifetime');
});

test('qr bridge: repeated invalid sealed events burn the session', async () => {
  const b = await startBridge({ maxInvalid: 3 });
  try {
    for (let i = 0; i < 3; i += 1) {
      assert.equal((await b.req('POST', `${b.base}/event`, { body: crypto.randomBytes(64) })).status, 403);
    }
    assert.equal(b.session.endedReason, 'too-many-invalid');
    assert.deepEqual(b.ended, ['too-many-invalid']);
    assert.equal((await b.req('POST', `${b.base}/event`, { body: seal(b.session.key, { kind: 'connected' }) })).status, 410);
  } finally {
    await b.close();
  }
});

test('qr bridge: declared oversize body, concurrent uploads and request rate are bounded', async () => {
  const b = await startBridge({ maxBodyBytes: 1024, maxConcurrentBodies: 1, maxRequestsPerMinute: 1000 });
  try {
    const big = await b.req('POST', `${b.base}/event`, { headers: { 'Content-Length': '999999' } });
    assert.equal(big.status, 413);
    const streamed = await b.req('POST', `${b.base}/event`, { body: Buffer.alloc(4096) }).catch(() => ({ status: 413 }));
    assert.equal(streamed.status, 413);

    // one upload held open: the second one is refused
    const held = http.request({ host: '127.0.0.1', port: b.port(), method: 'POST', path: `${b.base}/event`, agent: false, headers: { Host: `127.0.0.1:${b.port()}`, 'Content-Length': '100' } });
    held.on('error', () => {});
    held.write(Buffer.alloc(10));
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(b.session.inFlightBodies, 1);
    assert.equal((await b.req('POST', `${b.base}/event`, { body: Buffer.alloc(80) })).status, 429);
    held.destroy();
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(b.session.inFlightBodies, 0, 'released when the client goes away');
  } finally {
    await b.close();
  }

  const c = await startBridge({ maxRequestsPerMinute: 3 });
  try {
    for (let i = 0; i < 3; i += 1) assert.equal((await c.req('GET', c.base)).status, 200);
    assert.equal((await c.req('GET', c.base)).status, 429);
    c.clock.t += MIN;
    assert.equal((await c.req('GET', c.base)).status, 200, 'budget renews each minute');
  } finally {
    await c.close();
  }
});

test('qr bridge: the replay set and the event count are bounded', () => {
  const s = new QrBridgeSession({ nacl, limits: { maxEvents: 3 } });
  for (let i = 0; i < 3; i += 1) assert.ok(s.acceptSealed('192.168.5.1', seal(s.key, { kind: 'connected' })));
  assert.equal(s.acceptSealed('192.168.5.1', seal(s.key, { kind: 'connected' })), null);
  assert.equal(s.endedReason, 'event-limit');
  assert.equal(s.seenNonces.size, 3);
});

test('lan interfaces: private IPv4 only, virtual adapters last, never public or link-local', () => {
  const nets = {
    'Wi-Fi': [{ family: 'IPv4', address: '192.168.5.10', netmask: '255.255.255.0', internal: false }],
    'vEthernet (WSL)': [{ family: 'IPv4', address: '172.20.0.1', netmask: '255.255.240.0', internal: false }],
    Ethernet: [
      { family: 'IPv4', address: '203.0.113.7', netmask: '255.255.255.0', internal: false },
      { family: 'IPv6', address: 'fe80::1', netmask: 'ffff::', internal: false },
    ],
    Tailscale: [{ family: 'IPv4', address: '100.64.0.3', netmask: '255.192.0.0', internal: false }],
    APIPA: [{ family: 'IPv4', address: '169.254.10.10', netmask: '255.255.0.0', internal: false }],
    Loopback: [{ family: 'IPv4', address: '127.0.0.1', netmask: '255.0.0.0', internal: true }],
  };
  const all = lanIf.listPrivateLanInterfaces(nets);
  assert.deepEqual(all.map((c) => c.ip), ['192.168.5.10', '172.20.0.1']);
  assert.deepEqual(lanIf.listListenAddresses(nets).map((c) => c.ip), ['192.168.5.10']);
  assert.deepEqual(lanIf.listListenAddresses({ Ethernet: nets.Ethernet }), [], 'no fallback to a public address');
  assert.equal(lanIf.sameSubnet('::ffff:192.168.5.1', '192.168.5.10', '255.255.255.0'), true);
  assert.equal(lanIf.sameSubnet('192.168.2.77', '192.168.5.10', '255.255.255.0'), false);
  assert.equal(lanIf.sameSubnet('100.64.0.9', '192.168.5.10', '255.255.255.0'), false);
});
