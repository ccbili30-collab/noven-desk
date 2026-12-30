/** Allocate presentation identities inside a verified project copy. */
import { faceKey } from './sticker-faces.ts'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { workIdentity } from './document-identity.ts'
import { invalidEntry, occupiedEntry, projectEntry, projectParts } from './project-files.ts'
import { layoutRecord, type LayoutData } from './layout-changes.ts'

/**
 * [设计意图] 只复制真正属于该目录的内容。链接自身得到新身份，目标在目录内才
 * 指向副本。网页即使网址相同也按各自编号复制。失联目标保留原指向。
 * @param fragment Detached copy, still using the source names.
 * @param origin Original relative path.
 * @param root Actual project root used to derive physical identities.
 * @param staged Verified files about to be published, on the same volume.
 * @param stale Shortcut targets that no longer belong to this selection.
 */
export async function allocateStickerCopies(
  fragment: LayoutData, origin: string, root: string, staged: string, stale: ReadonlySet<LayoutData>,
): Promise<void> {
  const ids = new Map<string, string>()
  const targets: LayoutData[] = []
  const update = async (row: LayoutData) => {
    const id = row.id
    if (typeof id !== 'string' || typeof row.fileId !== 'string') return
    const path = /^(?:file-|dir-)(.*)$/u.exec(id)?.[1]
    if (!path || (path !== origin && !path.startsWith(origin + '/'))) return
    const parts = path === origin ? [] : projectParts(path.slice(origin.length + 1))
    const copy = await projectEntry(root, join(staged, ...parts))
    if (!copy) throw occupiedEntry()
    row.fileId = (await workIdentity(copy.physical)).id
  }
  for (const [scope, board] of Object.entries(fragment)) {
    if (!scope.startsWith('noven.sp3:')) continue
    const layout = layoutRecord(layoutRecord(board).layout)
    for (const rows of Object.values(layout)) {
      if (!Array.isArray(rows)) throw invalidEntry('Invalid desk layout')
      for (const item of rows) {
        const row = layoutRecord(item)
        const id = row.id
        if (typeof id !== 'string') throw invalidEntry('Invalid sticker')
        if (row.isPortal || row.entityKind === 'web.url' || (row.custom && !/^(file|dir)-/u.test(id))) {
          if (ids.has(id)) throw occupiedEntry()
          const prefix = row.isPortal ? 'portal-' : row.entityKind === 'web.url' ? 'web-' : 'custom-'
          row.id = prefix + randomUUID()
          ids.set(id, String(row.id))
        }
        if (row.isPortal) targets.push(layoutRecord(row.portalTarget))
        else await update(row)
      }
    }
  }
  for (const target of targets) {
    if (stale.has(target) || typeof target.id !== 'string') continue
    target.id = ids.get(target.id) ?? target.id
    await update(target)
  }
  const faces = layoutRecord(fragment[faceKey])
  for (const [id, copy] of ids) {
    if (!Object.hasOwn(faces, id)) continue
    faces[copy] = faces[id]
    delete faces[id]
  }
  for (const [scope, value] of Object.entries(fragment)) {
    if (!scope.startsWith('noven.sp3.media:')) continue
    const media = layoutRecord(value)
    for (const [field, content] of Object.entries(media)) {
      const match = /^(cover:|frame:)(.+)$/u.exec(field)
      const id = match?.[2]
      if (!id) continue
      const copy = ids.get(id)
      if (!copy) continue
      media[match[1] + copy] = content
      delete media[field]
    }
  }
}
