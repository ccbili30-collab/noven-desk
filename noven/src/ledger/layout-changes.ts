/** Translate a visible edit into a change to the complete project layout. */
import {spatialGrid} from './spatial-grid.ts'
import { layoutStorageKey } from './workspace-model.ts'

/** Client-submitted IDs are preconditions only. The project recomputes every stored ID. */
export const layoutOwnerKey = 'noven.sp3.owners'
export const faceKey = 'noven.sp3.faces'

/** Stored layout fields keyed by their scope or display setting. */
export type LayoutData = Record<string, unknown>
type Placed = LayoutData & { id: string }

function object(value: unknown): value is LayoutData {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Narrow an incoming layout fragment before reading its fields.
 * @param value Decoded fragment from a layout record.
 * @returns A JSON object, treating only absence as an empty value.
 */
export function layoutRecord(value: unknown): LayoutData {
  if (value === undefined) return {}
  if (!object(value)) throw new Error('Invalid spatial layout')
  return value
}

/**
 * Share centering across placement, dragging and undo without reclassifying hand-arranged desks.
 * @param value Layout of the visible scope, absent before the first save.
 * @param capId Current desk tab.
 * @param mode View containing this tab.
 * @returns Whether short contents may be centered.
 */
export function isAutomaticDesk(value: unknown, capId: string, mode: string | undefined) {
  if (mode === 'theme-room') return false
  if (!object(value) || value.centerContent === true || !object(value.layout)) return true
  const rows = value.layout[capId]
  return !Array.isArray(rows) || !rows.some(row =>
    object(row) && Number.isFinite(row.col) && Number.isFinite(row.row) && !row.hidden)
}

function entries(list: unknown): Placed[] {
  if (list === undefined) return []
  if (!Array.isArray(list) || list.some(item => !object(item) || typeof item.id !== 'string')) throw new Error('Invalid sticker layout')
  return list
}

function byId(list: unknown) {
  const rows = entries(list)
  const index = new Map(rows.map(item => [item.id, item]))
  if (index.size !== rows.length) throw new Error('Ambiguous sticker identity')
  return index
}

const positioned = (item?: Placed) => Number.isFinite(item?.col) && Number.isFinite(item?.row)
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
const own = (data: LayoutData, key: string) => Object.hasOwn(data, key) ? data[key] : undefined

/**
 * [设计意图] 画布只看到了当前连线的内容。用交互前后两份显示记录找出真正的改动。
 * 未显示的页签、隐藏项、入篓实物、扩展字段原样留存。只有移除链接才允许删掉其排版。
 * 真实目录的增删改名由宿主负责，刷新或断开永远不能视作用户删除。
 * @param stored Full saved board, possibly including disconnected workbenches.
 * @param before Last snapshot displayed by this frame.
 * @param after Snapshot produced by a completed interaction.
 * @param first In-flight draft's initial visible placements, not part of the project file.
 * @returns The complete board including changes, without rewriting other objects.
 */
export function applyBoardEdit(
  stored: unknown, before: unknown, after: unknown, first?: { scope: string; positions: LayoutData },
): LayoutData {
  const board = layoutRecord(stored)
  const from = layoutRecord(before)
  const to = layoutRecord(after)
  const layout = { ...layoutRecord(board.layout) }
  const previous = layoutRecord(from.layout)
  let changed = false
  for (const [cap, list] of Object.entries(layoutRecord(to.layout))) {
    if (!Object.hasOwn(previous, cap) || same(previous[cap], list)) continue
    const last = byId(previous[cap])
    const current = byId(list)
    const result = byId(own(layout, cap))
    for (const [id, row] of last) {
      if (!current.has(id) && row.isPortal === true) result.delete(id)
    }
    for (const [id, row] of current) {
      const old = last.get(id)
      const saved = result.get(id)
      const provisional = !positioned(saved)
      if (!provisional && same(old, row)) continue
      if (!old && saved) throw new LayoutConflict()
      // [设计意图] 移进已有布置的桌面时，原件会带着尺寸暂坐在末尾。
      // 第一次实际排版固定所有在场贴纸的落点，否则只拖邻居也会让它在重开后跳位。
      if (first && provisional && old) {
        first.positions[JSON.stringify([first.scope, cap, id])] ??= saved
          ? { ...saved, col: old.col, row: old.row } : old
      }
      const next: Placed = { ...saved, id }
      for (const field of ['col', 'row', 'w', 'h', 'locked', 'entityKind', 'custom', 'isPortal', 'portalTarget']) {
        if (row[field] === undefined) continue
        const firstPosition = provisional && (field === 'col' || field === 'row')
        if (saved && !firstPosition && same(row[field], old?.[field])) continue
        next[field] = row[field]
      }
      if (row.isPortal) {
        if (!row.portalTarget) throw new Error('Missing link target')
        delete next.url
        delete next.path
        delete next.folderPath
        // Keep one recovery label for a broken link. Never treat it as the live face.
        if (!saved || layoutRecord(old?.portalTarget).id !== (row.portalTarget as LayoutData).id) next.title = row.title
      } else {
        for (const field of ['path', 'folderPath', 'url']) if (row[field] !== undefined) next[field] = row[field]
        if (row.title !== undefined && !saved) next.title = row.title
      }
      result.set(id, next)
    }
    layout[cap] = [...result.values()]
    changed = true
  }
  const active = typeof to.activeCap === 'string' && to.activeCap !== from.activeCap && Object.hasOwn(previous, to.activeCap)
  if (!changed && !active) return board
  const updated: LayoutData = { ...board, ...(changed ? { layout } : {}), ...(active ? { activeCap: to.activeCap } : {}) }
  // The first placement fixes all visible grid cells. Undo can restore auto-centering
  // without discarding those cells. A subsequent placement owns its own leading space.
  if (changed) {
    if (to.centerContent === true) updated.centerContent = true
    else delete updated.centerContent
  }
  return updated
}

/** Two independent edits to the same data require a visible decision. */
export class LayoutConflict extends Error {
  constructor() { super('Conflicting layout edits') }
}

// A web original or shortcut moves as one object, even between disconnected desks.
// Ordinary file placements are keyed by real paths, not by a generated sticker ID.
function locations(data: LayoutData) {
  const found = new Map<string, string | null>()
  for (const [key, board] of Object.entries(data)) {
    if (!key.startsWith('noven.sp3:') || layoutStorageKey(data, key) !== key || !object(board) || !object(board.layout)) continue
    for (const [cap, rows] of Object.entries(board.layout)) {
      if (!Array.isArray(rows)) continue
      for (const row of rows) {
        if (!object(row) || typeof row.id !== 'string' || (!row.isPortal && row.entityKind !== 'web.url')) continue
        found.set(row.id, found.has(row.id) ? null : JSON.stringify([key, cap]))
      }
    }
  }
  return found
}

/**
 * Reject newly ambiguous placements and concurrent moves to different desks.
 * Existing ambiguous records must not block edits to unrelated work.
 * @param base Original project before either edit.
 * @param local Layout about to be written.
 * @param remote Optional competing layout in another window.
 */
export function checkStickerMoves(base: LayoutData, local: LayoutData, remote?: LayoutData): void {
  const before = locations(base)
  const after = locations(local)
  const other = remote && locations(remote)
  for (const [id, target] of after) {
    if (target === null && before.get(id) !== null) throw new LayoutConflict()
  }
  if (!other) return
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const previous = before.get(id)
    const left = after.get(id)
    const right = other.get(id)
    if (left !== right && left !== previous && right !== previous) throw new LayoutConflict()
  }
}

