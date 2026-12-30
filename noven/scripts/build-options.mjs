import { realpathSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { dirname, join, relative, isAbsolute } from 'node:path'

const root = dirname(import.meta.dirname)
// A candidate may keep serving while the ordinary app builds in the same checkout.
export const output = process.env.NOVEN_PREVIEW_RUN ? '.preview-dist' : 'dist'
export const webFolder = join(root, output, 'web')
export const options = {
  absWorkingDir: root,
  bundle: true,
  format: 'esm',
  splitting: true,
  metafile: true,
  tsconfig: 'tsconfig.json',
  legalComments: 'eof',
  logLevel: 'info',
  chunkNames: 'part-[hash]',
}
export async function browserOptions(preview) {
  return {
    ...options,
    entryPoints: ['src/frontend/studio.tsx'],
    outdir: webFolder,
    platform: 'browser',
    plugins: preview ? [(await import('./preview-tools.mjs')).locations(root)] : [],
    define: { __NOVEN_PREVIEW__: String(preview), 'process.env.NODE_ENV': '"production"' },
    target: 'es2023',
    minify: true,
    loader: { '.module.css': 'local-css' },
  }
}
// A successful build must still work when this folder is copied out of the development repository.
const localRoot = realpathSync(root)
export function validate(graph, server = false) {
  for (const [name, input] of Object.entries(graph.metafile.inputs)) {
    const local = relative(localRoot, realpathSync(join(root, name)))
    if (isAbsolute(name) || isAbsolute(local) || local.startsWith('..') || name.includes('@deepseek-ai/')) {
      throw new Error('Build depends on a file outside Noven: ' + name)
    }
    for (const edge of input.imports) {
      if (name.startsWith('src/protocol/') && !edge.path.startsWith('src/protocol/')) {
        throw new Error('Protocol imports an implementation: ' + edge.path)
      }
      if (
        name.startsWith('src/') &&
        !name.startsWith('src/intelligence/') &&
        !name.startsWith('src/import/') &&
        name !== 'src/backend/server.ts' &&
        name !== 'src/main.ts' &&
        edge.path.startsWith('src/intelligence/')
      ) {
        throw new Error('Workspace imports an assistant implementation: ' + name)
      }
    }
  }
  for (const [name, bundle] of Object.entries(graph.metafile.outputs)) {
    for (const edge of bundle.imports) {
      if (!edge.external || (isBuiltin(edge.path) && server)) continue
      if (name === output + '/terminal-host.mjs' && edge.path === 'node-pty') continue
      if (name === output + '/main.mjs' && edge.path === 'trash') continue
      if (name === output + '/desktop.mjs' && edge.path === 'electron') continue
      throw new Error('Unexpected runtime dependency in ' + name + ': ' + edge.path)
    }
  }
}
