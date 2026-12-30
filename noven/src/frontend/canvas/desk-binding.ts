import { readingView } from './reading-view.ts'
import { layoutStorageKey } from 'noven-ledger/workspace-model'
import type { DeskTile } from 'noven-ledger/workspace-board'
import { selectedForPlacement, type DeskFrame } from './desk-context.ts'
import { deskIntent, rememberVisible, visibleMatches, witnessedSelection } from './desk-intent.ts'
import { physicalDesk } from './physical-desk.ts'
import { visibleSurface } from './useLiveWorkspace.ts'

type Grip = NonNullable<ReturnType<typeof physicalDesk.get>>
export type DeskOrigin = {
  readonly viewId: string
  readonly seen: ReturnType<typeof rememberVisible>
  readonly reading: ReturnType<typeof readingView>
  readonly stamp: string
  readonly room: string
  readonly cap: string
  readonly selection: string | undefined
  readonly history: ReturnType<Grip['history']>
}

/** Source identity, illustration, title and geometry all invalidate a stale plan. */
export const coordinates = (tiles: readonly DeskTile[]) =>
  JSON.stringify(
    tiles.map((s) => [
      s.id,
      s.fileId,
      s.portalTarget?.id,
      s.portalTarget?.fileId,
      s.title,
      s.coverUrl,
      s.illustration?.art,
      s.illustration?.caption,
      s.locked,
      s.unavailable,
      s.col,
      s.row,
      s.w,
      s.h
    ])
  )

/**
 * [设计意图] 人可以继续翻页。助手记住发话时的工作台、选择和撤销入口，每次动手重新核对实时目录和排版。
 * 仅保留来源和操作凭据，不保存另一份可写画布。原件或工作台身份不符就停，绝不改用人刚打开的页面。
 * 扩展到同时处理多页前，每一页都必须有独立来源、核对与撤销。
 */
export function bindDesk(frame?: DeskFrame, exposed = true, cover?: DOMRect | null): DeskOrigin | undefined {
  const view = deskAt(frame)
  if (!view?.currentDesk || !view.grip) return
  const reading = readingView(view, exposed, cover)
  return {
    viewId: view.frame.viewId,
    seen: rememberVisible(view.frame.tiles, 'viewport' in reading ? reading.viewport.visible : undefined),
    reading,
    stamp: view.stamp,
    room: view.frame.room,
    cap: view.cap.id,
    selection: view.frame.sticker?.id,
    history: view.grip.history()
  }
}

/** Project the original room with today's checked file index and the project's single layout writer.
 * The visible paper can change on its own, independently of this transaction. */
export function deskAt(host?: DeskFrame, origin?: DeskOrigin, background = false) {
  const surface = host?.surface
  if (!host || !surface) return
  const doc = background && origin ? null : surface.frame.contentDocument
  const grip = doc && physicalDesk.get(doc)
  const saved = surface.writer.get()
  if ((!grip && !(background && origin)) || saved.status !== 'ready' || saved.saved) return
  let frame = origin || !host.focus ? host : { ...host, sticker: selectedForPlacement(host) }
  let only: DeskTile | undefined
  let tucked: readonly DeskTile[] = []
  if (origin) {
    const projection = surface.project?.(origin.room, saved.data)
    const cap = projection?.caps.find((c) => c.id === origin.cap)
    if (!projection || !cap || (projection.folderPath ?? '') !== origin.room) return
    const tiles = projection.entitiesByCap[cap.id] ?? []
    tucked = projection.tuckedByCap?.[cap.id] ?? []
    const sticker = tiles.find((t) => t.id === origin.selection)
    if (!visibleMatches(origin.seen, tiles) || !visibleMatches(origin.seen, tucked)) {
      only = witnessedSelection(origin.seen, sticker)
      if (!only) return
    }
    frame = {
      ...host,
      cap,
      tiles,
      room: origin.room,
      layout: saved.data,
      surface: { ...surface, scope: projection.scopeId, observed: projection.observed },
      sticker
    }
  }
  const { cap, surface: place } = frame
  if (!cap || !place || saved.data !== frame.layout) return
  const desk = grip?.describe()
  const same = !!desk && desk.root === frame.root && desk.scope === place.scope && desk.cap === cap.id
  if (same && desk.busy) return
  const watching = !!desk && !!doc &&
    desk.root === frame.root &&
    desk.scope === place.scope &&
    !desk.busy &&
    !host.focus &&
    visibleSurface(place.frame, 'placement') &&
    !doc.querySelector('#folder-drawer-bg.open,#trash-board.open,#zoom-bg.open')
  const onDesk = !!grip && same && watching && coordinates(frame.tiles) === coordinates(grip.tiles())
  const key = layoutStorageKey(saved.data, 'noven.sp3:' + place.scope)
  const identity = JSON.stringify([
    frame.root,
    // A remounted project has a new viewport. Its bound turn still owns the original selection.
    origin?.viewId ?? frame.viewId,
    place.scope,
    cap.id,
    cap.fileId,
    frame.room ? frame.index.byPath.get(frame.room)?.fileId : null
  ])
  // A placement can hide the original selection. Check its identity without claiming it is still on screen.
  const witness = frame.sticker ?? (origin?.selection ? tucked.find(t => t.id === origin.selection) : undefined)
  const stamp = deskIntent({ identity, frame: { sticker: witness } })
  if (!stamp || (origin && origin.stamp !== stamp)) return
  const fingerprint = JSON.stringify([identity, coordinates(frame.tiles), only?.id, coordinates(tucked)])
  const reading = origin?.reading
  const area = reading && 'viewport' in reading ? reading.viewport : undefined
  return {
    frame,
    place,
    doc,
    grip,
    cap,
    key,
    stamp,
    fingerprint,
    watching,
    currentDesk: same,
    onDesk,
    only,
    tucked: only ? [] : tucked,
    reading: only && reading && area
      ? { ...reading, viewport: { ...area, visible: area.visible.filter(item => item.id === only.id), truncated: true } }
      : reading,
    history: origin?.history
  }
}
export type DeskView = NonNullable<ReturnType<typeof deskAt>>
