/** Developer-only. Publish one document from the very same source modules that
 * ship in the studio. Nothing in this entrypoint is a route on the product. */
import { build, context } from 'esbuild'
import { createServer } from 'node:http'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { browserOptions, validate } from './build-options.mjs'

const root = resolve(import.meta.dirname, '..')
const offlineAssets = Object.fromEntries(
  await Promise.all(
    ['source-han-sans-650.woff2', 'wenkai-quote.woff2', 'tide.png'].map(async (name) => [
      name,
      'data:' +
        (name.endsWith('.png') ? 'image/png' : 'font/woff2') +
        ';base64,' +
        (await readFile(join(root, 'assets', name))).toString('base64'),
    ]),
  ),
)
const base = await browserOptions(false)
const options = {
  ...base,
  define: { ...base.define, __OFFLINE_ASSETS__: JSON.stringify(JSON.stringify(offlineAssets)) },
  entryPoints: ['showroom/index.tsx'],
  outdir: join(root, '.development', 'showroom'),
  splitting: false,
  format: 'iife',
  write: false,
  logLevel: 'warning',
}
const mark = (await readFile(join(root, 'assets', 'noven-icon.png'))).toString('base64')
const documentFor = (result) => {
  validate(result)
  const text = (extension) => result.outputFiles.find((file) => file.path.endsWith(extension))?.text
  if (!text('.js') || !text('.css')) throw new Error('设计实物馆缺少构建产物。')
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="referrer" content="no-referrer"><title>设计实物馆 · 诺文</title>
    <link rel="icon" href="data:image/png;base64,${mark}"><style>${text('.css').replace(/<\/style/gi, '<\\/style')}</style>
    </head><body><div id="root"></div><script>${text('.js').replace(/<\/script/gi, '<\\/script')}</script></body></html>`
}
if (process.argv.includes('--build')) {
  const html = documentFor(await build(options))
  await mkdir(options.outdir, { recursive: true })
  const file = join(options.outdir, 'index.html')
  await writeFile(file, html, { mode: 0o600 })
  console.log(file)
} else {
  const readers = new Set()
  let document = ''
  const pipeline = await context({
    ...options,
    plugins: [
      {
        name: 'showroom',
        setup(builder) {
          builder.onEnd((result) => {
            if (result.errors.length) return
            const updated = documentFor(result)
            if (updated === document) return
            document = updated
            for (const reader of readers) reader.write('data: update\n\n')
          })
        },
      },
    ],
  })
  await pipeline.rebuild()
  await pipeline.watch()
  const server = createServer((req, res) => {
    if (req.headers.host !== '127.0.0.1:' + server.address().port || req.method !== 'GET') {
      res.writeHead(403).end()
      return
    }
    res.setHeader('Cache-Control', 'no-store')
    if (req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html;charset=utf-8', 'X-Frame-Options': 'DENY' }).end(document)
    } else if (req.url === '/changes') {
      readers.add(res)
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      res.write(': ready\n\n')
      res.once('close', () => readers.delete(res))
    } else res.writeHead(404).end()
  })
  server.listen(0, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port + '/'))
  async function stop() {
    for (const reader of readers) reader.end()
    server.close()
    await pipeline.dispose()
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
}
