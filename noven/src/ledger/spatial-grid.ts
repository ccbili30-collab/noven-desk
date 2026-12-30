import { invalidEntry } from './workspace-errors.ts'
/** Grid geometry shared by the host projection, drag preview, reset and undo. */
import { compose as arrangeEntries, fileOf, hasLaunchers, mixedMedia } from './desk-composition.ts'
import { entryRole } from './launch-files.ts'

/** Validate requested grid positions before moving an original or editing a layout. */
export function coordinate(value: unknown, fallback: number, min: number, max: number) {
  if (value === undefined) return fallback
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max) return value
  throw invalidEntry('Invalid grid coordinate')
}

type Placed = { readonly id: string; readonly fileId?: string; readonly isPortal?: boolean }
type Geometry = { col: number; row: number; w: number; h: number }
type Tile = Placed & Geometry & { locked?: boolean }

/**
 * Direct placements follow the original, each shortcut has its own layout.
 * @param item Sticker whose position will be read or updated.
 * @returns The placement key for an original or an independently arranged shortcut.
 */
export const placementKey = (item: Placed): string =>
  item.fileId && !item.isPortal ? 'entry:' + item.fileId : 'tile:' + item.id

const columns = 12
const maxHeight = 24
const maxRow = 1_000_000
function readingOrder(a: Tile, b: Tile) {
  return a.row - b.row || a.col - b.col
}

// Invalid imported dimensions must not create a row that can never accept its first tile.
function normalize(items: readonly Tile[]) {
  for (const tile of items) {
    tile.w = Number.isInteger(tile.w) ? Math.min(columns, Math.max(tile.w, 1)) : 1
    tile.h = Number.isInteger(tile.h) ? Math.min(maxHeight, Math.max(tile.h, 1)) : 1
    tile.col = Number.isInteger(tile.col) ? Math.min(columns - tile.w, Math.max(0, tile.col)) : 0
    tile.row = Number.isSafeInteger(tile.row) ? Math.min(maxRow, Math.max(0, tile.row)) : 0
  }
}

function occupancy() {
  const rows = new Map<number, number>()
  const mask = (item: Tile) => ((1 << item.w) - 1) << item.col
  return {
    fits(item: Tile): boolean {
      const bits = mask(item)
      for (let n = 0; n < item.h; n++) if (((rows.get(item.row + n) ?? 0) & bits) !== 0) return false
      return true
    },
    reserve(item: Tile) {
      const bits = mask(item)
      for (let n = 0; n < item.h; n++) rows.set(item.row + n, (rows.get(item.row + n) ?? 0) | bits)
    },
  }
}

/** Convert only the exact board being manipulated, never another desk's live objects. */
function settle(items: readonly Tile[], moving?: string | null) {
  normalize(items)
  const seats = occupancy()
  const ordered = [...items].sort((a, b) => Number(b.id === moving) - Number(a.id === moving) || readingOrder(a, b))
  const displaced: Tile[] = []
  for (const tile of ordered) {
    if (seats.fits(tile)) seats.reserve(tile)
    else displaced.push(tile)
  }
  for (const tile of displaced) {
    while (!seats.fits(tile)) tile.row++
    seats.reserve(tile)
  }
}

function append(items: readonly Tile[], start: number) {
  normalize(items)
  let col = 0
  let height = 0
  for (const tile of items) {
    if (col + tile.w > columns) { col = 0; start += height; height = 0 }
    tile.row = start
    tile.col = col
    height = Math.max(height, tile.h)
    col += tile.w
  }
}

/**
 * [设计意图] 新文件不替主人填空。先摆已保存的贴纸，再从它们下方开始放新增内容。
 * 只有两份位置确实重叠才下移其中一份。只有用户明确整理桌面才重新利用留白。
 * 打开项目只计算显示位置。用户开始改动时才保存可见排版。
 * @param visible Newly projected tiles owned by this desk.
 * @param seated IDs with explicit saved coordinates.
 */
export function placeNewItems(visible: readonly Tile[], seated: ReadonlySet<string>): void {
  if (!seated.size && (hasLaunchers(visible) || mixedMedia(visible))) return compose(visible)
  const saved = visible.filter(tile => seated.has(tile.id))
  settle(saved)
  append(visible.filter(tile => !seated.has(tile.id)), saved.reduce((bottom, tile) => Math.max(bottom, tile.row + tile.h), 0))
}

