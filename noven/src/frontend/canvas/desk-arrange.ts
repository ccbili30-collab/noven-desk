import { acceptFace } from './accept-face.ts'
import { affectedTiles, themeState, pageSummary, isPageEdit, planPages } from './theme-plan.ts'
import { layoutRecord, spatialGrid, workspaceBoard, type DeskTile } from 'noven-ledger/workspace-board'
import { arrange, position, undoGuard, undoArrangement } from 'noven-ledger/desk-arrangement'
import type { DeskRequest, HandoffResult } from '../../protocol/live-desk.ts'
import { sourcePath } from './desk-context.ts'
import { exposedSurface } from './useLiveWorkspace.ts'
import type { DeskCover } from './desk-scroll.ts'
import { relinquish } from './physical-desk.ts'
import { DeskRefusal } from './desk-refusal.ts'

import { type DeskView as View } from './desk-binding.ts'
const record = (v: DeskTile) => ({
  id: v.id,
  title: v.displayTitle || v.title,
  path: sourcePath(v),
  ...(v.illustration && { illustration: v.illustration }),
  ...(v.coverUrl && { hasCover: true }),
  ...position(v),
  ...(v.locked && { locked: true }),
  ...(v.unavailable && { unavailable: true }),
  ...(v.isPortal && { link: true })
})

type Receipt = {
  theme?: string
  revision: string
  fingerprint: string
  originals: Map<string, string>
  seen: Set<string>
}

/**
 * Page-only reads neither enumerate originals nor grant access to unseen tucked IDs.
 * @param view Authorized workspace at the time of the request.
 * @param request Only explicitly requested lists contribute to pagination.
 * @param prior Previously disclosed IDs on the same unchanged desk.
 * @returns The requested contents and the receipt for subsequent placement.
 */
export function readDesk(view: View, request: DeskRequest, prior?: Receipt) {
  const { frame, cap } = view
  if (view.only && (request.theme || request.hidden || request.folder !== undefined || request.offset)) throw new DeskRefusal('deskSelection')
  const current = view.only ? [view.only] : frame.tiles
  const { folder, offset = 0 } = request
  if (folder && !frame.index.byPath.get(folder)?.dir) throw new Error('Folder is not on this desk')
  const sources = folder === undefined ? [] : frame.index.contents(folder).filter((s) => s.fileId && !s.hidden)
  // Reads across pages/folders belong to one plan. A changed desk or replaced source
  // invalidates its revision rather than quietly attaching a same-name replacement.
  const theme = request.theme ? themeState(view) : undefined
  let reuse = prior?.fingerprint === view.fingerprint && prior.theme === theme?.signature ? prior : undefined
  const originals = new Map<string, string>()
  // A theme is returned in full. Only an explicitly requested directory may have a second batch.
  const pages = offset === 0 ? theme?.pages.map(pageSummary) : undefined
  const pageCost = pages ? JSON.stringify(pages).length : 0
  if (pageCost > 82_000) throw new DeskRefusal('deskLargeTheme')
  const candidates = theme ? [] : current
  const tucked = request.hidden && !theme ? view.tucked : []
  const viewSize = Math.max(sources.length, candidates.length, tucked.length)
  let budget = 100_000 - pageCost,
    next = offset
  while (next < viewSize && next < offset + 180) {
    const tile = candidates[next],
      source = sources[next]
    budget -= JSON.stringify([tile && record(tile), source?.path, source?.path, tucked[next]?.id]).length + 96
    if (budget < 0) break
    next++
  }
  if (next === offset && offset < viewSize) throw relinquish()
  const sourceId = (s: (typeof sources)[number]) => (s.dir ? 'dir-' : 'file-') + s.path
  const branches = sources.slice(offset, next).map((s) => {
    const source = sourceId(s)
    originals.set(source, s.fileId!)
    return { source, path: s.path, folder: s.dir }
  })
  if (reuse) {
    for (const [source, id] of originals) {
      const previous = reuse.originals.get(source)
      if (previous && previous !== id) reuse = undefined
      if (!reuse) break
    }
  }
  // A removal before the offset can shift an unread original into a batch already returned.
  if (offset && (!reuse || (theme && folder === undefined) ||
      sources.slice(0, offset).some(s => reuse?.originals.get(sourceId(s)) !== s.fileId)))
    throw new DeskRefusal('deskChanged')
  if (reuse) for (const [source, id] of reuse.originals) originals.set(source, id)
  const revision = reuse?.revision ?? crypto.randomUUID()
  const tiles = candidates.slice(offset, next)
  const hidden = tucked.slice(offset, next).map(tile => tile.id)
  const seen = new Set(reuse?.seen)
  for (const tile of tiles) seen.add(tile.id)
  for (const id of hidden) seen.add(id)
  return {
    receipt: {
      ...(theme && { theme: theme.signature }),
      revision,
      fingerprint: view.fingerprint,
      originals,
      seen
    },
    data: {
      revision,
      ...(view.only && { scope: 'selection' }),
      atSend: view.reading,
      room: frame.room,
      desk: cap.folderPath ?? '',
      selected: frame.sticker?.id,
      columns: spatialGrid.columns,
      ...(theme ? { ...(pages && { pages }), canvas_layout: [] } : {
        canvas_layout: tiles.map(record),
        ...(!view.only && { totalHidden: view.tucked.length }),
        ...(request.hidden && { hidden })
      }),
      ...(folder !== undefined && { folder, entries: branches, totalEntries: sources.length }),
      totalStickers: current.length,
      truncated: next < viewSize,
      ...(next < viewSize && { nextOffset: next })
    }
  }
}

