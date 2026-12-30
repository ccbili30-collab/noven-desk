/** Agent operations use the same inventory, layout delta and grid as the visible workspace. */
import { arrange,exact,position } from './desk-arrangement.ts'
import { checkNewLinks } from './link-targets.ts'
import { projectAt } from './host-projects.ts'
import { invalidEntry } from './project-files.ts'
import { withProjectLock } from './project-mutations.ts'
import { readTrashIndex } from './trash-index.ts'
import { readSpatialLayoutSnapshot, writeSpatialLayoutJsonAtomic } from './spatial-layout.ts'
import { assertWorkspaceGrant, checkWorkspaceRequest } from './workspace-targets.ts'
import { workspaceDefaults, type WorkspaceRequest } from './workspace-request.ts'
import { workspaceInventory } from './workspace-inventory.ts'
import { layoutStorageKey, WorkspaceIndex } from './workspace-model.ts'
import {
  workspaceBoard, layoutOwnerKey, layoutRecord,
} from './workspace-board.ts'

type Fields = Record<string, unknown>
type Board = ReturnType<typeof workspaceBoard>
type Index = WorkspaceIndex<Awaited<ReturnType<typeof workspaceInventory>>[number]>
function inspect(index: Index, view: Board, activeCap: string, input: Fields, media: Fields, project: string) {
  const room = view.folderPath ?? ''
  const meta = index.isTheme(room) ? index.byPath.get(room)?.theme : undefined
  const desk = view.caps.find(item => item.id === activeCap)?.folderPath ?? ''
  const folder = exact(input.folder, input.desk ? desk : room)
  if (folder && !index.byPath.get(folder)?.dir) throw invalidEntry('Unavailable folder')
  const children = index.contents(folder)
  const folders = children.filter(row => row.dir).map(row => ({
    name: row.title, path: row.path, ...(row.treeOnly && { treeOnly: true }),
    ...(index.isTheme(row.path) ? { theme: { title: row.theme?.title ?? row.title, spokes: index.spokes(row.path).map(s => s.title) } } : {}),
  }))
  const files = children.filter(row => !row.dir).map(row => ({ name: row.title, path: row.path, ...(row.treeOnly && { treeOnly: true }) }))
  const desks = input.desk ? [[activeCap, view.entitiesByCap[activeCap]!]] as const : Object.entries(view.entitiesByCap)
  const canvas = desks.flatMap(([cap, list]) => list.map(tile => ({
    id: tile.id, title: tile.title, ...(room && { cap }), ...position(tile), kind: tile.entityKind,
    ...(tile.locked ? { locked: true } : {}),
    ...(tile.path || tile.folderPath ? { path: tile.path ?? tile.folderPath } : {}),
    ...(tile.fileKind ? { fileKind: tile.fileKind } : {}),
    ...(tile.illustration && { illustration: tile.illustration }),
    ...(tile.url ? { url: tile.url } : {}),
    ...(tile.isPortal ? { portalTarget: tile.portalTarget } : {}),
    ...(tile.unavailable ? { unavailable: true, trashId: tile.trashId } : {}),
  })))
  const title = room ? meta?.title ?? index.byPath.get(room)?.title : project
  return {
    status: 'read', project, room, desk, folder, folders, files, ...(room && { activeCap }), caps: room ? view.caps : [],
    canvas_layout: canvas, totalStickers: canvas.length,
    masthead: { title, hasSky: !!meta && media.sky !== '__none__' && !!(media.sky || meta?.sky),
      hasAvatar: !!meta && media.avatar !== '__none__' && !!(media.avatar || meta?.avatar) },
  }
}

type CanvasResult = ReturnType<typeof inspect> | {
  status: 'saved'
  op_type: 'arrange_canvas'
  scope_key: string
  project_root: string
  room: string
  spatial_deltas: (Omit<ReturnType<typeof arrange>[number], 'cap'> & { cap?: string; to?: ReturnType<typeof position> })[]
}

/**
 * [设计意图] 排版回执来自当前真实投影。房间、辐条、原件须存在，不能伪造抽屉和文件。
 * 一次请求只读一个项目，只写同一份布局。任一操作不成立则整批不写。
 * 目录动作另由真实文件服务承担，不能靠布局删除文件、替用户跳页或改变项目归属。
 * @param project Already authorized project.
 * @param input Exact room and desk, optionally a folder to list or an arrangement to apply.
 * @param request Live grant check at queue admission and before committing.
 * @returns Visible state or positions accepted by the project.
 */
export function workspaceCanvas(project: string, input: Fields, request: WorkspaceRequest = {}): Promise<CanvasResult> {
  return withProjectLock(project, async root => {
    input = workspaceDefaults(input, await checkWorkspaceRequest(root, request))
    if (input.op !== 'get_state' && input.op !== 'arrange') throw invalidEntry('Unknown canvas operation')
    const desk = exact(input.desk)
    const rows = await workspaceInventory(root, { identities: true })
    const index = new WorkspaceIndex(rows)
    const room = exact(input.room, index.deskOwner(desk))
    if (room && (!index.byPath.get(room)?.dir || index.deskOwner(room) !== room)) throw invalidEntry('Unknown board')
    const { raw, store } = await readSpatialLayoutSnapshot(root, rows)
    const projectTitle = (await projectAt(request.host, root)).title
    const context = { room, store, trash: (await readTrashIndex(root)).items }
    const view = workspaceBoard(index, root, projectTitle, context)
    const key = layoutStorageKey(store, 'noven.sp3:' + view.scopeId)
    const media = layoutRecord(store[layoutStorageKey(store, 'noven.sp3.media:' + view.scopeId)])
    const cap = desk ? view.caps.find(entry => entry.folderPath === desk)?.id : view.activeCap
    if (desk && !cap) throw invalidEntry('Unknown or disconnected desk')
    await assertWorkspaceGrant(request)
    if (input.op === 'get_state') return inspect(index, view, cap ?? '', input, media, projectTitle)
    if (!cap) throw invalidEntry('No available desk')
    const previous = { [key]: store[key] }
    const edits = arrange(index, store, view, cap, input, key)
    await checkNewLinks(root, previous, { [key]: store[key] })
    const after = workspaceBoard(index, root, projectTitle, context)
    const deltas = edits.map(({ cap, ...edit }) => {
      const tile = after.entitiesByCap[cap]!.find(row => row.id === edit.id)
      return { ...edit, ...(room && { cap }), ...(tile && { title: tile.title, to: position(tile) }),
        ...(tile?.illustration && { illustration: tile.illustration }) }
    })
    await assertWorkspaceGrant(request)
    await writeSpatialLayoutJsonAtomic(root, { ...store, [layoutOwnerKey]: { ...after.observed, ...view.observed } }, raw, () => assertWorkspaceGrant(request))
    return { status: 'saved', op_type: 'arrange_canvas', scope_key: key, project_root: root, room, spatial_deltas: deltas }
  })
}
