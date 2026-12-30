// Daily check from the engineering pane. The release gate and packaging remain separate.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { engine, root } from './identity.mjs'

const project = join(root, '..')
const env = { ...process.env, pnpm_config_verify_deps_before_run: 'false' }
for (const key of ['ELECTRON_RUN_AS_NODE', 'ELECTRON_RENDERER_URL', 'NOVEN_PREVIEW_RUN']) delete env[key]
function execute(cwd, command, args) {
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit' })
  if (result.error?.code === 'ENOENT') {
    console.error('找不到运行工具，请按原生窗口说明检查开发环境。', command)
  }
  return result.status ?? 1
}
function check() {
  if (!existsSync(join(engine, 'node_modules', 'vitest', 'package.json'))) {
    console.error('这份工程还没有桌面依赖。请先按 native/README.zh.md（原生窗口说明）准备依赖。')
    return 1
  }
  const shell = execute(root, process.execPath, [
    '--test', 'scripts/source-profile.test.mjs', 'scripts/verify-neutral.test.mjs'
  ])
  if (shell) return shell
  console.log('1/2  画布、文件与工程')
  const canvas = execute(project, process.execPath, ['noven/scripts/launch.mjs', 'test'])
  if (canvas) return canvas
  console.log('2/2  桌面对话、历史记录与助手操作')
  // Use the desktop's own test runner. Re-select the desktop runtime even after a failed test.
  let desktop
  let restore
  try {
    desktop = execute(engine, 'pnpm', [
      'test',
      'src/main/startup/studio-',
      'src/main/mcp-servers/studio-',
      'src/main/preview/',
      'src/main/startup/quit/studio-',
      'src/main/window/security/main-window-webview-security.test.ts',
      'src/renderer/src/store/slices/worktrees/metadata/worktree-lineage-refresh.test.ts',
      'src/renderer/src/components/native-chat/links/actions/',
      'src/renderer/src/components/native-chat/session/structured/delivery/structured-agent-session-paired-send.test.ts',
      'src/renderer/src/studio/',
      'src/shared/app-lifecycle/identity/studio-',
      'src/main/ipc/renderer-requests/studio-',
      'src/renderer/src/components/native-chat/composer/'
    ])
  } finally {
    restore = execute(engine, 'pnpm', ['run', 'ensure:electron-runtime'])
  }
  if (restore) console.error('桌面依赖未恢复，请检查原生窗口的运行环境。')
  return desktop || restore
}
process.exitCode = check()
