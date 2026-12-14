#!/bin/bash
# Builds "Kaona Files.app" for macOS on a Mac, then signs and notarizes it.
#   ASC_KEY_ID=<id> ASC_KEY_FILE=<.p8> ASC_ISSUER_ID=<id> bash scripts/build-macos-app.sh   Apple Silicon (arm64)
#   ARCH=x64 bash scripts/build-macos-app.sh        Intel
#   bash scripts/build-macos-app.sh --no-notarize   build + Developer ID signature only
# electron-builder packs app.asar and applies the fuses + asar integrity of package.json
# (build.electronFuses) without signing (mac.identity = null); scripts/sign-notarize-macos.sh
# then signs every Mach-O under the hardened runtime, notarizes and staples.
# The Developer ID signature needs the Mac's Terminal (over SSH the keychain refuses it:
# the app is then signed ad hoc and notarization is skipped).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
ARCH="${ARCH:-arm64}"
case "$ARCH" in arm64) OUTDIR="release/mac-arm64" ;; x64) OUTDIR="release/mac" ;; *) echo "ARCH=arm64|x64"; exit 2 ;; esac
APP="$ROOT/$OUTDIR/Kaona Files.app"
# Notarization needs the App Store Connect key (variables only, no default): fail before the long build.
if [ "${1:-}" != "--no-notarize" ]; then
  if [ -z "${ASC_KEY_ID:-}" ] || [ -z "${ASC_KEY_FILE:-}" ] || { [ -z "${ASC_ISSUER_ID:-}" ] && [ -z "${ASC_ISSUER_ID_FILE:-}" ]; }; then
    echo "ASC_KEY_ID, ASC_KEY_FILE et ASC_ISSUER_ID (ou ASC_ISSUER_ID_FILE) sont requis pour la notarisation (ou --no-notarize)."
    exit 2
  fi
fi

echo "1. Dépendances et interface…"
npm ci --no-audit --no-fund
npm run build:desktop

echo "2. Paquet $APP (asar, fuses, intégrité)…"
rm -rf "$APP"
npx electron-builder --mac dir "--$ARCH" --publish never
[ -d "$APP" ] || { echo "Paquet introuvable : $APP"; exit 1; }
plutil -extract ElectronAsarIntegrity xml1 -o - "$APP/Contents/Info.plist" >/dev/null || { echo "Intégrité asar absente d'Info.plist"; exit 1; }

echo "3. Signature Developer ID…"
if ! bash scripts/sign-notarize-macos.sh "$APP" --sign-only; then
  echo "Signature ad hoc (Developer ID indisponible ici, par exemple en SSH) : pas de notarisation."
  SIGN_TEST_ADHOC=1 bash scripts/sign-notarize-macos.sh "$APP" --sign-only
  exit 0
fi
if [ "${1:-}" = "--no-notarize" ]; then exit 0; fi

echo "4. Notarisation, zip, dmg et .sig…"
bash scripts/sign-notarize-macos.sh "$APP" --notarize-only
