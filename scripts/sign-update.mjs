// Signs Kaona Files installers for the in-app updater (Ed25519).
//
//   node scripts/sign-update.mjs                 every installer of the current version in release/
//   node scripts/sign-update.mjs <file> [...]    these files
//   node scripts/sign-update.mjs --verify <file> check an existing <file>.sig, no private key needed
//   node scripts/sign-update.mjs --optional      no key on this machine (CI): warn instead of failing
//
// For each installer it writes "<installer>.sig" (Ed25519 signature, 128 lowercase hex) and prints the
// sha256 to put in the update manifest (`signature: "sha256:<hex>"`). Upload the .sig next to
// the installer under the installer's PUBLISHED name + ".sig" (the app fetches <url>.sig).
// The signed payload is the one electron/main.cjs verifies (no file name: kaona-api renames
// installers on publication):
//   kaona-files-update:v2:version:<x.y.z>:sha256:<hex>   (suite scheme of Frame v2 / Wheel)
// Private key: the file named by KAONA_UPDATE_SIGNING_KEY (the offline suite key), no default.
// It is never printed. Each signature is checked against the public key embedded in main.cjs.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTEXT = 'kaona-files-update:v2';
const INSTALLER_EXT = /\.(exe|deb|AppImage|dmg|zip)$/i;

const args = process.argv.slice(2);
const verifyOnly = args.includes('--verify');
const optional = args.includes('--optional');
const files = args.filter((a) => !a.startsWith('--'));
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;

function embeddedPublicKey() {
  const src = fs.readFileSync(path.join(root, 'electron', 'main.cjs'), 'utf8');
  const m = /const UPDATE_SIGNING_PUBLIC_KEY_PEM = `([^`]*)`/.exec(src);
  if (!m || !m[1].includes('BEGIN PUBLIC KEY')) throw new Error('UPDATE_SIGNING_PUBLIC_KEY_PEM introuvable dans electron/main.cjs');
  return crypto.createPublicKey(m[1]);
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(file).on('data', (c) => hash.update(c)).on('error', reject).on('end', () => resolve(hash.digest('hex')));
  });
}

// Version in the file name when there is one ("Kaona Files_2.4.5_x64-setup.exe"), else package.json.
function versionOf(file) {
  const m = /[_-]v?(\d+\.\d+\.\d+)(?=[_.-])/.exec(path.basename(file));
  return m ? m[1] : version;
}

const payload = (ver, hex) => Buffer.from(`${CONTEXT}:version:${ver}:sha256:${hex}`, 'utf8');

function defaultInstallers() {
  const out = [];
  const walk = (dir, depth) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory() && depth < 1 && !/unpacked|stage/i.test(e.name)) walk(p, depth + 1);
      else if (e.isFile() && INSTALLER_EXT.test(e.name) && e.name.includes(version) && /Kaona[ -]Files/i.test(e.name) && !/Extension/i.test(e.name)) out.push(p);
    }
  };
  walk(path.join(root, 'release'), 0);
  return out;
}

const targets = files.length ? files.map((f) => path.resolve(f)) : defaultInstallers();
if (!targets.length) {
  console.error(`[sign-update] Aucun installeur Kaona Files ${version} dans release/.`);
  process.exit(optional ? 0 : 1);
}

const publicKey = embeddedPublicKey();
let privateKey = null;
if (!verifyOnly) {
  const keyPath = (process.env.KAONA_UPDATE_SIGNING_KEY || '').trim();
  if (!keyPath || !fs.existsSync(keyPath)) {
    const msg = `[sign-update] Clé privée absente (${keyPath ? 'fichier introuvable' : 'KAONA_UPDATE_SIGNING_KEY non défini'}) : installeurs NON signés pour la mise à jour intégrée.`;
    if (optional) {
      console.warn(msg);
      process.exit(0);
    }
    console.error(msg);
    process.exit(1);
  }
  privateKey = crypto.createPrivateKey(fs.readFileSync(keyPath));
  const probe = Buffer.from('kaona-files-key-check');
  if (!crypto.verify(null, probe, publicKey, crypto.sign(null, probe, privateKey))) {
    console.error('[sign-update] La clé privée ne correspond pas à UPDATE_SIGNING_PUBLIC_KEY_PEM de electron/main.cjs.');
    process.exit(1);
  }
}

let failed = false;
for (const file of targets) {
  const name = path.basename(file);
  const ver = versionOf(file);
  const hex = await sha256File(file);
  const data = payload(ver, hex);
  if (!verifyOnly) fs.writeFileSync(`${file}.sig`, crypto.sign(null, data, privateKey).toString('hex') + '\n');
  let ok = false;
  try {
    const sigHex = fs.readFileSync(`${file}.sig`, 'utf8').trim();
    ok = /^[a-f0-9]{128}$/.test(sigHex) && crypto.verify(null, data, publicKey, Buffer.from(sigHex, 'hex'));
  } catch {
    ok = false;
  }
  if (!ok) failed = true;
  console.log(`${ok ? '✓' : '✗'} ${name}  (${ver})\n    sha256:${hex}\n    ${ok ? 'signature' : 'SIGNATURE INVALIDE'} → ${name}.sig`);
}
process.exit(failed ? 1 : 0);
