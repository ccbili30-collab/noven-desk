import { exposedPaper, paperViewport } from './desk-scroll.ts'
import type { DeskFrame } from './desk-context.ts'

/**
 * [设计意图] “眼前这几张”跟随发话瞬间。只在发送时量取本页贴纸与滚动窗口的交集，
 * 不截取屏幕、不监听滚动。遮挡或不可测时保留页身份，不把背后整页冒充可见内容。
 * 这份快照只解释指代，写入仍须用实时工作台核对原件和排版。
 */
export function readingView({ frame, cap, onDesk }: {frame: DeskFrame, cap: NonNullable<DeskFrame['cap']>, onDesk: boolean}, exposed = true, cover?: DOMRect | null) {
  const page = { room: frame.room, desk: cap.folderPath ?? '', tab: cap.label, cap: cap.id }
  if (!exposed) return { ...page, kind: 'canvas' }
  const focus = frame.focus
  if (focus) return { ...page, kind: focus.kind ?? 'document', path: focus.path, title: focus.title }
  const doc = frame.surface?.frame.contentDocument
  const board = doc?.getElementById('stage-wrap')?.getBoundingClientRect()
  if (!onDesk || !doc || !board?.width || !board.height) return { ...page, kind: 'canvas' }
  const host = frame.surface!.frame.getBoundingClientRect()
  const box = paperViewport(board,host,innerWidth,innerHeight)
  if (!box) return { ...page, kind: 'canvas' }
  const mask = cover && { left: cover.left-host.left, top: cover.top-host.top, width: cover.width, height: cover.height }
  if (!exposedPaper(box, box, mask)) return { ...page, kind: 'canvas' }
  const ids = new Set(frame.tiles.map(t => t.id))
  const visible = []
  let truncated = false
  let budget = 12000
  for (const el of doc.querySelectorAll<HTMLElement>('.sticker[data-id],.free-layer[data-id]')) {
    const id = el.dataset.id
    if (!id || !ids.has(id) || el.dataset.parked === '1' || el.classList.contains('morph-out')) continue
    const r = el.getBoundingClientRect()
    if (!exposedPaper(r, box, mask) || !el.checkVisibility({visibilityProperty:true})) continue
    const covered = mask && exposedPaper(r, mask)
    const item = { id, x: Math.round(r.left-box.left), y: Math.round(r.top-box.top),
      width: Math.round(r.width), height: Math.round(r.height),
      partial: !!covered || r.top < box.top || r.left < box.left || r.bottom > box.bottom || r.right > box.right }
    budget -= JSON.stringify(item).length + 1
    if (budget < 0) { truncated = true; break }
    visible.push(item)
    ids.delete(id)
  }
  visible.sort((a,b) => a.y-b.y || a.x-b.x)
  return { ...page, kind: 'canvas', viewport: { width: Math.round(box.width),
    height: Math.round(box.height), visible, truncated } }
}
