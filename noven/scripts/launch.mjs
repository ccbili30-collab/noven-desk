/** Entry for a source checkout. Its only prerequisites are Node.js and npm. */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { output } from './build-options.mjs'
import { createRequire } from 'node:module'

const root = dirname(import.meta.dirname)
const require = createRequire(import.meta.url)
const [target = 'desktop', ...args] = process.argv.slice(2)
const has = file => existsSync(join(root, file))
const env = { ...process.env }
for (const key of Object.keys(env)) {
  if (/^(?:npm_config_(?:prefix|user_agent|workspace|workspaces|node_linker|package_manager_strict)|NODE_PATH|ELECTRON_RUN_AS_NODE)/i.test(key)) {
    delete env[key]
  }
}
function run(command, flags, shell = false) {
  const result = spawnSync(command, flags, { cwd: root, env, shell, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}
function npm(...flags) {
  // Only fixed, developer-supplied options are passed to the Windows command shim.
  run(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['--prefix', '.', ...flags], process.platform === 'win32')
}
if (!['build', 'desktop', 'dev:desktop', 'web', 'dev:web', 'package', 'test', 'verify', 'agent'].includes(target)) {
  throw new Error('未知的诺文启动项。')
}
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
if (![...Object.keys(manifest.devDependencies), ...Object.keys(manifest.dependencies)]
  .every(name => has('node_modules/' + name + '/package.json'))) {
  npm('ci', '--include=dev', '--no-audit', '--no-fund')
}
if (!has('dist/web/studio.js') || !has('dist/desktop.mjs') || !has('dist/main.mjs') || !has('dist/terminal-host.mjs')
    || target.startsWith('dev:') || ['build', 'package', 'test', 'verify'].includes(target)) npm('run', 'build')
if (target === 'package') run(process.execPath, ['scripts/package.mjs'])
else if (target === 'test' || target === 'verify') {
  npm('test')
  if (target === 'verify') npm('run', 'test:desktop')
}
else if (target.endsWith('desktop')) run(require('electron'), [root, ...args])
else if (target !== 'build') {
  process.chdir(root)
  process.argv = [process.execPath, join(root, output, 'main.mjs'), ...(target === 'agent' ? ['agent'] : []), ...args]
  const { notifyPreview } = await import('../' + output + '/main.mjs')
  if (target === 'dev:web' && notifyPreview) {
    const { watchPreview } = await import('./preview-tools.mjs')
    const { browserOptions, validate } = await import('./build-options.mjs')
    await watchPreview(await browserOptions(true), validate, notifyPreview)
  }
}
