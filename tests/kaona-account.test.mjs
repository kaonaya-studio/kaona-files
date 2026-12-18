// Kaona ID in Kaona Files: the browser sign-in flow (same module as Kaona Wheel,
// with app "kaona-files"), the session sealed by the system keystore, the sign-out that closes it
// on the server, and the admin flag. No network, no browser, no real timer: all are test doubles.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createBrowserSignIn, approvalUrl: buildApprovalUrl, CODE_TTL_MS, APP_ID } = require('../electron/kaona-browser-signin.cjs');

const PAGE = 'www.example.com/id/approve';
const approvalUrl = (code, locale) => buildApprovalUrl(code, locale, PAGE);
const { createKaonaAccount, readIsAdmin, SESSION_FILE } = require('../electron/kaona-account.cjs');

const CODE = 'ABCD-EFGH';
const POLL = 'poll_secret_0123456789abcdef0123456789';
const TOKEN = 'tok_files_browser_session_0123456789';
const USER = { id: 'u_1', email: 'someone@example.com', handle: 'someone' };
const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), { status });

function fakeTimers() {
  const list = [];
  return {
    setTimer: (fn, ms) => {
      const timer = { fn, ms, done: false };
      list.push(timer);
      return timer;
    },
    clearTimer: (timer) => {
      if (timer) timer.done = true;
    },
    pending: () => list.filter((t) => !t.done),
    async fire() {
      const waiting = list.filter((t) => !t.done);
      assert.equal(waiting.length, 1, 'exactly one poll waiting');
      waiting[0].done = true;
      await waiting[0].fn();
    },
  };
}

function harness(options = {}) {
  const timers = fakeTimers();
  const log = { requests: [], opened: [], sessions: [], revoked: [] };
  const polls = [];
  let clock = 1_000_000;
  const flow = createBrowserSignIn({
    request: async (_method, route, body) => {
      log.requests.push({ route, body });
      if (route === '/v1/auth/device-code') {
        return options.start ? options.start() : { code: CODE, pollToken: POLL, interval: 2 };
      }
      const next = polls.shift();
      return next ? next() : { pending: true };
    },
    openExternal: async (url) => {
      log.opened.push(url);
      if (options.open) await options.open();
    },
    deviceName: () => 'Kaona Files (test)',
    approvePage: PAGE,
    onSession: (res) => {
      log.sessions.push(res);
    },
    revoke: async (token) => {
      log.revoked.push(token);
    },
    onChange: () => {},
    now: () => clock,
    ...timers,
  });
  return { flow, timers, log, polls, advance: (ms) => (clock += ms) };
}

test('flux navigateur : app kaona-files, code affiché, pollToken jamais hors du processus', async () => {
  assert.equal(APP_ID, 'kaona-files');
  assert.equal(approvalUrl(CODE, 'en'), 'https://www.example.com/id/approve#code=ABCD-EFGH');
  assert.equal(approvalUrl(CODE, 'fr'), 'https://www.example.com/id/approve?lang=fr#code=ABCD-EFGH');

  const h = harness();
  assert.deepEqual(await h.flow.start('en'), { ok: true });
  assert.deepEqual(h.log.requests[0], {
    route: '/v1/auth/device-code',
    body: { device: 'Kaona Files (test)', app: 'kaona-files' },
  });
  assert.deepEqual(h.log.opened, [approvalUrl(CODE, 'en')]);
  assert.ok(!h.log.opened[0].includes(POLL), 'poll token never in the URL');
  const state = h.flow.getState();
  assert.deepEqual(state.browserSignIn, { code: CODE, page: PAGE, browserOpened: true });
  assert.ok(!JSON.stringify(state).includes(POLL), 'poll token never sent to the window');
  await h.timers.fire();
  assert.deepEqual(h.log.requests[1], { route: '/v1/auth/device-code/poll', body: { pollToken: POLL } });
  h.polls.push(() => ({ token: TOKEN, user: USER, expiresAt: 2_000_000 }));
  await h.timers.fire();
  assert.equal(h.log.sessions.length, 1);
  assert.equal(h.timers.pending().length, 0);
});

test('flux navigateur : annulation pendant un sondage, la session orpheline est révoquée', async () => {
  const h = harness();
  await h.flow.start('en');
  let release = () => {};
  h.polls.push(() => new Promise((r) => (release = r)));
  const inFlight = h.timers.fire();
  h.flow.cancel();
  release({ token: TOKEN, user: USER });
  await inFlight;
  assert.deepEqual(h.log.sessions, []);
  assert.deepEqual(h.log.revoked, [TOKEN]);
});

