// node --test tests/publish-endpoint.test.mjs: the address scripts/publish-release.mjs chooses.
// Same cases as kaona-capture/scripts/publish-endpoint.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  parseAdminUrl,
  resolvePublishTarget,
  resolveUpdatesToken,
  resolveSshUpload,
  appTokenNames,
  sharedTokenWarning,
  missingTokenMessage,
  isDryRun,
  describeTarget,
} from "../scripts/publish-endpoint.mjs";

const ADMIN = "https://admin.example.net";
const PUBLIC_API = "https://api.example.com";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// No file of the machine running the tests may decide a result.
const noFile = () => "";
const files = (map) => (file) => map[path.basename(file)] || "";
const target = (env, options) => resolvePublishTarget({ KAONA_API_URL: PUBLIC_API, ...env }, { readFile: noFile, ...options });

test("without KAONA_API_ADMIN_URL: public address, as before", () => {
  assert.deepEqual(target({}), { base: PUBLIC_API, via: "public", readBase: PUBLIC_API });
  assert.equal(target({ KAONA_API_ADMIN_URL: "" }).via, "public", "empty = unset");
  assert.equal(target({ KAONA_API_ADMIN_URL: "   " }).via, "public", "blank = unset");
});

test("the old public-address variables still apply", () => {
  assert.equal(target({ KAONA_API_URL: "https://x.example/" }).base, "https://x.example");
  assert.equal(target({ KAONA_API: "https://y.example" }, { legacyVar: "KAONA_API" }).base, "https://y.example");
  assert.equal(target({ KAONA_API: "https://y.example" }).base, PUBLIC_API, "each script its own variable");
});

test("KAONA_API_ADMIN_URL set: every PUT goes to the admin address, reads stay public", () => {
  const t = target({ KAONA_API_ADMIN_URL: ADMIN, KAONA_API_URL: "https://x.example" });
  assert.deepEqual(t, { base: ADMIN, via: "admin", readBase: "https://x.example" });
  assert.equal(target({ KAONA_API_ADMIN_URL: `${ADMIN}/` }).base, ADMIN, "trailing slash removed");
  assert.equal(target({ KAONA_API_ADMIN_URL: ` ${ADMIN} ` }).base, ADMIN, "spaces trimmed");
  assert.equal(parseAdminUrl("http://127.0.0.1:8443"), "http://127.0.0.1:8443", "http allowed on loopback only");
  assert.equal(parseAdminUrl("http://localhost:8443/"), "http://localhost:8443");
});

test("an unusable admin address is refused, never replaced by the public address", () => {
  for (const bad of [
    "http://admin.example.net", // token in clear text on the network
    "https://user:pass@admin.example.net",
    "https://admin.example.net/v1/updates",
    "https://admin.example.net/?x=1",
    "ftp://admin.example.net",
    "admin-host:8443",
    "pas une adresse",
  ]) {
    assert.throws(() => target({ KAONA_API_ADMIN_URL: bad }), /KAONA_API_ADMIN_URL/, bad);
  }
});

test("admin address: the variable first, then the file named by KAONA_API_ADMIN_URL_FILE", () => {
  const readFile = files({ "admin-url.txt": `﻿${ADMIN}\r\n` });
  const fileEnv = { KAONA_API_ADMIN_URL_FILE: "/secrets/admin-url.txt" };
  assert.deepEqual(resolvePublishTarget({ KAONA_API_URL: PUBLIC_API, ...fileEnv }, { readFile }), { base: ADMIN, via: "admin", readBase: PUBLIC_API });
  assert.equal(resolvePublishTarget({ KAONA_API_URL: PUBLIC_API, ...fileEnv, KAONA_API_ADMIN_URL: "http://127.0.0.1:8443" }, { readFile }).base, "http://127.0.0.1:8443");
  assert.throws(() => resolvePublishTarget({ KAONA_API_URL: PUBLIC_API, ...fileEnv }, { readFile: files({ "admin-url.txt": "admin-host:8443" }) }), /KAONA_API_ADMIN_URL/);
  let read = 0;
  assert.equal(resolvePublishTarget({ KAONA_API_URL: PUBLIC_API }, { readFile: () => (read++, ADMIN) }).via, "public", "no file by default");
  assert.equal(read, 0, "nothing read without KAONA_API_ADMIN_URL_FILE");
});

const FILE_ENV = { KAONA_UPDATES_TOKEN_FILES_FILE: "/secrets/own.txt", KAONA_UPDATES_TOKEN_FILE: "/secrets/common.txt" };

test("token: the app's own one (variable, then file) before any shared name", () => {
  const env = { ...FILE_ENV, KAONA_UPDATES_TOKEN_FILES: "own-env", KAONA_UPDATES_TOKEN: "common", UPDATES_TOKEN: "global" };
  const readFile = files({ "own.txt": " own-file \n", "common.txt": "common-file" });
  const pick = (e, options) => resolveUpdatesToken(e, { readFile, ...options });
  assert.equal(appTokenNames("files").fileVar, "KAONA_UPDATES_TOKEN_FILES_FILE");
  assert.deepEqual(pick(env), { token: "own-env", source: "KAONA_UPDATES_TOKEN_FILES", shared: false });
  assert.deepEqual(pick({ ...env, KAONA_UPDATES_TOKEN_FILES: "  " }), { token: "own-file", source: "/secrets/own.txt", shared: false });
  assert.equal(pick(env, { app: "wheel" }).token, "common", "never another app's token");
});

