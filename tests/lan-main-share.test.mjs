// Electron glue of share links, with fake ipcMain, dialogs and clipboard: a pasted link is read
// strictly, and nothing touches the network before the person says yes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { registerLan, shareOrigin } = require('../electron/lan-main.cjs');
const link = require('../electron/lan/share-link.cjs');

function harness({ answers = [], opens = [] } = {}) {
  const handlers = new Map();
  const boxes = [];
  const events = [];
  let clip = '';
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-lanmain-'));
  // a window that is never shown: dialogs get it as parent, events are recorded
  const win = { isDestroyed: () => false, isMinimized: () => false, restore() {}, show() {}, focus() {}, webContents: { send: (_ch, ev) => events.push(ev) } };
  const deps = {
    app: { getPath: () => userData },
    ipcMain: { handle: (ch, fn) => handlers.set(ch, fn) },
    dialog: {
      showMessageBox: async (_w, opts) => {
        boxes.push(opts || _w);
        return { response: answers.length ? answers.shift() : 0 };
      },
      showOpenDialog: async () => (opens.length ? { canceled: false, filePaths: [opens.shift()] } : { canceled: true, filePaths: [] }),
    },
    shell: { openPath: async () => '' },
    safeStorage: null,
    clipboard: { writeText: (t) => (clip = t), readText: () => clip, clear: () => (clip = '') },
    getMainWindow: () => win,
    isProtected: () => false,
  };
  const ctl = registerLan(deps);
  const call = (ch, payload) => handlers.get(ch)({}, payload);
  return { call, boxes, events, ctl, clipboard: () => clip, setClipboard: (t) => (clip = t) };
}

test('share origin: https only, never credentials', () => {
  assert.equal(shareOrigin('https://share.example.com/x'), 'https://share.example.com');
  assert.equal(shareOrigin('http://share.example.com'), '');
  assert.equal(shareOrigin('https://u:p@share.example.com'), '');
  assert.equal(shareOrigin(''), '');
});

test('receiving a link: refused when foreign, asked before any connection', async () => {
  const before = process.env.KAONA_SHARE_URL;
  process.env.KAONA_SHARE_URL = 'https://share.example.com';
  const h = harness({ answers: [0] });
  try {
    assert.deepEqual(await h.call('kaona:lan-link-receive', { url: 'https://evil.example.net/d/x' }), { ok: false, error: 'bad-link' });
    assert.equal(h.boxes.length, 0, 'a foreign link asks nothing');
    const url = link.buildShareLink({
      base: `https://share.example.com/d/w${'A'.repeat(43)}`,
      token: crypto.randomBytes(16),
      senderId: crypto.randomBytes(32),
      sha256: crypto.randomBytes(32),
      addresses: [{ host: '192.0.2.10', port: 40000 }],
    });
    assert.deepEqual(await h.call('kaona:lan-link-receive', { url }), { ok: false, error: 'canceled' });
    assert.equal(h.boxes.length, 1, 'one question, answered no: nothing else happened');
  } finally {
    if (before === undefined) delete process.env.KAONA_SHARE_URL;
    else process.env.KAONA_SHARE_URL = before;
    await h.ctl.shutdown();
  }
});

test('creating a link without the service configured says so', async () => {
  const before = process.env.KAONA_SHARE_URL;
  delete process.env.KAONA_SHARE_URL;
  const h = harness();
  try {
    assert.deepEqual(await h.call('kaona:lan-share-create', {}), { ok: false, error: 'share_off' });
  } finally {
    if (before !== undefined) process.env.KAONA_SHARE_URL = before;
    await h.ctl.shutdown();
  }
});

test('the pairing link copied by the app leaves the clipboard when the window ends', async () => {
  const h = harness();
  try {
    assert.deepEqual(await h.call('kaona:lan-pair-copy', {}), { ok: false }, 'nothing to copy without a window');
  } finally {
    await h.ctl.shutdown();
  }
});

function withShareUrl(value, fn) {
  return async () => {
    const before = process.env.KAONA_SHARE_URL;
    process.env.KAONA_SHARE_URL = value;
    try {
      await fn();
    } finally {
      if (before === undefined) delete process.env.KAONA_SHARE_URL;
      else process.env.KAONA_SHARE_URL = before;
    }
  };
}

const lanInterfaces = require('../electron/lan/interfaces.cjs');
const hasLan = lanInterfaces.listListenAddresses().length > 0;

test(
  'a link made on one app is fetched by another through the real handlers, with one question per step',
  { skip: hasLan ? false : 'no private network interface on this machine' },
  withShareUrl('https://share.example.com', async () => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-lanlink-'));
    const src = path.join(work, 'notes.txt');
    fs.writeFileSync(src, crypto.randomBytes(300 * 1024));
    const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-lanlink-dest-'));
    const A = harness({ opens: [src] });
    // B: yes to the link, yes to the file, then the folder
    const B = harness({ answers: [1, 1], opens: [dest] });
    try {
      const made = await A.call('kaona:lan-share-create', { localOnly: true, withAddress: true });
      assert.equal(made.ok, true, JSON.stringify(made));
      assert.equal(made.localOnly, true);
      const st = await A.call('kaona:lan-status');
      assert.equal(st.shares.length, 1);

      const got = await B.call('kaona:lan-link-receive', { url: made.url });
      assert.deepEqual(got, { ok: true, via: 'lan', destDir: dest });
      assert.equal(B.boxes.length, 2, 'the link question, then the file question: never twice');
      assert.match(B.boxes[1].message, /notes\.txt/);
      assert.deepEqual(fs.readFileSync(path.join(dest, 'notes.txt')), fs.readFileSync(src));

      // the sender stops answering once the share is closed
      await A.call('kaona:lan-share-close', { key: st.shares[0].key });
      assert.equal((await A.call('kaona:lan-status')).shares.length, 0);
    } finally {
      await A.ctl.shutdown();
      await B.ctl.shutdown();
    }
  })
);

test(
  'the pairing link copied by the app is removed from the clipboard when pairing is cancelled',
  { skip: hasLan ? false : 'no private network interface on this machine' },
  async () => {
    const h = harness();
    try {
      const started = await h.call('kaona:lan-pair-start', { mode: 'qr' });
      assert.ok(started, 'a pairing window opens');
      assert.deepEqual(await h.call('kaona:lan-pair-copy', {}), { ok: true });
      const copied = h.clipboard();
      assert.ok(copied.length > 20, 'the pairing link is on the clipboard');
      await h.call('kaona:lan-pair-cancel', {});
      assert.equal(h.clipboard(), '', 'and gone once the window ends');

      // something the person copied afterwards is left alone
      await h.call('kaona:lan-pair-start', { mode: 'qr' });
      await h.call('kaona:lan-pair-copy', {});
      h.setClipboard('something else');
      await h.call('kaona:lan-pair-cancel', {});
      assert.equal(h.clipboard(), 'something else');
    } finally {
      await h.ctl.shutdown();
    }
  }
);
