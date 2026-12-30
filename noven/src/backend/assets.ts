import { imageReadFailure } from './image-response.ts'
import { readFile, readdir } from 'node:fs/promises'
import { webAssetType } from 'noven-ledger'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ASSETS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets')
const ASSET_NAME = /^[a-z0-9-]+\.(webp|png|jpg|svg|woff2|html|js|css)$/
/** Serve one packaged asset; unknown or malformed names are a plain 404. */
export async function serveAsset(request: Request): Promise<Response> {
  const params = new URL(request.url).searchParams
  const name = params.get('name') ?? ''
  const initial = process.env.NOVEN_PREVIEW_RUN && params.get('compare') === 'initial'
  const folder = initial ? join(import.meta.dirname, 'initial-assets') : ASSETS_DIR
  if (name === 'theme-catalog.json') {
    const root = join(folder, 'themes')
    const entries = await readdir(root, { withFileTypes: true })
    const bundles = entries.filter(e => e.isDirectory() && /^[a-z0-9-]+$/.test(e.name))
    const packs = await Promise.all(bundles.map(async ({ name: id }) => {
      const manifest = JSON.parse(await readFile(join(root, id, 'template.json'), 'utf8'))
      if (manifest.id !== id || manifest.cover !== 'cover.svg') throw new Error('Invalid built-in theme: ' + id)
      return { ...manifest, artwork: await readFile(join(root, id, 'cover.svg'), 'utf8') }
    }))
    return Response.json(packs, { headers: { 'cache-control': 'no-store' } })
  }
  const bundled = /^themes\/[a-z0-9-]+\/[a-z0-9-]+\.(html|webp|svg)$/.test(name)
  if (!bundled && !ASSET_NAME.test(name)) return new Response('not found', { status: 404 })
  try {
    const body = await readFile(join(folder, name))
    const ext = name.slice(name.lastIndexOf('.') + 1)
    return new Response(body, { headers: {
      'content-type': webAssetType(name),
      'cache-control': process.env.NOVEN_PREVIEW_RUN || bundled || ext === 'html' || ext === 'js' || ext === 'css' ? 'no-store' : 'public, max-age=3600',
    } })
  } catch (error) {
    return imageReadFailure(error)
  }
}
