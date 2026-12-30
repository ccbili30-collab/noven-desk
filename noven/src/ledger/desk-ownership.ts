/** Private layout operations shared by a physical move and a change of room. */
import { readDeclaration } from './directory-meta.ts'
import { checkedDirectory, invalidEntry, occupiedEntry, projectParts } from './project-files.ts'
import { directoryDeskOwner, layoutStorageKey, parentDir, type WorkspaceEntry } from './workspace-model.ts'

export type Fields = Record<string, unknown>
export const boardPrefix = 'noven.sp3:'
export const mediaPrefix = 'noven.sp3.media:'
export const record = (value: unknown): value is Fields =>
  !!value && typeof value === 'object' && !Array.isArray(value)

export function ensure(parent: Fields, name: string) {
  if (!Object.hasOwn(parent, name)) parent[name] = {}
  const field = parent[name]
  if (!record(field)) throw invalidEntry('Invalid workspace layout')
  return field
}

export function carryMedia(store: Fields, target: string, keys: Set<string>) {
  const destination = layoutStorageKey(store, mediaPrefix + target)
  for (const [key, values] of Object.entries(store)) {
    if (
      !key.startsWith(mediaPrefix) ||
      !record(values) ||
      key === destination ||
      key !== layoutStorageKey(store, key)
    )
      continue
    for (const id of keys)
      for (const field of ['cover:' + id, 'frame:' + id]) {
        if (!Object.hasOwn(values, field)) continue
        const next = ensure(store, destination)
        if (Object.hasOwn(next, field)) throw occupiedEntry()
        next[field] = values[field]
        delete values[field]
      }
  }
}

export function destinationLayout(store: Fields, scope: string) {
  return ensure(ensure(store, layoutStorageKey(store, boardPrefix + scope)), 'layout')
}

export function* boards(store: Fields) {
  for (const [key, board] of Object.entries(store)) {
    if (
      !key.startsWith(boardPrefix) ||
      layoutStorageKey(store, key) !== key ||
      !record(board) ||
      !record(board.layout)
    )
      continue
    yield { key, board, layout: board.layout }
  }
}

export function moveDesk(store: Fields, scope: string, path: string) {
  const desk = 'dir-' + path
  const ids = new Set<string>()
  for (const { key, board, layout } of boards(store)) {
    // A nested room's tail belongs to the room itself, even when both tabs name the same folder.
    if (key === boardPrefix + scope || key === boardPrefix + 'dir:' + path || !Object.hasOwn(layout, desk))
      continue
    const rows = layout[desk]
    if (!Array.isArray(rows)) throw invalidEntry('Invalid desk layout')
    const next = destinationLayout(store, scope)
    if (Object.hasOwn(next, desk)) throw occupiedEntry()
    next[desk] = rows
    delete layout[desk]
    retireDesk(board, desk)
    for (const row of rows) if (record(row) && typeof row.id === 'string') ids.add(row.id)
  }
  carryMedia(store, scope, ids)
}

export function retireDesk(board: Fields, oldCap: string, replacement?: string) {
  if (board.activeCap === oldCap) {
    if (replacement) board.activeCap = replacement
    else delete board.activeCap
  }
  if (Array.isArray(board.hidden)) board.hidden = board.hidden.filter((name) => name !== oldCap)
  if (Array.isArray(board.caps)) board.caps = board.caps.filter((row) => !record(row) || row.id !== oldCap)
}

/** An old tab and the folder's own tail are two addresses for the same physical desk.
 * [设计意图] 主题升级与降级都不重排原桌。旧版可能各留过一次排版，此时当前
 * 桌的位置优先，原桌独有的网页、链接、还原占位与外观仍保留。只有同一个目录
 * 的直系原件可合并。别的重复标识继续报冲突，不能据此吞掉另一份作品。
 */
