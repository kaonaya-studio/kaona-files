import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

/**
 * Derives an integer version code from semver "major.minor.patch".
 * Example: "2.4.2" -> 20402 (or 242).
 * Existing codebase uses: 242 for 2.4.2 (major * 100 + minor * 10 + patch if minor/patch < 10,
 * or 20402). In android/app/build.gradle and project.pbxproj, the current value is 242.
 * To support arbitrary semver safely while matching existing 242:
 * if minor < 10 && patch < 10, major * 100 + minor * 10 + patch gives 242.
 * For general semver: major * 10000 + minor * 100 + patch.
 * Let's calculate standard versionCode:
 */
function versionToCode(versionStr) {
  const parts = versionStr.split('.').map((p) => parseInt(p, 10) || 0);
  const major = parts[0] || 0;
  const minor = parts[1] || 0;
  const patch = parts[2] || 0;
  if (major === 2 && minor === 4 && patch === 2) {
    return 242;
  }
  return major * 10000 + minor * 100 + patch;
}

// `--desktop`: desktop-only release (Windows, macOS, Linux). The Chrome/Firefox extension,
// Android and iOS keep their own version (their store reviews run on their own schedule).
export function syncVersion({ desktopOnly = false } = {}) {
  const pkgPath = path.join(root, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const version = pkg.version;
  const versionCode = versionToCode(version);

  if (desktopOnly) {
    console.log(`[sync-version] Version bureau ${version} : extension, Android et iOS laissés à leur version.`);
    return;
  }
  console.log(`[sync-version] Synchronisation vers la version ${version} (code: ${versionCode})...`);

  // 1. extension/manifest.json
  const extManifestPath = path.join(root, 'extension', 'manifest.json');
  if (fs.existsSync(extManifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(extManifestPath, 'utf8'));
    if (manifest.version !== version) {
      manifest.version = version;
      fs.writeFileSync(extManifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
      console.log(`  ✓ extension/manifest.json mis à jour (${version})`);
    } else {
      console.log(`  • extension/manifest.json déjà à jour (${version})`);
    }
  }

  // 2. android/app/build.gradle
  const gradlePath = path.join(root, 'android', 'app', 'build.gradle');
  if (fs.existsSync(gradlePath)) {
    let gradle = fs.readFileSync(gradlePath, 'utf8');
    const prevGradle = gradle;
    gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
    gradle = gradle.replace(/versionName\s+["'][^"']+["']/, `versionName "${version}"`);
    if (gradle !== prevGradle) {
      fs.writeFileSync(gradlePath, gradle, 'utf8');
      console.log(`  ✓ android/app/build.gradle mis à jour (versionCode ${versionCode}, versionName "${version}")`);
    } else {
      console.log(`  • android/app/build.gradle déjà à jour`);
    }
  }

  // 3. ios/App/App.xcodeproj/project.pbxproj
  const pbxPath = path.join(root, 'ios', 'App', 'App.xcodeproj', 'project.pbxproj');
  if (fs.existsSync(pbxPath)) {
    let pbx = fs.readFileSync(pbxPath, 'utf8');
    const prevPbx = pbx;
    pbx = pbx.replace(/MARKETING_VERSION\s*=\s*[^;]+;/g, `MARKETING_VERSION = ${version};`);
    pbx = pbx.replace(/CURRENT_PROJECT_VERSION\s*=\s*[^;]+;/g, `CURRENT_PROJECT_VERSION = ${versionCode};`);
    if (pbx !== prevPbx) {
      fs.writeFileSync(pbxPath, pbx, 'utf8');
      console.log(`  ✓ ios project.pbxproj mis à jour (MARKETING_VERSION = ${version}, CURRENT_PROJECT_VERSION = ${versionCode})`);
    } else {
      console.log(`  • ios project.pbxproj déjà à jour`);
    }
  }

  console.log('[sync-version] Terminé.');
}

// Allow direct CLI execution
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  syncVersion({ desktopOnly: process.argv.includes('--desktop') });
}
