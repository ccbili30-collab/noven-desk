import type { WorkHost } from 'noven-host'
/**
 * Workspace media and HTML preview requests. The admitted entry point issues
 * short-lived addresses for local assets inside the isolated browser frame.
 * @module noven-workbench/frames
 */
import { randomBytes } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, normalize, relative, resolve, sep } from 'node:path'
import { FRAME_FS_PREFIX, workspaceHtmlFrameUrl } from 'noven-ledger/document-client'
import {
  requestProject, projectDirectoryId, projectParts, webAssetType, assertInsideDirReal, documentIdentity, readOriginalRange,
} from 'noven-ledger'
import { cardDesign, isCardDocument } from 'noven-ledger/workspace-model'
import { notifySpatialReload } from 'noven-ledger/workspace'
import { viewDocument } from './file-view.ts'
import { LIVE_CAPTURE_BRIDGE } from './frame-capture.ts'
import { admitView, insertPrelude, viewPrelude } from './bound-frame.ts'
import type { FrameBinding } from './types.ts'

/**
 * Fence a path under the project root: resolves `rel` against `base` (an
 * already-fenced absolute directory) and rejects every escape. A leading
 * slash on `rel` means workspace-root-relative, not filesystem-absolute.
 * @param root - absolute project root.
 * @param rel - the requested path (relative to `base`, or workspace-relative with a leading slash).
 * @param base - fenced absolute base directory; the root when absent.
 * @returns the absolute fenced path, or undefined on escape.
 */
function fenceRel(root: string, rel: string, base?: string): string | undefined {
  const absolute = rel.startsWith('/')
    ? normalize(resolve(root, rel.replace(/^\/+/, '')))
    : normalize(resolve(base ?? root, rel))
  const inside = absolute === root || absolute.startsWith(`${root}${sep}`)
  return inside ? absolute : undefined
}

// The local listener validates both the Host and browser origin before constructing this request.
// [设计意图] 浏览器核对整个窗口链。原生外层只可以容纳预览，不能变成素材、脚本或连接的来源。
// 普通网页仍只允许当前服务。保留逐次授权的地址及预览自身的沙箱，不能把主窗口权限交给作品。
function frameAncestors(origin: string, ctx: WorkHost): string {
  return ctx.desktopFrame ? origin + ' file:' : origin
}

function frameCsp(origin: string, ctx: WorkHost): string {
  const self = `'unsafe-inline' ${origin}`
  return `default-src 'none'; img-src ${origin} data: blob:; media-src ${origin} data: blob:;`
    + ` font-src ${origin} data:; style-src ${self}; script-src 'unsafe-inline' ${origin};`
    + ` worker-src ${origin} blob:; connect-src ${origin}; form-action 'none'; base-uri 'none';`
    + ` frame-ancestors ${frameAncestors(origin, ctx)}; object-src 'none'`
}

const FRAME_HEADERS: Readonly<Record<string, string>> = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
}

// 预览页与相对素材只看项目树允许的普通条目。目录中的内部记录及转向别处的链接不属于页面素材。
async function assertInsideWorkspaceReal(root: string, absolute: string): Promise<string | undefined> {
  const file = await assertInsideDirReal(root, absolute)
  if (!file || file !== absolute) return
  try {
    projectParts(relative(root, file).split(sep).join('/'))
    return file
  } catch { return }
}

function pdfHeaders(ancestors: string): Record<string, string> {
  return { 'Content-Security-Policy': `default-src 'none'; object-src 'self'; frame-ancestors ${ancestors}` }
}

function svgHeaders(ancestors: string): Record<string, string> {
  return { 'Content-Security-Policy': `default-src 'none'; sandbox; style-src 'unsafe-inline'; frame-ancestors ${ancestors}` }
}

function mediaExtraHeaders(type: string, ancestors: string): Record<string, string> {
  if (type === 'application/pdf') return pdfHeaders(ancestors)
  if (type === 'image/svg+xml') return svgHeaders(ancestors)
  return {}
}

