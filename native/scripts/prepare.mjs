import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { engine, patches, profile, root } from './identity.mjs'

const development = process.argv.length === 3 && process.argv[2] === '--working-copy'
if (process.argv.length > 2 && !development) throw new Error('Use --working-copy or no arguments.')

const git = (args, quiet = false) =>
  execFileSync('git', args, {
    cwd: engine,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', quiet ? 'pipe' : 'inherit']
  }).trim()

if (!existsSync(engine)) {
  execFileSync(
    'git',
    ['clone', '--no-tags', '--depth=1', '--branch', profile.tag, profile.repository, engine],
    { cwd: root, stdio: 'inherit' }
  )
}
if (!existsSync(join(engine, '.git')) || git(['rev-parse', 'HEAD']) !== profile.commit) {
  throw new Error(
    'The local engine must be a dedicated checkout at the pinned commit. No files changed.'
  )
}

const modified = git(['status', '--porcelain', '--untracked-files=no'])
if (modified && development) {
  // 编辑中的窗口无需先更新发布差异。只认固定底座上已准备好的本版工作区，不重放旧改动。
  const config = readFileSync(join(engine, 'config/electron-builder.config.cjs'), 'utf8')
  const files = [
    'src/main/startup/studio-service.ts',
    'src/renderer/src/studio/StudioShell.tsx',
    'src/shared/app-lifecycle/identity/lab-policy.ts'
  ]
  if (
    !files.every(path => existsSync(join(engine, path))) ||
    !config.includes("const appId = '" + profile.appId + "'") ||
    !config.includes("productName: '" + profile.name + "'")
  ) throw new Error('当前目录不是已准备好的诺文桌面源码，保留了本地修改。')
} else if (modified) {
  try {
    git(['apply', '--reverse', '--check', ...patches], true)
  } catch {
    throw new Error(
      'The working copy has local changes or a different overlay. Preserve those changes before rebuilding.'
    )
  }
} else {
  git(['apply', '--check', ...patches])
  git(['apply', ...patches])
}
if (!development) git(['diff', '--check'])
console.log(profile.name, profile.version, profile.commit)
await import('./icon.mjs')
