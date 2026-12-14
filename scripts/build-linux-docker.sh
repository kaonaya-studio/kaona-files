#!/bin/bash
# Builds the Linux packages (.AppImage + .deb, x64) from Windows or macOS through Docker:
# electron-builder cannot make an AppImage on Windows (no mksquashfs there).
#   bash scripts/build-linux-docker.sh            then: node scripts/sign-update.mjs
# Works on a copy of the sources (no node_modules / android / ios / release), in the
# node:22-bookworm image; the packages land in release/. The update signatures (.sig) are made
# on the host afterwards, so the private key never enters the container.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/release/linux-docker-out"
mkdir -p "$OUT"
rm -f "$OUT"/*.AppImage "$OUT"/*.deb
# Docker on Windows needs a Windows path for the volumes (Git Bash: pwd -W).
host_path() { (cd "$1" && (pwd -W 2>/dev/null || pwd)); }

MSYS_NO_PATHCONV=1 docker run --rm --name "kaona-files-linux-build-$$" \
  -v "$(host_path "$ROOT"):/src:ro" -v "$(host_path "$OUT"):/out" node:22-bookworm bash -c '
set -e
mkdir /work && cd /src
tar --exclude=./node_modules --exclude=./release --exclude=./android --exclude=./ios --exclude=./.git --exclude=./a-lire --exclude=./dist -cf - . | tar -xf - -C /work
cd /work
npm ci --no-audit --no-fund >/dev/null 2>&1
npm run build:desktop >/dev/null
npx electron-builder --linux AppImage deb --x64 --publish never
cp release/*.AppImage release/*.deb /out/
'
mv -f "$OUT"/*.AppImage "$OUT"/*.deb "$ROOT/release/"
rmdir "$OUT" 2>/dev/null || true
ls -la "$ROOT"/release/*linux*
echo "Puis : node scripts/sign-update.mjs"
