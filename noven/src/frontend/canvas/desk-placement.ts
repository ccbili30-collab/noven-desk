/** One placement rule for tree, drawer and glass-layer drops. */
import { parentDir, type WorkspaceEntry, type WorkspaceIndex } from 'noven-ledger/workspace-model'
import { linkSource, shortcutTile, spatialGrid, workspaceBoard, isAutomaticDesk, scopeValue, type DeskTile } from 'noven-ledger/workspace-board'
import { fetchWorkspaceSnapshot, folderOp, WorkspaceActionError } from '../workspace-api.ts'
import { workspaceIndex } from 'noven-ledger/workspace-model'
import type { ProjectAddr } from '../project-address.ts'
import type { LayoutSession } from './layout-session.ts'
import type { SpatialHostPayload } from './spatial-bridge.ts'

export type Landing = { cap: string; col?: number; row?: number }

/**
 * [设计意图] 拖到空桌面只摆入口，原件不能因此离开目录。外来的作品复用已有入口。
 * 收起后拖回网格保留尺寸、按落点摆放，拖回页签沿用旧排版。明确要第二个入口时使用菜单的创建链接。
 * 只在看得到并核对过的工作台写入，目标已变则中止，绝不退回真实移动。
 * @param board The current published room including the identities seen here.
 * @param index The inventory paired with this room.
 * @param layout Project-owned edit queue.
 * @param source Exact original captured on pickup.
 * @param landing Verified grid cell or tab.
 * @param refresh Reload after restoring an original.
 */
export async function placeOriginal(
  board: SpatialHostPayload,
  index: WorkspaceIndex<WorkspaceEntry>,
  layout: LayoutSession,
  source: { path: string; fileId: string },
  landing: Landing,
  refresh: () => Promise<void>,
) {
  const root = board.projectRoot
  const cap = board.caps.find((item) => item.id === landing.cap)
  const entry = index.byPath.get(source.path)
  if (!root || !cap || !entry || entry.fileId !== source.fileId || layout.get().status !== 'ready') return
  const folder = cap.folderPath ?? ''
  if (folder && (!cap.fileId || index.byPath.get(folder)?.fileId !== cap.fileId)) return
  if (folder === source.path) return
  const direct = parentDir(entry.path) === folder
  if (direct && entry.treeOnly) {
    await folderOp({ root }, { op: 'present', path: entry.path, fileId: source.fileId, view: 'file' })
    try {
      await placePublished(board, layout, cap.id, entry.path, landing, { root },
        () => layout.get().status === 'ready', new WorkspaceActionError(409, 'selectionChanged'), { restoredId:source.fileId })
    } finally {
      await refresh()
    }
    return
  }
  const id = (entry.dir ? 'dir-' : 'file-') + entry.path
  const tiles = board.entitiesByCap[cap.id] ?? []
  const existing =
    tiles.find((item) => item.id === id) ??
    tiles.find(
      (item) =>
        item.isPortal &&
        !item.unavailable &&
        item.portalTarget?.id === id &&
        item.portalTarget.fileId === entry.fileId,
    )
  if (existing && landing.col === undefined) return
  let tile: DeskTile
  if (existing) tile = existing
  else {
    const original = linkSource(index, layout.get().data, id, source)
    if (!original || direct) return
    tile = shortcutTile(original, 'portal-' + crypto.randomUUID())
  }
  const col = landing.col === undefined ? 0 : Math.round(landing.col - tile.w / 2)
  const row =
    landing.row === undefined
      ? tiles.reduce((end, item) => Math.max(end, item.row + item.h), 0)
      : Math.round(landing.row - tile.h / 2)
  const moved = { ...tile, col, row }
  const after = [...tiles.filter((item) => item.id !== tile.id).map((item) => ({ ...item })), moved]
  spatialGrid.settle(after, moved.id)
  await layout.edit(
    'noven.sp3:' + board.scopeId,
    { layout: { [cap.id]: tiles } },
    { layout: { [cap.id]: after } },
    undefined,
    { ...board.observed, [entry.path]: source.fileId },
  )
}

