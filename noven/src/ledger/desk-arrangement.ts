/** One layout transaction for the visible canvas and the host's workspace tools. */
import { invalidEntry } from './workspace-errors.ts'
import type { WorkspaceEntry, WorkspaceIndex } from './workspace-model.ts'
import {
  applyBoardEdit,
  faceKey,
  faceOwner,
  readIllustration,
  sameArtwork,
  mergeLayouts,
  setStickerFace,
  coordinate,
  layoutRecord,
  linkSource,
  shortcutTile,
  spatialGrid,
  stickerTarget,
  transferSticker,
  webSticker,
  type DeskTile,
} from './workspace-board.ts'

type Fields = Record<string, unknown>
type Board = { scopeId: string; entitiesByCap: Readonly<Record<string, readonly DeskTile[]>> }
type Index = WorkspaceIndex<WorkspaceEntry>
export type ArrangementStep = { kind: string; id: string; tiles: DeskTile[]; title?: string | undefined }
type Position = Pick<DeskTile, 'col' | 'row' | 'w' | 'h'>

export function exact(input: unknown, fallback = '') {
  if (input === undefined) return fallback
  if (typeof input !== 'string') throw invalidEntry('Expected exact workspace path')
  return input
}

export function position({ col, row, w, h }: Position) {
  return { col, row, w, h }
}

/** Reuse manual undo's occupied-seat and identity check, excluding links this batch itself removes. */
export function undoGuard(before: readonly DeskTile[], after: readonly DeskTile[]) {
  const saved = spatialGrid.remember(before)
  const moved = spatialGrid.changes(after, saved)
  const added = after.filter((tile) => !saved.has(spatialGrid.placementKey(tile)))
  const links = new Map(added.map((tile) => [tile.id, tile]))
  return (latest: readonly DeskTile[]) => {
    const remaining = []
    let matched = 0
    for (const tile of latest) {
      const created = links.get(tile.id)
      if (!created) {
        remaining.push({ ...tile })
        continue
      }
      if (
        !tile.isPortal ||
        tile.portalTarget?.id !== created.portalTarget?.id ||
        tile.portalTarget?.fileId !== created.portalTarget?.fileId ||
        tile.col !== created.col ||
        tile.row !== created.row ||
        tile.w !== created.w ||
        tile.h !== created.h ||
        !!tile.locked !== !!created.locked
      )
        return false
      matched++
    }
    return matched === links.size && spatialGrid.undo(remaining, moved)
  }
}

/** Undo just this gesture. An absent first face behaves like an empty face, not a deleted book. */
export function undoArrangement(before: Fields, after: Fields, key: string) {
  const own = (data: Fields): Fields =>
    Object.fromEntries([key, faceKey].filter((k) => Object.hasOwn(data, k)).map((k) => [k, data[k]]))
  const old = own(before),
    written = own(after)
  const prior = layoutRecord(old[faceKey])
  const saved = layoutRecord(written[faceKey])
  const first = Object.keys(saved).filter((id) => !Object.hasOwn(prior, id))
  const painted = [...new Set([...Object.keys(prior), ...Object.keys(saved)])]
    .filter((id) => !sameArtwork(prior[id], saved[id]))
  const empty = Object.fromEntries(first.map((id) => [id, {}]))
  if (first.length) old[faceKey] = { ...empty, ...prior }
  return (latest: Fields) => {
    // A manual restore may have already removed the only field on one new face.
    const now = own(latest)
    if (first.length) now[faceKey] = { ...empty, ...layoutRecord(now[faceKey]) }
    const target = { ...old }
    if (painted.length) {
      // A later manual photo or reset wins. Leave it out of this inverse gesture,
      // still undoing the other stickers and any label or geometry in the batch.
      const current = layoutRecord(now[faceKey])
      const desired = { ...layoutRecord(old[faceKey]) }
      for (const id of painted) {
        if (sameArtwork(current[id], saved[id])) continue
        const face = { ...layoutRecord(desired[id]) }
        const { illustration } = layoutRecord(saved[id])
        if (illustration === undefined) delete face.illustration
        else face.illustration = illustration
        if (Object.keys(face).length || Object.hasOwn(saved, id)) desired[id] = face
        else delete desired[id]
      }
      target[faceKey] = desired
    }
    const restored = { ...mergeLayouts(written, target, now) }
    if (first.length) {
      const faces = { ...layoutRecord(restored[faceKey]) }
      for (const id of first) if (!Object.keys(layoutRecord(faces[id])).length) delete faces[id]
      if (!Object.keys(faces).length && !Object.hasOwn(before, faceKey)) delete restored[faceKey]
      else restored[faceKey] = faces
    }
    const copy = { ...latest }
    for (const k of [key, faceKey]) if (!Object.hasOwn(restored, k)) delete copy[k]
    return { ...copy, ...restored }
  }
}

function linkTarget(index: Index, store: Fields, source: string) {
  const target = linkSource(index, store, source)
  if (!target) throw invalidEntry('Link target is unavailable')
  return target
}

function inserted(index: Index, store: Fields, op: Fields, bottom: number): DeskTile {
  if (op.kind === 'web') {
    const item = webSticker('web-' + crypto.randomUUID(), op.url, exact(op.title).trim())
    if (!item) throw invalidEntry('Invalid web address')
    return { ...item, row: bottom }
  }
  const target = linkTarget(index, store, exact(op.source))
  return shortcutTile({ ...target, row: bottom }, 'portal-' + crypto.randomUUID())
}

