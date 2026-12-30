import { build } from 'esbuild'
import { mkdir, copyFile, readdir, rm } from 'node:fs/promises'
import { options, browserOptions, validate, webFolder, output } from './build-options.mjs'
import { dirname, join } from 'node:path'
import { writeNotices } from './notices.mjs'

const root = dirname(import.meta.dirname)
const dist = join(root, output)
const preview = !!process.env.NOVEN_PREVIEW_RUN
const web = webFolder
await rm(dist, { recursive: true, force: true })
await mkdir(web, { recursive: true })
const server = await build({
  ...options,
  entryPoints: {
    main: 'src/main.ts',
    desktop: 'src/desktop.ts',
    ...(process.env.NOVEN_NATIVE_STUDIO === '1' && { 'native-studio': 'src/backend/native-studio.ts' }),
    'terminal-host': 'src/backend/engineering/terminal-host.ts',
  },
  outdir: dist,
  outExtension: { '.js': '.mjs' },
  platform: 'node',
  target: 'node22.19',
  external: ['electron', 'trash', 'node-pty'],
})
const client = await build(await browserOptions(preview))
validate(server, true)
validate(client)
if (!preview) await writeNotices(root, dist, server, client)
for (const dir of ['assets', 'licenses']) {
  for (const item of await readdir(join(root, dir), { recursive: true, withFileTypes: true })) {
    if (item.isSymbolicLink() || item.name === 'node_modules') throw new Error('Non-portable resource: ' + item.name)
  }
}
if (preview) {
  // Hashed imports are immutable. The embedded desk also reads unbundled assets.
  for (const type of ['js', 'css']) await copyFile(join(web, 'studio.' + type), join(web, 'initial.' + type))
  const { snapshotAssets } = await import('./preview-tools.mjs')
  await snapshotAssets(join(root, 'assets'), join(dist, 'initial-assets'))
}
for (const file of ['index.html', 'open.js']) await copyFile(join(root, 'src', file), join(web, file))
