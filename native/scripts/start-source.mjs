// Run the real desktop renderer and studio together without building or touching an application bundle.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { sourceEnvironment } from './source-profile.mjs'
import { join, resolve } from 'node:path'
import { engine, patches, root } from './identity.mjs'

const argv = process.argv.slice(2)
const buildOnly = argv[0] === '--build-only'
const rebuild = buildOnly || argv[0] === '--build'
if (rebuild) argv.shift()
const canvas = resolve(root, '../noven')
const env = { ...process.env, pnpm_config_verify_deps_before_run: 'false' }
delete env.ELECTRON_RUN_AS_NODE
delete env.ELECTRON_RENDERER_URL
delete env.NOVEN_PREVIEW_RUN
const run = (cwd, command, args) => execFileSync(command, args, { cwd, env, stdio: 'inherit' })
if (![join(engine,'node_modules/electron'),join(canvas,'node_modules/esbuild')].every(path=>existsSync(path))) {
  console.error('电脑端的依赖还没有准备齐。请按 native/README.zh.md（原生窗口说明）准备源码和依赖。')
  process.exit(1)
}
// [设计意图] 画布和窗口共用动效、回复与拖放。只更新画布时，两边也必须指向同一版源码。
const outputs = [
  join(canvas, 'dist/native-studio.mjs'),
  join(canvas, 'dist/web/studio.js'),
  join(canvas, 'dist/web/index.html'),
  ...['main/index.js', 'renderer/index.html', 'preload/index.js', 'cli/index.js'].map(file => join(engine, 'out', file))
]
const modified = path => statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0
function needsBuild() {
  const oldest = Math.min(...outputs.map(modified))
  if (!oldest) return true
  const newer = path => modified(path) > oldest
  if ([...patches, join(root, 'distribution.json'), join(canvas, 'package.json'), join(canvas, 'tsconfig.json')].some(newer)) return true
  const roots = [join(engine,'src'),join(engine,'config'),...['src','scripts','assets'].map(name=>join(canvas,name))]
  return roots.some(dir => {
    return newer(dir) || readdirSync(dir, { recursive: true, withFileTypes: true }).some(entry =>
      !entry.name.startsWith('.') && newer(join(entry.parentPath, entry.name)))
  })
}
if (rebuild || needsBuild()) {
  run(engine, process.execPath, [join(root, 'scripts/prepare.mjs'), '--working-copy'])
  execFileSync('npm', ['run','build'], {cwd: canvas, env:{...env, NOVEN_NATIVE_STUDIO:'1'}, stdio:'inherit'})
  run(engine, 'pnpm', ['run','build:cli'])
  run(engine, 'pnpm', ['run','build:electron-vite'])
  run(engine, 'pnpm', ['run','ensure:electron-runtime'])
}
if (!outputs.every(path => existsSync(path))) throw new Error('请重新构建原生窗口和画布。')
if (!buildOnly) {
  const electron = createRequire(join(engine,'package.json'))('electron')
  const source = sourceEnvironment(env)
  const result = spawnSync(electron, [engine, '--user-data-dir=' + source.ORCA_USER_DATA_PATH, ...argv], {
    cwd: engine, env: source, stdio: 'inherit'
  })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
}
