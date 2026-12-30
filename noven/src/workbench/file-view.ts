/** A saved view belongs to the source file. Only the creator can start the HTML program. */
import { join } from 'node:path'
import {
  checkedDirectory, documentIdentity, invalidEntry, projectParts, withProjectLock,
} from 'noven-ledger'
import {
  assertWorkspaceGrant, checkWorkspaceRequest, readSpatialLayoutSnapshot, selectedOriginal, writeSpatialLayoutJsonAtomic,
  type WorkspaceRequest,
} from 'noven-ledger/workspace'
import { layoutOwnerKey, setStickerFace } from 'noven-ledger/workspace-board'
import type { FrameBinding } from './types.ts'

/**
 * @param root Selected project.
 * @param path Exact project-relative path, excluding hidden entries and links.
 * @param checked Already revalidated references from this user turn.
 * @returns The ordinary file behind a frame, its source or a stage seed.
 */
export async function viewDocument(root: string, path: string, checked: WorkspaceRequest = {}) {
  const selected = selectedOriginal(checked, path)
  path = selected?.path ?? path
  const parts = projectParts(path)
  const file = parts.pop()!
  const absolute = join(await checkedDirectory(root, parts), file)
  const identity = await documentIdentity(root, absolute)
  if (!identity || (selected && identity.id !== selected.fileId)) throw invalidEntry('Missing view file')
  return { path, absolute, id: identity.id }
}

async function frameFiles(root: string, source: string, frame: string, checked: WorkspaceRequest): Promise<FrameBinding> {
  const doc = await viewDocument(root, source, checked)
  const page = await viewDocument(root, frame, checked)
  if (!/\.html?$/iu.test(page.path)) throw invalidEntry('Expected an HTML frame')
  return { frame: page.path, source: doc.path, frameId: page.id, sourceId: doc.id }
}

/**
 * @param root Selected project.
 * @param source Document the user wants to present.
 * @param frame HTML program that will present it.
 * @param request Submitted selection for a presentation requested by the assistant.
 * @returns Both originals, verified under the same rules for a gallery or a conversation.
 */
export function identifyFrame(root: string, source: string, frame: string, request: WorkspaceRequest = {}): Promise<FrameBinding> {
  return withProjectLock(root, async dir => {
    const view = await frameFiles(dir, source, frame, await checkWorkspaceRequest(dir, request))
    await assertWorkspaceGrant(request)
    return view
  })
}

/**
 * Store one display choice with the original's other face settings.
 * @param project Recorded root for the requesting session.
 * @param source Project-relative original file.
 * @param frame Local HTML file, or empty to restore the ordinary view.
 * @param request Recheck the session and write access after waiting for the lock.
 * @returns The source and chosen view after the layout is saved.
 */
export function setFileView(project: string, source: string, frame?: string, request: WorkspaceRequest = {}) {
  return withProjectLock(project, async root => {
    const checked = await checkWorkspaceRequest(root, request)
    const view = frame ? await frameFiles(root, source, frame, checked) : undefined
    const doc = view ? { path: view.source, id: view.sourceId } : await viewDocument(root, source, checked)
    const { raw, store } = await readSpatialLayoutSnapshot(root)
    const next = setStickerFace(store, { id: 'file-' + doc.path }, 'viewPath', view?.frame ?? '')
    next[layoutOwnerKey] = { [doc.path]: doc.id, ...(view && { [view.frame]: view.frameId }) }
    await assertWorkspaceGrant(request)
    await writeSpatialLayoutJsonAtomic(root, next, raw)
    return { source: doc.path, ...(view && { frame: view.frame }) }
  })
}
