#!/bin/bash
# Signs "Kaona Files.app" with the Developer ID under the hardened runtime, notarizes it
# with Apple, staples the ticket, then writes the zip and the dmg (both notarized), and their
# update signatures (.sig) when KAONA_UPDATE_SIGNING_KEY names the Ed25519 key file.
#
# Run it from a session that can use the login keychain (codesign needs it):
#   bash scripts/sign-notarize-macos.sh "release/mac-arm64/Kaona Files.app"
# Notarization alone (no keychain needed, the dmg is then left unsigned but notarized), on an
# app already signed with the hardened runtime:
#   bash scripts/sign-notarize-macos.sh "release/mac-arm64/Kaona Files.app" --notarize-only
# Signature alone (used by build-macos-app.sh; needs the keychain, see above):
#   bash scripts/sign-notarize-macos.sh "release/mac-arm64/Kaona Files.app" --sign-only
#
# Notarization uses an App Store Connect API key, named by variables only (no default location):
#   ASC_KEY_ID          key id
#   ASC_KEY_FILE        path of the AuthKey_<ASC_KEY_ID>.p8 file
#   ASC_ISSUER_ID       issuer id (or ASC_ISSUER_ID_FILE, a file holding it)
# Nothing is printed from those values. NO_DMG=1 skips the dmg (zip only).
set -euo pipefail

APP="${1:-}"
MODE="${2:-}"
if [ -z "$APP" ] || [ ! -d "$APP" ]; then
  echo "Usage: bash scripts/sign-notarize-macos.sh \"<chemin>/Kaona Files.app\" [--notarize-only | --sign-only]"
  exit 2
fi
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# codesign's entitlements parser rejects XML comments: sign with a clean re-serialised copy
ENT="$(mktemp -t kaona-ent).plist"
plutil -convert xml1 -o "$ENT" "$ROOT/build/entitlements.mac.plist"
APP="$(cd "$(dirname "$APP")" && pwd)/$(basename "$APP")"
OUT="$ROOT/release"
VERSION="$(plutil -extract CFBundleShortVersionString raw "$APP/Contents/Info.plist")"
case "$(lipo -archs "$APP/Contents/MacOS/Kaona Files" 2>/dev/null || uname -m)" in
  *x86_64*arm64*|*arm64*x86_64*) ARCH="universal" ;;
  *arm64*) ARCH="aarch64" ;;
  *) ARCH="x86_64" ;;
esac
ZIP="$OUT/Kaona Files_${VERSION}_darwin-${ARCH}.zip"
DMG="$OUT/Kaona Files_${VERSION}_darwin-${ARCH}.dmg"

# Deepest paths first: a bundle is only signed once everything inside it is.
deepest_first() { awk -F/ '{ print NF "\t" $0 }' | sort -rn | cut -f2-; }

if [ "$MODE" != "--notarize-only" ]; then
  if [ "${SIGN_TEST_ADHOC:-}" = "1" ]; then
    # Tests only: same walk, ad hoc signature, no Apple timestamp.
    ID="-"; TS="--timestamp=none"
  else
    ID="$(security find-identity -v -p codesigning | awk '/Developer ID Application/ {print $2; exit}')"
    TS="--timestamp"
  fi
  if [ -z "$ID" ]; then echo "Certificat Developer ID introuvable"; exit 1; fi
  echo "1. Signature (runtime renforcé, horodatage) avec ${ID}…"
  sign() { codesign --force --options runtime "$TS" --entitlements "$ENT" -s "$ID" "$1"; }
  # Every Mach-O file, wherever it is: --deep misses libraries in Versions/A/Libraries,
  # Squirrel's ShipIt and native modules in app.asar.unpacked.
  find "$APP/Contents" -type f ! -path "$APP/Contents/MacOS/*" | deepest_first | while read -r f; do
    if file -b "$f" | grep -q "^Mach-O"; then sign "$f"; fi
  done
  # Then the nested bundles (helper apps, frameworks), then the app itself.
  find "$APP/Contents" -type d \( -name "*.app" -o -name "*.framework" \) | deepest_first | while read -r b; do
    sign "$b"
  done
  sign "$APP"
  codesign --verify --deep --strict --verbose=2 "$APP"
  if [ "$MODE" = "--sign-only" ]; then exit 0; fi
fi