test('flux navigateur : 429, 502 et délai ne coupent pas l’attente ; 410 et 5 min l’arrêtent', async () => {
  const h = harness();
  await h.flow.start('en');
  for (const failure of [new Error('timeout'), httpError(429), httpError(502)]) {
    h.polls.push(() => {
      throw failure;
    });
    await h.timers.fire();
    assert.ok(h.flow.getState().browserSignIn);
  }
  h.polls.push(() => {
    throw httpError(410);
  });
  await h.timers.fire();
  assert.deepEqual(h.flow.getState(), { browserSignIn: null, browserSignInError: 'expired' });

  const late = harness();
  await late.flow.start('en');
  late.advance(CODE_TTL_MS);
  await late.timers.fire();
  assert.equal(late.log.requests.length, 1, 'no request past five minutes');
});

test('flux navigateur : réponse douteuse du serveur, rien n’est ouvert', async () => {
  for (const [start, reason] of [
    [() => { throw new Error('offline'); }, 'unavailable'],
    [() => { throw httpError(429); }, 'rate_limited'],
    [() => ({ code: 'ABCD&calc.exe', pollToken: POLL }), 'unavailable'],
    [() => ({ code: CODE }), 'unavailable'],
  ]) {
    const h = harness({ start });
    assert.deepEqual(await h.flow.start('en'), { ok: false, error: reason });
    assert.deepEqual(h.log.opened, []);
  }
});

// ─── The account: sealed session, restore without network, sign-out ───

const fakeSafe = (available = true) => ({
  isEncryptionAvailable: () => available,
  encryptString: (s) => Buffer.from(Buffer.from(s, 'utf8').toString('base64').split('').reverse().join(''), 'utf8'),
  decryptString: (b) => Buffer.from(b.toString('utf8').split('').reverse().join(''), 'base64').toString('utf8'),
});

function fakeApi({ me = { user: USER }, meStatus = 200, logoutDown = false } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const route = new URL(url).pathname;
    calls.push({ method: init.method, route, auth: init.headers.Authorization || '', body: init.body ? JSON.parse(init.body) : undefined });
    const json = (value, status = 200) => new Response(JSON.stringify(value), { status });
    if (route === '/v1/auth/device-code') return json({ code: CODE, pollToken: POLL, interval: 2 });
    if (route === '/v1/auth/device-code/poll') return json({ token: TOKEN, user: USER, expiresAt: Date.now() + 86400000 });
    if (route === '/v1/auth/me') {
      if (meStatus === 'offline') throw new Error('offline');
      return json(meStatus === 200 ? me : { error: 'no' }, meStatus);
    }
    if (route === '/v1/auth/logout') return logoutDown ? json({ error: 'down' }, 502) : json({ ok: true });
    return json({}, 404);
  };
  return { calls, fetchImpl };
}

function makeAccount(dir, api, { safe = fakeSafe(), timers = fakeTimers(), signInTimers = fakeTimers(), platform = 'win32' } = {}) {
  const changes = [];
  const account = createKaonaAccount({
    userDataDir: dir,
    safeStorage: safe,
    apiBase: 'https://kaona-api.example',
    approvePage: PAGE,
    fetchImpl: api.fetchImpl,
    openExternal: async () => {},
    deviceName: () => 'Kaona Files (test)',
    onChange: (s) => changes.push(s),
    platform,
    signInTimers,
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });
  return { account, changes, timers, signInTimers };
}

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kf-account-'));

async function signIn(ctx) {
  await ctx.account.startBrowserSignIn('en');
  await ctx.signInTimers.fire();
  await ctx.account.flush();
}

test('compte : session reçue, scellée sur le disque, jamais de jeton vers la fenêtre', async () => {
  const dir = tmpDir();
  const api = fakeApi();
  const ctx = makeAccount(dir, api);
  await signIn(ctx);
  const state = ctx.account.getState();
  assert.equal(state.signedIn, true);
  assert.deepEqual(state.user, { email: USER.email, handle: USER.handle });
  assert.equal(state.persisted, true);
  const raw = fs.readFileSync(path.join(dir, SESSION_FILE), 'utf8');
  assert.ok(!raw.includes(TOKEN), 'token never in clear on disk');
  for (const s of [state, ...ctx.changes]) {
    assert.ok(!JSON.stringify(s).includes(TOKEN), 'token never in a state sent to the window');
    assert.ok(!JSON.stringify(s).includes(POLL));
  }
  assert.equal(api.calls[0].auth, '', 'the code is asked anonymously');
});

