/** Check the current originals and layout only when acting on submitted references. */
import type { WorkspaceRequest } from './workspace-request.ts'
import { join } from 'node:path'
import { readDeclaration } from './directory-meta.ts'
import { checkedProjectEntry, SelectionChanged } from './document-identity.ts'
import { workspaceInventory } from './workspace-inventory.ts'
import { workspaceParent } from './workspace-parent.ts'
import { projectAddresses, projectDirectoryId, entryInfo, invalidEntry, projectParts } from './project-files.ts'
import { withProjectLock } from './project-mutations.ts'
import { readSpatialLayoutSnapshot } from './spatial-layout.ts'
import { workspaceBoard } from './workspace-board.ts'
import { directoryDeskOwner, locateWorkspaceEntry, parentDir, WorkspaceIndex, type WorkspaceEntry, type WorkspaceReference } from './workspace-model.ts'

export async function atAddress(root: string, path: string, dir: boolean, id: string): Promise<WorkspaceEntry | undefined> {
  const names = projectParts(path)
  const title = names.at(-1)!
  const parent = await workspaceParent(root, names, { visible: true }).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (!parent) return
  const file = join(parent, title)
  const info = await checkedProjectEntry(root, file, id).catch(async error => {
    if (!(error instanceof SelectionChanged) || await entryInfo(file)) throw error
  })
  if (!info) return
  if (info.isDirectory() !== dir) throw invalidEntry()
  if (!dir) return { title, path, fileId: id }
  const { theme } = await readDeclaration(root, file)
  return { title, path, dir, fileId: id, ...(theme && { theme }) }
}

// [设计意图] 改名后仍在做同一件事。只有旧址已空才按原件号找新地址。
// 同名替身、隐藏项或多处匹配均不能接管。发话记录不变，结果只用于眼前这次操作。
function resolveEntries(root: string) {
  let inventory: ReturnType<typeof workspaceInventory> | undefined
  return async (path: string, dir: boolean, id?: string) => {
    if (!id) throw invalidEntry()
    const here = await atAddress(root, path, dir, id)
    if (here) return here
    inventory ??= workspaceInventory(root, { identities: true })
    const found = locateWorkspaceEntry({ path, fileId: id }, await inventory, dir ? 'folder' : 'file')
    if (found.unavailable || found.path === path) throw invalidEntry()
    const current = await atAddress(root, found.path, dir, id)
    if (!current) throw invalidEntry()
    return current
  }
}

async function resolveReference(root: string, source: WorkspaceReference, entry: ReturnType<typeof resolveEntries>) {
  if (source.unavailable) throw invalidEntry()
  if (source.root !== root) {
    const directoryId = await projectDirectoryId(root)
    const identified = source.path && source.fileId
      || source.room && source.roomId || source.desk && source.deskId
    if (!directoryId || !identified
      || !(await projectAddresses(directoryId)).previous.includes(source.root)) throw invalidEntry()
  }
  const rows: WorkspaceEntry[] = []
  const ref = { ...source, root }
  if (ref.room) {
    const room = await entry(ref.room, true, ref.roomId)
    rows.push(room)
    ref.room = room.path
  }
  if (ref.desk) {
    const desk = await entry(ref.desk, true, ref.deskId)
    rows.push(desk)
    ref.desk = desk.path
  }
  if (ref.path) {
    const target = await entry(ref.path, !!ref.folder, ref.fileId)
    rows.push(target)
    const prefix = ref.folder ? 'dir-' : 'file-'
    if (ref.targetId === prefix + ref.path) ref.targetId = prefix + target.path
    if (ref.stickerId === prefix + ref.path) ref.stickerId = prefix + target.path
    ref.path = target.path
  }
  if (ref.cardId !== undefined) throw invalidEntry()
  const index = new WorkspaceIndex(rows)
  if (ref.room && !index.isTheme(ref.room)) {
    // A folder may have become a tab since the user sent this request. A partial
    // reference list alone cannot tell whether its parent now owns the layout.
    if (ref.desk !== ref.room) throw invalidEntry()
    if (parentDir(ref.room)) {
      const parent = await workspaceParent(root, projectParts(ref.room), { visible: true })
      const { theme } = await readDeclaration(root, parent)
      if (directoryDeskOwner(ref.room, undefined, theme) !== ref.room) throw invalidEntry()
    }
  }
  if (ref.desk && (!ref.room || !index.desks(ref.room).some(row => row.path === ref.desk))) throw invalidEntry()
  if (!ref.stickerId || (!ref.targetId && !ref.url && ref.path)) return ref
  const { store } = await readSpatialLayoutSnapshot(root)
  const view = workspaceBoard(index, root, '', { room: ref.room, store })
  const cap = view.caps.find(row => row.folderPath === ref.desk)
  const tile = cap && view.entitiesByCap[cap.id]?.find(row => row.id === ref.stickerId)
  if (!tile || tile.unavailable || tile.portalTarget?.id !== ref.targetId || tile.url !== ref.url) throw invalidEntry()
  return ref
}

/** @param request Execution grant, rechecked after each delay before reading or writing. */
export async function assertWorkspaceGrant(request: WorkspaceRequest): Promise<void> {
  if (request.authorized && !await request.authorized()) throw invalidEntry('Workspace grant expired')
}

/**
 * [设计意图] 只在领取任务时核对这句话，不把改变页面当成重新指定对象。
 * 真实原件按作品号，链接还要核对入口与目标。失败时保留用户原话，停止本次执行。
 * 等待项目写入队列后再次核对，防止排队期间误用同名替身。
 * @param root Authorized project.
 * @param request This turn's submitted objects. Must run on the project's existing queue.
 * @returns Verified originals and current addresses on this queue.
 */
export async function checkWorkspaceRequest(
  root: string, request: WorkspaceRequest,
): Promise<WorkspaceRequest & { readonly refs: readonly WorkspaceReference[] }> {
  await assertWorkspaceGrant(request)
  const entry = resolveEntries(root)
  const refs: WorkspaceReference[] = []
  for (const ref of request.refs ?? []) {
    try { refs.push(await resolveReference(root, ref, entry)) }
    catch { throw invalidEntry('原件或工作台已变化，未继续操作。请重新选择「' + ref.label + '」后再试。') }
  }
  await assertWorkspaceGrant(request)
  return { ...request, ...(request.refs && { submitted: request.refs }), refs }
}

/**
 * Verify saved selections under the project lock before dispatch.
 * @param root Authorized directory of the selected project.
 * @param refs References captured when the user sent the request.
 * @param host Host associated with the request.
 * @returns The same objects at their verified addresses, for a new tool call or a historical reference.
 */
export async function checkSubmittedWorkspace(root: string, refs: readonly WorkspaceReference[], host?: object): Promise<readonly WorkspaceReference[]> {
  const resolved = await withProjectLock(root, canonical => checkWorkspaceRequest(canonical, { refs, ...(host && { host }) }))
  return resolved.refs
}
