/** Complete file reads and compare-before-write edits for both document surfaces. */
import type { PlacementOutcome } from '../protocol/live-desk.ts'
import type { DocumentReceipt } from 'noven-protocol'
import { projectLayoutPath } from 'noven-ledger/workspace-model'
import { sessionSettingsPath } from 'noven-ledger/session-profile'
import { checkStickerMoves, LayoutConflict } from 'noven-ledger/workspace-board'
import { viewDocument } from './file-view.ts'
import { realpath } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import {
  requestFields, checkNewLinks, checkedProjectEntry, readDocumentText, saveDocumentText, checkedDirectory, invalidEntry,
  workspaceParent, projectParts, readProjectText, replaceProjectText, withProjectLock,
} from 'noven-ledger'
import {
  assertWorkspaceGrant, checkWorkspaceRequest, notifySpatialReload, readSpatialLayoutSnapshot, writeSpatialLayoutJsonAtomic,
  type WorkspaceRequest,
} from 'noven-ledger/workspace'

function response(status: number, body: unknown): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
}

async function ordinaryFile(root: string, path: string, write: boolean): Promise<string> {
  const parts = projectParts(path)
  if (write) return join(await workspaceParent(root, parts), parts.at(-1)!)
  const leaf = parts.pop()!
  return join(await checkedDirectory(root, parts), leaf)
}

function sessionDocument(session: string | null, path: string, write: boolean): boolean {
  return session !== null && (path === sessionSettingsPath(session) || (!write && path === sessionSettingsPath(session, true)))
}

async function documentPath(root: string, session: string | null, path: string, write: boolean): Promise<string> {
  if (sessionDocument(session, path, write)) {
    const parts = path.split('/')
    const leaf = parts.pop()!
    return join(await checkedDirectory(root, parts, write), leaf)
  }
  return ordinaryFile(root, path, write)
}

function parseLayout(text: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(text)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw invalidEntry('Invalid layout')
  return parsed as Record<string, unknown>
}

function withoutLegacyTrash(obj: Record<string, unknown>): Record<string, unknown> {
  const { 'noven.trash': _trash, 'noven.deletedCaps': _caps, ...layout } = obj
  return layout
}

async function readLayout(root: string) {
  const { raw, store } = await readSpatialLayoutSnapshot(root)
  return raw === null ? null : JSON.stringify(store)
}

type FinishPlacement = (outcome: PlacementOutcome) => void
export interface ConfirmPlacement {
  prepare(root: string, requestId: string, signal: AbortSignal): Promise<boolean>
  publish(root: string, requestId: string): Promise<false | FinishPlacement>
}

async function saveLayout(root: string, content: string, base: string | null, host: object,
  pending?: { publish: () => Promise<false | FinishPlacement>; signal: AbortSignal }): Promise<Response> {
  const current = await readSpatialLayoutSnapshot(root)
  const baseline = base === null ? {} : parseLayout(base)
  if ((current.raw === null) !== (base === null) ||
      JSON.stringify(withoutLegacyTrash(baseline)) !== JSON.stringify(withoutLegacyTrash(current.store))) {
    return response(409, { conflict: true, error: 'Layout changed since it was loaded' })
  }
  const next = withoutLegacyTrash(parseLayout(content))
  // Older entries may be someone's only remaining recovery data. A view cannot mutate them.
  for (const key of ['noven.trash', 'noven.deletedCaps']) {
    if (Object.hasOwn(current.store, key)) next[key] = current.store[key]
  }
  checkStickerMoves(current.store, next)
  await checkNewLinks(root, current.store, next)
  // [设计意图] 拿到授权只表示允许落笔。必须等文件替换完成，才能给接手方报已保存。
  let finish: FinishPlacement | undefined
  const authorize = pending && (async () => {
    const receipt = await pending.publish()
    if (!receipt) throw invalidEntry('Inactive placement')
    if (pending.signal.aborted) {
      receipt('stopped')
      throw invalidEntry('Inactive placement')
    }
    finish = receipt
  })
  const stored = await writeSpatialLayoutJsonAtomic(root, next, current.raw, authorize).catch(error => {
    finish?.('failed')
    throw error
  })
  finish?.('saved')
  if (stored !== current.raw) notifySpatialReload(host, root)
  return response(200, { ok: true, bytes: Buffer.byteLength(stored) } satisfies DocumentReceipt)
}