function compose(items: readonly Tile[]) {
  normalize(items)
  const seats = occupancy()
  if (arrangeEntries(items, columns, seats)) return
  // With no guide, task or theme to anchor a row, close gaps without resizing artwork.
  const cursor = new Map<number, number>()
  for (const tile of [...items].sort(readingOrder)) {
    if (tile.locked) continue
    const key = tile.w * 100 + tile.h
    let candidate = cursor.get(key) ?? 0
    do {
      tile.col = candidate % columns
      tile.row = Math.floor(candidate / columns)
      candidate++
    } while (tile.col + tile.w > columns || !seats.fits(tile))
    cursor.set(key, candidate)
    seats.reserve(tile)
  }
}

function fitRows(items: readonly Tile[]) {
  normalize(items)
  const ordered = [...items].sort(readingOrder)
  let top = 0
  while (ordered.length) {
    const row: Tile[] = []
    let width = 0
    while (ordered.length && width + ordered[0]!.w <= columns) {
      const tile = ordered.shift()!
      row.push(tile)
      width += tile.w
    }
    const free = row.filter(tile => !tile.locked)
    const height = Math.max(...row.map(tile => tile.h))
    for (let n = 0; free.length && width < columns; width++, n++) free[n % free.length]!.w++
    let col = 0
    for (const tile of row) {
      tile.col = col
      tile.row = top
      if (!tile.locked) tile.h = height
      col += tile.w
    }
    top += height
  }
}

/** [设计意图] 拖动时的临时预演可以整桌还原。用户撤销时，别的窗口可能早已布置过。
 * 只记这次实际移动的贴纸（包括挤开的邻居）。先检查身份、位置和空位，再一次写回。
 * 有一张已被人动过或原位被占用，就不动任何贴纸，也不另行整理最新桌面。
 */
type Placement = Geometry & Pick<Tile, 'fileId' | 'locked'>
type Move = { before: Geometry; after: Placement }

function geometry({ col, row, w, h }: Geometry): Geometry {
  return { col, row, w, h }
}

function samePosition(a: Geometry, b: Geometry): boolean {
  return a.col === b.col && a.row === b.row && a.w === b.w && a.h === b.h
}

function changes(items: readonly Tile[], saved: ReadonlyMap<string, Geometry>) {
  const moves = new Map<string, Move>()
  for (const tile of items) {
    const key = placementKey(tile)
    const before = saved.get(key)
    if (!before || samePosition(before, tile)) continue
    const after = { ...geometry(tile), locked: !!tile.locked, ...(tile.fileId && { fileId: tile.fileId }) }
    moves.set(key, { before, after })
  }
  return moves
}

function undo(items: readonly Tile[], moves: ReadonlyMap<string, Move>): boolean {
  const seats = occupancy()
  const pending = new Map<Tile, Geometry>()
  for (const tile of items) {
    const move = moves.get(placementKey(tile))
    if (move) {
      const { after } = move
      if (after.fileId !== tile.fileId || after.locked !== !!tile.locked || !samePosition(tile, after)) return false
      pending.set(tile, move.before)
    }
    const target = move ? { ...tile, ...move.before } : tile
    if (!seats.fits(target)) return false
    seats.reserve(target)
  }
  if (pending.size !== moves.size) return false
  for (const [tile, before] of pending) Object.assign(tile, before)
  return true
}

/** Commands only change geometry. The runtime never owns a second inventory. */
export const spatialGrid = {
  entryRole, fileOf, columns, gap: 12, maxRow, maxHeight, placementKey, settle, compose, fitRows, changes, undo,
  reset: (items: readonly Tile[]) => append(items, 0),
  remember: (items: readonly Tile[]) => new Map(items.map(item => [placementKey(item), geometry(item)])),
  // Recenter only when undo returned the entire visible desk to its automatic layout.
  matches(items: readonly Tile[], saved: ReadonlyMap<string, Geometry>) {
    return items.length === saved.size && items.every(tile => {
      const before = saved.get(placementKey(tile))
      return before && samePosition(tile, before)
    })
  },
  restore(items: readonly Tile[], saved: ReadonlyMap<string, Geometry>) {
    for (const tile of items) {
      const previous = saved.get(placementKey(tile))
      if (!previous) continue
      tile.row = previous.row
      tile.col = previous.col
      if (!tile.locked) { tile.w = previous.w; tile.h = previous.h }
      tile.col = Math.min(columns - tile.w, tile.col)
    }
    settle(items)
  },
}
