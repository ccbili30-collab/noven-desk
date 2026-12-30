import { coordinate } from './spatial-grid.ts'
export { coordinate } from './spatial-grid.ts'
/** Carry the presentation of an original to another physical desk. */
import { faceKey } from './sticker-faces.ts'
import { join } from 'node:path'
import { readDirMeta } from './directory-meta.ts'
import { invalidEntry, occupiedEntry } from './project-files.ts'
import { spatialGrid } from './spatial-grid.ts'
import { directoryDeskOwner, layoutStorageKey, leaf, parentDir, WorkspaceIndex, type FolderThemeMeta, type WorkspaceEntry } from './workspace-model.ts'
import { workspaceBoard } from './workspace-board.ts'
import { deskInventory } from './workspace-inventory.ts'

import { boardPrefix, mediaPrefix, record, ensure, carryMedia, destinationLayout, boards, moveDesk, retireDesk, type Fields } from './desk-ownership.ts'

export interface OriginalPlacement {
  index?: number
  col?: number
  row?: number
  view?: string
  spokeIndex?: number
  omittedSpoke?: true
}

/** A desk is either folded back to its single original or kept as a whole folder. */
export interface DeskDrop {
  readonly unwrapped: boolean
  readonly restore?: OriginalPlacement
  readonly col?: unknown
  readonly row?: unknown
}

// A file-level undo must not replace the rest of the board with a historical snapshot.
export function originalPlacement(store:Fields,path:string):OriginalPlacement {
  for (const {layout} of boards(store)) for (const rows of Object.values(layout)) {
    if (!Array.isArray(rows)) continue
    const index=rows.findIndex(row=>record(row) && !row.isPortal && (row.id==='file-'+path || row.id==='dir-'+path))
    if (index===-1) continue
    const {col,row}=rows[index]
    return {index,...(Number.isSafeInteger(col) && {col}),...(Number.isSafeInteger(row) && {row})}
  }
  return {}
}

// A desk may have visible originals before the first layout is saved. Use the
// same initial projection as the window. An external move has already landed,
// so omit the arrival as well as any folder being unwrapped.
async function initialSeats(
  root: string, to: string, cap: string, theme?: FolderThemeMeta, outer?: FolderThemeMeta, retired?: string,
) {
  const folder = parentDir(to)
  const parent = parentDir(folder)
  const entries: WorkspaceEntry[] = (await deskInventory(root, folder))
    .filter(row => row.path !== to && 'dir-' + row.path !== retired)
  if (!entries.some(row => !row.treeOnly && !row.hidden)) return []
  if (folder) entries.push({ path: folder, title: leaf(folder), dir: true, ...(theme && { theme }) })
  if (parent && outer?.enabled) entries.push({ path: parent, title: leaf(parent), dir: true, theme: outer })
  const view = workspaceBoard(new WorkspaceIndex(entries), root, '', { room: folder })
  return (view.entitiesByCap[cap] ?? []).map(({ id, col, row, w, h }) => ({ id, col, row, w, h }))
}

/**
 * [设计意图] 搬走原件只带走它自己的布置和画面。每张链接的排版留在原处。
 * 路径已由同一次搬家更新，按完整标识找原件。目标有作品时从下方加入，不占用作者的留白。
 * 每层普通目录都有自己的桌面，已连线的目录只使用主题内的同一张桌。入篓与还原沿用原桌的排版，不能把废纸篓当成另一张桌。
 * @param root Authorized project, inside its layout queue.
 * @param store Private snapshot after renaming the path and its descendants.
 * @param from Previous project-relative path, absent for detached or recovered originals.
 * @param to Exact new project-relative path.
 * @param drop Landing of a desk dragged back onto the board, if any.
 */
