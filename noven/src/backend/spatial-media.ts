import { imageReadFailure } from './image-response.ts'
import type { WorkHost } from 'noven-host'
/** Explicit requests for project images. Browsing a layout is read-only. */
import { isAuthorizedProjectRoot, requestFields, readProjectImage, storeDataUrlToMedia } from 'noven-ledger'

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

/** Store and retrieve images for a registered project. */
export async function serveSpatialMedia(request: Request, ctx: WorkHost): Promise<Response> {
  if (request.method === 'GET') {
    const url = new URL(request.url)
    const rawDir = url.searchParams.get('projectDir') ?? ''
    const file = url.searchParams.get('file') ?? ''
    if (!rawDir || !file) {
      return new Response('not found', { status: 404 })
    }
    const projectDir = await isAuthorizedProjectRoot(ctx, rawDir)
    if (!projectDir) return jsonResponse({ error: 'Unknown workspace' }, 403)
    try {
      const body = await readProjectImage(projectDir, file)
      const ext = file.slice(file.lastIndexOf('.') + 1).toLowerCase()
      return new Response(new Uint8Array(body), {
        headers: {
          'content-type': MIME_BY_EXT[ext] ?? 'application/octet-stream',
          'cache-control': 'public, max-age=31536000, immutable',
        },
      })
    } catch (error) {
      return imageReadFailure(error)
    }
  }

  const body = await requestFields(request)
  if (body instanceof Response) return body
  if (typeof body.projectDir !== 'string' || !body.projectDir.trim() || typeof body.dataUrl !== 'string') {
    return jsonResponse({ error: 'projectDir and dataUrl are required' }, 400)
  }
  const projectDir = await isAuthorizedProjectRoot(ctx, body.projectDir)
  if (!projectDir) return jsonResponse({ error: 'Unknown workspace' }, 403)
  const stored = await storeDataUrlToMedia(projectDir, body.dataUrl)
  if (!stored) return jsonResponse({ error: 'Unsupported or empty image dataUrl' }, 400)
  return jsonResponse({ ok: true, file: stored.file, url: stored.url })
}
