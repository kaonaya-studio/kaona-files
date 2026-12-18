// Kaona ID in Kaona Files: the app's own session, opened by
// "Sign in with your browser" (electron/kaona-browser-signin.cjs).
//
// - The session token stays in this process. The window only ever gets the account's e-mail,
//   handle and admin flag, the code to show while waiting, and an error reason.
// - On disk, the token is written only sealed by the system keystore (safeStorage: DPAPI,
//   Keychain, libsecret). Without a real keystore (or Linux "basic_text"), the session is kept
//   in memory only and asked again at the next launch: never a clear-text token on disk.
// - Kaona Files never reads the session file or the database of another Kaona app.
// - Sign-out closes the session on the server (/v1/auth/logout), then deletes it here, and says
//   when the server could not be reached.
// - At launch a stored session is read from disk only; /v1/auth/me is asked once the app has
//   settled (STARTUP_SETTLE_MS), or at once when the person opens the account settings.
//
// Electron, the network and the timers are injected, so this module is tested without them.

const fs = require("node:fs");
const path = require("node:path");
const { createBrowserSignIn } = require("./kaona-browser-signin.cjs");

const SESSION_FILE = "kaona-files-session.json";
const SEALED_MARKER = "kaona-files-sealed-v1";
// Automatic requests wait for the app to finish opening, staggered within the first 30 seconds.
const STARTUP_SETTLE_MS = 20 * 1000;
const REQUEST_TIMEOUT_MS = 10000;
const MAX_RESPONSE_BYTES = 256 * 1024;

