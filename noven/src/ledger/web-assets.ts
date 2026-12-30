/**
 * [设计意图] 网页和游戏换入口时，脚本、字体、音频和程序仍按同一种格式交给浏览器。
 * 文件类型不授予访问权。模拟器静态目录、授权作品和试玩包各守自己的读取范围。
 * @module noven-ledger/web-assets
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { webAssetType } from './web-asset-type.ts'
export { webAssetType } from './web-asset-type.ts'
import { assertInsideDirReal } from './workspace-auth.ts'

/** The prefix route used for static sites and project documents. */
export interface WebServerLike {
  register(route: {
    kind: 'prefix'
    path: string
    handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
  }): () => void
}

/**
 * Serve application-owned files after the caller admits the request.
 * @param req Read-only incoming request.
 * @param res Outgoing HTTP response.
 * @param prefix Registered path for this site.
 * @param directory Package root, or a selector for disjoint parts of a bundled site. Never a user project.
 */
export async function serveBundledSite(req: IncomingMessage, res: ServerResponse, prefix: string, directory: string | ((name: string) => string)): Promise<void> {
  const reject = (status: number) => {
    res.writeHead(status, { 'cache-control': 'no-store' })
    res.end()
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return reject(405)
  let name: string
  try { name = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname) }
  catch { return reject(400) }
  if (name !== prefix && !name.startsWith(prefix + '/')) return reject(404)
  const path = name.slice(prefix.length).replace(/^\/+/, '') || 'index.html'
  const root = typeof directory === 'string' ? directory : directory(path)
  const file = await assertInsideDirReal(root, resolve(root, path))
  if (!file) return reject(404)
  try {
    const info = await stat(file)
    if (!info.isFile()) return reject(404)
    const type = webAssetType(file)
    const html = type.startsWith('text/html')
    const body = req.method === 'HEAD' ? undefined : await readFile(file)
    res.writeHead(200, {
      'content-type': type, 'content-length': body?.length ?? info.size,
      'cache-control': html ? 'no-store' : 'public, max-age=30',
      'x-content-type-options': 'nosniff',
      ...(html && { 'content-security-policy': "frame-ancestors 'self'" }),
    })
    res.end(body)
  } catch { reject(404) }
}
