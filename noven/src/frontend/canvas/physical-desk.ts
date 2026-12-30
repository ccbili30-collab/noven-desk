import { performOnDesk, type DeskChange } from './desk-performance.ts'
import { workFrames } from '../../controls/motion/work-motion.ts'
import { duration, easing, motionPreference } from '../../controls/motion/timing.ts'
import type { DeskCover } from './desk-scroll.ts'
import type { DeskTile } from 'noven-ledger/workspace-board'
import { deskHandoff } from './desk-handoff.ts'

type Rect = { left: number; top: number; width: number; height: number }
type Revert = () => Promise<void>
export type Board = {
  noteTarget?(point?: { x: number; y: number }): {
    capId: string
    parentId?: string
    col: number
    row: number
  }
  pickCover(id: string): void
  facePreview(tile: DeskTile, title: string, cover?: string): HTMLElement
  describe(): { root: string; scope: string; cap: string; busy: boolean }
  metrics(): { board: HTMLElement; colW: number }
  rectOf(tile: DeskTile, colW: number): Rect
  setRect(element: HTMLElement, rect: Rect): void
  syncBoard(skip?: string | null, pop?: string): void
  tiles(): DeskTile[]
  element(id: string): HTMLElement | undefined
  history(): (revert: Revert) => () => void
  reportTools(): void
}
const desks = new WeakMap<Document, ReturnType<typeof bind>>()
export const physicalDesk = { bind, get: (doc: Document) => desks.get(doc) }
export const relinquish = () => new DOMException('The author took over', 'AbortError')

/** One lift, guide, snap and release path. No simulated pointer events or synthetic file operations. */
function bind(doc: Document, board: Board) {
  const ghost = doc.getElementById('snap-ghost')!
  let releasePreview: (() => void) | undefined
  const grabs = new WeakMap<Event, DOMRect>()
  const handoff = deskHandoff(board)
  const onLift = new WeakMap<PointerEvent, () => void>()
  function intercept(
    event: PointerEvent,
    affected: ReadonlySet<string>,
    until: AbortSignal,
    take: (id: string) => void
  ) {
    if (event.button !== 0) return
    const el = (event.target as HTMLElement | null)?.closest?.<HTMLElement>(
      'article.sticker,.nv-link-flight[data-hand]'
    )
    const id = el?.dataset.id
    if (!el || !id || el.classList.contains('morph-out')) return
    // Clicking a neighbour just selects it. A real drag or resize can displace the
    // assistant's paper, so it must join the same receipt before the grid changes.
    if (!affected.has(id)) {
      onLift.set(event, () => {
        if (until.aborted) return
        take(id)
      })
      return
    }
    if (el.dataset.hand === 'move' || el.dataset.hand === 'size' || el.dataset.hand === 'compose')
      grabs.set(event, el.getBoundingClientRect())
    take(id)
    if (el && !el.isConnected) {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
  }
  function inherit(event: PointerEvent, el: HTMLElement, tile: DeskTile, colW: number) {
    const hit = grabs.get(event)
    if (!hit || !hit.width || !hit.height) return
    const origin = board.metrics().board.getBoundingClientRect()
    const rect = board.rectOf(tile, colW)
    rect.left = event.clientX - origin.left - ((event.clientX - hit.left) * rect.width) / hit.width
    rect.top = event.clientY - origin.top - ((event.clientY - hit.top) * rect.height) / hit.height
    lift(el, rect, false)
    board.setRect(el, rect)
    return rect
  }
  function lift(el: HTMLElement, rect: Rect, resizing: boolean) {
    el.classList.add(resizing ? 'resizing' : 'dragging')
    board.metrics().board.classList.add('grid-guides')
    ghost.classList.add('show')
    board.setRect(ghost, rect)
  }
  function lower(el: HTMLElement) {
    el.classList.remove('dragging', 'resizing')
    board.metrics().board.classList.remove('grid-guides')
    ghost.classList.remove('show')
  }
  /** Authoring stays with the live desk. A projection is disposable, even during a write. */
  function hold(after: DeskTile[], edits: readonly DeskChange[], cover: DeskCover) {
    const list = board.tiles()
    const cleanup: (() => void)[] = []
    const landed: (() => void)[] = []
    let active = true
    let touched = new Set<HTMLElement>()
    const release = () => {
      if (!active) return
      active = false
      releasePreview = undefined
      for (const remove of cleanup.reverse()) remove()
    }
    const close = (outcome: 'saved' | 'failed' | 'cancelled') => {
      if (!active) return
      release()
      if (outcome === 'saved' && list === board.tiles()) {
        // Underlying styles take over at the real endpoint with no second CSS transition.
        const { board: surface } = board.metrics()
        surface.classList.add('nv-landing')
        try {
          list.splice(0, list.length, ...after.map((tile) => ({ ...tile })))
          board.syncBoard()
          void surface.offsetWidth
          for (const finish of landed) finish()
        } finally {
          surface.classList.remove('nv-landing')
        }
      }
      if (outcome === 'failed' && !doc.hidden && !motionPreference().matches) {
        for (const node of touched)
          if (node.isConnected)
            workFrames(
              node,
              [{ outline: '2px solid var(--nv-warn)' }, { outline: '2px solid transparent' }],
              { duration: duration.mist, easing: easing.out }
            )
      }
    }
    releasePreview = release
    try {
      touched = performOnDesk(doc, board, after, edits, cover, cleanup, landed)
    } catch (error) {
      release()
      console.error('Unable to present this desk action', error)
    }
    return { close, skip: release, showing: () => active && touched.size > 0 }
  }
  const grip = {
    ...board,
    lift,
    lower,
    hold,
    intercept,
    startGrip: (event: PointerEvent) => onLift.get(event)?.(),
    ...handoff,
    inherit,
    releaseForSync: () => releasePreview?.()
  }
  desks.set(doc, grip)
  return grip
}
