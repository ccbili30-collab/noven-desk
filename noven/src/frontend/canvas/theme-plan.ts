import {
  applyBoardEdit,
  layoutRecord,
  readIllustration,
  setStickerFace,
  workspaceBoard,
  type DeskTile,
  type LayoutData
} from 'noven-ledger/workspace-board'
import { arrange } from 'noven-ledger/desk-arrangement'
import { coordinates, type DeskView } from './desk-binding.ts'
import { DeskRefusal } from './desk-refusal.ts'

type Fields = Record<string, unknown>
const only = (obj: Fields, keys: string[]) => {
  if (Object.keys(obj).some((k) => !keys.includes(k))) throw new DeskRefusal('deskPlan')
}
export function isPageEdit(kind: unknown) {
  return kind === 'curate' || kind === 'hide' || kind === 'restore'
}

export function themeState(view: DeskView, store = view.frame.layout, onlyCap?: string) {
  const { frame } = view
  const board = workspaceBoard(frame.index, frame.root, '', { room: frame.room, store })
  const pages = board.caps.filter(c => onlyCap === undefined || onlyCap === c.id).map((c) => {
    const list = board.entitiesByCap[c.id] ?? [],
      hidden = board.tuckedByCap?.[c.id] ?? []
    return { cap: c.id, desk: c.folderPath ?? '', tail: !!c.tail, list, hidden, fileId: c.fileId }
  })
  const signature = JSON.stringify(
    pages.map((p) => [p.cap, p.fileId, coordinates(p.list), coordinates(p.hidden)])
  )
  return { board, pages, signature }
}
type Page = ReturnType<typeof themeState>['pages'][number]
export function pageSummary(p: Page) {
  return {
    cap: p.cap,
    desk: p.desk,
    tail: p.tail,
    stickers: p.list.map((t) => ({
      id: t.id,
      title: t.title,
      ...(t.locked && { locked: true }),
      ...('isPortal' in t && t.isPortal && { link: true }),
      ...t.illustration
    })),
    hidden: p.hidden.map((t) => t.id)
  }
}
// Only a placement is tucked. A new original at a reused path never inherits the previous visibility.
function display(store: LayoutData, key: string, p: Page, op: Fields) {
  const all = [...p.list, ...p.hidden]
  const byId = new Map(all.map((t) => [t.id, t]))
  const hidden = new Set(p.hidden.map((t) => t.id))
  const ordered: DeskTile[] = []
  const selected = new Set<string>()
  if (op.kind === 'curate') {
    only(op, ['kind', 'cap', 'cards', 'hideOthers'])
    // Reordering an entire page needs one entry per sticker. An ID may appear only
    // once and must belong to this page, so the page itself bounds the list.
    if (
      !Array.isArray(op.cards) ||
      !op.cards.length ||
      (op.hideOthers !== undefined && typeof op.hideOthers !== 'boolean')
    )
      throw new DeskRefusal('deskPlan')
    if (op.cards.length > byId.size) throw new DeskRefusal('deskCard')
    for (const raw of op.cards) {
      const card = layoutRecord(raw)
      only(card, ['id', 'title', 'art', 'caption'])
      const tile = typeof card.id === 'string' && byId.get(card.id)
      if (!tile || tile.unavailable) throw new DeskRefusal('deskSticker')
      if (selected.has(tile.id)) throw new DeskRefusal('deskCard')
      selected.add(tile.id)
      ordered.push(tile)
      hidden.delete(tile.id)
      if (card.title !== undefined) {
        if (
          typeof card.title !== 'string' ||
          !card.title.trim() ||
          card.title.length > 120 ||
          /[\r\n\0]/u.test(card.title)
        )
          throw new DeskRefusal('deskPlan')
        Object.assign(store, setStickerFace(store, tile, 'label', card.title.trim()))
      }
      if (card.art !== undefined || card.caption !== undefined) {
        const art = readIllustration(card)
        if (!art) throw new DeskRefusal('deskCard')
        Object.assign(store, setStickerFace(store, tile, 'illustration', art))
      }
    }
    if (op.hideOthers)
      for (const t of p.list)
        if (t.fileId && !t.isPortal && !t.locked && !selected.has(t.id)) hidden.add(t.id)
  } else {
    only(op, ['kind', 'cap', 'id'])
    const tile = typeof op.id === 'string' && byId.get(op.id)
    if (!tile || tile.unavailable) throw new DeskRefusal('deskSticker')
    if (tile.isPortal || !tile.fileId) throw new DeskRefusal('deskPlan')
    if (op.kind === 'hide') {
      if (tile.locked) throw new DeskRefusal('deskLocked')
      if (hidden.has(tile.id)) throw new DeskRefusal('deskChanged')
      hidden.add(tile.id)
    } else if (!hidden.delete(tile.id)) throw new DeskRefusal('deskChanged')
  }
  const remaining = all.filter((t) => !selected.has(t.id) && !hidden.has(t.id))
  const visible = [...ordered, ...remaining]
  // Balanced rows of two or three. Locked work keeps its exact seat.
  let row = 0
  const locked = visible.filter((t) => t.locked)
  const free = visible.filter((t) => !t.locked)
  const plan = new Map<string, DeskTile>()
  if (op.kind === 'curate') {
    for (let i = 0; i < free.length; ) {
      const count = free.length - i === 4 ? 2 : Math.min(3, free.length - i)
      while (locked.some((t) => t.row < row + 2 && t.row + t.h > row)) row++
      for (let j = 0; j < count; j++) {
        const t = free[i++]!
        plan.set(t.id, { ...t, col: j * (12 / count), row, w: 12 / count, h: 2 })
      }
      row += 2
    }
  }
  const board = applyBoardEdit(
    store[key],
    { layout: { [p.cap]: all } },
    { layout: { [p.cap]: all.map((t) => plan.get(t.id) ?? t) } }
  )
  const layout = { ...layoutRecord(board.layout) }
  const saved = new Map<string, Fields>()
  const prior = layout[p.cap]
  if (Array.isArray(prior)) for (const item of prior) saved.set(item.id, item)
  for (const tile of all) {
    if (tile.isPortal || !tile.fileId) continue
    const old = saved.get(tile.id)
    if (!old && !hidden.has(tile.id)) continue
    const entry: Fields = { ...old, id: tile.id }
    if (hidden.has(tile.id)) entry.tucked = tile.fileId
    else delete entry.tucked
    saved.set(tile.id, entry)
  }
  layout[p.cap] = [...saved.values()]
  store[key] = { ...board, layout }
  return (op.kind === 'curate' ? visible : all.filter((t) => t.id === op.id)).map((t) => ({
    kind: String(op.kind),
    id: t.id,
    cap: p.cap
  }))
}
// The animation follows the page in view. Takeover and receipts cover every touched page.
export function affectedTiles(before:readonly DeskTile[], planned:readonly DeskTile[], edits:readonly {id:string}[]) {
  const prior=new Map(before.map(tile=>[tile.id,tile]))
  const ids=new Set(edits.map(edit=>edit.id))
  for (const tile of planned){
    const match=prior.get(tile.id)
    if(!match||coordinates([match])!==coordinates([tile]))ids.add(tile.id)
    prior.delete(tile.id)
  }
  for(const id of prior.keys())ids.add(id)
  return ids
}