test("token: shared names as a fallback, flagged", () => {
  const readFile = files({ "common.txt": " common-file \n", "own.txt": "own-file" });
  const pick = (env) => resolveUpdatesToken({ KAONA_UPDATES_TOKEN_FILE: FILE_ENV.KAONA_UPDATES_TOKEN_FILE, ...env }, { readFile });
  assert.deepEqual(pick({ KAONA_UPDATES_TOKEN: "common", UPDATES_TOKEN: "global" }), { token: "common", source: "KAONA_UPDATES_TOKEN", shared: true });
  assert.deepEqual(pick({ UPDATES_TOKEN: "global" }), { token: "global", source: "UPDATES_TOKEN", shared: true });
  assert.equal(pick({}).token, "common-file");
  assert.equal(pick({}).shared, true);
  assert.deepEqual(resolveUpdatesToken({}, { readFile: noFile }), { token: "", source: "", shared: false });
  let read = 0;
  assert.equal(resolveUpdatesToken({}, { readFile: () => (read++, "x") }).token, "", "no file by default");
  assert.equal(read, 0, "nothing read without a *_FILE variable");
});

test("SSH route: both variables required, no default, values checked", () => {
  assert.throws(() => resolveSshUpload({}), /KAONA_UPLOAD_SSH_HOST et KAONA_UPLOAD_SSH_API/);
  assert.throws(() => resolveSshUpload({ KAONA_UPLOAD_SSH_HOST: "build-host" }), /KAONA_UPLOAD_SSH_API/);
  assert.deepEqual(resolveSshUpload({ KAONA_UPLOAD_SSH_HOST: " build-host ", KAONA_UPLOAD_SSH_API: "http://127.0.0.1:8080/" }), {
    host: "build-host",
    api: "http://127.0.0.1:8080",
  });
  for (const host of ["-oProxyCommand=x", "a b", "h;rm"]) {
    assert.throws(() => resolveSshUpload({ KAONA_UPLOAD_SSH_HOST: host, KAONA_UPLOAD_SSH_API: "http://127.0.0.1:8080" }), /KAONA_UPLOAD_SSH_HOST/, host);
  }
  for (const api of ["ftp://x", "http://x/path", "http://u:p@x", "pas une adresse", "http://x/?q=1"]) {
    assert.throws(() => resolveSshUpload({ KAONA_UPLOAD_SSH_HOST: "h", KAONA_UPLOAD_SSH_API: api }), /KAONA_UPLOAD_SSH_API/, api);
  }
});

test("shared token warning: names what to set, never the token", () => {
  const secret = "s".repeat(40);
  const info = resolveUpdatesToken({ UPDATES_TOKEN: secret }, { readFile: noFile });
  const warning = sharedTokenWarning("files", info);
  assert.match(warning, /UPDATES_TOKEN\).*KAONA_UPDATES_TOKEN_FILES/);
  assert.ok(!warning.includes(secret));
  assert.equal(sharedTokenWarning("files", resolveUpdatesToken({ KAONA_UPDATES_TOKEN_FILES: secret }, { readFile: noFile })), "");
  assert.match(missingTokenMessage("files"), /KAONA_UPDATES_TOKEN_FILES.*KAONA_UPDATES_TOKEN_FILES_FILE/);
});

test("dry run: flag or variable, and the token never appears in the output", () => {
  assert.equal(isDryRun(["--dry-run"], {}), true);
  assert.equal(isDryRun([], { KAONA_DRY_RUN: "1" }), true);
  assert.equal(isDryRun(["pdf"], {}), false);
  const secret = "s".repeat(40);
  const out = describeTarget("pdf", target({ KAONA_API_ADMIN_URL: ADMIN }), { token: secret, source: "KAONA_UPDATES_TOKEN_FILES", shared: false }).join("\n");
  assert.match(out, /admin\.example\.net\/v1\/updates\/pdf\//);
  assert.ok(!out.includes(secret));
});

test("publish-release.mjs sends installer, .sig and manifest to the same chosen address", () => {
  const src = fs.readFileSync(path.join(root, "scripts", "publish-release.mjs"), "utf8");
  assert.match(src, /resolvePublishTarget\(process\.env/);
  assert.match(src, /resolveUpdatesToken\(process\.env\)/);
  assert.doesNotMatch(src, /process\.env\.KAONA_API_URL/, "no address read beside the module");
  assert.equal((src.match(/fetch\(`\$\{API_BASE\}\/v1\/updates\/\$\{APP\}/g) || []).length, 2, "files (+ .sig) and manifest");
  assert.match(src, /sharedTokenWarning\('files', TOKEN_INFO\)/, "shared token flagged in a real publication too");
  assert.match(src, /resolveSshUpload\(process\.env\)/, "SSH route from the variables only");
  assert.match(src, /\/healthz/, "admin address checked before anything is sent");
});

test("the publication and signing files describe usage only, no infrastructure or personal path", () => {
  const files = ["scripts/publish-endpoint.mjs", "scripts/publish-release.mjs", "scripts/sign-update.mjs", "scripts/sign-notarize-macos.sh"];
  const banned = /tailnet|tailscale|cloudflare|\bnas\b|\.tauri|\.kaona-secrets|127\.0\.0\.1:\d/i;
  for (const file of files) {
    const text = fs.readFileSync(path.join(root, file), "utf8");
    assert.doesNotMatch(text, banned, file);
    // Update keys and tokens come from variables only (the App Store Connect key keeps Apple's own folder).
    assert.doesNotMatch(text, file.endsWith(".sh") ? /\$HOME\/\.(?!appstoreconnect\/)/ : /homedir/, file);
  }
});

test("without a public address the script stops, it has no default", () => {
  assert.throws(() => resolvePublishTarget({}, { readFile: noFile }), /KAONA_API_URL/);
  assert.throws(() => resolvePublishTarget({ KAONA_API_URL: "  " }, { readFile: noFile }), /KAONA_API_URL/);
});