export function arrange(
  index: Index,
  store: Fields,
  view: Board,
  activeCap: string,
  input: Fields,
  key: string,
  preview?: (step: ArrangementStep) => void,
) {
  if (!Array.isArray(input.ops) || !input.ops.length || input.ops.length > 100)
    throw invalidEntry('Expected up to 100 operations')
  const before = { layout: view.entitiesByCap }
  const layout: Record<string, DeskTile[]> = Object.create(null)
  const illustrated = new Set<string>()
  let placementChanged = false
  const edits: { kind: string; id: string; cap: string; title: string; from?: Position }[] = []
  for (const value of input.ops) {
    const op = layoutRecord(value)
    const kind = exact(op.kind)
    const cap = exact(op.cap, activeCap)
    if (!cap || !Object.hasOwn(view.entitiesByCap, cap)) throw invalidEntry('Desk is not connected')
    const list = (layout[cap] ??= view.entitiesByCap[cap]!.map((tile) => ({ ...tile })))
    if (kind === 'face') {
      const tile = list.find((entry) => entry.id === op.id)
      const owner = tile && faceOwner(tile)
      const illustration = readIllustration(op)
      const reset = op.art === 'reset' && op.caption === undefined
      if (!tile || !owner || illustrated.has(owner) || (!illustration && !reset) ||
          Object.keys(op).some((field) => !['kind', 'cap', 'id', 'art', 'caption'].includes(field)))
        throw invalidEntry('Invalid or repeated sticker face')
      illustrated.add(owner)
      Object.assign(store, setStickerFace(store, tile, 'illustration', illustration))
      for (const [i, entry] of list.entries()) {
        if (faceOwner(entry) !== owner) continue
        const { illustration: _previous, ...rest } = entry
        list[i] = illustration ? { ...rest, illustration } : rest
      }
      edits.push({ kind, id: tile.id, cap, title: tile.title })
      preview?.({ kind, id: tile.id, tiles: list.map((item) => ({ ...item })) })
      continue
    }
    placementChanged = true
    if (kind === 'compose') {
      if (Object.keys(op).some((key) => key !== 'kind' && key !== 'cap'))
        throw invalidEntry('Compose takes a desk only')
      const original = new Map(list.map((item) => [item.id, position(item)]))
      spatialGrid.compose(list)
      preview?.({ kind, id: '', tiles: list.map((tile) => ({ ...tile })) })
      for (const item of list) {
        const from = original.get(item.id)!
        if (from.col !== item.col || from.row !== item.row || from.w !== item.w || from.h !== item.h) {
          edits.push({ kind, id: item.id, cap, title: item.title, from })
        }
      }
      continue
    }
    const adding = kind === 'portal' || kind === 'web'
    const previous = list.find((tile) => tile.id === op.id)
    if (adding && op.id !== undefined) throw invalidEntry('New stickers receive a new identity')
    const item = adding
      ? inserted(
          index,
          store,
          op,
          list.reduce((n, tile) => Math.max(n, tile.row + tile.h), 0),
        )
      : previous
    if (!item) throw invalidEntry('Sticker not present on the specified desk')
    const id = item.id
    edits.push({ kind, id, cap, title: item.title, ...(previous ? { from: position(previous) } : {}) })
    if (kind === 'remove') {
      if (!item.isPortal) throw invalidEntry('Only shortcuts may be removed by a layout action')
      Object.assign(store, transferSticker(store, { scope: view.scopeId, cap }, null, id))
      list.splice(list.indexOf(item), 1)
      continue
    }
    if (!adding && !['move', 'place', 'resize', 'label', 'retarget'].includes(kind))
      throw invalidEntry('Unsupported arrangement action')
    if (item.locked && (op.w !== undefined || op.h !== undefined)) throw invalidEntry('Sticker size is locked')
    let next = {
      ...item,
      col: coordinate(op.col, item.col, 0, spatialGrid.columns - 1),
      row: coordinate(op.row, item.row, 0, spatialGrid.maxRow),
      w: coordinate(op.w, item.w, 1, spatialGrid.columns),
      h: coordinate(op.h, item.h, 1, spatialGrid.maxHeight),
    }
    if (next.col + next.w > spatialGrid.columns) throw invalidEntry('Sticker exceeds the grid')
    if (kind === 'label' || (kind === 'portal' && op.title !== undefined)) {
      if (typeof op.title !== 'string') throw invalidEntry('Expected a display name')
      if (item.unavailable) throw invalidEntry('Link target is unavailable')
      Object.assign(store, setStickerFace(store, item, 'label', op.title.trim()))
    } else if (kind === 'retarget') {
      if (!item.isPortal || !item.unavailable || item.trashId)
        throw invalidEntry('Restore or remove the current link first')
      const target = linkTarget(index, store, exact(op.source))
      next = { ...next, unavailable: false, portalTarget: stickerTarget(target), title: target.title }
    } else if (
      !adding &&
      op.row === undefined &&
      op.col === undefined &&
      op.h === undefined &&
      op.w === undefined
    ) {
      throw invalidEntry('Specify a position or size')
    }
    if (adding) list.push(next)
    else list[list.indexOf(item)] = next
    spatialGrid.settle(list, id)
    preview?.({
      kind,
      id,
      tiles: list.map((tile) => ({ ...tile })),
      title: typeof op.title === 'string' ? op.title.trim() : undefined,
    })
  }
  if (placementChanged) {
    // A label alone does not own the first manual layout. Its undo must leave that layout intact.
    const board = applyBoardEdit(store[key], before, { layout })
    if (Object.hasOwn(store, key) || Object.keys(board).length) store[key] = board
  }
  return edits
}
