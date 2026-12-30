import { isAuthorizedProjectRoot, requestFields, SelectionChanged } from 'noven-ledger'
import { onSpatialReload, projectTrash } from 'noven-ledger/workspace'
import { spatialUpdates } from '../../spatial-updates.ts'
import { createCaptureChannel } from '../../spatial-capture.ts'
import type { WorkHost } from 'noven-host'
import type { Routes } from '../routes.ts'

const jsonResponse = (body: unknown, status = 200) => Response.json(body, { status })

/** Connect only subscribed windows to the original project change stream. */
export function liveProjects(ctx: WorkHost, routes: Routes, notify: (channel: string) => void) {
  const captures = createCaptureChannel(ctx.root)
  const { beginEdit, reload: emitSpatialReload, capture, read } = spatialUpdates(notify)
  // 1. Browser-facing session-authenticated updates & capture-reply routes.
  routes.get('/api/noven-spatial/updates', async request => {
      const url = new URL(request.url)
      const projectDir = await isAuthorizedProjectRoot(ctx, url.searchParams.get('projectDir') ?? '')
      if (!projectDir) return jsonResponse({ error: 'Unknown workspace' }, 403)
      const session = url.searchParams.get('sessionId')
      const view = url.searchParams.get('viewId')
      const since = Number(url.searchParams.get('since') ?? 0)
      if (!Number.isSafeInteger(since) || since < 0) return jsonResponse({ error: 'Invalid cursor' }, 400)
      return jsonResponse(read(projectDir, url.searchParams.get('channel'), since, id => captures.matches(id, session, view)))
  })

  routes.post('/api/noven-spatial/capture-reply', async request => {
      const body = await requestFields(request, 8 * 1024 * 1024)
      if (body instanceof Response) return body
      const root = typeof body.projectDir === 'string' ? await isAuthorizedProjectRoot(ctx, body.projectDir) : undefined
      return jsonResponse({ ok: !!root && captures.reply(root, body) })
  })

  routes.both('/api/noven-spatial/trash', async request => {
      try {
        const input = request.method === 'GET' ? {} : await requestFields(request, 128 * 1024)
        if (input instanceof Response) return input
        const root = await isAuthorizedProjectRoot(ctx, request.method === 'GET'
          ? new URL(request.url).searchParams.get('projectDir') ?? '' : typeof input.projectDir === 'string' ? input.projectDir : '')
        if (!root) return jsonResponse({ error: 'Unknown workspace' }, 403)
        const mutate = request.method === 'POST'
        try {
          const result = await projectTrash(root, mutate ? input : undefined, ctx)
          return jsonResponse({ ok: true, ...result })
        } finally {
          if (mutate) emitSpatialReload(root)
        }
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code
        return jsonResponse({ error: error instanceof SelectionChanged ? 'selectionChanged' : error instanceof Error ? error.message : 'Trash operation failed' },
          code === 'EEXIST' ? 409 : code === 'ENOENT' ? 404 : 400)
      }
  })
  return { beginEdit, capture, captures, emitSpatialReload, dispose: onSpatialReload(ctx.root, emitSpatialReload) }
}
