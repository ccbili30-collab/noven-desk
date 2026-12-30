#!/bin/zsh
set -eu
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
REPO="${0:A:h}"
cd "$REPO"
if ! command -v node >/dev/null 2>&1; then
  print -u2 '从源码启动需要 Node.js（脚本运行环境）及 npm（依赖管理工具）。已打包应用可直接双击。'
  exit 1
fi

# 默认与源码开发窗口共用新资料库，显式指定的隔离目录仍然有效。
if [[ -z "${NOVEN_DATA_ROOT:-}" && -z "${NOVEN_HOME:-}" ]]; then
  unset NOVEN_PROJECTS_ROOT
  export NOVEN_DATA_ROOT="$REPO/noven/.development"
fi
exec node noven/scripts/launch.mjs dev:web "$@"
