#!/bin/sh
set -eu
cd "$(dirname "$0")"
if [ "$(uname -s)" != Darwin ] || [ "$(uname -m)" != arm64 ]; then
  echo "此安装包仅适用于 Apple Silicon Mac。"
  exit 1
fi
echo "正在校验 CAW 离线安装包…"
echo 'PAYLOAD_SHA256  CAW.tar.gz' | /usr/bin/shasum -a 256 -c -
tmp=$(/usr/bin/mktemp -d)
trap '/bin/rm -rf "$tmp"' EXIT
/usr/bin/tar -xzf CAW.tar.gz -C "$tmp"
"$tmp/app/node" "$tmp/app/install.mjs" install "$@"
