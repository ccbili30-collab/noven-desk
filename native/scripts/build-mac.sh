#!/bin/bash
# From a pinned, full checkout to a side-by-side Apple Silicon application.
set -euo pipefail
cd "$(dirname "$0")/.."
lab="$PWD"
if [[ "$(uname -sm)" != 'Darwin arm64' ]]; then
  echo '本脚本用于苹果芯片电脑。' >&2; exit 1
fi
if [[ "$#" -gt 1 || ( "$#" -eq 1 && "$1" != '--reuse-deps' ) ]]; then
  echo '只支持 --reuse-deps（沿用已安装依赖）。' >&2; exit 1
fi
reuse="$#"
# Detect a missing or changed login identity before downloading or compiling anything.
node scripts/mac-signing.mjs identity >/dev/null
cache="$(node -p 'process.env.NOVEN_BUILD_CACHE || process.cwd()+"/cache"')"
mkdir -p "$cache/home" "$cache/tmp"
cargoHome="$(node -p 'process.env.CARGO_HOME || (require("fs").existsSync(process.argv[1]+"/cargo/bin/cargo") ? process.argv[1]+"/cargo" : process.env.HOME+"/.cargo")' "$cache")"
rustHome="$(node -p 'process.env.RUSTUP_HOME || (require("fs").existsSync(process.argv[1]+"/rust/toolchains") ? process.argv[1]+"/rust" : process.env.HOME+"/.rustup")' "$cache")"
run() {
  /usr/bin/env -i HOME="$cache/home" TMPDIR="$cache/tmp/" USER="$(id -un)" LOGNAME="$(id -un)" \
    SHELL=/bin/zsh PATH="$cargoHome/bin:$PATH" LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 \
    CI=true HUSKY=0 ORCA_BACKGROUND_LAUNCH=1 CSC_IDENTITY_AUTO_DISCOVERY=false \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 ORCA_PNPM_GLOBAL_VIRTUAL_STORE=0 \
    pnpm_config_verify_deps_before_run=false \
    electron_config_cache="$cache/electron" ELECTRON_CACHE="$cache/electron" \
    npm_config_cache="$cache/npm" ORCA_NODE_RUNTIME_CACHE_DIR="$cache/runtime" \
    CARGO_HOME="$cargoHome" RUSTUP_HOME="$rustHome" RAYON_NUM_THREADS=3 \
    NODE_OPTIONS=--max-old-space-size=6820 "$@"
}
run node -e "if (process.versions.node.split('.')[0] !== '24') throw Error('需要第 24 版的脚本运行环境')"
if [[ "$reuse" -eq 0 ]]; then run cargo --version; fi
run node scripts/prepare.mjs
run node scripts/snapshot.mjs --compare
(
  cd ../noven
  if [[ "$reuse" -eq 0 ]]; then run env ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci --no-audit --no-fund --ignore-scripts; fi
  run env NOVEN_NATIVE_STUDIO=1 npm run build
)
version="$(node -p 'require("./distribution.json").version')"
commit="$(node -p 'require("./distribution.json").commit')"
cd engine
if [[ "$reuse" -eq 0 ]]; then
  run pnpm install --frozen-lockfile --ignore-scripts --store-dir "$cache/pnpm"
  (cd node_modules/bun && run node install.js)
  run node node_modules/electron/install.js
  run env ORCA_STRICT_NATIVE_REBUILD=1 ORCA_STRICT_ELECTRON_INSTALL=1 pnpm run postinstall
  run pnpm -C mobile install --ignore-scripts --frozen-lockfile --store-dir "$cache/pnpm"
  run pnpm -C mobile run postinstall
fi
run pnpm run typecheck
run pnpm exec bun --version
run pnpm run build:desktop:assets
run pnpm run build:native
run pnpm run ensure:electron-runtime
# Cache generation includes the staging directory in bytecode. Keep it out of the developer's home.
stage="$(mktemp -d /private/tmp/noven-package.XXXXXXXX)"
trap '[[ "$stage" == /private/tmp/noven-package.???????? ]] && /bin/rm -rf -- "$stage"' EXIT
# Only the final sealing step has access to the login keychain.
run env ORCA_COMPUTER_MACOS_SIGN_IDENTITY=- ORCA_BUILD_COMMIT="$commit" ORCA_LOCAL_BUILD_VERSION="$version" \
  pnpm exec electron-builder --config "$lab/scripts/builder.cjs" --mac --arm64 --dir --publish never \
    --config.directories.output="$stage"
name="$(/usr/bin/plutil -extract name raw -o - "$lab/distribution.json")"
candidate="$stage/mac-arm64/$name.app"
run /bin/bash "$lab/scripts/sign-mac.sh" "$candidate"
run node "$lab/scripts/verify-mac.mjs" "$candidate"
mkdir -p dist/mac-arm64
node "$lab/scripts/promote-mac.mjs" "$candidate"
echo "已生成本机签名应用，归档前请完成真实交互验收。"