/** kaona-api sends `expiresAt` in milliseconds; a date string is accepted too. */
function expiryMs(value) {
  const ms = typeof value === "number" ? value : Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/** Only `true` counts: kaona-api's /v1/auth/me sends `isAdmin`, anything else is a standard user. */
function readIsAdmin(me) {
  if (!me || typeof me !== "object") return false;
  return me.isAdmin === true || Boolean(me.user && me.user.isAdmin === true);
}

function publicUser(user) {
  if (!user || typeof user !== "object") return null;
  return {
    email: typeof user.email === "string" ? user.email.slice(0, 200) : "",
    handle: typeof user.handle === "string" ? user.handle.slice(0, 80) : "",
  };
}

async function canEncrypt(safeStorage, platform = process.platform) {
  try {
    if (!safeStorage) return false;
    const available =
      typeof safeStorage.isAsyncEncryptionAvailable === "function"
        ? await safeStorage.isAsyncEncryptionAvailable()
        : typeof safeStorage.isEncryptionAvailable === "function" && safeStorage.isEncryptionAvailable();
    if (!available) return false;
    if (platform === "linux" && typeof safeStorage.getSelectedStorageBackend === "function") {
      const backend = safeStorage.getSelectedStorageBackend();
      if (backend === "basic_text" || backend === "unknown") return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function seal(value, safeStorage) {
  const text = JSON.stringify(value);
  const enc =
    typeof safeStorage.encryptStringAsync === "function"
      ? await safeStorage.encryptStringAsync(text)
      : safeStorage.encryptString(text);
  return JSON.stringify({ [SEALED_MARKER]: Buffer.from(enc).toString("base64") });
}

/** The stored session, or null. A file that is not sealed is never trusted (and is removed). */
async function unseal(raw, safeStorage) {
  let parsed;
  try {
    parsed = JSON.parse(String(raw));
  } catch {
    return { value: null, discard: true };
  }
  if (!parsed || typeof parsed !== "object" || typeof parsed[SEALED_MARKER] !== "string") {
    return { value: null, discard: true };
  }
  try {
    const buf = Buffer.from(parsed[SEALED_MARKER], "base64");
    const out =
      typeof safeStorage.decryptStringAsync === "function"
        ? await safeStorage.decryptStringAsync(buf)
        : { result: safeStorage.decryptString(buf), shouldReEncrypt: false };
    return { value: JSON.parse(out.result), reseal: Boolean(out.shouldReEncrypt) };
  } catch {
    // Another keystore (profile copied to another account or machine): unreadable, left alone.
    return { value: null, discard: false };
  }
}

/**
 * @param {object} deps
 * @param {string} deps.userDataDir
 * @param {object} deps.safeStorage  Electron's safeStorage
 * @param {string} deps.apiBase  kaona-api, https only
 * @param {string} [deps.approvePage]  "host/path" of the browser approval page; empty: browser sign-in unavailable
 * @param {typeof fetch} [deps.fetchImpl]
 * @param {(url: string) => Promise<unknown>} deps.openExternal
 * @param {() => string} deps.deviceName
 * @param {() => void} deps.onChange
 */
function createKaonaAccount({
  userDataDir,
  safeStorage,
  apiBase,
  approvePage = "",
  fetchImpl = globalThis.fetch,
  openExternal,
  deviceName,
  onChange = () => {},
  now = Date.now,
  platform = process.platform,
  startupSettleMs = STARTUP_SETTLE_MS,
  signInTimers,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  const base = typeof apiBase === "string" && /^https:\/\//i.test(apiBase) ? apiBase.replace(/\/+$/, "") : "";
  const sessionFile = path.join(userDataDir, SESSION_FILE);
  const autoNetworkAllowedAt = now() + startupSettleMs;

  // { token, user: {email, handle}, expiresAt, isAdmin }
  let session = null;
  let persisted = false; // the session is sealed on disk (false: memory only)
  let lastSignOut = null; // { revoked } of the last sign-out, for the window
  let refreshTimer = null;
  let writes = Promise.resolve();

  const ANONYMOUS = Symbol("anonymous");

  async function request(method, route, body, tokenOverride) {
    if (!base) {
      const err = new Error("Kaona ID unavailable (HTTPS API required)");
      err.status = 0;
      throw err;
    }
    const headers = { Accept: "application/json" };
    const tok = tokenOverride === ANONYMOUS ? null : tokenOverride || (session && session.token);
    if (tok) headers.Authorization = `Bearer ${tok}`;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const ctrl = new AbortController();
    // A real timer: the injected ones schedule the delayed /v1/auth/me only.
    const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
    if (typeof timer.unref === "function") timer.unref();
    try {
      const res = await fetchImpl(`${base}${route}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
        redirect: "error",
      });
      const text = await res.text();
      if (text.length > MAX_RESPONSE_BYTES) {
        const err = new Error("response too large");
        err.status = 0;
        throw err;
      }
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        data = null;
      }
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  function queueWrite(task) {
    writes = writes.then(task).catch(() => {});
    return writes;
  }

  function saveSession() {
    const snapshot = session ? { ...session } : null;
    return queueWrite(async () => {
      if (!snapshot) {
        persisted = false;
        if (fs.existsSync(sessionFile)) fs.unlinkSync(sessionFile);
        return;
      }
      if (!(await canEncrypt(safeStorage, platform))) {
        // Memory only: never a clear-text token on disk. A former file goes too.
        persisted = false;
        if (fs.existsSync(sessionFile)) fs.unlinkSync(sessionFile);
        return;
      }
      fs.writeFileSync(sessionFile, await seal(snapshot, safeStorage), { encoding: "utf8", mode: 0o600 });
      persisted = true;
    });
  }

  function getState() {
    const signIn = browserSignIn.getState();
    return {
      available: Boolean(base),
      signedIn: Boolean(session && session.token),
      user: session ? session.user : null,
      isAdmin: Boolean(session && session.isAdmin === true),
      persisted: Boolean(session && persisted),
      lastSignOut,
      // Code, approval page and error reason only: never a token (poll or session).
      browserSignIn: signIn.browserSignIn,
      browserSignInError: signIn.browserSignInError,
    };
  }

  function emit() {
    try {
      onChange(getState());
    } catch {}
  }

  /** Closes a session on the server. false: it could not be reached. */
  async function revokeToken(token) {
    try {
      await request("POST", "/v1/auth/logout", {}, token);
      return true;
    } catch (err) {
      return Boolean(err && err.status === 401); // already closed
    }
  }

  async function adopt(res) {
    const previous = session && session.token;
    session = {
      token: res.token,
      user: publicUser(res.user),
      expiresAt: expiryMs(res.expiresAt),
      isAdmin: readIsAdmin(res),
    };
    lastSignOut = null;
    await saveSession();
    emit();
    if (previous && previous !== res.token) revokeToken(previous);
    // The person just acted: the account's details (admin flag) can be asked at once.
    refresh().catch(() => {});
  }

  const browserSignIn = createBrowserSignIn({
    // Never with the stored session: the code is asked for and polled anonymously.
    request: (method, route, body) => request(method, route, body, ANONYMOUS),
    openExternal: async (url) => {
      if (typeof openExternal !== "function") throw new Error("no browser");
      await openExternal(url);
    },
    deviceName: () => deviceName(),
    approvePage,
    onSession: (res) => adopt(res),
    revoke: (token) => revokeToken(token),
    onChange: () => emit(),
    now,
    ...(signInTimers || {}),
  });

  /** Reads the sealed session from disk. No network. */
  async function load() {
    try {
      if (!fs.existsSync(sessionFile)) return getState();
      const raw = fs.readFileSync(sessionFile, "utf8");
      if (!(await canEncrypt(safeStorage, platform))) return getState();
      const { value, discard, reseal } = await unseal(raw, safeStorage);
      if (discard) {
        try {
          fs.unlinkSync(sessionFile);
        } catch {}
        return getState();
      }
      const expires = value ? expiryMs(value.expiresAt) : null;
      if (value && typeof value.token === "string" && value.token.length > 10 && (expires === null || expires > now())) {
        if (!session) {
          session = {
            token: value.token,
            user: publicUser(value.user),
            expiresAt: expires,
            isAdmin: value.isAdmin === true,
          };
          persisted = true;
          if (reseal) saveSession();
          emit();
        }
      } else if (value) {
        await saveSessionDelete();
      }
    } catch {}
    scheduleAutoRefresh();
    return getState();
  }

  function saveSessionDelete() {
    return queueWrite(async () => {
      if (fs.existsSync(sessionFile)) fs.unlinkSync(sessionFile);
    });
  }

  function scheduleAutoRefresh() {
    if (refreshTimer || !session) return;
    const wait = Math.max(0, autoNetworkAllowedAt - now());
    refreshTimer = setTimer(() => {
      refreshTimer = null;
      refresh().catch(() => {});
    }, wait);
    if (refreshTimer && typeof refreshTimer.unref === "function") refreshTimer.unref();
  }

  /**
   * Asks /v1/auth/me: the account's details and admin flag. Only a 401 ends the session here;
   * a timeout or the server restarting keeps it.
   */
  async function refresh() {
    const current = session;
    if (!current || !current.token) return getState();
    let me;
    try {
      me = await request("GET", "/v1/auth/me", undefined, current.token);
    } catch (err) {
      if (session === current && err && err.status === 401) {
        session = null;
        await saveSession();
        emit();
      }
      return getState();
    }
    if (session !== current) return getState();
    const user = publicUser(me && me.user) || current.user;
    const isAdmin = readIsAdmin(me);
    const sessionInfo = me && me.session;
    const expiresAt = sessionInfo ? expiryMs(sessionInfo.expiresAt) : current.expiresAt;
    session = { ...current, user, isAdmin, expiresAt: expiresAt ?? current.expiresAt };
    await saveSession();
    emit();
    return getState();
  }

  async function signOut() {
    const oldToken = session && session.token;
    session = null;
    browserSignIn.cancel();
    if (refreshTimer) clearTimer(refreshTimer);
    refreshTimer = null;
    await saveSession();
    const revoked = oldToken ? await revokeToken(oldToken) : true;
    lastSignOut = { revoked };
    emit();
    return { ok: true, revoked, state: getState() };
  }

  function dispose() {
    browserSignIn.cancel();
    if (refreshTimer) clearTimer(refreshTimer);
    refreshTimer = null;
  }

  return {
    load,
    refresh,
    signOut,
    getState,
    dispose,
    startBrowserSignIn: (locale) => browserSignIn.start(locale),
    cancelBrowserSignIn: () => browserSignIn.cancel(),
    reopenBrowserSignIn: () => browserSignIn.reopen(),
    /** Resolves once the queued disk writes are done (tests). */
    flush: () => writes,
  };
}

module.exports = {
  SESSION_FILE,
  STARTUP_SETTLE_MS,
  createKaonaAccount,
  readIsAdmin,
  canEncrypt,
};
