#!/bin/zsh
set -eu
cd "${0:A:h}"
metadata=native/distribution.json
version="$(/usr/bin/plutil -extract version raw -o - "$metadata")"
name="$(/usr/bin/plutil -extract name raw -o - "$metadata")"
identifier="$(/usr/bin/plutil -extract appId raw -o - "$metadata")"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
# 日用安装优先。签名记录存在时，禁止退回临时签名包或开发版。
fixed="$HOME/Library/Application Support/Noven Signing"
packaged=0
for directory in "$HOME/Applications" "$PWD/native/release/$version" "$PWD/native/engine/dist/mac-arm64"; do
  bundle="$directory/$name.app"
  info="$bundle/Contents/Info.plist"
  [[ -f "$info" && -x "$bundle/Contents/MacOS/$name" ]] || continue
  [[ "$(/usr/bin/plutil -extract CFBundleIdentifier raw -o - "$info")" == "$identifier" ]] || continue
  packaged=1
  [[ "$(/usr/bin/plutil -extract CFBundleShortVersionString raw -o - "$info")" == "$version" ]] || continue
  node native/scripts/mac-signing.mjs verify "$bundle" 2>/dev/null || continue
  if (( $# )); then
    exec /usr/bin/open "$bundle" --args "$@"
  fi
  exec /usr/bin/open "$bundle"
done
if [[ -d "$fixed" || "$packaged" == 1 ]]; then
  print -u2 "未找到签名匹配的诺文 $version。请核对日用安装和本机签名记录。"
  exit 1
fi
exec node native/scripts/start-source.mjs "$@"