test('compte : sans trousseau système, la session reste en mémoire (aucun fichier en clair)', async () => {
  const dir = tmpDir();
  const ctx = makeAccount(dir, fakeApi(), { safe: fakeSafe(false) });
  await signIn(ctx);
  assert.equal(ctx.account.getState().signedIn, true);
  assert.equal(ctx.account.getState().persisted, false);
  assert.equal(fs.existsSync(path.join(dir, SESSION_FILE)), false);

  // Linux "basic_text" is a fixed key: treated as no keystore.
  const linux = { ...fakeSafe(true), getSelectedStorageBackend: () => 'basic_text' };
  const dir2 = tmpDir();
  const ctx2 = makeAccount(dir2, fakeApi(), { safe: linux, platform: 'linux' });
  await signIn(ctx2);
  assert.equal(fs.existsSync(path.join(dir2, SESSION_FILE)), false);
});

test('compte : au relancement, lecture du disque sans réseau ; /v1/auth/me plus tard, 401 seul déconnecte', async () => {
  const dir = tmpDir();
  await signIn(makeAccount(dir, fakeApi()));

  // Network error: the session stays.
  const offline = fakeApi({ meStatus: 'offline' });
  const a = makeAccount(dir, offline);
  await a.account.load();
  assert.equal(a.account.getState().signedIn, true);
  assert.equal(offline.calls.length, 0, 'no request at launch');
  assert.equal(a.timers.pending().length, 1, 'the check waits for the delay');
  await a.timers.fire();
  await a.account.flush();
  assert.equal(a.account.getState().signedIn, true, 'kept on a network error');

  // 401: the session is gone, here and on disk.
  const revoked = fakeApi({ meStatus: 401 });
  const b = makeAccount(dir, revoked);
  await b.account.load();
  await b.account.refresh();
  await b.account.flush();
  assert.equal(b.account.getState().signedIn, false);
  assert.equal(fs.existsSync(path.join(dir, SESSION_FILE)), false);
});

test('compte : un fichier de session en clair n’est jamais repris', async () => {
  const dir = tmpDir();
  fs.writeFileSync(path.join(dir, SESSION_FILE), JSON.stringify({ token: TOKEN, user: USER }));
  const ctx = makeAccount(dir, fakeApi());
  await ctx.account.load();
  assert.equal(ctx.account.getState().signedIn, false);
  assert.equal(fs.existsSync(path.join(dir, SESSION_FILE)), false);
});

test('compte : déconnexion révoque côté serveur, et dit quand le serveur était injoignable', async () => {
  const dir = tmpDir();
  const api = fakeApi();
  const ctx = makeAccount(dir, api);
  await signIn(ctx);
  const res = await ctx.account.signOut();
  await ctx.account.flush();
  assert.equal(res.revoked, true);
  const logout = api.calls.find((c) => c.route === '/v1/auth/logout');
  assert.equal(logout.auth, `Bearer ${TOKEN}`);
  assert.equal(fs.existsSync(path.join(dir, SESSION_FILE)), false);
  assert.deepEqual(ctx.account.getState().lastSignOut, { revoked: true });

  const dir2 = tmpDir();
  const down = fakeApi({ logoutDown: true });
  const ctx2 = makeAccount(dir2, down);
  await signIn(ctx2);
  const res2 = await ctx2.account.signOut();
  await ctx2.account.flush();
  assert.equal(res2.revoked, false);
  assert.equal(ctx2.account.getState().signedIn, false, 'signed out locally anyway');
  assert.equal(fs.existsSync(path.join(dir2, SESSION_FILE)), false);
});

test('compte : isAdmin lu strictement depuis /v1/auth/me', async () => {
  assert.equal(readIsAdmin({ isAdmin: true }), true);
  assert.equal(readIsAdmin({ user: { isAdmin: true } }), true);
  for (const v of [undefined, null, {}, { isAdmin: 'true' }, { isAdmin: 1 }, { user: { isAdmin: 'yes' } }]) {
    assert.equal(readIsAdmin(v), false);
  }
  const dir = tmpDir();
  const ctx = makeAccount(dir, fakeApi({ me: { user: USER, isAdmin: true } }));
  await signIn(ctx);
  await ctx.account.refresh();
  assert.equal(ctx.account.getState().isAdmin, true);
});

test('compte : API non HTTPS refusée', async () => {
  const account = createKaonaAccount({
    userDataDir: tmpDir(),
    safeStorage: fakeSafe(),
    apiBase: 'http://kaona-api.example',
    fetchImpl: async () => {
      throw new Error('must not be called');
    },
    openExternal: async () => {},
    deviceName: () => 'x',
  });
  assert.equal(account.getState().available, false);
  assert.deepEqual(await account.startBrowserSignIn('en'), { ok: false, error: 'unavailable' });
});