/**
 * [设计意图] 用户在项目页说「整理这里」就能直接保存。普通读取只授权发话时的这一页。
 * 两种读取共用排版和撤销逻辑，先逐项核对本页范围与已读贴纸，再一次写入。
 * 旧版把整页整理当成跨页操作拒绝。不能靠扩大读取权限绕开，也不能替作者重放旧请求。
 * 只有明确读过整个主题并核对各页仍一致的请求，才能同时改动多个页签。
 */
function validatePage(ops: unknown[], receipt: Receipt, view: View) {
  let editsPage = false
  const linked = new Set(view.frame.tiles.map((tile) => sourcePath(tile)))
  const maxRow = Math.max(...view.frame.tiles.map((t) => t.row + t.h), 0) + 24
  for (const item of ops) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new DeskRefusal('deskPlan')
    const op = item as Record<string, unknown>
    const kind = op.kind
    if (view.only && (op.id !== view.only.id || kind === 'compose' || kind === 'portal' || isPageEdit(kind)))
      throw new DeskRefusal('deskSelection')
    if (op.cap !== undefined && op.cap !== view.cap.id) throw new DeskRefusal('deskScope')
    // Both ways of reflowing the page must wait for the last batch of visible stickers.
    if ((kind === 'curate' || kind === 'compose') && view.frame.tiles.some(tile => !receipt.seen.has(tile.id)))
      throw new DeskRefusal('deskIncomplete')
    if (kind !== 'compose' && kind !== 'portal') {
      const targets: readonly unknown[] = kind === 'curate' && Array.isArray(op.cards) ? op.cards : [op]
      for (const target of targets) {
        const { id } = layoutRecord(target)
        if (typeof id !== 'string' || !receipt.seen.has(id)) throw new DeskRefusal('deskSticker')
      }
    }
    if (isPageEdit(kind)) {
      editsPage = true
      continue
    }
    if (
      typeof kind !== 'string' ||
      !['move', 'resize', 'place', 'label', 'face', 'portal', 'compose'].includes(kind) ||
      (op.row !== undefined && (typeof op.row !== 'number' || op.row > maxRow)) ||
      (op.title !== undefined &&
        (typeof op.title !== 'string' || op.title.length > 120 || /[\r\n\0]/u.test(op.title)))
    )
      throw new DeskRefusal('deskPlan')
    const fields =
      kind === 'face'
        ? ['id', 'art', 'caption']
        : kind === 'label'
          ? ['id', 'title']
          : kind === 'portal'
            ? ['source', 'col', 'row', 'w', 'h']
            : kind === 'move'
              ? ['id', 'col', 'row']
              : kind === 'resize'
                ? ['id', 'w', 'h']
                : kind === 'place'
                  ? ['id', 'col', 'row', 'w', 'h']
                  : []
    if (Object.keys(op).some((k) => k !== 'kind' && k !== 'cap' && !fields.includes(k))) throw new DeskRefusal('deskPlan')
    if (kind === 'portal') {
      if (typeof op.source !== 'string') throw new DeskRefusal('deskPlan')
      const path = op.source.replace(/^(dir|file)-/, '')
      const entry = view.frame.index.byPath.get(path)
      if (
        !entry?.fileId ||
        entry.hidden ||
        entry.fileId !== receipt.originals.get(op.source) ||
        path === view.cap.folderPath ||
        linked.has(path)
      )
        throw new DeskRefusal('deskPlan')
      linked.add(path)
    }
  }
  return editsPage
}

