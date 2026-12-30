/** Build-only metadata. Normal installations have neither the TypeScript parser nor source locations. */
import { createHash } from 'node:crypto'
import { cp, readFile, writeFile, rename, rm } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { context } from 'esbuild'
import ts from 'typescript'

/** Keep the frame's own relative requests on the same frozen version as its parent. */
export async function snapshotAssets(source, target) {
  await cp(source, target, { recursive: true })
  for (const name of ['spatial-canvas.html', 'spatial-widgets.js']) {
    const file = join(target, name)
    const text = await readFile(file, 'utf8')
    await writeFile(file, text.replaceAll('api/noven-assets?name=', 'api/noven-assets?compare=initial&name='))
  }
}

export function locations(root) {
  return {
    name: 'noven-preview',
    setup(build) {
      build.onLoad({ filter: /\.tsx$/ }, async ({ path }) => {
        const file = relative(root, path).split(sep).join('/')
        if (!/^src\/(?:frontend|controls)\//.test(file)) return
        const code = await readFile(path, 'utf8')
        const digest = createHash('sha256').update(code).digest('hex').slice(0, 20)
        const ast = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX)
        const pieces = []
        let start = 0
        function visit(node) {
          if (
            (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
            ts.isIdentifier(node.tagName) &&
            /^[a-z]/.test(node.tagName.text)
          ) {
            const { line, character } = ast.getLineAndCharacterOfPosition(node.getStart(ast))
            const end = node.tagName.getEnd()
            const key = [file, line + 1, character + 1, digest].join(':')
            pieces.push(code.slice(start, end), ' data-nv-location="' + key + '"')
            start = end
          }
          ts.forEachChild(node, visit)
        }
        visit(ast)
        pieces.push(code.slice(start))
        return { contents: pieces.join(''), loader: 'tsx' }
      })
    },
  }
}

/** Keep the last good bundle available. Commit hashed chunks first, then the entry file. */
export async function watchPreview(options, validate, notify) {
  let failed = false
  const watcher = await context({
    ...options,
    write: false,
    plugins: [
      ...options.plugins,
      {
        name: 'noven-preview-updates',
        setup(build) {
          build.onEnd(async (result) => {
            try {
              if (result.errors.length) {
                failed = true
                notify('preview-error')
                return
              }
              validate(result)
              const updates = []
              for (const file of result.outputFiles) {
                const before = await readFile(file.path).catch(() => undefined)
                if (!before?.equals(file.contents)) updates.push(file)
              }
              updates.sort((a, b) => Number(a.path.endsWith('studio.js')) - Number(b.path.endsWith('studio.js')))
              for (const file of updates) {
                const pending = file.path + '.next-' + process.pid
                try {
                  await writeFile(pending, file.contents, { flag: 'wx' })
                  await rename(pending, file.path)
                } finally {
                  await rm(pending, { force: true })
                }
              }
              if (updates.some((file) => file.path.endsWith('.js'))) notify('preview-built')
              else if (updates.length) notify('preview-style')
              else if (failed) notify('preview-unchanged')
              failed = false
            } catch (error) {
              console.error(error)
              failed = true
              notify('preview-error')
            }
          })
        },
      },
    ],
  })
  await watcher.watch()
  const stop = () => void watcher.dispose()
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
}
