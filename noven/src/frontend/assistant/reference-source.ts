import { workspaceIndex, type WorkspaceEntry, type WorkspaceReference } from 'noven-ledger/workspace-model'
import { deskReference, droppedStickerReference } from '../canvas/desk-context.ts'
import type { SpatialEntityPayload } from '../canvas/spatial-physics.ts'
import type { Desk } from '../desk.ts'

function activeFrame(desk: Desk, root: string) {
  const project = desk.projectFocus.getSnapshot()
  return project?.root === root ? desk.desks.current(project.sessionId, root) : undefined
}

/** [设计意图] 画布和树交给不同对话的始终是同一批原件。只引用，整批校验，不挪文件。 */
export function referencedRows(desk: Desk, root: string,
  rows: readonly Pick<WorkspaceEntry, 'path'|'fileId'>[]): WorkspaceReference[] {
  const source = desk.tree.hooks.tree.getSnapshot()
  const frame = activeFrame(desk,root)
  if (!frame || source?.scope !== root || !rows.length) return []
  const index = workspaceIndex(source)
  const refs: WorkspaceReference[] = []
  for (const row of rows) {
    const current = index.byPath.get(row.path)
    if (!row.fileId || row.fileId !== current?.fileId || current.hidden) return []
    const ref = deskReference(frame, {
      id: 'pin-' + row.path, root, label: current.title, path: row.path, fileId: row.fileId,
      ...(current.dir && { folderPath: row.path }),
    })
    if (!ref || ref.unavailable) return []
    refs.push(ref)
  }
  return refs
}

export function droppedReferences(desk: Desk, root: string, entity: SpatialEntityPayload) {
  if(entity.root !== root) return []
  if (entity.isPortal || entity.url) {
    const frame = activeFrame(desk,root)
    const ref = frame && droppedStickerReference(frame,entity)
    return ref ? [ref] : []
  }
  return referencedRows(desk,root,entity.entries?.length ? entity.entries : [{
    path:entity.filePath ?? entity.folderPath ?? entity.path ?? '',
    ...(entity.fileId && {fileId:entity.fileId}),
  }])
}