function plan(view: View, request: DeskRequest, receipt: Receipt) {
  const { ops } = request
  if (!ops?.length) throw new DeskRefusal('deskPlan')
  if (receipt.revision !== request.revision || receipt.fingerprint !== view.fingerprint)
    throw new DeskRefusal('deskChanged')
  if (receipt.theme !== undefined) {
    if (view.only) throw new DeskRefusal('deskSelection')
    return planPages(view, ops, receipt.theme)
  }
  const result = validatePage(ops, receipt, view) ? planPages(view, ops) : planTiles(view, ops)
  // A move, insertion or mixed batch can push neighbours the assistant never saw.
  if (view.only || result.before.some(t => !receipt.seen.has(t.id))) {
    const changed = result.affected?.get(view.cap.id) ?? affectedTiles(result.before, result.planned, result.edits)
    if (view.only) {
      for (const id of changed) if (id !== view.only.id) throw new DeskRefusal('deskSelection')
    }
    if (result.before.some(t => changed.has(t.id) && !receipt.seen.has(t.id))) throw new DeskRefusal('deskIncomplete')
  }
  return result
}

function planTiles(view: View, ops: unknown[]) {
  const { frame, cap, key, place } = view
  const next = { ...frame.layout }
  const board = { scopeId: place.scope, entitiesByCap: { [cap.id]: frame.tiles } }
  const edits = arrange(frame.index, next, board, cap.id, { ops }, key)
  const planned = place.project?.(frame.room, next).entitiesByCap[cap.id]
  if (!planned) throw relinquish()
  return {
    planned: [...planned],
    next,
    edits,
    capId: cap.id,
    before: frame.tiles,
    affected:undefined,
    pages: undefined,
    guard: undefined
  }
}

/**
 * A proposal reuses the ordinary planner, but has no write authority. Only the
 * author's explicit choice can run the conditional human edit and record undo.
 */
export function proposeFace(view: View, request: DeskRequest, receipt: Receipt) {
  if (!request.preview || receipt.theme || request.ops?.length !== 1) throw relinquish()
  const { planned, edits, before, next } = plan(view, request, receipt)
  const edit = edits[0]
  const tile = planned.find(item => item.id === edit?.id)
  if (edit?.kind !== 'face' || !tile?.illustration || tile.unavailable) throw relinquish()
  const original = before.find(item => item.id === tile.id)
  if (!original || (original.illustration?.art === tile.illustration.art &&
      original.illustration?.caption === tile.illustration.caption)) throw relinquish()
  return { tile, caption: tile.illustration.caption, next, before, planned }
}

export function adoptFace(view: View, request: DeskRequest, receipt: Receipt, signal: AbortSignal, onFailure: () => void) {
  const { place, frame, cap, grip } = view
  if (!grip) throw relinquish()
  const { tile, planned, next, before } = proposeFace(view, request, receipt)
  const matches = undoGuard(before, planned)
  return acceptFace({
    tile, writer:place.writer, observed:place.observed, signal, history:view.history,
    key:view.key, before:frame.layout, next, onFailure,
    current: () => grip.describe().root === frame.root,
    canUndo: () => {
      const here = grip.describe()
      return !here.busy && here.cap === cap.id && here.scope === place.scope &&
        here.root === frame.root && matches(grip.tiles())
    }
  })
}