/** Persist new tiles, website copies and shortcuts through the same draft and retry path. */
export async function insertTile(
  board: Pick<SpatialHostPayload, 'scopeId' | 'entitiesByCap' | 'observed'>,
  layout: LayoutSession,
  capId: string,
  tile: DeskTile,
  col?: number,
  row?: number,
  creation?: SpatialHostPayload,
) {
  const visible = board.entitiesByCap[capId] ?? []
  // 真实副本在发布时已继承尺寸，尚未落格。用原件身份标出这次落点，
  // 同一个副本只出现一次，不能把系统试排的位置当成用户保存过的位置。
  const published = tile.fileId && !tile.isPortal
  const others = published ? visible.filter((item) => item.id !== tile.id) : visible
  const before = published ? [...others, { ...tile, col: undefined, row: undefined }] : visible
  const next = {
    ...tile,
    col: col ?? 0,
    row: row ?? others.reduce((bottom, item) => Math.max(bottom, item.row + item.h), 0),
  }
  // A just-published name may sort ahead of every file. Keep the visible positions if the desk was automatic.
  const automatic = creation && isAutomaticDesk(
    scopeValue(layout.get().data, 'noven.sp3:', board.scopeId), capId, creation.viewMode)
  const original = new Map((automatic ? creation.entitiesByCap[capId] ?? [] : []).map(item => [item.id, item]))
  const after = [...others.map(item => {
    const prior = original.get(item.id)
    if (!prior || prior.fileId !== item.fileId || prior.w !== item.w || prior.h !== item.h) return { ...item }
    return { ...item, col: prior.col, row: prior.row }
  }), next]
  spatialGrid.settle(after, next.id)
  const path = tile.path ?? tile.folderPath
  const observed =
    path && tile.fileId && !tile.isPortal ? { ...board.observed, [path]: tile.fileId } : board.observed
  await layout.edit(
    'noven.sp3:' + board.scopeId,
    { layout: { [capId]: before } },
    { layout: { [capId]: after }, ...(automatic && { centerContent: true }) },
    undefined,
    observed,
  )
}

/** [设计意图] 新建和粘贴都服从指定的空格。先核实新原件和父目录，再使用实际贴纸的尺寸。
 * 即使刷新失败也不再创建第二份文件。键盘粘贴没有指定位置时保留自动排版。 */
export async function placePublished(
  board: SpatialHostPayload,
  layout: LayoutSession,
  capId: string,
  path: string,
  landing: { col?: number | undefined; row?: number | undefined },
  addr: ProjectAddr,
  here: () => boolean,
  stale: string | Error,
  placement?: { created: ((id:string)=>void) | undefined } | { restoredId: string },
) {
  const restoredId = placement && 'restoredId' in placement ? placement.restoredId : undefined
  if (!here() || (landing.col === undefined && landing.row === undefined)) return
  const cap = board.caps.find((item) => item.id === capId)
  const [snapshot] = await Promise.all([fetchWorkspaceSnapshot(addr), layout.reload()])
  if (!here()) return
  const changed = typeof stale === 'string' ? new Error(stale) : stale
  if (!snapshot || snapshot === 'unchanged' || snapshot.failed || !cap || !board.projectRoot)
    throw changed
  const index = workspaceIndex(snapshot)
  const visible = workspaceBoard(index, board.projectRoot, board.title, {
    room: board.folderPath,
    store: layout.get().data,
  })
  const tile = visible.entitiesByCap[capId]?.find(
    (item) => !item.isPortal && (item.path ?? item.folderPath) === path,
  )
  if (
    !tile?.fileId ||
    (restoredId && restoredId !== tile.fileId) ||
    visible.scopeId !== board.scopeId ||
    (cap.folderPath && index.byPath.get(cap.folderPath)?.fileId !== cap.fileId)
  )
    throw changed
  // A pointer drop indicates the centre. Creation and paste already refer to the top-left cell.
  const col = restoredId && landing.col !== undefined ? Math.round(landing.col - tile.w / 2) : landing.col
  const row = restoredId && landing.row !== undefined ? Math.round(landing.row - tile.h / 2) : landing.row
  const creating = placement && 'created' in placement
  if (creating) placement.created?.(tile.id)
  await insertTile(visible, layout, capId, tile, col, row, creating ? board : undefined)
}