/** A photo and the illustration covering it are a single choice, independent of a sticker's name. */
export function sameArtwork(left: unknown, right: unknown): boolean {
  const a = object(left) ? left : {}
  const b = object(right) ? right : {}
  return same(a.cover, b.cover) && same(a.illustration, b.illustration)
}

function merge(base: unknown, local: unknown, remote: unknown, path: string[], first?: LayoutData): unknown {
  if (same(local, base)) return remote
  if (same(remote, base) || same(remote, local)) return local
  if (path[0] === faceKey && path.length === 2 && !sameArtwork(local, remote) &&
    !sameArtwork(local, base) && !sameArtwork(remote, base)) throw new LayoutConflict()
  if (path.length === 2 && path[1] === 'activeCap') return local
  if (object(local) && object(remote) && (base === undefined || object(base))) {
    const origin = base ?? {}
    const result = new Map(Object.entries(remote))
    for (const key of new Set([...Object.keys(origin), ...Object.keys(local)])) {
      const value = merge(own(origin, key), own(local, key), own(remote, key), [...path, key], first)
      if (value === undefined) result.delete(key)
      else result.set(key, value)
    }
    return Object.fromEntries(result)
  }
  if (path.length === 3 && path[1] === 'layout' && Array.isArray(local) && Array.isArray(remote)) {
    const original = byId(base)
    const next = byId(local)
    const out = byId(remote)
    for (const id of new Set([...original.keys(), ...next.keys()])) {
      const saved = original.get(id)
      // When both windows fixed a provisional placement, compare their edits
      // against the initial visible position, even if the saved size was known.
      const initial = first && !positioned(saved) && positioned(next.get(id)) && positioned(out.get(id))
        ? first[JSON.stringify([path[0], path[2], id])] : undefined
      const value = merge(initial ?? saved, next.get(id), out.get(id), [...path, id])
      if (value === undefined) out.delete(id)
      else out.set(id, value as Placed)
    }
    return [...out.values()]
  }
  throw new LayoutConflict()
}