/** An ordinary receipt can only plan and undo the page selected at send time. */
export function planPages(view: DeskView, ops: unknown[], signature?: string) {
  const next = { ...view.frame.layout }
  const onlyCap = signature === undefined ? view.cap.id : undefined
  const project = (data: LayoutData) => themeState(view, data, onlyCap)
  const initial = project(view.frame.layout)
  if (signature !== undefined && signature !== initial.signature) throw new DeskRefusal('deskChanged')
  const edits: { kind: string; id: string; cap: string }[] = []
  const touched = new Set<string>()
  for (const value of ops) {
    const op = layoutRecord(value)
    const cap = op.cap ?? view.cap.id
    const { pages, board } = project(next)
    const page = pages.find((p) => p.cap === cap)
    if (!page) throw new DeskRefusal('deskScope')
    touched.add(page.cap)
    if (isPageEdit(op.kind)) {
      edits.push(...display(next, view.key, page, op))
    } else {
      if (!(onlyCap && op.kind === 'portal') && !['face', 'move', 'resize', 'place', 'label', 'compose'].includes(String(op.kind)))
        throw new DeskRefusal('deskPlan')
      if (
        op.title !== undefined &&
        (typeof op.title !== 'string' || op.title.length > 120 || /[\r\n\0]/u.test(op.title))
      )
        throw new DeskRefusal('deskPlan')
      if (
        op.row !== undefined &&
        (typeof op.row !== 'number' ||
          op.row > Math.max(0, ...page.list.map((t) => t.row + t.h)) + 24)
      )
        throw new DeskRefusal('deskPlan')
      edits.push(...arrange(view.frame.index, next, board, page.cap, { ops: [op] }, view.key))
    }
  }
  const final = project(next)
  const affected=new Map<string,Set<string>>()
  for(const id of touched){
    const first=initial.board.entitiesByCap[id]??[]
    const last=final.board.entitiesByCap[id]??[]
    affected.set(id,affectedTiles(first,last,edits.filter(edit=>edit.cap===id)))
  }
  const visible = view.grip?.describe()
  const cap =
    visible?.scope === view.place.scope && touched.has(visible.cap) ? visible.cap : view.cap.id
  const before = initial.board.entitiesByCap[cap] ?? []
  const planned = view.place.project?.(view.frame.room, next).entitiesByCap[cap]
  if (!planned) throw new DeskRefusal('deskPlan')
  return {
    planned: [...planned],
    next,
    edits: edits.filter((e) => e.cap === cap),
    capId: cap,
    affected,
    before,
    pages: final.pages
      .filter((p) => touched.has(p.cap))
      .map((p) => ({ cap: p.cap, visible: p.list.length, hidden: p.hidden.length })),
    guard: (data: LayoutData) => project(data).signature === final.signature
  }
}