export async function serveFrame(request: Request, ctx: WorkHost): Promise<Response> {
  const fail = (status: number, text: string): Response =>
    new Response(text, { status, headers: { ...FRAME_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' } })
  const url = new URL(request.url)
  const project = await requestProject(request, ctx)
  if (project instanceof Response) return project
  const { root } = project
  const path = url.searchParams.get('path') ?? ''
  const baseParam = url.searchParams.get('base') ?? undefined
  const base = baseParam === undefined ? undefined : fenceRel(root, baseParam)
  if (baseParam !== undefined && base === undefined) return fail(403, 'base escapes the workspace')
  const absolute = fenceRel(root, path, base)
  if (absolute === undefined) return fail(403, 'path escapes the workspace')
  const info = await stat(absolute).catch(() => undefined)
  if (info === undefined || !info.isFile()) return fail(404, 'no such file')
  const fileReal = await assertInsideWorkspaceReal(root, absolute)
  if (!fileReal) return fail(403, 'file escapes the workspace')
  const type = webAssetType(absolute)
  const ancestors = frameAncestors(url.origin, ctx)
  const selected = url.searchParams.get('fileId')
  const replaced = () => {
    notifySpatialReload(ctx.root, root)
    return fail(409, 'Original file changed')
  }
  if (url.searchParams.get('preview') === 'html' && ['.doc', '.docx', '.rtf', '.odt'].includes(extname(absolute).toLowerCase())) {
    if (process.platform !== 'darwin') return fail(501, 'Document preview unavailable; download the original instead.')
    try {
      const changed = async () => selected !== null && (await documentIdentity(root, fileReal))?.id !== selected
      if (await changed()) return replaced()
      const { stdout } = await promisify(execFile)('/usr/bin/textutil', ['-convert', 'html', '-stdout', fileReal], { maxBuffer: 16 * 1024 * 1024, timeout: 10000 })
      if (await changed()) return replaced()
      const html = stdout.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/giu, '')
      return new Response(html, { headers: { ...FRAME_HEADERS, 'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': `default-src 'none'; sandbox; style-src 'unsafe-inline'; img-src data:; frame-ancestors ${ancestors}; object-src 'none'` } })
    } catch {
      return fail(501, 'Document preview unavailable; download the original instead.')
    }
  }
  if (type.startsWith('text/html')) {
    const sessionId = url.searchParams.get('session') ?? undefined
    const rel = relative(root, absolute).replaceAll(sep, '/')
    const location = workspaceHtmlFrameUrl({ root, sessionId }, rel, { fileId: selected ?? undefined })
    return new Response(null, { status: 302, headers: { ...FRAME_HEADERS, Location: location.slice('api/'.length) } })
  }
  const head = request.method === 'HEAD'
  const part = await readOriginalRange(root, fileReal, selected, request.headers.get('range'), head)
  if (!part) return replaced()
  return new Response(head ? null : new Uint8Array(part.bytes), {
    status: part.status,
    headers: { ...FRAME_HEADERS, ...mediaExtraHeaders(type, ancestors), 'Content-Type': type, ...part.headers },
  })
}

/**
 * Per-host ephemeral capability tokens for sandboxed HTML previews: an admitted
 * request to `/api/noven-frame-fs/<session>/<file>.html` redirects to
 * `/api/noven-frame-fs/cap-<token>/<file>.html` so relative CSS/JS/media loaded
 * from the opaque-origin sandbox iframe succeed without weakening `admit(req)`.
 */
const FRAME_CAP_PREFIX = 'cap-'
interface FrameCapEntry {
  readonly session: string | null
  readonly directoryId: string
  readonly root: string
  readonly scopeDir: string
  readonly view: FrameBinding | undefined
  readonly expiresAt: number
}
const FRAME_CAP_TTL_MS = 30 * 60 * 1000
const frameCapByHost = new WeakMap<object, Map<string, FrameCapEntry>>()

function frameCapsFor(ctx: WorkHost): Map<string, FrameCapEntry> {
  let table = frameCapByHost.get(ctx.root)
  if (!table) {
    table = new Map()
    frameCapByHost.set(ctx.root, table)
  }
  return table
}

function issueFrameCap(ctx: WorkHost, session: string | null, root: string, directoryId: string, relPath: string, view: FrameBinding | undefined): string {
  const table = frameCapsFor(ctx)
  const now = Date.now()
  if (table.size > 256) {
    for (const [k, v] of table) if (v.expiresAt <= now) table.delete(k)
  }
  const slash = relPath.lastIndexOf('/')
  const scopeDir = slash > 0 ? relPath.slice(0, slash) : ''
  const token = `${FRAME_CAP_PREFIX}${randomBytes(24).toString('base64url')}`
  table.set(token, { session, root, directoryId, scopeDir, view, expiresAt: now + FRAME_CAP_TTL_MS })
  return token
}

/**
 * Serve workspace files at path-based URLs (`/api/noven-frame-fs/<session>/<relpath>`)
 * so HTML previews resolve relative `<script type="module">`, CSS, images, and
 * WebGL/Three.js assets natively without rewriting every reference.
 */
export async function serveFrameFs(req: IncomingMessage, res: ServerResponse, ctx: WorkHost): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405)
    res.end()
    return
  }
  const request = new URL(req.url ?? '/', 'http://localhost')
  const params = request.searchParams
  let pathname: string
  try {
    pathname = decodeURIComponent(request.pathname)
  } catch {
    res.writeHead(400)
    res.end('invalid path')
    return
  }
  if (!pathname.startsWith(`${FRAME_FS_PREFIX}/`)) {
    res.writeHead(404)
    res.end('not found')
    return
  }
  const rest = pathname.slice(FRAME_FS_PREFIX.length + 1)
  const slash = rest.indexOf('/')
  if (slash <= 0) {
    res.writeHead(400)
    res.end('missing owner or path')
    return
  }
  const headSeg = rest.slice(0, slash)
  const relPath = rest.slice(slash + 1)
  const capEntry = headSeg.startsWith(FRAME_CAP_PREFIX) ? frameCapsFor(ctx).get(headSeg) : undefined
  if (capEntry && capEntry.expiresAt <= Date.now()) {
    frameCapsFor(ctx).delete(headSeg)
    res.writeHead(403)
    res.end('preview token expired')
    return
  }
  if (!capEntry) {
    const admission = ctx.admit(req)
    if ('rejection' in admission) {
      res.writeHead(admission.rejection)
      res.end(admission.rejection === 401 ? 'unauthorized' : 'forbidden')
      return
    }
  }
  // [设计意图] 只在首次登录请求接受项目地址。沙箱里的相对资源绑定首次核验的目录，
  // 每次重验挂载和原目录身份。地址参数不能改变临时凭据的作用范围。
  const session = capEntry ? capEntry.session : headSeg === '~project' ? params.get('session') : headSeg
  const project = await requestProject({ session, root: capEntry?.root ?? params.get('root') }, ctx)
  if (project instanceof Response) {
    if (capEntry) frameCapsFor(ctx).delete(headSeg)
    res.writeHead(project.status)
    res.end('project unavailable')
    return
  }
  const { root } = project
  const replaced = () => {
    notifySpatialReload(ctx.root, root)
    res.writeHead(409, { ...FRAME_HEADERS, 'Content-Type': 'text/plain; charset=utf-8',
      ...(capEntry ? { 'Access-Control-Allow-Origin': '*' } : {}) })
    res.end('Original file changed')
  }
  const view = capEntry?.view
  const source = view?.source === relPath
  const render = view?.frame === relPath && !(source && params.get('noven-source') === '1')
  if (capEntry) {
    if (root !== capEntry.root || await projectDirectoryId(root) !== capEntry.directoryId) {
      frameCapsFor(ctx).delete(headSeg)
      res.writeHead(403)
      res.end('preview token workspace mismatch')
      return
    }
    if (!source && capEntry.scopeDir && relPath !== capEntry.scopeDir && !relPath.startsWith(`${capEntry.scopeDir}/`)) {
      res.writeHead(403)
      res.end('preview token out of scope')
      return
    }
  }
  const absolute = fenceRel(root, relPath)
  if (absolute === undefined) {
    res.writeHead(403)
    res.end('path escapes the workspace')
    return
  }
  const info = await stat(absolute).catch(() => undefined)
  if (info === undefined || !info.isFile()) {
    res.writeHead(404)
    res.end('no such file')
    return
  }
  const fileReal = await assertInsideWorkspaceReal(root, absolute)
  if (!fileReal) { res.writeHead(403); res.end('file escapes the workspace'); return }
  if (view) {
    const file = await viewDocument(root, relPath).catch(() => undefined)
    if (!file) return replaced()
  }
  const type = source && params.get('noven-source') === '1'
    ? 'text/plain; charset=utf-8'
    : webAssetType(absolute)
  if (!capEntry && type.startsWith('text/html')) {
    const binding = params.has('src') ? await admitView(root, relPath, params) : undefined
    if (params.has('src') && !binding) return replaced()
    const directoryId = await projectDirectoryId(root)
    if (!directoryId) return replaced()
    const token = issueFrameCap(ctx, session, root, directoryId, relPath, binding)
    params.delete('root')
    params.delete('session')
    const encodedRel = relPath.split('/').map(encodeURIComponent).join('/')
    const search = binding ? (params.get('noven-static') === '1' ? '?noven-static=1' : '') : request.search
    // The gateway can mount this app below any directory. Count actual browser
    // path segments before decoding, so a literal %2F cannot change the ascent.
    const climb = '../'.repeat(request.pathname.slice(FRAME_FS_PREFIX.length + 1).split('/').length - 1)
    res.writeHead(302, { ...FRAME_HEADERS, Location: climb + token + '/' + encodedRel + search })
    res.end()
    return
  }
  const host = req.headers.host
  let origin: string
  try {
    if (!host || !/^(?:[a-z0-9.-]+|\[[a-f0-9:.]+\])(?::[0-9]{1,5})?$/iu.test(host)) throw new Error('Invalid Host')
    origin = new URL(`http://${host}`).origin
  } catch { res.writeHead(400); res.end('invalid host'); return }
  const staticPreview = capEntry && (!view || render) && type.startsWith('text/html') && params.get('noven-static') === '1'
  const frameHeaders = type.startsWith('text/html')
    ? { ...FRAME_HEADERS, 'Content-Security-Policy': `${frameCsp(origin, ctx)}; sandbox${staticPreview ? '' : ' allow-scripts'}` }
    : { ...FRAME_HEADERS, ...mediaExtraHeaders(type, frameAncestors(origin, ctx)), ...(capEntry ? { 'Access-Control-Allow-Origin': '*' } : {}) }
  const head = req.method === 'HEAD'
  if (view && render) {
    const original = await viewDocument(root, view.source).catch(() => undefined)
    if (original?.id !== view.sourceId) return replaced()
    const html = await readOriginalRange(root, fileReal, view.frameId, null, head)
    if (!html) return replaced()
    if (staticPreview) {
      // A declared card borrows only the design. Its own original remains the
      // document. No script bridge or author program runs in the thumbnail.
      const doc = await readOriginalRange(root, original.absolute, view.sourceId, null, head)
      if (!doc) return replaced()
      const content = doc.bytes.toString('utf8')
      if (!head && !isCardDocument(content)) return replaced()
      const css = cardDesign(html.bytes.toString('utf8'))
      res.writeHead(200, { ...frameHeaders, 'Content-Type': type })
      res.end(head ? undefined : inertMarkup(content).replace(/<\/head>/iu, () => '<style>' + css + '</style></head>'))
      return
    }
    res.writeHead(200, { ...frameHeaders, 'Content-Type': type })
    res.end(head ? undefined : insertPrelude(html.bytes.toString('utf8'), viewPrelude('../'.repeat(relPath.split('/').length - 1) || './', view)))
    return
  }
  const live = capEntry && !view && !staticPreview && type.startsWith('text/html') && params.get('noven-live') === '1'
  const expected = source ? view.sourceId : params.get('fileId')
  const part = await readOriginalRange(root, fileReal, expected, req.headers.range ?? null,
    head, live ? LIVE_CAPTURE_BRIDGE : undefined)
  if (!part) return replaced()
  if (staticPreview && !head) {
    const cleaned = Buffer.from(inertMarkup(part.bytes.toString('utf8')), 'utf8')
    res.writeHead(part.status, { ...frameHeaders, 'Content-Type': type, 'Content-Length': String(cleaned.length) })
    res.end(cleaned)
    return
  }
  res.writeHead(part.status, { ...frameHeaders, 'Content-Type': type, ...part.headers })
  res.end(head ? undefined : part.bytes)
}

function inertMarkup(html: string) {
  return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/giu, '')
}