export async function carryPlacement(root: string, store: Fields, from: string | undefined, to: string, drop?: DeskDrop) {
  const folder = parentDir(to)
  if (to.startsWith('.noven/') || (from && (folder === parentDir(from) || from.startsWith('.noven/')))) return
  const room = parentDir(folder)
  const cap = folder ? 'dir-' + folder : 'workspace-board'
  const ids = new Set(['file-' + to, 'dir-' + to])
  const retired = drop?.unwrapped && from ? 'dir-' + parentDir(from) : undefined
  const position = drop && (drop.col !== undefined || drop.row !== undefined)
    ? { col: coordinate(drop.col, 0, 0, spatialGrid.columns - 1), row: coordinate(drop.row, 0, 0, spatialGrid.maxRow) } : undefined
  const theme = folder ? (await readDirMeta(root, join(root, folder))).theme : undefined
  const outer = room && !theme?.enabled ? (await readDirMeta(root, join(root, room))).theme : undefined
  // A moved child desk follows its directory. A nested theme already owns its own
  // board, which moveDesk deliberately leaves alone.
  moveDesk(store, 'dir:' + directoryDeskOwner(to, undefined, theme), to)
  const scope = folder ? 'dir:' + directoryDeskOwner(folder, theme, outer) : 'ws:' + root
  // A recovered desk may already have carried this original back in place.
  // Preserve its coordinates even when it has neighbours.
  if (!from) {
    const board = store[layoutStorageKey(store, boardPrefix + scope)]
    const rows = record(board) && record(board.layout) && board.layout[cap]
    if (Array.isArray(rows) && rows.some(row => record(row) && !row.isPortal && typeof row.id === 'string' && ids.has(row.id))) return
  }
  const carried = detach(store, ids, scope, cap, retired)
  if (position) carried.original = { ...carried.original, id: (drop?.unwrapped ? 'file-' : 'dir-') + to, ...position }
  const { original, companions, links } = carried
  if (original || companions.length) {
    const layout = destinationLayout(store, scope)
    const rows = layout[cap] ??= []
    if (!Array.isArray(rows)) throw invalidEntry('Invalid desk layout')
    if (original) {
      const prior=drop?.restore
      if (prior && prior.index!==undefined) {
        if (prior.row!==undefined) original.row=coordinate(prior.row,0,0,spatialGrid.maxRow)
        if (prior.col!==undefined) original.col=coordinate(prior.col,0,0,spatialGrid.columns-1)
        rows.splice(Math.min(rows.length,Math.max(0,prior.index)),0,original)
      } else {
        if (!rows.length) {
          for (const seat of await initialSeats(root, to, cap, theme, outer, retired)) rows.push(seat)
        }
        if (rows.length && !position) { delete original.row; delete original.col }
        rows.push(original)
      }
    }
    const occupied = new Set(rows.filter(record).map(row => row.id))
    for (const row of companions) {
      const id = String(row.id)
      if (occupied.has(id) || ids.has(id)) throw occupiedEntry()
      ids.add(id)
      rows.push(row)
    }
  }
  for (const target of links) if (typeof target.id === 'string' && ids.has(target.id)) target.capId = cap
  carryMedia(store, scope, ids)
}

function detach(store: Fields, ids: Set<string>, scope: string, cap: string, retired?: string) {
  let carried: Fields | undefined
  const companions: Fields[] = []
  const links: Fields[] = []
  for (const { board, layout, key } of boards(store)) {
    if (retired) retireDesk(board, retired, key === boardPrefix + scope ? cap : undefined)
    for (const [desk, list] of Object.entries(layout)) {
      if (!Array.isArray(list)) {
        if (desk === retired) throw invalidEntry('Invalid desk layout')
        continue
      }
      for (const row of list) {
        if (!record(row) || typeof row.id !== 'string') {
          if (desk === retired) throw invalidEntry('Invalid desk item')
          continue
        }
        if (row.isPortal && record(row.portalTarget)) links.push(row.portalTarget)
        if (!row.isPortal && ids.has(row.id)) {
          if (carried) throw occupiedEntry()
          carried = row
          layout[desk] = list.filter(item => item !== row)
        } else if (desk === retired) {
          // [设计意图] 网页、链接、还原占位和自制贴纸没有磁盘文件。仅当原桌
          // 确实消失时整组接走，保留每一项的身份、外观与未知扩展字段。
          companions.push(row)
        }
      }
      if (desk === retired) delete layout[desk]
    }
  }
  return { original: carried, companions, links }
}

/**
 * Detach a real subtree and its own presentation. Links elsewhere still describe their original target.
 * @param store Origin layout, modified in memory only.
 * @param path Checked project-relative folder being moved.
 * @param targetRoot Destination project that receives the original.
 * @returns A layout fragment containing only the selected material.
 */