FLAGS="$(codesign -dv "$APP" 2>&1 | grep -o 'flags=0x[0-9a-f]*([^)]*)' || true)"
case "$FLAGS" in
  *runtime*) ;;
  *) echo "L'app n'est pas signée avec le runtime renforcé ($FLAGS) : Apple refusera la notarisation."; exit 1 ;;
esac

KEY_ID="${ASC_KEY_ID:?ASC_KEY_ID manquant : identifiant de la clé App Store Connect (AuthKey_<ID>.p8)}"
KEY="${ASC_KEY_FILE:?ASC_KEY_FILE manquant : chemin du fichier AuthKey_<ID>.p8 de la clé App Store Connect}"
[ -f "$KEY" ] || { echo "ASC_KEY_FILE ne désigne pas un fichier lisible"; exit 1; }
if [ -n "${ASC_ISSUER_ID_FILE:-}" ]; then
  [ -f "$ASC_ISSUER_ID_FILE" ] || { echo "ASC_ISSUER_ID_FILE ne désigne pas un fichier lisible"; exit 1; }
  ISSUER="$(tr -d ' \n\r' < "$ASC_ISSUER_ID_FILE")"
else
  ISSUER="$(printf '%s' "${ASC_ISSUER_ID:-}" | tr -d ' \n\r')"
fi
[ -n "$ISSUER" ] || { echo "ASC_ISSUER_ID (ou ASC_ISSUER_ID_FILE) manquant : issuer id App Store Connect"; exit 1; }
notarize() { xcrun notarytool submit "$1" --key "$KEY" --key-id "$KEY_ID" --issuer "$ISSUER" --wait; }

echo "2. Notarisation Apple de l'app…"
SUBMIT_ZIP="$(mktemp -d)/notarize.zip"
ditto -c -k --sequesterRsrc --keepParent "$APP" "$SUBMIT_ZIP"
notarize "$SUBMIT_ZIP"
rm -rf "$(dirname "$SUBMIT_ZIP")"

echo "3. Agrafage du ticket et archive finale…"
xcrun stapler staple "$APP"
xcrun stapler validate "$APP"
spctl -a -vv -t exec "$APP"
mkdir -p "$OUT"
rm -f "$ZIP"
ditto -c -k --sequesterRsrc --keepParent "$APP" "$ZIP"
echo "✅ $ZIP"

if [ "${NO_DMG:-}" != "1" ]; then
  echo "4. Image disque (signée, notarisée, agrafée)…"
  rm -f "$DMG"
  STAGE_DMG="$(mktemp -d)"
  ditto "$APP" "$STAGE_DMG/Kaona Files.app"
  ln -s /Applications "$STAGE_DMG/Applications"
  hdiutil create -volname "Kaona Files" -srcfolder "$STAGE_DMG" -ov -format UDZO "$DMG" >/dev/null
  rm -rf "$STAGE_DMG"
  # The dmg signature needs the keychain. With --notarize-only it is skipped:
  # Apple notarizes an unsigned dmg whose app is signed, and the stapled ticket is what
  # Gatekeeper checks.
  DMG_ID="$(security find-identity -v -p codesigning 2>/dev/null | awk '/Developer ID Application/ {print $2; exit}' || true)"
  if [ "${SIGN_TEST_ADHOC:-}" != "1" ] && [ -n "$DMG_ID" ]; then
    codesign --force --timestamp -s "$DMG_ID" "$DMG" || echo "dmg non signé (trousseau indisponible) : notarisé quand même"
  fi
  notarize "$DMG"
  xcrun stapler staple "$DMG"
  echo "✅ $DMG"
fi

echo "5. Signatures de mise à jour (Ed25519)…"
if [ -n "${KAONA_UPDATE_SIGNING_KEY:-}" ] && [ -f "${KAONA_UPDATE_SIGNING_KEY}" ]; then
  FILES=("$ZIP"); [ -f "$DMG" ] && [ "${NO_DMG:-}" != "1" ] && FILES+=("$DMG")
  node "$ROOT/scripts/sign-update.mjs" "${FILES[@]}"
else
  echo "KAONA_UPDATE_SIGNING_KEY absent ou illisible : signer le zip/dmg là où la clé est disponible avec"
  echo "  node scripts/sign-update.mjs \"release/$(basename "$ZIP")\""
  shasum -a 256 "$ZIP"
fi
