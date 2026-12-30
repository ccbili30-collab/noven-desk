import type { WorkHost } from 'noven-host'
/**
 * Import preview and commit share classification. Only an explicitly addressed project may
 * receive the new work. Recheck a queued request against the original project before writing.
 * @module noven-workspace/import
 */
import { IMPORT_BODY_LIMIT } from 'noven-ledger/project-import'
import { realpath } from 'node:fs/promises'
import { requestFields, requestProject, projectName, withProjectLock } from 'noven-ledger'
import { notifySpatialReload } from 'noven-ledger/workspace'
import { planImport } from './import-plan.ts'
import { placeImport } from './import-placement.ts'

function reply(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

/** Serve an authenticated project operation. */
export async function serveImport(request: Request, ctx: WorkHost): Promise<Response> {
  if (request.method !== 'POST') return reply({ error: 'method' }, 405)
  const resolved = await requestProject(request, ctx)
  if (resolved instanceof Response) return resolved
  const body = await requestFields(request, IMPORT_BODY_LIMIT)
  if (body instanceof Response) return body
  try {
    if ((body.op !== 'analyze' && body.op !== 'commit') || typeof body.file !== 'string'
        || (body.targetId !== undefined && (typeof body.targetId !== 'string' || !body.targetId))
        || (body.asFile !== undefined && typeof body.asFile !== 'boolean')) return reply({ error: 'format' }, 400)
    const name = projectName(body.name)
    const bytes = Buffer.from(body.file, 'base64')
    if (bytes.toString('base64') !== body.file) return reply({ error: 'format' }, 400)
    const plan = planImport(bytes, name, body.asFile === true)
    if (body.op === 'analyze') return reply(plan.report)
    if (typeof body.target !== 'string') return reply({ error: 'destination' }, 400)
    const { target, targetId } = body
    return await withProjectLock(resolved.root, async root => {
      const current = await requestProject(request, ctx)
      if (current instanceof Response) return current
      if (root !== await realpath(current.root)) return reply({ error: 'project' }, 409)
      const landed = await placeImport(root, target, targetId, plan, name, bytes)
      notifySpatialReload(ctx.root, root)
      return reply({ ok: true, landed })
    })
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'EACCES' || code === 'EPERM') return reply({ error: 'destination' }, 403)
    if (code === 'EEXIST' || code === 'ENOENT') return reply({ error: 'conflict' }, 409)
    if (code && !['EINVAL', 'ENOTDIR', 'EISDIR', 'ENAMETOOLONG'].includes(code)) return reply({ error: 'write' }, 500)
    return reply({ error: 'format' }, 400)
  }
}
