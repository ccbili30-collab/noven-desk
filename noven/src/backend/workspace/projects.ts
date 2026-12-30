import type { WorkHost } from 'noven-host'
/** Project registration and mounting. A project is an existing or newly created real directory. */
import { mkdir } from 'node:fs/promises'
import { worldName } from '../../protocol/world-name.ts'
import { basename, isAbsolute, join, parse } from 'node:path'
import {
  requestFields, changeProjectTitle, containsOtherProjects, mountProject,
  mountedProjects, projectAt, projectDetails, projectPointers, unmountProject,
  projectDirectoryId, withProjectLock, dirExists,
  entryInfo, projectRootPath, suffixedName, isAuthorizedProjectRoot, normalizeRoot, readMarker,
  registerProject, unregisterProject, isMiscProjectRoot,
  DEFAULT_PROJECT_NAME, resolveProjectsRoot, writeMarker,
} from 'noven-ledger'

/** One response per request, JSON everywhere, never cached. */
const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'private, no-store',
}

/** Serve the global 创作库 registry: GET lists resolved rows, POST registers/unregisters/creates. */
export async function serveProjects(request: Request, ctx: WorkHost, busy: (root: string, directory: string | null) => boolean, onRemoved?: (root: string) => void): Promise<Response> {
  if (request.method === 'GET' || request.method === 'HEAD') {
    const rows = await Promise.all((await projectPointers(ctx)).map(projectDetails))
    return new Response(request.method === 'HEAD' ? null : JSON.stringify({ projects: rows, parent:resolveProjectsRoot(), miscRoot: rows.find(row => row.misc)?.root }), { headers: JSON_HEADERS })
  }
  const body = await requestFields(request)
  if (body instanceof Response) return body
  const bad = (text: string) => new Response(text, { status: 400, headers: JSON_HEADERS })
  const { op } = body
  if (typeof op !== 'string' || ['root', 'title', 'description'].some(key =>
    body[key] !== undefined && typeof body[key] !== 'string')) return bad('invalid project action')
  const rawRoot = typeof body.root === 'string' ? body.root : ''
  const rawTitle = typeof body.title === 'string' ? body.title.trim() : ''
  if (op === 'create') {
    if (body.git !== undefined && typeof body.git !== 'boolean') return bad('invalid git choice')
    if (body.parent !== undefined && (typeof body.parent !== 'string' || rawRoot ||
      !isAbsolute(body.parent) || !await dirExists(body.parent))) return bad('invalid parent')
    let targetRoot: string
    let title = rawTitle
    if (rawRoot) {
      if (!isAbsolute(rawRoot) || parse(rawRoot).root === normalizeRoot(rawRoot)) return bad('invalid root')
      targetRoot = normalizeRoot(rawRoot)
      if (await entryInfo(targetRoot)) return bad('project already exists')
      await mkdir(targetRoot)
    } else {
      if (!rawTitle && body.title !== undefined) return bad('missing title')
      const baseDir = typeof body.parent === 'string' ? await projectRootPath(body.parent) : resolveProjectsRoot()
      const slug = rawTitle.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/^\.+|\.+$/g, '').trim() || DEFAULT_PROJECT_NAME
      if (body.parent === undefined) await mkdir(baseDir, { recursive: true })
      // A display name can be changed without ever renaming its physical directory.
      const registry = await projectPointers(ctx)
      const titles = new Set(registry.map(item => item.title ?? basename(item.root)))
      const next = 1 + registry.filter(item => !isMiscProjectRoot(item.root)).length
      for (let i = next; ; i++) {
        title = rawTitle || worldName(i)
        targetRoot = join(baseDir, rawTitle ? suffixedName(slug, '', true) : title)
        if (!titles.has(title)) {
          try { await mkdir(targetRoot); break }
          catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error }
        }
        // Only requests without a displayed name may advance to a different folder.
        if (rawTitle) return new Response('nameTaken', { status: 409, headers: JSON_HEADERS })
      }
    }
    targetRoot = await projectRootPath(targetRoot)
    title ||= basename(targetRoot)
    // Only an explicit project creation may write a new marker. The hall needs no draft.
    await registerProject(targetRoot, { title, createMarker: true })
    await mountProject(ctx, targetRoot, title)
    const marker = await readMarker(targetRoot)
    if (marker !== undefined && typeof body.description === 'string') {
      await writeMarker(targetRoot, { ...marker, description: body.description })
    }
    const row = await projectAt(ctx, targetRoot)
    const version = body.git === true ? await (await import('../engineering/first-version.ts')).initialiseProject(targetRoot,row?.directoryId) : {}
    return new Response(JSON.stringify({ ok: true, row: { ...row, ...version } }), { headers: JSON_HEADERS })
  }
  if (!isAbsolute(rawRoot)) return bad('missing root')
  const root = await projectRootPath(rawRoot)
  if (parse(root).root === root) return bad('invalid root')
  if (['rename', 'trash'].includes(op) && !await isAuthorizedProjectRoot(ctx, rawRoot)) {
    if ((await projectPointers(ctx)).some(p => p.root === rawRoot)) return new Response('projectChanged', { status: 409 })
    return new Response('unregistered workspace', { status: 403, headers: JSON_HEADERS })
  }
  const normalizedRaw = normalizeRoot(rawRoot)
  let unregisterTarget = root
  if (op === 'unregister') {
    const reg = await projectPointers(ctx)
    const matched = reg.find(row => {
      const saved = normalizeRoot(row.root)
      return saved === root || saved === normalizedRaw
    })
    if (!matched) {
      return new Response('unregistered workspace', { status: 403, headers: JSON_HEADERS })
    }
    unregisterTarget = matched.root
  }
  if ((op === 'unregister' || op === 'trash') && busy(root, await projectDirectoryId(root).catch(() => null))) {
    return new Response('engineeringBusy', { status: 409 })
  }
  switch (op) {
    case 'register': {
      if (!(await dirExists(root))) return bad(`directory does not exist: ${root}`)
      const title = mountedProjects(ctx).find(ws => ws.path === root)?.title ?? (typeof body.title === 'string' ? body.title.trim() : undefined)
      const expected = body.directoryId
      if (expected !== undefined && (typeof expected !== 'string' || !expected || rawRoot !== root ||
        expected !== await projectDirectoryId(root))) return new Response('projectChanged', { status: 409 })
      const registered = await registerProject(root, { ...(title && {title}), ...(expected && {expectedDirectory:expected}) })
      await mountProject(ctx, root, registered.find(row => row.root === root)?.title)
      return new Response(JSON.stringify({ ok: true, row: await projectAt(ctx, root) }), { headers: JSON_HEADERS })
    }
    case 'unregister': {
      if (isMiscProjectRoot(root) || isMiscProjectRoot(unregisterTarget)) return bad('misc project cannot be removed')
      await unmountProject(ctx, unregisterTarget)
      await unregisterProject(unregisterTarget)
      onRemoved?.(unregisterTarget)
      if (unregisterTarget !== root) onRemoved?.(root)
      return new Response(JSON.stringify({ ok: true }), { headers: JSON_HEADERS })
    }
    case 'rename': {
      const title = rawTitle
      if (title.length === 0) return bad('missing title')
      if (isMiscProjectRoot(root)) return bad('misc project cannot be renamed')
      if (!(await dirExists(root))) return bad(`directory does not exist: ${root}`)
      try { await changeProjectTitle(ctx, root, title) }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') return new Response('nameTaken', { status: 409 })
        throw error
      }
      return new Response(JSON.stringify({ ok: true, row: await projectAt(ctx, root) }), { headers: JSON_HEADERS })
    }
    case 'trash': {
      if (isMiscProjectRoot(root)) return bad('misc project cannot be deleted')
      const { directoryId } = body
      if (!directoryId || typeof directoryId !== 'string' || normalizeRoot(rawRoot) !== root) {
        return new Response('projectChanged', { status: 409 })
      }
      if (!await dirExists(root)) return new Response('projectChanged', { status: 409 })
      return withProjectLock(root, async canonical => {
        if (canonical !== root || await projectDirectoryId(root) !== directoryId) {
          return new Response('projectChanged', { status: 409 })
        }
        if (!await isAuthorizedProjectRoot(ctx, root)) return new Response('unregistered project', { status: 403, headers: JSON_HEADERS })
        if (await containsOtherProjects(ctx, root)) return new Response('containsProjects', { status: 409 })
        if (await projectDirectoryId(root) !== directoryId) return new Response('projectChanged', { status: 409 })
        try {
          await ctx.trashItem(root)
        } catch (error: unknown) {
          const detail = error instanceof Error ? error.message : String(error)
          return new Response(`trash failed: ${detail}`, { status: 500, headers: JSON_HEADERS })
        }
        await unmountProject(ctx, root)
        await unregisterProject(root, directoryId)
        onRemoved?.(root)
        return new Response(JSON.stringify({ ok: true }), { headers: JSON_HEADERS })
      })
    }
    default:
      return bad('unknown operation')
  }
}
