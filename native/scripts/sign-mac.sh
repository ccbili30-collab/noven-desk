#!/bin/bash
# Seal all owners from the inside out with the same local identity.
set -euo pipefail
cd "$(dirname "$0")/../engine"
name="$(/usr/bin/plutil -extract name raw -o - ../distribution.json)"
identifier="$(/usr/bin/plutil -extract appId raw -o - ../distribution.json)"
bundle="${1:-dist/mac-arm64/$name.app}"
[ "$(/usr/bin/plutil -extract CFBundleIdentifier raw "$bundle/Contents/Info.plist")" = "$identifier" ]
identity="$(node ../scripts/mac-signing.mjs identity)"
[[ "$identity" =~ ^[0-9A-F]{40}$ ]] || exit 1
# Only the system signer needs the real login keychain search list.
signing_home="$(node -p 'require("node:os").userInfo().homedir')"
sign_component() {
  HOME="$signing_home" /usr/bin/codesign --force --timestamp=none --sign "$identity" "$@"
}
if [[ "${2:-}" == '--reseal' ]]; then
  /usr/bin/codesign --verify --deep --strict "$bundle"
elif [[ $# -gt 1 ]]; then
  exit 1
fi
resources="$bundle/Contents/Resources"
agents="$bundle/Contents/Helpers/Orca Agents.app"
# Strip only the build symbols, before sealing their respective owners. The two
# terminal hosts load separate copies. Neither may carry the developer's path.
for binary in "$resources"/{orca_history_swipe,orca_menu_dead_key,orca_shipit_scheduling}.node \
  "$resources/node_modules/node-pty/build/Release"/{pty.node,spawn-helper} \
  "$agents/Contents/Resources/daemon/node_modules/node-pty/build/Release"/{pty.node,spawn-helper}; do
  if [[ "${2:-}" != '--reseal' ]]; then
    /usr/bin/strip -S -o "$binary.stripped" "$binary"
    mv "$binary.stripped" "$binary"
  fi
  sign_component "$binary"
done
for helper in "$agents" "$resources/Orca Computer Use.app" "$resources/Orca Menu Bar.app"; do
  sign_component --preserve-metadata=identifier,flags,entitlements "$helper"
done
for binary in "$bundle/Contents/MacOS/"orca-*; do
  sign_component --identifier "$identifier.${binary##*/orca-}" "$binary"
done
studio="$resources/studio"
if [[ "${2:-}" != '--reseal' ]]; then
  node --input-type=module -e 'import {stageTerminal} from "../../noven/scripts/stage-terminal.mjs"; await stageTerminal(process.argv[1])' "$studio"
fi
for binary in "$studio/node_modules/node-pty/prebuilds/darwin-arm64/"{spawn-helper,pty.node}; do
  sign_component "$binary"
done
for framework in "$bundle/Contents/Frameworks/"*.framework; do
  sign_component --deep "$framework"
done
for helper in "$bundle/Contents/Frameworks/"*.app; do
  sign_component --entitlements resources/build/entitlements.mac.plist "$helper"
done
sign_component --entitlements resources/build/entitlements.mac.plist "$bundle"
/usr/bin/codesign --verify --deep --strict --verbose=1 "$bundle"
node ../scripts/mac-signing.mjs verify "$bundle"