export async function placeOnDesk(
  view: View,
  request: DeskRequest,
  receipt: Receipt,
  { abort, motion, handoff, remember }: {
    abort: AbortController
    motion: AbortController
    handoff: () => Promise<HandoffResult>
    remember: (revert: (desk: View) => Promise<void>) => (()=>void) | undefined
  },
  cover: DeskCover
) {
  if (request.preview) throw relinquish()
  const { grip, place, frame, doc, cap, key } = view
  const { planned, next, edits, capId, before, pages, guard, affected } = plan(view, request, receipt)
  const { signal } = abort
  signal.throwIfAborted()
  let taken: { event: PointerEvent; tiles: readonly DeskTile[] | undefined } | undefined
  let committed = false
  const protect = place.writer.protectDrop(key, next, place.observed)
  let undoSaved: (() => void) | undefined
  const cancel = () => abort.abort(relinquish())
  const quiet = () => motion.abort()
  const held = grip && doc &&
    (pages
      ? view.watching && grip.describe().cap === capId && pages.some((p) => p.cap === capId)
      : view.onDesk) &&
    !motion.signal.aborted &&
    !document.hidden &&
    !doc.hidden &&
    exposedSurface(place.frame)
      ? grip.hold(planned, edits, cover)
      : undefined
  const user = new AbortController()
  const options = { signal: user.signal, capture: true }
  if (held && doc) {
    signal.addEventListener('abort', held.skip, options)
    motion.signal.addEventListener('abort', held.skip, options)
    // A new page or viewport may dismiss the projection without revoking the edit.
    doc.addEventListener(
      'keydown',
      (event) => {
        if (
          !held.showing() ||
          event.key !== 'Escape' ||
          event.isComposing ||
          event.defaultPrevented
        )
          return
        if (
          doc.activeElement?.closest('input,textarea,[contenteditable=true]') ||
          doc.querySelector(
            '#sky-pop.open,#folder-drawer-bg.open,#zoom-bg.open,#trash-board.open,.sky-peek'
          )
        )
          return
        cancel()
      },
      options
    )
    for (const target of [document, doc])
      target.addEventListener('visibilitychange', quiet, options)
    const stage = doc.getElementById('stage-wrap')
    const initial = stage?.scrollTop
    stage?.addEventListener(
      'scroll',
      () => {
        if (stage.scrollTop !== initial) quiet()
      },
      { ...options, passive: true }
    )
    window.addEventListener('resize', quiet, options)
    doc.defaultView?.addEventListener('resize', quiet, options)
  }
  const undo = undoArrangement(frame.layout, next, key)
  const canReturn = undoGuard(before, planned)
  const changes = affected ?? new Map([[capId,affectedTiles(before, planned, edits)]])
  const tracking = AbortSignal.any([signal, user.signal])
  // The author's right to take a paper survives a discarded projection or a later return to this desk.
  if (doc && grip) doc.addEventListener(
    'pointerdown',
    (event) => {
      const now = grip.describe()
      const changed=changes.get(now.cap)
      if (signal.aborted || now.root !== frame.root || now.scope !== place.scope || !changed?.size) return
      grip.intercept(event, changed, tracking, (id) => {
        const tiles = now.cap === capId ? planned : place.project?.(frame.room, next).entitiesByCap[now.cap]
        taken = { event, tiles }
        grip.take(event, id, protect, tiles)
        cancel()
      })
    },
    options
  )
  try {
    signal.throwIfAborted()
    await place.writer.place(
      { id: request.id, signal, handoff },
      (current) => {
        const now = grip?.describe()
        if (current !== frame.layout) throw new DeskRefusal('deskChanged')
        if (
          signal.aborted ||
          (now && (now.root !== frame.root ||
            (now.scope === place.scope && changes.has(now.cap) && now.busy)))
        )
          throw relinquish()
        return next
      },
      place.observed
    )
    user.abort()
    committed = true
    held?.close('saved')
    undoSaved = remember(({ grip: target, place: active, frame: page, cap: sheet }) => {
      if (!target) throw relinquish()
      return active.writer.update((latest) => {
        const here = target.describe()
        if (here.busy || here.root !== page.root || here.cap !== sheet.id || here.scope !== active.scope ||
          (guard ? !guard(latest) : !canReturn(target.tiles())))
          throw relinquish()
        return undo(latest)
      }, active.observed)
    })
    // Report this write, even when the author has already moved the same sticker again.
    const actual = workspaceBoard(frame.index, frame.root, '', { room: frame.room, store: next })
    const items = []
    const total = Array.from(changes.values()).reduce((n, group)=>n+group.size,0)
    let budget = 100_000
    pagesLoop: for(const [page,changed] of changes) {
      const visible=actual.entitiesByCap[page]??[]
      const hidden=actual.tuckedByCap?.[page]??[]
      for (const tile of [...visible,...hidden]) {
        if (!changed.has(tile.id)) continue
        const entry = { ...record(tile), ...(pages && {cap:page}), ...(hidden.includes(tile)&&{hidden:true}) }
        budget -= JSON.stringify(entry).length + 1
        if (budget < 0 || items.length >= 180) break pagesLoop
        items.push(entry)
      }
    }
    return {
      status: 'saved',
      ...(pages && { pages }),
      room: frame.room,
      desk: cap.folderPath ?? '',
      items,
      total,
      truncated: items.length < total
    }
  } finally {
    user.abort()
    if (taken && grip) {
      const manual = grip.finishPress(taken.event, committed ? taken.tiles : undefined, undoSaved)
      grip.reportTools()
      if (manual) place.saveBoard(place.scope, manual.before, manual.after, place.observed)
      protect()
    }
    held?.close(signal.aborted ? 'cancelled' : 'failed')
  }
}
