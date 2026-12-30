/**
 * [设计意图] 展示网页与它读的文稿同时确认。画框目录里的素材正常加载，用户选在
 * 其他目录的一份文稿不授予整个目录的访问权。正文按需重新核对，绝不拼入执行代码。
 * 旧会话的路径只在用户本次明确选择时解析成原件编号。
 * @module noven-workbench/bound-frame
 */
import { identifyFrame } from './file-view.ts'
import type { FrameBinding } from './types.ts'

/** @returns A verified pair or nothing if either work no longer matches the selection. */
export async function admitView(root: string, frame: string, params: URLSearchParams): Promise<FrameBinding | undefined> {
  const source = params.get('src')
  if (!source) return
  const current = await identifyFrame(root, source, frame).catch(() => undefined)
  if (!current) return
  if (params.get('confirm') === '1' && !params.has('sourceId') && !params.has('fileId')) return current
  if (current.frameId === params.get('fileId') && current.sourceId === params.get('sourceId')) return current
}

/** @returns The page with its bridge before authored scripts, preserving standards mode. */
export function insertPrelude(html: string, prelude: string): string {
  const start = /^(?:\uFEFF?\s*)(?:<!doctype\s[^>]*>\s*)?(?:<html\b[^>]*>\s*)?(?:<head\b[^>]*>)?/iu.exec(html)?.[0].length ?? 0
  return html.slice(0, start) + prelude + html.slice(start)
}

/** @returns The legacy frame API using native relative asset resolution within this preview. */
export function viewPrelude(base: string, pair: FrameBinding): string {
  const config = JSON.stringify({ base, dir: pair.frame.split('/').slice(0, -1).join('/'), src: pair.source }).replaceAll('<', '\\u003c')
  return '<script>(()=>{const {base,dir,src}=' + config
    + ',urlAbs=p=>base+p.split("/").map(encodeURIComponent).join("/"),url=p=>new URL(p,location.href).href;'
    + 'window.NOVEN_FRAME={dir,src,url,urlAbs,loadSource:async()=>{'
    + 'const r=await fetch(urlAbs(src)+"?noven-source=1");if(!r.ok)throw new Error("Source unavailable");return r.text()}}'
    + '})()</script>'
}