/**
 * [设计意图] 编辑必须拿到完整原文。分页预览、丢失的末尾换行或损坏的编码都不能作为保存基线。
 * 读写共用项目与路径检查，私有设置另验会话，已有文件必须逐字相同。无法读全时拒绝替换，保留用户草稿。
 * @param request Authenticated request.
 * @param host Host event owner.
 * @param resolveRoot Resolve the original address against current mounts, also after waiting for a write.
 * @param confirmPlacement Reserve a brief takeover opportunity before locking and recheck ownership at publication.
 * @returns Complete UTF-8 text, a committed write, or an explicit conflict/error.
 */
export async function serveDocument(request: Request, host: object, resolveRoot: (address: { session: string | null; root: string | null }) => Promise<{ root: string } | Response>, confirmPlacement?: ConfirmPlacement): Promise<Response> {
  try {
    const query = new URL(request.url).searchParams
    const write = request.method === 'POST'
    if (!write && request.method !== 'GET') return response(405, { error: 'Unsupported document operation' })
    const body = write ? await requestFields(request) : {}
    if (body instanceof Response) return body
    const session = query.get('session') ?? body.session ?? null
    const expected = query.get('root') ?? body.root ?? null
    const path = query.get('path') ?? body.path
    if ((session === null && expected === null) || (session !== null && (typeof session !== 'string' || !session))
      || (expected !== null && (typeof expected !== 'string' || !expected)) || !path || typeof path !== 'string'
      || (body.session !== undefined && body.session !== session) || (body.root !== undefined && body.root !== expected)
      || (body.path !== undefined && body.path !== path)) {
      return response(400, { error: 'Invalid document address' })
    }
    const address = { session, root: expected }
    const project = await resolveRoot(address)
    if (project instanceof Response) return project
    const { root } = project
    if (!write) {
      const baseDir = await realpath(root)
      let fileId: string | undefined
      let version: Awaited<ReturnType<typeof readDocumentText>>['version']
      const content = path === projectLayoutPath ? await readLayout(baseDir)
        : await documentPath(baseDir, session, path, false).then(async target => {
          if (sessionDocument(session, path, false)) return readProjectText(target)
          const loaded = await readDocumentText(baseDir, target)
          version = loaded.version
          fileId = loaded.fileId
          return loaded.content
        }).catch(error => {
          if (error.code === 'ENOENT' && sessionDocument(session, path, false)) return null
          throw error
        })
      if (content === null && (path === projectLayoutPath || sessionDocument(session, path, false))) {
        return new Response(null, { status: 204, headers: { 'Cache-Control': 'private, no-store' } })
      }
      if (content === null) return response(404, { error: 'Missing document' })
      if (content.includes('\0')) return response(415, { error: 'Not a text document' })
      return response(200, { content, fileId, version })
    }
    const { content, base, createOnly, fileId, placement } = body
    if (placement !== undefined && (typeof placement !== 'string' || !placement || path !== projectLayoutPath || !confirmPlacement))
      return response(403, { error: 'Invalid placement' })
    if (typeof content !== 'string' || content.includes('\0') || (base !== null && typeof base !== 'string') ||
        (fileId !== undefined && (typeof fileId !== 'string' || !fileId)) ||
        (createOnly !== undefined && typeof createOnly !== 'boolean') || (createOnly && base !== null)) {
      return response(400, { error: 'Expected full text and original content' })
    }
    if (typeof placement === 'string' && !await confirmPlacement?.prepare(root, placement, request.signal))
      return response(403, { error: 'Inactive placement' })
    return await withProjectLock(root, async dir => {
      const current = await resolveRoot(address)
      if (current instanceof Response) return current
      if (current.root !== root || dir !== root) return response(409, { conflict: true, scope: 'project' })
      if (path === projectLayoutPath) {
        const pending = typeof placement === 'string' && confirmPlacement
          ? { publish: () => confirmPlacement.publish(dir, placement), signal: request.signal }
          : undefined
        return saveLayout(dir, content, base, host, pending)
      }
      const target = await documentPath(dir, session, path, true)
      let savedId: string | undefined
      if (sessionDocument(session, path, true)) await replaceProjectText(target, base, content)
      else {
        if (base !== null && !fileId) return response(409, { conflict: true, error: 'Select the original again' })
        savedId = await saveDocumentText(dir, target, base, content, typeof fileId === 'string' ? fileId : undefined, host)
      }
      notifySpatialReload(host, dir)
      return response(200, { ok: true, bytes: Buffer.byteLength(content), fileId: savedId } satisfies DocumentReceipt)
    })
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'EEXIST' || error instanceof LayoutConflict) return response(409, { conflict: true, error: 'File has changed' })
    if (code === 'ENOENT') return response(404, { error: 'Missing file or folder' })
    if (code === 'ERR_ENCODING_INVALID_ENCODED_DATA') return response(415, { error: 'Not UTF-8 text' })
    if (code === 'EINVAL' || code === 'EACCES' || code === 'EPERM') return response(403, { error: 'Invalid or protected workspace file' })
    return response(error instanceof SyntaxError ? 400 : 500, { error: 'Document operation failed' })
  }
}

