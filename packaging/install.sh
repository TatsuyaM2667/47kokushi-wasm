#!/bin/sh
# ビルド済みのデスクトップ版をインストールする（Chimera Linux / Arch Linux 共通）。
#   npm run app:build && doas sh packaging/install.sh          # /usr/local へ
#   PREFIX=/usr DESTDIR=pkgdir sh packaging/install.sh          # パッケージ作成用
set -eu
PREFIX="${PREFIX:-/usr/local}"
DESTDIR="${DESTDIR:-}"
here="$(cd "$(dirname "$0")/.." && pwd)"
bin="$here/src-tauri/target/release/kokushi47"
[ -x "$bin" ] || { echo "先に npm run app:build を実行してください" >&2; exit 1; }
install -Dm755 "$bin" "$DESTDIR$PREFIX/bin/kokushi47"
install -Dm644 "$here/packaging/kokushi47.desktop" "$DESTDIR$PREFIX/share/applications/kokushi47.desktop"
install -Dm644 "$here/src-tauri/icons/icon.png" "$DESTDIR$PREFIX/share/icons/hicolor/512x512/apps/kokushi47.png"
echo "installed: $DESTDIR$PREFIX/bin/kokushi47"