/**
 * Reconcile a desk with changes saved by another client.
 * @param base Exact board loaded or last acknowledged.
 * @param local Current working copy.
 * @param remote Latest version read after a concurrent edit.
 * @param first First visible positions of originals without saved coordinates.
 * @returns Merged project preserving edits to distinct stickers, scopes and fields.
 * @throws LayoutConflict if the same value changed in two incompatible ways.
 */
export function mergeLayouts(base: LayoutData, local: LayoutData, remote: LayoutData, first?: LayoutData): LayoutData {
  checkStickerMoves(base, local, remote)
  return layoutRecord(merge(base, local, remote, [], first))
}

/**
 * Read the current scope or the previous hall key without altering either on open.
 * @param state Layout store for the selected project.
 * @param prefix Storage key prefix for the requested display property.
 * @param scope Layout scope containing the affected desk.
 * @returns The stored value for the selected scope if present.
 */
export function scopeValue(state: Readonly<Record<string, unknown>>, prefix: string, scope: string): unknown {
  return state[layoutStorageKey(state, prefix + scope)]
}

/** A layout scope and the tab within it where a placement belongs. */
export interface DeskAddress { scope: string; cap: string }
type Landing = DeskAddress & {
  col?:number | undefined
  row?:number | undefined
  visible?: Parameters<typeof spatialGrid.settle>[0] | undefined
}

/** Preserve the artwork and metadata from storage. Settle geometry using only visible neighbours. */
function dock(target: LayoutData, to: Landing, sticker: Placed) {
  const { col, row, cap } = to
  const placement = { ...sticker }
  const explicit = col !== undefined || row !== undefined
  if (!explicit) {
    delete placement.col
    delete placement.row
  } else {
    if (typeof col !== 'number' || typeof row !== 'number' || !Number.isFinite(col) || !Number.isFinite(row))
      throw new LayoutConflict()
    const web = sticker.entityKind === 'web.url' && !sticker.isPortal
    const w = typeof sticker.w === 'number' ? sticker.w : web ? 6 : 4
    const h = typeof sticker.h === 'number' ? sticker.h : web ? 4 : 2
    const landing = { id: sticker.id, w, h, col: Math.round(col - w / 2), row: Math.round(row - h / 2) }
    const before = (to.visible ?? []).filter(item => item.id !== sticker.id)
    // Dropping into whitespace changes the desk even when no neighbour is pushed.
    const after = [...before.map(item => ({ ...item })), landing]
    spatialGrid.settle(after, landing.id)
    target = applyBoardEdit(target, { layout: { [cap]: before } }, { layout: { [cap]: after } })
    placement.col = landing.col
    placement.row = landing.row
  }
  const destination = layoutRecord(target.layout)
  const rows = byId(own(destination, cap))
  // Explicit landings already passed applyBoardEdit's duplicate check. Replace
  // only the geometric stand-in with the complete original, including extensions.
  if (!explicit && rows.has(placement.id)) throw new LayoutConflict()
  rows.set(placement.id, placement)
  return { ...target, activeCap: cap, layout: { ...destination, [cap]: [...rows.values()] } }
}

