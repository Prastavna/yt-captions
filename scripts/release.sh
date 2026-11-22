#!/usr/bin/env bash
# Builds signed-ready store archives and prints checksums.
# Usage: ./scripts/release.sh
set -euo pipefail

cd "$(dirname "$0")/.."

VERSION="$(node -p "require('./apps/extension/package.json').version")"

echo "==> Checks and tests"
pnpm check
pnpm test
pnpm test:api

echo "==> Production builds"
pnpm build

echo "==> ZIPs"
pnpm -F @yt-captions/extension zip
pnpm -F @yt-captions/extension zip:firefox

mkdir -p release
rm -f release/*.zip release/SHA256SUMS
cp "apps/extension/.output/yt-captionsextension-$VERSION-chrome.zip" \
  "release/yt-captions-$VERSION-chrome.zip"
cp "apps/extension/.output/yt-captionsextension-$VERSION-firefox.zip" \
  "release/yt-captions-$VERSION-firefox.zip"
cp "apps/extension/.output/yt-captionsextension-$VERSION-sources.zip" \
  "release/yt-captions-$VERSION-sources.zip"

(
  cd release
  sha256sum ./*.zip > SHA256SUMS
)

echo
echo "Release $VERSION ready in ./release"
ls -lh release
cat release/SHA256SUMS
