import type { WorkHost } from 'noven-host'
/**
 * 树和工作台读取同一次目录清单。文件夹与普通文件都来自真实项目。
 * @module noven-workspace/tree
 */
import { createHash } from 'node:crypto'
import {
  requestFields, createInventoryReader, requestProject, SelectionChanged, workspaceInventory, projectParts, withProjectLock,
} from 'noven-ledger'
import { notifySpatialReload, readSpatialLayoutSnapshot } from 'noven-ledger/workspace'
import { applyFolderOp } from './workspace-actions.ts'
export { applyFolderOp } from './workspace-actions.ts'
export type { FolderThemeMeta } from 'noven-ledger/workspace-model'

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'private, no-store',
}

/** Serve an authenticated project operation. */
export async function serveInventory(request: Request, ctx: WorkHost, read: ReturnType<typeof createInventoryReader>): Promise<Response> {
  const resolved = await requestProject(request, ctx)
  if (resolved instanceof Response) return resolved
  const root = resolved.root
  if (request.method === 'POST') {
    const body = await requestFields(request)
    if (body instanceof Response) return body
    try {
      const result = await applyFolderOp(root, body, { host: ctx })
      notifySpatialReload(ctx.root, root)
      return new Response(JSON.stringify({ ok: true, ...result }), { headers: JSON_HEADERS })
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (error instanceof SelectionChanged) notifySpatialReload(ctx.root, root)
      const status = code === 'EEXIST' ? 409 : code === 'ENOENT' ? 404 : 400
      const reason = error instanceof SelectionChanged ? 'selectionChanged' : code === 'ECOPYLINK' ? 'copyLink'
        : error instanceof Error && error.message === 'containsProjects' ? error.message : 'Folder operation refused'
      return new Response(JSON.stringify({ ok: false, error: reason }), { status, headers: JSON_HEADERS })
    }
  }
  const query = new URL(request.url).searchParams
  const since = query.get('since')
  const near = query.get('near') ?? undefined
  if (near) {
    try {
      if (near.length > 4096 || projectParts(near).length > 128) return new Response(null, {status:400})
    } catch {
      return new Response(null, {status:400})
    }
  }
  if (request.method === 'HEAD' && !since) {
    await workspaceInventory(root)
    return new Response(null, { headers: JSON_HEADERS })
  }
  const board = request.method === 'GET' && !near && query.get('layout') === '1'
  const listing = async (canonical: string) => {
    const inventory = await read(root, near)
    if (!board || inventory.issues.length) return { inventory }
    try {
      const layout = await readSpatialLayoutSnapshot(canonical, inventory.partial ? 'near' : inventory.rows)
      return { inventory, layout: layout.raw === null ? null : JSON.stringify(layout.store) }
    } catch {
      // The independent document read owns recovery for unreadable or conflicting layouts.
      return { inventory }
    }
  }
  // Resolve moved originals with the same verified rows. Targeted folder reads remain
  // independent of the full walk and can still join an in-flight read transaction.
  const { inventory, layout } = board && near === undefined
    ? await withProjectLock(root, listing) : await listing(root)
  const hash = createHash('sha256').update(JSON.stringify(inventory))
  if (layout !== undefined) hash.update(JSON.stringify(layout))
  const token = hash.digest('hex').slice(0, 16)
  if (since === token) {
    return new Response(null, { status: 304, headers: JSON_HEADERS })
  }
  const body: import('noven-ledger/workspace-model').WorkspaceSnapshot & { layout?:string|null } = { scope: root, revision: token, entries: inventory.rows,
    ...(layout !== undefined && { layout }),
    ...(inventory.partial && {preview:true}),
    ...(inventory.issues.length && { issues: inventory.issues }) }
  return new Response(request.method === 'HEAD' ? null : JSON.stringify(body), { headers: JSON_HEADERS })
}
