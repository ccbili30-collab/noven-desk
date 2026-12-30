/**
 * Ship one native window with compiled Noven code and the author's built-in templates.
 * Nothing from the active profile or any installed assistant belongs in an application bundle.
 */
import { stageTerminal } from './stage-terminal.mjs'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join, dirname, basename } from 'node:path'

const require = createRequire(import.meta.url)
const root = dirname(import.meta.dirname)
const product = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
const electron = dirname(require.resolve('electron/package.json'))
const executable = require('electron')
await stat(executable)
const runtime = join(electron, 'dist')
const mac = process.platform === 'darwin'
const windows = process.platform === 'win32'
const output = join(root, 'release')
await mkdir(output, { recursive: true })
const scratch = await mkdtemp(join(output, '.build-'))
const name = mac ? 'Noven.app' : 'Noven'
const bundle = join(scratch, name)
const destination = join(output, name)
const resources = mac ? join(bundle, 'Contents', 'Resources') : join(bundle, 'resources')
const app = join(resources, 'app')

async function macBundle() {
  const contents = join(bundle, 'Contents')
  const plist = join(contents, 'Info.plist')
  const set = (key, value) => execFileSync('plutil', ['-replace', key, '-string', value, plist])
  set('CFBundleIdentifier', 'studio.noven.desktop')
  set('CFBundleName', product.productName)
  set('CFBundleDisplayName', product.productName)
  set('CFBundleShortVersionString', product.version)
  set('CFBundleVersion', product.version)
  set('CFBundleExecutable', 'Noven')
  set('CFBundleIconFile', 'noven.icns')
  await rename(join(contents, 'MacOS', 'Electron'), join(contents, 'MacOS', 'Noven'))
  const iconSet = join(scratch, 'noven.iconset')
  await mkdir(iconSet)
  for (const size of [16, 32, 128, 256, 512]) {
    for (const ratio of [1, 2]) {
      const file = 'icon_' + size + 'x' + size + (ratio === 1 ? '' : '@2x') + '.png'
      execFileSync('sips', ['-Z', String(size * ratio), join(root, 'assets/noven-icon.png'), '--out', join(iconSet, file)])
    }
  }
  execFileSync('iconutil', ['--convert', 'icns', iconSet, '--output', join(resources, 'noven.icns')])
  await rm(join(resources, 'electron.icns'), { force: true })
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', bundle])
  execFileSync('codesign', ['--verify', '--strict', '--deep', bundle])
}

let keepPrevious = false
try {
  const contents = mac ? join(runtime, 'Electron.app') : runtime
  await cp(contents, bundle, { recursive: true, verbatimSymlinks: true })
  await rm(join(resources, 'default_app.asar'), { force: true })
  await mkdir(app, { recursive: true })
  for (const folder of ['dist', 'assets', 'licenses']) {
    await cp(join(root, folder), join(app, folder), {
      recursive: true, filter: path => !['.DS_Store', 'node_modules', '.git', 'main.mjs', 'README.md', 'README.zh.md', 'README.i18n.yaml'].includes(basename(path)),
    })
  }
  await stageTerminal(app)
  for (const file of ['LICENSE', 'LICENSES.chromium.html']) {
    await cp(join(runtime, file), join(app, 'licenses', 'electron-' + file))
  }
  const { name: pkg, productName, version, description, main, type } = product
  await writeFile(join(app, 'package.json'), JSON.stringify({ name: pkg, productName, version, description, main, type }, null, 2))
  if (mac) await macBundle()
  else await rename(join(bundle, windows ? 'electron.exe' : 'electron'), join(bundle, windows ? 'Noven.exe' : 'Noven'))
  const previous = join(scratch, 'previous')
  const present = await stat(destination).then(() => true, error => { if (error.code !== 'ENOENT') throw error; return false })
  if (present) {
    const prior = JSON.parse(await readFile(join(destination, mac ? 'Contents/Resources' : 'resources', 'app/package.json'), 'utf8'))
    if (prior.name !== product.name) throw new Error('输出位置已有其他应用，请先移开。')
    await rename(destination, previous)
    keepPrevious = true
  }
  try { await rename(bundle, destination) }
  catch (error) {
    if (present) await rename(previous, destination)
    keepPrevious = false
    throw error
  }
  keepPrevious = false
  console.log(destination)
} finally {
  if (keepPrevious) console.warn('上一次打包的应用保留在', join(scratch, 'previous'))
  else await rm(scratch, { recursive: true, force: true })
}
