/** Only a click that starts and ends on the same bare surface goes back one step. */
const paper = [
  '.nv-start', '.nv-start-left', '.nv-start-actions', '.nv-start-next', '.nv-start-head',
  '.nv-start-landscape', '.room-squares',
  '.nv-side', '.nv-shelf', '.nv-work-threads', '.nv-project-stack', '.nv-workspace',
  '.nv-room', '.nv-work-area', '.nv-spatial', '.nv-shelf-group', '.nv-shelf-head',
].join(',')
const board = '#stage-wrap,.desktop-shell,#desktop,#grid-board,#cell-field,#empty-hall-stage,#hall-starter,.eh-head,.hs-fan'

/** The canvas is a separate document. Its links, stickers and editors keep their own gestures. */
export function onBlankBackground(back: () => void) {
  const controller = new AbortController()
  const options = {capture:true, signal:controller.signal}
  const attached = new WeakSet<Document>()
  function listen(doc: Document | null, selector: string) {
    if (!doc || attached.has(doc)) return
    attached.add(doc)
    let down: PointerEvent | undefined
    doc.addEventListener('pointerdown', event => {
      const target = event.target as Element | null
      down = event.button === 0 && event.isPrimary && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && target?.matches?.(selector) ? event : undefined
    }, options)
    doc.addEventListener('pointerup', event => {
      if (down && (event.target !== down.target || event.pointerId !== down.pointerId)) down = undefined
    }, options)
    doc.addEventListener('pointercancel', () => { down = undefined }, options)
    doc.addEventListener('pointermove', event => {
      if (down && Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) > 4) down = undefined
    }, options)
    doc.addEventListener('click', event => {
      const pressed = down
      down = undefined
      if (pressed && event.target === pressed.target && event.button === 0 && event.detail === 1 &&
          !event.defaultPrevented && Math.hypot(event.clientX - pressed.clientX, event.clientY - pressed.clientY) <= 4) back()
    }, options)
  }
  listen(document, paper)
  for (const frame of document.querySelectorAll<HTMLIFrameElement>('.nv-sp-frame')) {
    listen(frame.contentDocument, board)
    frame.addEventListener('load', () => listen(frame.contentDocument, board), options)
  }
  return () => controller.abort()
}