/**
 * [设计意图] 网页和快捷方式本身没有项目文件。跨桌面时必须连同封面一次转移。
 * 不从玻璃层标题或网址重建内容。原件、位置或目标不再可靠时拒绝此次移动。
 * 真实目录的移动由文件服务独立完成，绝不能借移动链接去移动文件。
 * @param data Full latest project layout.
 * @param from Exact source desk at lift.
 * @param to Destination desk at release, or null to remove only a shortcut.
 * @param id Identity of the one link or web sticker.
 * @returns New project data, or the identical object when docking back on the original desk.
 */
export function transferSticker(data: LayoutData, from: DeskAddress, to: Landing | null, id: string): LayoutData {
  if (from.scope === to?.scope && from.cap === to.cap && to.col === undefined && to.row === undefined) return data
  const key = 'noven.sp3:'
  const source = layoutRecord(scopeValue(data, key, from.scope))
  const layout = layoutRecord(source.layout)
  const items = byId(own(layout, from.cap))
  const sticker = items.get(id)
  if (!sticker || sticker.trashedWeb || (!sticker.isPortal && sticker.entityKind !== 'web.url')) throw new LayoutConflict()
  items.delete(id)
  const next = { ...data, [layoutStorageKey(data, key + from.scope)]: { ...source, layout: { ...layout, [from.cap]: [...items.values()] } } }
  if (!to) {
    if (!sticker.isPortal) throw new LayoutConflict()
    const media = 'noven.sp3.media:'
    const original = { ...layoutRecord(scopeValue(data, media, from.scope)) }
    delete original['cover:' + id]
    delete original['frame:' + id]
    const stored = layoutStorageKey(data, media + from.scope)
    if (Object.hasOwn(data, stored)) next[stored] = original
    return next
  }
  const target = layoutRecord(scopeValue(next, key, to.scope))
  next[layoutStorageKey(next, key + to.scope)] = dock(target,to,sticker)
  if (from.scope !== to.scope) {
    const media = 'noven.sp3.media:'
    const oldMedia = { ...layoutRecord(scopeValue(next, media, from.scope)) }
    const newMedia = { ...layoutRecord(scopeValue(next, media, to.scope)) }
    for (const field of ['cover:' + id, 'frame:' + id]) {
      if (!Object.hasOwn(oldMedia, field)) continue
      if (Object.hasOwn(newMedia, field)) throw new LayoutConflict()
      newMedia[field] = oldMedia[field]
      delete oldMedia[field]
      next[layoutStorageKey(next, media + from.scope)] = oldMedia
      next[layoutStorageKey(next, media + to.scope)] = newMedia
    }
  }
  return next
}

/**
 * [设计意图] 搬家时，磁盘排版和本机未提交的排版必须按同一规则更新地址。
 * 只认项目页的作用域和项目媒体，保留作者的文字。历史键冲突时禁止覆盖。
 * @param data Layout to move, including either generation of a project page.
 * @param from Former project root.
 * @param to Current project root.
 * @param whole Update project keys as well as media references when moving the entire project.
 * @returns New data and the exact media names referenced by it.
 */
export function relocateLayout(data: LayoutData, from: string, to: string, whole = true): {
  store: LayoutData
  files: Set<string>
  changed: boolean
} {
  const files = new Set<string>()
  let changed = false
  const rewrite = (value: unknown): unknown => {
    if (typeof value === 'string' && /^\/?api\/noven-spatial\/media\?/u.test(value)) {
      const url = new URL(value, 'http://noven.localhost')
      if (url.searchParams.get('projectDir') === from) {
        url.searchParams.set('projectDir', to)
        const file = url.searchParams.get('file')
        if (file) files.add(file)
        changed = true
        return url.pathname.slice(1) + url.search + url.hash
      }
    } else if (Array.isArray(value)) return value.map(rewrite)
    else if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, rewrite(item)]))
    return value
  }
  const store = rewrite(data) as Record<string, unknown>
  if (whole && from !== to) {
    for (const prefix of ['noven.sp3:', 'noven.sp3.media:']) {
      for (const kind of ['ws:', 'root:']) {
        const key = prefix + kind
        if (!Object.hasOwn(store, key + from)) continue
        if (Object.hasOwn(store, key + to)) throw new LayoutConflict()
        store[key + to] = store[key + from]
        delete store[key + from]
        changed = true
      }
    }
  }
  return { store, files, changed }
}