/**
 * @param root Session workspace.
 * @param input Relative document, image and optional heading.
 * @param host Event owner.
 * @param request Selected originals and the current write grant.
 * @returns Actual inserted line after the same conditional save as the editor.
 */
export async function attachImage(root: string, input: { document_path: string; image_path: string; anchor?: string; alt?: string }, host: object, request: WorkspaceRequest = {}) {
  return withProjectLock(root, async dir => {
    const checked = await checkWorkspaceRequest(dir, request)
    const doc = await viewDocument(dir, input.document_path, checked)
    const image = await viewDocument(dir, input.image_path, checked)
    if (!/\.(md|markdown|mdx)$/iu.test(doc.path) || !/\.(png|jpe?g|gif|avif|webp|bmp|svg)$/iu.test(image.path)) throw invalidEntry()
    const documentPath = doc.absolute
    const imagePath = image.absolute
    const text = await readProjectText(documentPath)
    if (text === null || text.includes('\0')) throw invalidEntry('Missing text document')
    const ref = relative(dirname(documentPath), imagePath).split(sep).map(encodeURIComponent).join('/')
    const alt = (input.alt?.trim() || image.path).replace(/[\r\n]+/gu, ' ').replace(/[[\]\\]/gu, '\\$&')
    const line = '![' + alt + '](<' + ref + '>)'
    const eol = text.includes('\r\n') ? '\r\n' : '\n'
    const lines = text.split(eol)
    let index = lines.length
    const heading = input.anchor?.trim()
    if (heading) {
      const at = lines.findIndex(candidate => /^#{1,6}\s+/u.test(candidate) && candidate.replace(/^#{1,6}\s+/u, '').trim() === heading)
      if (at < 0) throw invalidEntry('Heading not found')
      index = at + 1
    }
    lines.splice(index, 0, '', line)
    await assertWorkspaceGrant(request)
    await checkedProjectEntry(dir, imagePath, image.id)
    await saveDocumentText(dir, documentPath, text, lines.join(eol), doc.id, host)
    notifySpatialReload(host, dir)
    return { document_path: doc.path, image_ref: line, line: index + 2 }
  })
}
