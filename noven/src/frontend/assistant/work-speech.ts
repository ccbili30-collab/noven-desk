import { workFrames } from '../../controls/motion/work-motion.ts'
import { duration, easing, motionPreference } from '../../controls/motion/timing.ts'
import { spokenText } from '../../protocol/studio-reply.ts'
import type { StudioActivity } from '../../protocol/studio-work.d.ts'
import type { DeskCover } from '../canvas/desk-scroll.ts'
import { replyDesk } from '../canvas/reply-note.ts'
import { nativeButton } from '../ui/native-action.ts'
import type { Spot } from './work-spot.ts'
import { studioCopy as words, shortConfirmation } from './words.ts'

export type Speech = NonNullable<StudioActivity['work']['speech']>

// Reserve a reading area on one side of the reference, not one new position per word.
function position(paper: HTMLElement, spot: Spot, cover: DeskCover) {
  const { top, bottom, left, right } = spot.box
  const mask = cover()
  const ceiling = mask ? mask.top - 10 : innerHeight - 12
  const below = ceiling - bottom - 12
  const above = top - 24
  const down = !!spot.node && (below >= Math.min(250, innerHeight * 0.3) || below >= above)
  const space = down ? below : Math.min(above, ceiling - 12)
  if (space < 66 || innerWidth < 140) return false
  const width = Math.min(414, innerWidth - 24)
  const x = spot.node ? spot.at.x : (left + right) / 2
  const centered = x >= width / 2 + 12 && x <= innerWidth - width / 2 - 12
  const rightward = x < innerWidth / 2
  const offset = Math.max(
    12,
    Math.min(innerWidth - width - 12, rightward ? x - 45 : innerWidth - x - 45)
  )
  const style = paper.style
  style.setProperty(
    '--read-height',
    Math.min(space - 18, Math.max(64, innerHeight * 0.3), 250) + 'px'
  )
  style.maxWidth = width + 'px'
  style.top = down ? bottom + 12 + 'px' : 'auto'
  style.bottom = down ? 'auto' : innerHeight - Math.min(top - 12, ceiling) + 'px'
  style.left = centered ? x + 'px' : rightward ? offset + 'px' : 'auto'
  style.right = centered || rightward ? 'auto' : offset + 'px'
  style.transformOrigin =
    (centered ? 'center' : rightward ? 'left' : 'right') + (down ? ' top' : ' bottom')
  paper.dataset.point = spot.node ? (down ? 'above' : 'below') : ''
  style.setProperty('--tip', Math.max(15, (rightward ? x : innerWidth - x) - offset) + 'px')
  paper.dataset.align = centered ? 'center' : rightward ? 'left' : 'right'
  return true
}

export function speak(
  layer: HTMLElement,
  spot: Spot,
  cover: DeskCover,
  initial: Speech,
  root: string,
  open: () => void,
  close: () => void,
  signal: AbortSignal
) {
  const paper = document.createElement('div')
  paper.className = 'nv-work-whisper'
  if (!position(paper, spot, cover)) return
  const body = document.createElement('div')
  body.className = 'nv-work-words'
  body.tabIndex = 0
  body.setAttribute('role', 'region')
  body.setAttribute('aria-label', words.openReply)
  const text = document.createTextNode('')
  const fold = nativeButton(document, 'fold', words.foldReply)
  const save = nativeButton(document, 'note', words.keepReply)
  const tools = document.createElement('div')
  tools.append(fold, save)
  tools.className = 'nv-work-tools'
  body.append(text)
  paper.append(body, tools)
  layer.append(paper)
  const keep = replyDesk(root)
  const more = nativeButton(document, 'expand', words.moreReply)
  more.onclick = open
  tools.append(more)
  let current = initial
  let timer: number | undefined
  const cancel = () => window.clearTimeout(timer)
  const selected = () =>
    !document.getSelection()?.isCollapsed && document.getSelection()?.containsNode(body, true)
  const reading = () => paper.matches(':hover,:focus-within') || selected()
  function rest() {
    cancel()
    if (!current.writing && !current.clipped && shortConfirmation(current.text))
      timer = window.setTimeout(() => {
        if (!reading()) close()
      }, duration.attention)
  }
  let deferred = false
  document.addEventListener(
    'selectionchange',
    () => {
      if (deferred && !selected()) update(current)
      else if (!selected()) rest()
    },
    { signal }
  )
  function update(next: Speech) {
    if (signal.aborted) return
    current = next
    const plain = spokenText(next.text)
    const following =
      text.length > 0 && !reading() && body.scrollHeight - body.scrollTop - body.clientHeight < 6
    const before = body.scrollHeight
    // Preserve ranges even when a closing Markdown delimiter changes the preceding text.
    let start = 0
    while (start < text.length && text.data[start] === plain[start]) start++
    deferred =
      start < text.length &&
      !!selected() &&
      (document.getSelection()?.getRangeAt(0).endOffset ?? 0) > start
    if (!deferred && (start !== text.length || start !== plain.length))
      text.replaceData(start, text.length - start, plain.slice(start))
    paper.dataset.writing = String(next.writing)
    paper.dataset.clipped = String(next.clipped)
    body.setAttribute('aria-busy', String(next.writing))
    save.hidden = !keep || next.clipped
    save.disabled = next.writing
    more.hidden = !next.clipped
    // A provider may send an entire essay in one event. Start it at its beginning.
    if (following && body.scrollHeight - before < body.clientHeight)
      body.scrollTop = body.scrollHeight
    rest()
  }
  update(initial)
  if (!motionPreference().matches)
    workFrames(
      paper,
      [
        { opacity: 0, transform: 'translateY(4px) scale(.88)' },
        { opacity: 1, transform: 'none' }
      ],
      { duration: duration.scene, easing: easing.out }
    )
  paper.onpointerenter = cancel
  paper.onpointerleave = rest
  paper.addEventListener('focusout', rest)
  signal.addEventListener('abort', cancel, { once: true })
  fold.onclick = close
  body.onclick = () => {
    if (!selected()) open()
  }
  body.onkeydown = (e) => {
    if (e.key === 'Enter') open()
  }
  let drag: { id: number; x: number; y: number } | undefined
  let moved = false
  save.onpointerdown = (e) => {
    if (e.button !== 0 || !e.isPrimary) return
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY }
    moved = false
    save.setPointerCapture(e.pointerId)
  }
  save.onpointermove = (e) => {
    if (drag?.id !== e.pointerId) return
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y
    if (!moved && Math.hypot(dx, dy) < 6) return
    moved = true
    paper.dataset.drag = 'true'
    paper.style.transform = 'translate(' + dx + 'px,' + dy + 'px)'
  }
  save.onlostpointercapture = () => {
    drag = undefined
    delete paper.dataset.drag
    paper.style.transform = ''
  }
  save.onpointerup = (e) => {
    if (
      drag?.id === e.pointerId &&
      moved &&
      !save.disabled &&
      !save.hidden &&
      keep?.(current.text, { x: e.clientX, y: e.clientY })
    )
      close()
  }
  save.onclick = (e) => {
    if ((!moved || e.detail === 0) && keep?.(current.text)) close()
  }
  return { paper, update, reposition: (next: Spot) => position(paper, next, cover) }
}
