import { createHash, randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { webAssetType } from 'noven-ledger'
import { IMPORT_BODY_LIMIT } from 'noven-ledger/project-import'
import { FRAME_FS_PREFIX } from 'noven-ledger/document-client'
import { serveFrameFs } from '../workbench/frames.ts'
import { observeFolders } from './workspace/watch.ts'
import type { WorkHost } from './host.ts'
import type { Routes } from './routes.ts'

const randomKey = () => randomBytes(32).toString('base64url')
const pagePolicy = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
  "connect-src 'self' blob: data:", "img-src 'self' data: blob: https:", "media-src 'self' blob: data:",
  "font-src 'self' data:", "frame-src 'self' blob: https: http:", "object-src 'none'",
  "worker-src 'self' blob:", "base-uri 'self'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ')

async function asRequest(input: IncomingMessage, url: URL, signal: AbortSignal): Promise<Request | Response> {
  const headers = new Headers()
  for (const [key, value] of Object.entries(input.headers)) {
    if (typeof value === 'string' && !['cookie', 'authorization', 'x-noven-access', 'x-noven-engineering', 'x-forwarded-proto'].includes(key)) {
      headers.set(key, value)
    }
  }
  const method = input.method ?? ''
  if (method === 'HEAD' || method === 'GET') return new Request(url, { method, headers, signal })
  if (method !== 'POST') return new Response(null, { status: 405 })
  const chunks: Buffer[] = []
  let size = 0
  if (Number(input.headers['content-length']) > IMPORT_BODY_LIMIT) return new Response(null, { status: 413 })
  for await (const chunk of input) {
    size += chunk.length
    if (size > IMPORT_BODY_LIMIT) return new Response(null, { status: 413 })
    chunks.push(chunk)
  }
  return new Request(url, { method, headers, signal, body: Buffer.concat(chunks, size) })
}

/** Bind browser admission to one loopback listener. The fragment never enters a request URL or a project. */
export function browserHost(web: string, routes: Routes, trashItem: WorkHost['trashItem'], embedded = false) {
  // The signed desktop shell loads this page in a separate origin. Ordinary browser windows keep the strict policy.
  const policy = embedded ? pagePolicy.replace("frame-ancestors 'none'", "frame-ancestors file:") : pagePolicy
  const cookieScope = embedded ? 'Secure; SameSite=None; Partitioned' : 'SameSite=Strict'
  const key = randomKey()
  const session = randomKey()
  // Browser cookies cross localhost ports. Only a window opened with this launch fragment
  // gets the independent execution capability. It never goes to the project or the agent.
  const engineeringKey = randomKey()
  const readers = new Set<ServerResponse>()
  let origin = ''
  let hostname = ''
  let cookie = ''
  let closing = false
  const host: WorkHost = {
    root: {}, trashItem, desktopFrame:embedded,
    admit(request) {
      const source = request.headers.origin
      const site = request.headers['sec-fetch-site']
      if (request.headers.host !== hostname || (source && source !== origin) || (site && site !== 'same-origin' && site !== 'none')) {
        return { rejection: 403 }
      }
      return request.headers.cookie?.split(/;\s*/).includes(cookie) ? { accepted: true } : { rejection: 401 }
    },
  }

  const send = async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const fail = (status: number) => { res.writeHead(status); res.end() }
    if (closing || !origin) return fail(503)
    if (req.headers.host !== hostname || !req.url?.startsWith('/')) return fail(403)
    const url = new URL(req.url, origin)
    if (url.origin !== origin) return fail(403)
    const path = url.pathname
    if (path === '/' && req.method === 'HEAD') {
      const run = process.env.NOVEN_PREVIEW_RUN
      if (run && /^[a-f0-9-]{36}$/.test(run)) res.setHeader('X-Noven-Run', run)
      res.setHeader('X-Noven-Window', createHash('sha256').update(key).digest('hex'))
      return fail(204)
    }
    // Only the short-lived per-preview key admits a sandboxed frame with an opaque origin.
    if (path.startsWith(FRAME_FS_PREFIX + '/')) return serveFrameFs(req, res, host)
    if (path === '/api/open' && req.method === 'POST') {
      if (req.headers.origin !== origin || req.headers['x-noven-access'] !== key) return fail(403)
      res.setHeader('X-Noven-Engineering', engineeringKey)
      res.setHeader('Set-Cookie', cookie + '; HttpOnly; ' + cookieScope + '; Path=/')
      return fail(204)
    }
    const admission = host.admit(req)
    const boot = path === '/' || path === '/open.js'
    if (!boot && 'rejection' in admission) return fail(admission.rejection)
    if (path.startsWith('/api/')) {
      if (req.method === 'POST' && req.headers.origin !== origin) return fail(403)
      if (path === '/api/engineering' && req.headers['x-noven-engineering'] !== engineeringKey) return fail(403)
      if (path === '/api/events' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' })
        res.write(': connected\n\n')
        readers.add(res)
        res.once('close', () => readers.delete(res))
        await observeFolders(host, url.searchParams, res)
        return
      }
      const abort = new AbortController()
      res.once('close', () => abort.abort())
      const input = await asRequest(req, url, abort.signal)
      const response = input instanceof Response ? input : await routes.handle(input)
      res.writeHead(response.status, Object.fromEntries(response.headers))
      if (req.method === 'HEAD' || !response.body) return res.end()
      res.end(Buffer.from(await response.arrayBuffer()))
      return
    }
    if (!['GET', 'HEAD'].includes(req.method ?? '')) return fail(405)
    const file = path === '/' ? 'index.html' : path.slice(1)
    if (!/^(?:index\.html|[\w-]+\.(?:js|css|png|woff2))$/.test(file)) return fail(404)
    const bytes = await readFile(join(web, file)).catch(() => undefined)
    if (!bytes) return fail(404)
    res.setHeader('Content-Security-Policy', policy)
    res.setHeader('Content-Type', webAssetType(file))
    res.end(req.method === 'HEAD' ? undefined : bytes)
  }

  return {
    host,
    bind(port: number) {
      hostname = '127.0.0.1:' + port
      origin = 'http://' + hostname
      cookie = 'noven_' + port + '=' + session
      return { origin, url: origin + '/#open=' + key }
    },
    notify(channel: string) {
      for (const res of readers) {
        if (!res.write('data: ' + JSON.stringify(channel) + '\n\n')) res.end()
      }
    },
    send,
    close() {
      closing = true
      for (const res of readers) res.end()
      readers.clear()
    },
  }
}