export function takePlacement(store: Fields, path: string, targetRoot: string): Fields {
  const taken: Fields = {}
  const inside = (value: string) => value === path || value.startsWith(path + '/')
  const belongs = (id: string) => (id.startsWith('dir-') && inside(id.slice(4))) || (id.startsWith('file-') && inside(id.slice(5)))
  const scope = 'ws:' + targetRoot
  const companions = new Set<string>()
  for (const [key, value] of Object.entries(store)) {
    const prefix = [boardPrefix, mediaPrefix].find(start => key.startsWith(start + 'dir:'))
    if (prefix && inside(key.slice(prefix.length + 4))) {
      if (key.startsWith(boardPrefix) && record(value) && record(value.layout)) {
        for (const rows of Object.values(value.layout)) if (Array.isArray(rows)) {
          for (const row of rows) if (record(row) && typeof row.id === 'string') companions.add(row.id)
        }
      }
      taken[key] = value
      delete store[key]
    }
  }
  for (const { board, layout } of boards(store)) {
    if (typeof board.activeCap === 'string' && belongs(board.activeCap)) delete board.activeCap
    if (Array.isArray(board.hidden)) board.hidden = board.hidden.filter(id => typeof id !== 'string' || !belongs(id))
    for (const [desk, rows] of Object.entries(layout)) {
      if (!Array.isArray(rows)) continue
      const moving = belongs(desk) ? rows : rows.filter(row => record(row) && !row.isPortal && typeof row.id === 'string' && belongs(row.id))
      if (!moving.length && !belongs(desk)) continue
      const destination = destinationLayout(taken, scope)
      const key = belongs(desk) ? desk : 'workspace-board'
      // Children tucked away in a drawer may still remember positions on different desks.
      // They travel together. Two placements for the same original would be ambiguous.
      const previous = destination[key]
      if (previous === undefined) destination[key] = moving
      else {
        if (key !== 'workspace-board' || !Array.isArray(previous)) throw occupiedEntry()
        const ids = new Set(previous.flatMap(item => record(item) ? [item.id] : []))
        if (moving.some(item => record(item) && ids.has(item.id))) throw occupiedEntry()
        previous.push(...moving)
      }
      for (const row of moving) if (record(row) && typeof row.id === 'string') companions.add(row.id)
      if (belongs(desk)) delete layout[desk]
      else layout[desk] = rows.filter(row => !moving.includes(row))
    }
  }
  for (const [key, values] of Object.entries(store)) {
    if (!key.startsWith(mediaPrefix) || !record(values)) continue
    for (const field of Object.keys(values)) {
      const id = /^(?:cover|frame):(.+)$/u.exec(field)?.[1]
      if (!id || (!belongs(id) && !companions.has(id))) continue
      const next = ensure(taken, mediaPrefix + scope)
      if (Object.hasOwn(next, field)) throw occupiedEntry()
      next[field] = values[field]
      delete values[field]
    }
  }
  const faces = store[faceKey]
  if (record(faces)) for (const id of Object.keys(faces)) {
    if (!belongs(id) && !companions.has(id)) continue
    Object.defineProperty(ensure(taken, faceKey), id, { value: faces[id], enumerable: true, writable: true, configurable: true })
    delete faces[id]
  }
  return taken
}

/**
 * Add a transferred layout without reusing occupied addresses or displacing an existing sticker.
 * @param store Destination layout.
 * @param root Active destination project.
 * @param incoming Detached material after relocation.
 */
export function receivePlacement(store: Fields, root: string, incoming: Fields) {
  for (const [key, value] of Object.entries(incoming)) {
    const scope = 'ws:' + root
    if (key === boardPrefix + scope && record(value) && record(value.layout)) {
      const layout = destinationLayout(store, scope)
      for (const [desk, next] of Object.entries(value.layout)) {
        if (!Object.hasOwn(layout, desk)) { layout[desk] = next; continue }
        const rows = layout[desk]
        if (desk !== 'workspace-board' || !Array.isArray(rows) || !Array.isArray(next)) throw occupiedEntry()
        const occupied = new Set(rows.flatMap(row => record(row) ? [row.id] : []))
        for (const row of next) {
          if (!record(row) || occupied.has(row.id)) throw occupiedEntry()
          if (rows.length) { delete row.row; delete row.col }
          rows.push(row)
        }
      }
    } else if ((key === faceKey || key === mediaPrefix + scope) && record(value)) {
      const media = ensure(store, layoutStorageKey(store, key))
      for (const [id, item] of Object.entries(value)) {
        if (Object.hasOwn(media, id)) throw occupiedEntry()
        Object.defineProperty(media, id, { value: item, enumerable: true, writable: true, configurable: true })
      }
    } else {
      if (Object.hasOwn(store, key)) throw occupiedEntry()
      store[key] = value
    }
  }
}
