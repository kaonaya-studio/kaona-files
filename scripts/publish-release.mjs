// Publishes the Kaona Files desktop installers of the current version to kaona-api (app "pdf"),
// with their Ed25519 signatures, then updates the manifest. Same flow as Kaona Capture.
//
//   node scripts/publish-release.mjs --dry-run   show what would be sent, send nothing
//   node scripts/publish-release.mjs             upload installers + .sig, then the manifest
//   node scripts/publish-release.mjs --only darwin-aarch64   only the Mac (Windows/Linux kept)
//
// Platforms: windows-x86_64 (.exe), linux-x86_64 (AppImage), linux-x86_64-deb (.deb),
// darwin-aarch64 (.dmg, else .zip). Only the files present in release/ are sent.
// Address and token: scripts/publish-endpoint.mjs. KAONA_API_ADMIN_URL (or the file named by
// KAONA_API_ADMIN_URL_FILE) takes every PUT; without it, the public address (KAONA_API_URL).
// Token: KAONA_UPDATES_TOKEN_FILES (or its _FILE), then the shared names, with a warning (never printed).
// Files over 95 MB are refused by the public address: they go through SSH instead
// (resolveSshUpload: KAONA_UPLOAD_SSH_HOST and KAONA_UPLOAD_SSH_API, no default), the token going
// through stdin. KAONA_UPLOAD_VIA=ssh or =direct forces one way.
// Platforms not sent (the browser extensions, macOS) keep what the manifest already has.
// Nothing is sent unless every installer carries a valid .sig of this version
// (scripts/sign-update.mjs --verify): from 2.4.5 on, the app refuses unsigned updates.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describeTarget, isDryRun, missingTokenMessage, resolvePublishTarget, resolveSshUpload, resolveUpdatesToken, sharedTokenWarning } from './publish-endpoint.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Local settings (ignored by git): KAONA_API_URL and the like.
for (const name of ['.env', '.env.local']) {
  try {
    process.loadEnvFile(path.join(root, name));
  } catch {
    /* file absent */
  }
}
const releaseDir = path.join(root, 'release');
const APP = 'pdf';
let TARGET;
try {
  TARGET = resolvePublishTarget(process.env, { legacyVar: 'KAONA_API_URL' });
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
const API_BASE = TARGET.base;
const DIRECT_LIMIT = 95 * 1024 * 1024;
const dryRun = isDryRun(process.argv.slice(2), process.env);
// --only darwin-aarch64[,linux-x86_64,...]: send just those platforms (the others stay as published)
const onlyIdx = process.argv.indexOf('--only');
const only = onlyIdx > 0 && process.argv[onlyIdx + 1] ? process.argv[onlyIdx + 1].split(',').map((s) => s.trim()) : null;
const TOKEN_INFO = resolveUpdatesToken(process.env);
const TOKEN = TOKEN_INFO.token;
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;

function sha256File(file) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(1024 * 1024);
  try {
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) hash.update(buf.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

// Local build name -> published name (kaona-api convention: KaonaFiles_<v>_<platform>.<ext>)
function candidates() {
  const list = [
    { platforms: ['windows-x86_64'], local: `Kaona Files_${version}_x64-setup.exe`, remote: `KaonaFiles_${version}_windows-x86_64.exe` },
    // linux-x86_64 is what an AppImage install (and any client without ?bundle=) is offered
    { platforms: ['linux-x86_64'], local: `Kaona Files_${version}_linux-x86_64.AppImage`, remote: `KaonaFiles_${version}_linux-x86_64.AppImage` },
    { platforms: ['linux-x86_64-deb'], local: `Kaona Files_${version}_linux-amd64.deb`, remote: `KaonaFiles_${version}_linux-x86_64.deb` },
    // macOS Apple Silicon (scripts/sign-notarize-macos.sh). The app hands the download to
    // shell.openPath: a dmg opens the usual "drag to Applications" window, so it is preferred;
    // the zip is only the fallback when the Mac built no dmg (NO_DMG=1).
    ...['dmg', 'zip'].map((ext) => ({
      platforms: ['darwin-aarch64'],
      local: `Kaona Files_${version}_darwin-aarch64.${ext}`,
      remote: `KaonaFiles_${version}_darwin-aarch64.${ext}`,
    })),
  ];
  const seen = new Set();
  return list
    .map((c) => ({ ...c, localPath: path.join(releaseDir, c.local) }))
    .filter((c) => fs.existsSync(c.localPath))
    .filter((c) => !only || c.platforms.some((p) => only.includes(p)))
    .filter((c) => {
      const key = c.platforms.join(',');
      if (seen.has(key)) return false; // one file per platform (first found wins)
      seen.add(key);
      return true;
    });
}

function uploadViaSsh(ssh, localPath, remoteName) {
  const remote = `/tmp/kaona-update-${process.pid}-${remoteName.replace(/[^A-Za-z0-9._-]/g, '_')}`;
  const scp = spawnSync('scp', ['-q', localPath, `${ssh.host}:${remote}`], { stdio: 'inherit' });
  if (scp.status !== 0) throw new Error(`scp vers ${ssh.host} impossible`);
  const url = `${ssh.api}/v1/updates/${APP}/files/${encodeURIComponent(remoteName)}`;
  const put = spawnSync('ssh', [ssh.host, `curl -sS -f -X PUT -H @- --data-binary @'${remote}' '${url}'; s=$?; rm -f '${remote}'; exit $s`], {
    input: `Authorization: Bearer ${TOKEN}\n`,
    encoding: 'utf8',
  });
  if (put.status !== 0) throw new Error(`Envoi par SSH refusé : ${((put.stdout || '') + (put.stderr || '')).slice(0, 300)}`);
  return JSON.parse(put.stdout);
}

async function uploadDirect(localPath, remoteName) {
  const res = await fetch(`${API_BASE}/v1/updates/${APP}/files/${encodeURIComponent(remoteName)}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/octet-stream' },
    body: fs.readFileSync(localPath),
  });
  if (!res.ok) throw new Error(`Envoi refusé (${res.status}) : ${await res.text()}`);
  return res.json();
}

const items = candidates();
if (!items.length) {
  console.error(`Aucun installeur Kaona Files ${version} dans release/.`);
  process.exit(1);
}
const verify = spawnSync(process.execPath, [path.join(root, 'scripts', 'sign-update.mjs'), '--verify', ...items.map((i) => i.localPath)], { encoding: 'utf8' });
if (verify.status !== 0) {
  console.error(verify.stdout + verify.stderr);
  console.error('Signature .sig absente ou invalide : rien n’est envoyé (npm run sign:update).');
  process.exit(1);
}
if (process.env.KAONA_UPLOAD_VIA && !['ssh', 'direct'].includes(process.env.KAONA_UPLOAD_VIA)) {
  console.error("KAONA_UPLOAD_VIA : « ssh » ou « direct ». Rien n'a été publié.");
  process.exit(1);
}
for (const item of items) {
  item.via = process.env.KAONA_UPLOAD_VIA || (fs.statSync(item.localPath).size > DIRECT_LIMIT ? 'ssh' : 'direct');
}
let SSH = null;
if (dryRun) {
  for (const line of describeTarget(APP, TARGET, TOKEN_INFO)) console.log(line);
} else {
  if (!TOKEN) {
    console.error(missingTokenMessage('files'));
    process.exit(1);
  }
  if (items.some((item) => item.via === 'ssh')) {
    // The SSH settings are checked before anything is sent.
    try {
      SSH = resolveSshUpload(process.env);
    } catch (err) {
      console.error(err.message);
      process.exit(1);
    }
  }
  if (TARGET.via === 'admin') {
    // The admin address must answer before anything is sent: no half-published release.
    const ok = await fetch(`${API_BASE}/healthz`, { signal: AbortSignal.timeout(10000) }).then((r) => r.ok, () => false);
    if (!ok) {
      console.error(`Adresse admin injoignable : ${API_BASE}/healthz. Rien n'a été publié.`);
      process.exit(1);
    }
  }
  const warning = sharedTokenWarning('files', TOKEN_INFO);
  if (warning) console.warn(warning);
  console.log(`Publication sur ${API_BASE} (${TARGET.via === 'admin' ? 'KAONA_API_ADMIN_URL' : 'adresse publique'}), jeton : ${TOKEN_INFO.source}`);
}

const platforms = {};
for (const item of items) {
  const sha256 = sha256File(item.localPath);
  const size = fs.statSync(item.localPath).size;
  const via = item.via;
  console.log(`${dryRun ? '[dry-run] ' : ''}${item.remote}  ${(size / 1048576).toFixed(1)} Mo  sha256:${sha256}  (${via}) + .sig → ${item.platforms.join(', ')}`);
  if (!dryRun) {
    const up = via === 'ssh' ? uploadViaSsh(SSH, item.localPath, item.remote) : await uploadDirect(item.localPath, item.remote);
    if (up.sha256 && up.sha256 !== sha256) throw new Error(`Empreinte différente côté serveur : ${up.sha256}`);
    await uploadDirect(`${item.localPath}.sig`, `${item.remote}.sig`);
    console.log('  ✓ installeur et .sig envoyés');
  }
  for (const key of item.platforms) platforms[key] = { file: item.remote, signature: `sha256:${sha256}` };
}

const manifest = {
  version,
  pub_date: new Date().toISOString(),
  // 3–4 short bullets, one per line: the update screen shows at most 4.
  notes:
    process.env.KAONA_RELEASE_NOTES ||
    [
      '- Correctifs et améliorations de sécurité',
      '- Corrections diverses et meilleure stabilité',
    ].join('\n'),
  platforms,
};
if (dryRun) {
  console.log('[dry-run] manifeste :', JSON.stringify(manifest, null, 2));
  process.exit(0);
}
const res = await fetch(`${API_BASE}/v1/updates/${APP}/manifest`, {
  method: 'PUT',
  headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(manifest),
});
if (!res.ok) throw new Error(`Manifeste refusé (${res.status}) : ${await res.text()}`);
console.log(`✓ Manifeste ${APP} ${version} publié (${Object.keys(platforms).join(', ')})`);
