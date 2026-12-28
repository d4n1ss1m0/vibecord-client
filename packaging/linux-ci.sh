#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
electron=$(node -p "require('./package.json').devDependencies.electron")
archive=electron-v$electron-linux-x64.zip
curl -fsSL --retry 3 "https://github.com/electron/electron/releases/download/v$electron/$archive" -o "$work/$archive"
curl -fsSL --retry 3 https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-x86_64.AppImage -o "$work/appimagetool"
(
  cd "$work"
  echo 'e8c1169c4af66c3184d7ee110713d4be04befe671fa358e2c1591ee840553b03  appimagetool' | sha256sum -c -
  chmod +x appimagetool
  # The verified tool is itself a type-2 AppImage. Reuse its embedded runtime.
  head -c "$(./appimagetool --appimage-offset)" appimagetool > runtime
  apt-get download pipewire-bin
  dpkg-deb -x pipewire-bin_*.deb pipewire
)
export PATH="$work:$PATH" APPIMAGE_EXTRACT_AND_RUN=1
python3 packaging/build.py linux --origin "$MEDIA_ORIGIN" --electron-zip "$work/$archive" \
  --runtime-file "$work/runtime" --pipewire-prefix "$work/pipewire/usr"