function inheritDesk(store: Fields, source: string, target: string, desk: string) {
  const board = store[boardPrefix + source]
  if (!record(board) || !record(board.layout)) return
  const prev = board.layout[desk]
  if (!Array.isArray(prev)) return
  const layout = destinationLayout(store, target)
  const rows = (layout[desk] ??= [])
  if (!Array.isArray(rows)) throw invalidEntry('Invalid desk layout')
  const current = new Map<string, Fields>()
  for (const item of rows) {
    if (!record(item) || typeof item.id !== 'string') continue
    if (current.has(item.id)) throw occupiedEntry()
    current.set(item.id, item)
  }
  const oldMedia = store[mediaPrefix + source]
  const seen = new Set<string>()
  for (const item of prev) {
    if (!record(item) || typeof item.id !== 'string') {
      rows.push(item)
      continue
    }
    const id = item.id
    if (seen.has(id)) throw occupiedEntry()
    seen.add(id)
    const active = current.get(id)
    if (!active) rows.push(item)
    else {
      const path = /^(?:file-|dir-)(.+)$/u.exec(id)?.[1]
      if (!path || item.isPortal || active.isPortal || parentDir(path) !== desk.slice(4)) throw occupiedEntry()
    }
    if (!record(oldMedia)) continue
    for (const key of ['cover:' + id, 'frame:' + id]) {
      if (!Object.hasOwn(oldMedia, key)) continue
      const media = ensure(store, mediaPrefix + target)
      if (!Object.hasOwn(media, key)) media[key] = oldMedia[key]
      else if (!active) throw occupiedEntry()
      delete oldMedia[key]
    }
  }
  delete board.layout[desk]
  retireDesk(board, desk)
}

/**
 * Resolve only an existing desk whose folder may now own its own room. Use the inventory
 * already verified for this request. Layout-only callers check just the relevant folders.
 * The caller works on a private copy and never saves merely by looking at the project.
 * @param root Project root.
 * @param store Stored presentation after following real file identities.
 * @param inventory Optional verified entries in this project.
 * @param resolve Path after following a directory rename, before moving individual files.
 */
export async function resolveDeskOwnership(
  root: string,
  store: Fields,
  inventory?: readonly WorkspaceEntry[],
  resolve: (path: string) => string = (path) => path,
) {
  const candidates = new Set<string>()
  for (const { key, layout } of boards(store)) {
    if (!key.startsWith(boardPrefix + 'dir:')) continue
    const owner = key.slice(boardPrefix.length + 4)
    for (const cap of Object.keys(layout)) {
      if (!cap.startsWith('dir-') || cap.startsWith('dir-.noven/')) continue
      const path = cap.slice(4)
      const parent = parentDir(path)
      if (parent && (owner === path || owner === parent)) candidates.add(path)
    }
  }
  if (!candidates.size) return
  const known = inventory && new Map(inventory.filter((row) => row.dir).map((row) => [row.path, row]))
  const checked = new Map<string, Pick<WorkspaceEntry, 'theme'> | undefined>()
  async function info(path: string) {
    if (known) return known.get(resolve(path))
    if (!checked.has(path)) {
      try {
        const dir = await checkedDirectory(root, projectParts(path))
        const { theme } = await readDeclaration(root, dir)
        checked.set(path, theme ? { theme } : {})
      } catch {
        // A missing, invalid or inaccessible directory cannot prove a change of owner.
        checked.set(path, undefined)
      }
    }
    return checked.get(path)
  }
  for (const path of candidates) {
    const parent = parentDir(path)
    const child = await info(path)
    if (!child) continue
    const current = 'dir:' + path
    const outer = 'dir:' + parent
    const desk = 'dir-' + path
    const ancestor = child.theme?.enabled ? undefined : await info(parent)
    if (!child.theme?.enabled && !ancestor) continue
    const actual = resolve(path)
    if (directoryDeskOwner(actual, child.theme, ancestor?.theme) === actual)
      inheritDesk(store, outer, current, desk)
    else inheritDesk(store, current, outer, desk)
  }
}
