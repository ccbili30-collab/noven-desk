import { duration } from '../../controls/motion/timing.ts'
import { workPointer } from '../../controls/motion/work-motion.ts'
import { visibleSpot, type DeskCover } from '../canvas/desk-scroll.ts'
import { speak, type Speech } from './work-speech.ts'

export type Spot = {
  node?: HTMLElement
  box: Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>
  at: { x: number; y: number }
}

/** A conversational reply has no file to point at. Keep its pointer just above the strip. */
export function edgeSpot(cover: DeskCover): Spot | undefined {
  const mask = cover()
  if (!mask || !mask.width || !mask.height || mask.top < 36 || mask.left < 1) return
  return {
    box: { left: mask.left, top: mask.top - 15, right: mask.right, bottom: innerHeight },
    at: { x: mask.left + 12, y: mask.top - 16 }
  }
}
/** Only the reply is interactive. The assistant pointer always passes through to the work. */
export function indicate(
  spot: Spot,
  badge: string,
  cover: DeskCover,
  cue: (speaking: boolean) => () => void,
  reply?: Speech,
  hold: () => boolean = () => false,
  open?: () => void,
  root = ''
) {
  const layer = document.createElement('div')
  layer.className = 'nv-work-presence nv-walk-hand'
  document.body.append(layer)
  let release = workPointer(layer, [{ at: spot.at }])
  let lifted = false
  function lift() {
    lifted = true
    release?.()
    release = undefined
  }
  const node = spot.node
  const doc = node?.ownerDocument ?? document
  if (node) node.dataset.workSpot = badge
  const events = new AbortController()
  let timer: number | undefined
  const clear = () => {
    if (events.signal.aborted) return
    events.abort()
    observe.disconnect()
    window.clearTimeout(timer)
    release?.()
    if (node) delete node.dataset.workSpot
    layer.remove()
  }
  const talk = (at: Spot) =>
    reply && open
      ? speak(
          layer,
          at,
          cover,
          reply,
          root,
          () => {
            clear()
            open()
          },
          clear,
          events.signal
        )
      : undefined
  let note = talk(spot)
  if (reply && !note && node) {
    const fallback = edgeSpot(cover)
    if (fallback) note = talk(fallback)
  }
  events.signal.addEventListener('abort', cue(!!note), { once: true })
  const fields = [
    'data-id',
    'data-source-id',
    'data-folder-path',
    'data-source-path',
    'data-entry-id',
    'data-entry-path',
    'data-work-file',
    'data-work-path',
    'data-cap-id'
  ]
  const stamp = () => JSON.stringify(fields.map((key) => node?.getAttribute(key)))
  const original = stamp()
  const observe = new MutationObserver(() => {
    if (!node?.isConnected || original !== stamp()) clear()
  })
  if (node) observe.observe(node, { attributes: true, attributeFilter: fields })
  if (node?.parentElement) observe.observe(node.parentElement, { childList: true })
  // Remove the short-lived label without removing the hand between tool calls.
  if (!note)
    timer = window.setTimeout(() => {
      if (!hold()) {
        clear()
        return
      }
      if (node) delete node.dataset.workSpot
    }, duration.beam)
  const options = { signal: events.signal, capture: true, passive: true }
  const canvas = document.querySelector<HTMLIFrameElement>('iframe.nv-sp-frame')?.contentDocument
  for (const page of new Set([document, doc, canvas])) {
    if (!page) continue
    page.addEventListener('visibilitychange', clear, options)
    page.addEventListener(
      'scroll',
      (event) => {
        if (!note || !event.composedPath().includes(note.paper)) clear()
      },
      options
    )
    page.addEventListener(
      'pointerdown',
      (event) => {
        if (!note || !event.composedPath().includes(note.paper)) clear()
      },
      options
    )
    page.addEventListener(
      'keydown',
      (event) => {
        if (note && event.composedPath().includes(note.paper) && event.key !== 'Escape') return
        if (event.key !== 'Tab') clear()
      },
      options
    )
    page.defaultView?.addEventListener('resize', resize, options)
  }
  // A board swap can reuse a card's element for a different original.
  doc.addEventListener(
    'noven-board-changed',
    () => {
      const next = node ? visibleSpot(node, cover) : edgeSpot(cover)
      if (
        !next ||
        original !== stamp() ||
        Math.abs(next.at.x - spot.at.x) + Math.abs(next.at.y - spot.at.y) > 4
      )
        clear()
    },
    options
  )
  function resize() {
    if (events.signal.aborted || note?.paper.dataset.drag) return
    const next = node ? visibleSpot(node, cover) : edgeSpot(cover)
    if (!next || (note && !note.reposition(next))) return clear()
    if (!lifted && Math.hypot(next.at.x - spot.at.x, next.at.y - spot.at.y) > 4) {
      release?.()
      release = workPointer(layer, [{ at: next.at }])
    }
    spot = next
  }
  return { clear, lift, resize, update: note?.update }
}
