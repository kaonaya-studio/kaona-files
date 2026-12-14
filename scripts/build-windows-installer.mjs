import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { rcedit } from 'rcedit';
import { flipFuses, FuseVersion, FuseV1Options } from '@electron/fuses';
import { checkFfmpegBundle, ffmpegToShip } from './ffmpeg-bundle.mjs';

const require = createRequire(import.meta.url);
const asar = require('@electron/asar');
const ResEdit = require('resedit');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const releaseDir = path.join(root, 'release');
const unpackedDir = path.join(releaseDir, 'win-unpacked');
const appResourcesDir = path.join(unpackedDir, 'resources', 'app');
const appAsarPath = path.join(unpackedDir, 'resources', 'app.asar');
// `--no-installer` stops after release/win-unpacked (no NSIS setup written)
const skipInstaller = process.argv.includes('--no-installer');
// licenses/<dir> copied into the app (same list as package.json "build.files")
const SHIPPED_LICENSE_DIRS = ['fonts', 'tesseract', 'pdfjs-cmaps'];

/**
 * Embeds the expected hash of resources/app.asar in the executable, as Electron reads it on
 * Windows when the EnableEmbeddedAsarIntegrityValidation fuse is on: resource type "INTEGRITY",
 * name "ELECTRONASAR", content [{ file, alg, value }] where value is the SHA-256 (hex) of the
 * ASAR header string. Same layout as @electron/packager (same code as Kaona Wheel).
 */
function embedAsarIntegrity(exePath, asarPath) {
  const headerHash = crypto
    .createHash('sha256')
    .update(asar.getRawHeader(asarPath).headerString)
    .digest('hex');
  const integrityList = [{ file: 'resources\\app.asar', alg: 'SHA256', value: headerHash }];

  const exe = ResEdit.NtExecutable.from(fs.readFileSync(exePath));
  const res = ResEdit.NtExecutableResource.from(exe);
  const versionInfo = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  const languages = versionInfo.length > 0 ? versionInfo[0].getAllLanguagesForStringValues() : [];
  if (languages.length !== 1) {
    throw new Error(
      `embedAsarIntegrity: expected exactly one VersionInfo language, found ${languages.length}`
    );
  }
  res.entries = res.entries.filter((e) => !(e.type === 'INTEGRITY' && e.id === 'ELECTRONASAR'));
  res.entries.push({
    type: 'INTEGRITY',
    id: 'ELECTRONASAR',
    bin: Buffer.from(JSON.stringify(integrityList), 'utf-8'),
    lang: languages[0].lang,
    codepage: languages[0].codepage,
  });
  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));
  return headerHash;
}
const electronDist = path.join(root, 'node_modules', 'electron', 'dist');
const iconIco = path.join(root, 'build', 'icon.ico');

/**
 * Uninstall lines for exactly the files this installer writes: one `Delete` per file, then one
 * non-recursive `RMDir` per folder, deepest first. The user may have picked a folder that holds
 * other files, so no wildcard and no recursive delete (same approach as Kaona Wheel and Create).
 */
