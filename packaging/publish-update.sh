#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ $# != 3 || ! $3 =~ ^[a-zA-Z0-9_][a-zA-Z0-9_.@-]*$ ]]; then
  echo 'Usage: bash packaging/publish-update.sh linux-x64|win32-x64 https://host user@host' >&2
  exit 2
fi
platform=$1
host=$3
node packaging/sign-update.cjs "$platform" "$2"
file=$(node -p "require('./electron/update-format.cjs').filename(process.argv[1],require('./package.json').version)" "$platform")
hash=$(sha256sum "release/$file" | cut -d' ' -f1)
dir=/var/www/vibecord/updates
stage=$(ssh "$host" "mktemp -d '$dir/.upload.XXXXXXXX'")
[[ $stage =~ ^/var/www/vibecord/updates/\.upload\.[a-zA-Z0-9]{8}$ ]]
scp "release/$file" "release/$platform.json" "$host:$stage/"
ssh "$host" bash -s -- "$stage" "$file" "$platform.json" "$hash" <<'REMOTE'
set -euo pipefail
cd "$1"
printf '%s  %s\n' "$4" "$2" | sha256sum -c -
chmod 644 "$2" "$3"
if [[ -e ../$2 ]]; then
  cmp "$2" "../$2" || { echo 'Version already published with different contents' >&2; exit 1; }
  rm "$2"
else
  ln "$2" "../$2"
  rm "$2"
fi
mv -f "$3" "../$3"
cd ..
rmdir "$1"
REMOTE