function buildUninstallLines(rootDir) {
  const files = [];
  const dirs = [];
  const walk = (dir, rel) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const childRel = rel ? `${rel}\\${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        dirs.push(childRel);
        walk(path.join(dir, entry.name), childRel);
      } else {
        files.push(childRel);
      }
    }
  };
  walk(rootDir, '');
  const nsisPath = (rel) => `$INSTDIR\\${rel}`.replace(/\$(?!INSTDIR\\)/g, '$$$$');
  dirs.sort((a, b) => b.split('\\').length - a.split('\\').length || b.localeCompare(a));
  return [
    ...files.map((rel) => `  Delete "${nsisPath(rel)}"`),
    ...dirs.map((rel) => `  RMDir "${nsisPath(rel)}"`),
  ].join('\n');
}

async function main() {
  console.log('1. Préparation de release/win-unpacked...');
  fs.rmSync(unpackedDir, { recursive: true, force: true });
  fs.mkdirSync(unpackedDir, { recursive: true });

  // Copy Electron runtime
  fs.cpSync(electronDist, unpackedDir, { recursive: true });

  // Remove default_app.asar so Electron loads our resources/app.asar directly
  const defaultAsar = path.join(unpackedDir, 'resources', 'default_app.asar');
  if (fs.existsSync(defaultAsar)) {
    fs.rmSync(defaultAsar, { force: true });
  }

  // Copy application bundle into resources/app
  fs.mkdirSync(appResourcesDir, { recursive: true });
  fs.cpSync(path.join(root, 'dist'), path.join(appResourcesDir, 'dist'), { recursive: true });
  fs.cpSync(path.join(root, 'electron'), path.join(appResourcesDir, 'electron'), { recursive: true });
  fs.mkdirSync(path.join(appResourcesDir, 'build'), { recursive: true });
  fs.copyFileSync(iconIco, path.join(appResourcesDir, 'build', 'icon.ico'));
  fs.copyFileSync(
    path.join(root, 'build', 'icon.png'),
    path.join(appResourcesDir, 'build', 'icon.png')
  );
  // Licences of the bundled fonts, OCR engine and CMaps, as in package.json "build.files"
  // (electron-builder targets): the files they cover ship in dist/.
  for (const dir of SHIPPED_LICENSE_DIRS) {
    fs.cpSync(path.join(root, 'licenses', dir), path.join(appResourcesDir, 'licenses', dir), { recursive: true });
  }
  for (const file of ['LICENSE.md', 'THIRD-PARTY-NOTICES.md']) {
    fs.copyFileSync(path.join(root, file), path.join(appResourcesDir, file));
  }

  // ffmpeg for the converter (LGPL build, `node scripts/fetch-ffmpeg.mjs`): resources/ffmpeg,
  // with its licences. LGPL v3: never ffmpeg.exe without them; checked again in the output.
  const ffmpegDir = path.join(root, 'vendor', 'ffmpeg');
  if (ffmpegToShip(ffmpegDir)) {
    const shipped = path.join(unpackedDir, 'resources', 'ffmpeg');
    fs.cpSync(ffmpegDir, shipped, { recursive: true });
    checkFfmpegBundle(shipped, 'release/win-unpacked/resources/ffmpeg');
  } else {
    console.warn('   --without-ffmpeg : le convertisseur utilisera le ffmpeg du PC, s’il y en a un.');
  }

  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const prodPkg = {
    name: pkg.name,
    productName: 'Kaona Files',
    version: pkg.version,
    description: pkg.description,
    author: pkg.author,
    main: 'electron/main.cjs',
  };
  fs.writeFileSync(
    path.join(appResourcesDir, 'package.json'),
    JSON.stringify(prodPkg, null, 2),
    'utf8'
  );

  // Pack the application into resources/app.asar (per-file hashes in the header) and drop the
  // plain directory: the shipped app is a single archive whose integrity Electron can check.
  await asar.createPackage(appResourcesDir, appAsarPath);
  fs.rmSync(appResourcesDir, { recursive: true, force: true });

  // Rename electron.exe -> Kaona Files.exe and stamp official icon & metadata via rcedit
  const oldExe = path.join(unpackedDir, 'electron.exe');
  const newExe = path.join(unpackedDir, 'Kaona Files.exe');
  fs.renameSync(oldExe, newExe);

  console.log('2. Application de l’icône officielle Kaona Files sur Kaona Files.exe...');
  await rcedit(newExe, {
    icon: iconIco,
    'version-string': {
      ProductName: 'Kaona Files',
      FileDescription: 'Kaona Files Studio',
      CompanyName: 'Kaonaya',
      LegalCopyright: 'Copyright © 2026 Lucas Moreau (Kaonaya)',
      OriginalFilename: 'Kaona Files.exe',
    },
    'file-version': pkg.version,
    'product-version': pkg.version,
  });

  // Expected hash of app.asar, embedded in the exe (after rcedit, before the fuses)
  const asarHeaderHash = embedAsarIntegrity(newExe, appAsarPath);
  console.log('   Intégrité app.asar (SHA-256 de l’en-tête) :', asarHeaderHash);

  // Electron fuses, on the shipped copy only (never on node_modules/electron, used by dev):
  //  - no ELECTRON_RUN_AS_NODE, NODE_OPTIONS or --inspect: the app cannot be turned into a
  //    generic Node.js runner;
  //  - the app is only ever loaded from resources/app.asar, and Electron refuses to start if
  //    the archive header no longer matches the hash embedded above (file contents are then
  //    checked block by block on read).
  await flipFuses(newExe, {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
  });

  // Compile Windows NSIS Setup Installer if makensis is present
  const makensisCandidates = [
    path.join(os.homedir(), 'AppData', 'Local', 'tauri', 'NSIS', 'makensis.exe'),
    'C:\\Program Files (x86)\\NSIS\\makensis.exe',
  ];
  const makensis = makensisCandidates.find((p) => fs.existsSync(p));

  const setupExePath = path.join(releaseDir, `Kaona Files_${pkg.version}_x64-setup.exe`);

  if (makensis && !skipInstaller) {
    console.log('3. Compilation de l’installeur Windows NSIS :', setupExePath);
    const nsiScriptPath = path.join(releaseDir, 'installer.nsi');
    const uninstallLines = buildUninstallLines(unpackedDir);
    const nsiContent = `
Unicode true
!include "MUI2.nsh"

Name "Kaona Files"
OutFile "${setupExePath.replace(/\\/g, '\\\\')}"
InstallDir "$LOCALAPPDATA\\Programs\\Kaona Files"
InstallDirRegKey HKCU "Software\\Kaona Files" "Install_Dir"
RequestExecutionLevel user

VIProductVersion "${pkg.version}.0"
VIAddVersionKey /LANG=0 "ProductName" "Kaona Files"
VIAddVersionKey /LANG=0 "CompanyName" "Kaonaya"
VIAddVersionKey /LANG=0 "LegalCopyright" "Copyright © 2026 Lucas Moreau (Kaonaya)"
VIAddVersionKey /LANG=0 "FileDescription" "Kaona Files Setup"
VIAddVersionKey /LANG=0 "FileVersion" "${pkg.version}"
VIAddVersionKey /LANG=0 "ProductVersion" "${pkg.version}"

    !define MUI_ICON "${iconIco.replace(/\\/g, '\\\\')}"
    !define MUI_UNICON "${iconIco.replace(/\\/g, '\\\\')}"
    !define MUI_ABORTWARNING
    !define MUI_FINISHPAGE_RUN "$INSTDIR\\Kaona Files.exe"
    ; The app only starts if the user ticks this box (no finish page at all
    ; with /S, so silent installs and updates never launch it). No Run key; start at login
    ; is opt-in in the app's Settings.
    !define MUI_FINISHPAGE_RUN_NOTCHECKED


    !insertmacro MUI_PAGE_WELCOME
    !insertmacro MUI_PAGE_DIRECTORY
    !insertmacro MUI_PAGE_INSTFILES
    !insertmacro MUI_PAGE_FINISH

    !insertmacro MUI_UNPAGE_CONFIRM
    !insertmacro MUI_UNPAGE_INSTFILES

    ; English first = default fallback when OS language is not among the 15 supported locales
    !insertmacro MUI_LANGUAGE "English"
    !insertmacro MUI_LANGUAGE "French"
    !insertmacro MUI_LANGUAGE "Spanish"
    !insertmacro MUI_LANGUAGE "German"
    !insertmacro MUI_LANGUAGE "Italian"
    !insertmacro MUI_LANGUAGE "Portuguese"
    !insertmacro MUI_LANGUAGE "Dutch"
    !insertmacro MUI_LANGUAGE "Polish"
    !insertmacro MUI_LANGUAGE "Turkish"
    !insertmacro MUI_LANGUAGE "Russian"
    !insertmacro MUI_LANGUAGE "Arabic"
    !insertmacro MUI_LANGUAGE "Swedish"
    !insertmacro MUI_LANGUAGE "Japanese"
    !insertmacro MUI_LANGUAGE "Korean"
    !insertmacro MUI_LANGUAGE "SimpChinese"

    Var HasExplicitInstallLang

    ; The install folder must be a dedicated "Kaona Files" folder (12 = length of "\\Kaona Files"):
    ; the upgrade step and the uninstaller only ever delete inside it.
    Function .onVerifyInstDir
      StrCpy $0 $INSTDIR "" -12
      StrCmp $0 "\\Kaona Files" +2
        Abort
    FunctionEnd

    Function .onInit
      StrCpy $HasExplicitInstallLang "0"
      ReadRegStr $0 HKCU "Software\\Kaona Files" "Install_Lang"
      StrCmp $0 "" check_silent 0
      StrCpy $LANGUAGE $0
      StrCpy $HasExplicitInstallLang "1"
      check_silent:
      ; No language picker: no LangDLL.dll written to %TEMP%, the installer
      ; follows the system language (English fallback).
    FunctionEnd

    Section "Kaona Files" SecMain
      SetOutPath "$INSTDIR"
      ; Older versions shipped the app as a plain folder: remove it when upgrading in place
      RMDir /r "$INSTDIR\\resources\\app"
      File /r "${unpackedDir.replace(/\\/g, '\\\\')}\\*.*"

      ; Legacy "Kaona PDF" entries (pre-rename, up to 2.4.3): drop them so only "Kaona Files" is
      ; listed. Each one is removed only when it is actually there (EnumRegKey and
      ; ReadRegStr set the error flag when the key or value is missing), so a clean install
      ; deletes nothing in the registry.
      ClearErrors
      EnumRegKey $0 HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Kaona PDF" 0
      IfErrors legacy_uninstall_done
        DeleteRegKey HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Kaona PDF"
      legacy_uninstall_done:
      ClearErrors
      EnumRegKey $0 HKCU "Software\\Kaona PDF" 0
      IfErrors legacy_settings_done
        DeleteRegKey HKCU "Software\\Kaona PDF"
      legacy_settings_done:
      ClearErrors
      ReadRegStr $0 HKCU "Software\\RegisteredApplications" "Kaona PDF"
      IfErrors legacy_registered_done
        DeleteRegValue HKCU "Software\\RegisteredApplications" "Kaona PDF"
      legacy_registered_done:
      ClearErrors
      IfFileExists "$DESKTOP\\Kaona PDF.lnk" 0 legacy_desktop_done
        Delete "$DESKTOP\\Kaona PDF.lnk"
      legacy_desktop_done:
      IfFileExists "$SMPROGRAMS\\Kaona PDF\\*.*" 0 legacy_menu_done
        Delete "$SMPROGRAMS\\Kaona PDF\\Kaona PDF.lnk"
        RMDir "$SMPROGRAMS\\Kaona PDF"
      legacy_menu_done:

      WriteRegStr HKCU "Software\\Kaona Files" "Install_Dir" "$INSTDIR"
      StrCmp $HasExplicitInstallLang "1" 0 skip_install_lang
      WriteRegStr HKCU "Software\\Kaona Files" "Install_Lang" "$LANGUAGE"
      skip_install_lang:
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Kaona Files" "DisplayName" "Kaona Files"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Kaona Files" "DisplayIcon" "$INSTDIR\\Kaona Files.exe"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Kaona Files" "DisplayVersion" "${pkg.version}"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Kaona Files" "Publisher" "Kaonaya"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Kaona Files" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Kaona Files" "UninstallString" '"$INSTDIR\\Uninstall Kaona Files.exe"'
  WriteRegDWORD HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Kaona Files" "NoModify" 1
  WriteRegDWORD HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Kaona Files" "NoRepair" 1

  ; Localized File Associations for .md, .markdown, .mdx and .pdf
  StrCpy $1 "Open with Kaona Files"
  StrCmp $LANGUAGE "1036" 0 +2
  StrCpy $1 "Ouvrir avec Kaona Files"

  WriteRegStr HKCU "Software\\Classes\\KaonaPDF.Markdown" "" "Kaona Markdown Document"
  WriteRegStr HKCU "Software\\Classes\\KaonaPDF.Markdown" "FriendlyTypeName" "Kaona Markdown Document"
  WriteRegStr HKCU "Software\\Classes\\KaonaPDF.Markdown\\DefaultIcon" "" "$INSTDIR\\Kaona Files.exe,0"
  WriteRegStr HKCU "Software\\Classes\\KaonaPDF.Markdown\\shell\\open" "" "$1"
  WriteRegStr HKCU "Software\\Classes\\KaonaPDF.Markdown\\shell\\open" "Icon" "$INSTDIR\\Kaona Files.exe,0"
  WriteRegStr HKCU "Software\\Classes\\KaonaPDF.Markdown\\shell\\open\\command" "" '"$INSTDIR\\Kaona Files.exe" "%1"'

  WriteRegStr HKCU "Software\\Classes\\KaonaPDF.Document" "" "Kaona Files Document"
  WriteRegStr HKCU "Software\\Classes\\KaonaPDF.Document" "FriendlyTypeName" "Kaona Files Document"
  WriteRegStr HKCU "Software\\Classes\\KaonaPDF.Document\\DefaultIcon" "" "$INSTDIR\\Kaona Files.exe,0"
  WriteRegStr HKCU "Software\\Classes\\KaonaPDF.Document\\shell\\open" "" "$1"
  WriteRegStr HKCU "Software\\Classes\\KaonaPDF.Document\\shell\\open" "Icon" "$INSTDIR\\Kaona Files.exe,0"
  WriteRegStr HKCU "Software\\Classes\\KaonaPDF.Document\\shell\\open\\command" "" '"$INSTDIR\\Kaona Files.exe" "%1"'

  WriteRegStr HKCU "Software\\Classes\\KaonaPDF.Keynote" "" "Apple Keynote Presentation"
  WriteRegStr HKCU "Software\\Classes\\KaonaPDF.Keynote" "FriendlyTypeName" "Apple Keynote Presentation"
  WriteRegStr HKCU "Software\\Classes\\KaonaPDF.Keynote\\DefaultIcon" "" "$INSTDIR\\Kaona Files.exe,0"
  WriteRegStr HKCU "Software\\Classes\\KaonaPDF.Keynote\\shell\\open" "" "$1"
  WriteRegStr HKCU "Software\\Classes\\KaonaPDF.Keynote\\shell\\open" "Icon" "$INSTDIR\\Kaona Files.exe,0"
  WriteRegStr HKCU "Software\\Classes\\KaonaPDF.Keynote\\shell\\open\\command" "" '"$INSTDIR\\Kaona Files.exe" "%1"'

  WriteRegStr HKCU "Software\\Classes\\.md" "" "KaonaPDF.Markdown"
  WriteRegStr HKCU "Software\\Classes\\.md\\OpenWithProgids" "KaonaPDF.Markdown" ""
  WriteRegStr HKCU "Software\\Classes\\.markdown" "" "KaonaPDF.Markdown"
  WriteRegStr HKCU "Software\\Classes\\.markdown\\OpenWithProgids" "KaonaPDF.Markdown" ""
  WriteRegStr HKCU "Software\\Classes\\.mdx" "" "KaonaPDF.Markdown"
  WriteRegStr HKCU "Software\\Classes\\.mdx\\OpenWithProgids" "KaonaPDF.Markdown" ""
  WriteRegStr HKCU "Software\\Classes\\.pdf\\OpenWithProgids" "KaonaPDF.Document" ""
  WriteRegStr HKCU "Software\\Classes\\.key" "" "KaonaPDF.Keynote"
  WriteRegStr HKCU "Software\\Classes\\.key\\OpenWithProgids" "KaonaPDF.Keynote" ""
  WriteRegStr HKCU "Software\\Classes\\.pptx\\OpenWithProgids" "KaonaPDF.Keynote" ""
  WriteRegStr HKCU "Software\\Classes\\.docx\\OpenWithProgids" "KaonaPDF.Document" ""
  WriteRegStr HKCU "Software\\Classes\\.odt\\OpenWithProgids" "KaonaPDF.Document" ""
  WriteRegStr HKCU "Software\\Classes\\.xlsx\\OpenWithProgids" "KaonaPDF.Document" ""
  WriteRegStr HKCU "Software\\Classes\\.csv\\OpenWithProgids" "KaonaPDF.Document" ""
  WriteRegStr HKCU "Software\\Classes\\.epub\\OpenWithProgids" "KaonaPDF.Document" ""
  WriteRegStr HKCU "Software\\Classes\\.fb2\\OpenWithProgids" "KaonaPDF.Document" ""
  WriteRegStr HKCU "Software\\Classes\\.cbz\\OpenWithProgids" "KaonaPDF.Document" ""

  WriteRegStr HKCU "Software\\Classes\\Applications\\Kaona Files.exe" "FriendlyAppName" "Kaona Files"
  WriteRegStr HKCU "Software\\Classes\\Applications\\Kaona Files.exe\\DefaultIcon" "" "$INSTDIR\\Kaona Files.exe,0"
  WriteRegStr HKCU "Software\\Classes\\Applications\\Kaona Files.exe\\shell\\open\\command" "" '"$INSTDIR\\Kaona Files.exe" "%1"'
  WriteRegStr HKCU "Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes" ".md" ""
  WriteRegStr HKCU "Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes" ".markdown" ""
  WriteRegStr HKCU "Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes" ".mdx" ""
  WriteRegStr HKCU "Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes" ".pdf" ""
  WriteRegStr HKCU "Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes" ".epub" ""
  WriteRegStr HKCU "Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes" ".fb2" ""
  WriteRegStr HKCU "Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes" ".cbz" ""
  WriteRegStr HKCU "Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes" ".key" ""
  WriteRegStr HKCU "Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes" ".pptx" ""
  WriteRegStr HKCU "Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes" ".docx" ""
  WriteRegStr HKCU "Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes" ".odt" ""
  WriteRegStr HKCU "Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes" ".xlsx" ""
  WriteRegStr HKCU "Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes" ".csv" ""
  WriteRegStr HKCU "Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes" ".html" ""
  WriteRegStr HKCU "Software\\Classes\\Applications\\Kaona Files.exe\\SupportedTypes" ".txt" ""

  WriteRegStr HKCU "Software\\Classes\\kaona-pdf" "" "URL:Kaona Files Protocol"
  WriteRegStr HKCU "Software\\Classes\\kaona-pdf" "URL Protocol" ""
  WriteRegStr HKCU "Software\\Classes\\kaona-pdf\\DefaultIcon" "" "$INSTDIR\\Kaona Files.exe,0"
  WriteRegStr HKCU "Software\\Classes\\kaona-pdf\\shell\\open\\command" "" '"$INSTDIR\\Kaona Files.exe" "%1"'

  WriteRegStr HKCU "Software\\Kaona Files\\Capabilities" "ApplicationName" "Kaona Files"
  WriteRegStr HKCU "Software\\Kaona Files\\Capabilities" "ApplicationDescription" "Kaona Files, PDF, EPUB, Keynote, Office & Markdown Studio"
  WriteRegStr HKCU "Software\\Kaona Files\\Capabilities\\FileAssociations" ".md" "KaonaPDF.Markdown"
  WriteRegStr HKCU "Software\\Kaona Files\\Capabilities\\FileAssociations" ".markdown" "KaonaPDF.Markdown"
  WriteRegStr HKCU "Software\\Kaona Files\\Capabilities\\FileAssociations" ".mdx" "KaonaPDF.Markdown"
  WriteRegStr HKCU "Software\\Kaona Files\\Capabilities\\FileAssociations" ".pdf" "KaonaPDF.Document"
  WriteRegStr HKCU "Software\\Kaona Files\\Capabilities\\FileAssociations" ".epub" "KaonaPDF.Document"
  WriteRegStr HKCU "Software\\Kaona Files\\Capabilities\\FileAssociations" ".fb2" "KaonaPDF.Document"
  WriteRegStr HKCU "Software\\Kaona Files\\Capabilities\\FileAssociations" ".cbz" "KaonaPDF.Document"
  WriteRegStr HKCU "Software\\Kaona Files\\Capabilities\\FileAssociations" ".key" "KaonaPDF.Keynote"
  WriteRegStr HKCU "Software\\Kaona Files\\Capabilities\\FileAssociations" ".pptx" "KaonaPDF.Keynote"
  WriteRegStr HKCU "Software\\Kaona Files\\Capabilities\\FileAssociations" ".docx" "KaonaPDF.Document"
  WriteRegStr HKCU "Software\\Kaona Files\\Capabilities\\FileAssociations" ".odt" "KaonaPDF.Document"
  WriteRegStr HKCU "Software\\Kaona Files\\Capabilities\\FileAssociations" ".xlsx" "KaonaPDF.Document"
  WriteRegStr HKCU "Software\\Kaona Files\\Capabilities\\FileAssociations" ".csv" "KaonaPDF.Document"
  WriteRegStr HKCU "Software\\RegisteredApplications" "Kaona Files" "Software\\Kaona Files\\Capabilities"

  System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'

  WriteUninstaller "$INSTDIR\\Uninstall Kaona Files.exe"

  CreateDirectory "$SMPROGRAMS\\Kaona Files"
  CreateShortcut "$SMPROGRAMS\\Kaona Files\\Kaona Files.lnk" "$INSTDIR\\Kaona Files.exe" "" "$INSTDIR\\Kaona Files.exe" 0
  CreateShortcut "$DESKTOP\\Kaona Files.lnk" "$INSTDIR\\Kaona Files.exe" "" "$INSTDIR\\Kaona Files.exe" 0
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\\Kaona Files.lnk"
  Delete "$SMPROGRAMS\\Kaona Files\\Kaona Files.lnk"
  RMDir "$SMPROGRAMS\\Kaona Files"
  ; Only the files this installer wrote; folders are removed only once empty
${uninstallLines}
  Delete "$INSTDIR\\Uninstall Kaona Files.exe"
  RMDir "$INSTDIR"
  ; Start-at-login value the app writes when the user turns it on (named after its AppUserModelId)
  DeleteRegValue HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Run" "fr.lucasmoreau.kaona.pdf"
  ; File associations and protocol written by the installer and by the app itself
  DeleteRegValue HKCU "Software\\Classes\\.md\\OpenWithProgids" "KaonaPDF.Markdown"
  DeleteRegValue HKCU "Software\\Classes\\.markdown\\OpenWithProgids" "KaonaPDF.Markdown"
  DeleteRegValue HKCU "Software\\Classes\\.mdx\\OpenWithProgids" "KaonaPDF.Markdown"
  DeleteRegValue HKCU "Software\\Classes\\.pdf\\OpenWithProgids" "KaonaPDF.Document"
  DeleteRegValue HKCU "Software\\Classes\\.key\\OpenWithProgids" "KaonaPDF.Keynote"
  DeleteRegValue HKCU "Software\\Classes\\.pptx\\OpenWithProgids" "KaonaPDF.Keynote"
  DeleteRegValue HKCU "Software\\Classes\\.docx\\OpenWithProgids" "KaonaPDF.Document"
  DeleteRegValue HKCU "Software\\Classes\\.odt\\OpenWithProgids" "KaonaPDF.Document"
  DeleteRegValue HKCU "Software\\Classes\\.xlsx\\OpenWithProgids" "KaonaPDF.Document"
  DeleteRegValue HKCU "Software\\Classes\\.csv\\OpenWithProgids" "KaonaPDF.Document"
  DeleteRegValue HKCU "Software\\Classes\\.epub\\OpenWithProgids" "KaonaPDF.Document"
  DeleteRegValue HKCU "Software\\Classes\\.fb2\\OpenWithProgids" "KaonaPDF.Document"
  DeleteRegValue HKCU "Software\\Classes\\.cbz\\OpenWithProgids" "KaonaPDF.Document"
  ReadRegStr $0 HKCU "Software\\Classes\\.md" ""
  StrCmp $0 "KaonaPDF.Markdown" 0 +2
    DeleteRegValue HKCU "Software\\Classes\\.md" ""
  ReadRegStr $0 HKCU "Software\\Classes\\.markdown" ""
  StrCmp $0 "KaonaPDF.Markdown" 0 +2
    DeleteRegValue HKCU "Software\\Classes\\.markdown" ""
  ReadRegStr $0 HKCU "Software\\Classes\\.mdx" ""
  StrCmp $0 "KaonaPDF.Markdown" 0 +2
    DeleteRegValue HKCU "Software\\Classes\\.mdx" ""
  ReadRegStr $0 HKCU "Software\\Classes\\.key" ""
  StrCmp $0 "KaonaPDF.Keynote" 0 +2
    DeleteRegValue HKCU "Software\\Classes\\.key" ""
  DeleteRegKey HKCU "Software\\Classes\\KaonaPDF.Markdown"
  DeleteRegKey HKCU "Software\\Classes\\KaonaPDF.Document"
  DeleteRegKey HKCU "Software\\Classes\\KaonaPDF.Keynote"
  DeleteRegKey HKCU "Software\\Classes\\kaona-pdf"
  DeleteRegKey HKCU "Software\\Classes\\Applications\\Kaona Files.exe"
  DeleteRegValue HKCU "Software\\RegisteredApplications" "Kaona Files"
  DeleteRegKey HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Kaona Files"
  DeleteRegKey HKCU "Software\\Kaona Files"
SectionEnd
`;
    fs.writeFileSync(nsiScriptPath, '﻿' + nsiContent, 'utf8'); // BOM: makensis reads UTF-8 (©) correctly
    execFileSync(makensis, ['/V2', nsiScriptPath], { stdio: 'inherit' });
    console.log('✓ Installeur Windows créé avec succès :', setupExePath);
  }

  console.log('✓ Application autonome créée :', newExe);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
