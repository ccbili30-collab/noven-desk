import { fitSourceLayout } from '../ui/source-layout.ts'
import { locatePhrase, type Phrase } from './change-fragment.ts'

type Marker = { go: () => void; clear: () => void }
const name = 'nv-edit'

/** Set a browser highlight over a unique range. The editor owns all nodes, caret and undo. */
function prose(editor: HTMLElement, parts: Phrase[]): Marker | undefined {
  if (!('highlights' in CSS) || !('Highlight' in window)) return
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text)
  const ranges: Range[] = []
  for (const part of parts) {
    const line = part.before + part.text + part.after
    const found = nodes.filter((n) => n.data.includes(line))
    const node = found[0]
    if (!node || found.length !== 1) continue
    const hit = locatePhrase(node.data, part, true)
    if (!hit) continue
    const range = document.createRange()
    range.setStart(node, hit[0])
    range.setEnd(node, hit[1])
    ranges.push(range)
  }
  const first = ranges[0]
  if (!first) return
  const highlight = new Highlight(...ranges)
  CSS.highlights.set(name, highlight)
  return {
    go() {
      const paper = editor.closest<HTMLElement>('.nv-doc-bn')
      if (!paper) return
      paper.scrollTop +=
        first.getBoundingClientRect().top - paper.getBoundingClientRect().top - paper.clientHeight * 0.3
    },
    clear() {
      if (CSS.highlights.get(name) === highlight) CSS.highlights.delete(name)
    },
  }
}

/** Native text fields cannot be highlighted with a Range. Use only a translucent mark at the
 * measured position, without moving the caret, rebuilding the field or showing a second text. */
function source(field: HTMLTextAreaElement, parts: Phrase[]): Marker | undefined {
  const wrap = field.parentElement
  if (!wrap || field.value.length > 300_000) return
  const text = field.value
  const spans = parts
    .flatMap((part) => {
      const hit = locatePhrase(text, part)
      return hit ? [hit] : []
    })
    .sort((a, b) => a[0] - b[0])
  if (!spans.length) return
  return markSource(field, spans)
}

/** The mirror shares the field's scroll and metrics without touching its caret or value. */
export function markSource(
  field: HTMLTextAreaElement,
  spans: readonly (readonly [number, number])[],
  reflow?: () => void
) {
  const wrap = field.parentElement!
  const text = field.value
  const layer = document.createElement('div')
  layer.className = 'nv-source-ink'
  layer.setAttribute('aria-hidden', 'true')
  let end = 0
  for (const [start, to] of spans) {
    if (start < end) continue
    const mark = document.createElement('mark')
    mark.textContent = text.slice(start, to)
    layer.append(text.slice(end, start), mark)
    end = to
  }
  layer.append(text.slice(end) + '\n')
  const sync = () => {
    layer.scrollLeft = field.scrollLeft
    layer.scrollTop = field.scrollTop
  }
  let size = ''
  const fit = () => {
    const next = field.clientWidth + 'x' + field.clientHeight
    const changed = size && size !== next
    size = next
    fitSourceLayout(field, layer)
    sync()
    if (changed) reflow?.()
  }
  wrap.append(layer)
  const observer = new ResizeObserver(fit)
  observer.observe(field)
  field.addEventListener('scroll', sync)
  fit()
  return {
    layer,
    go(keepVisible = false) {
      const mark = layer.querySelector('mark')
      if (!mark) return
      const top = mark.getBoundingClientRect().top - layer.getBoundingClientRect().top
      if (!keepVisible || top < 0 || top > field.clientHeight * 0.73)
        field.scrollTop += top - field.clientHeight * 0.3
      if (mark.offsetLeft < field.scrollLeft || mark.offsetLeft > field.scrollLeft + field.clientWidth)
        field.scrollLeft = mark.offsetLeft - field.clientWidth * 0.25
      sync()
    },
    clear() {
      observer.disconnect()
      field.removeEventListener('scroll', sync)
      layer.remove()
    },
  }
}

export function markOriginal(note: HTMLElement, parts: Phrase[], ready: (go?: () => void) => void) {
  const paper = note.parentElement?.querySelector<HTMLElement>('.nv-sp-focus-body')
  if (!paper || !parts.length) return
  let marker: Marker | undefined,
    frame = 0
  const observer = new MutationObserver(() => schedule())
  const refresh = () => {
    frame = 0
    observer.disconnect()
    marker?.clear()
    const editor = paper.querySelector<HTMLElement>('.nv-doc-bn .bn-editor')
    const field = paper.querySelector<HTMLTextAreaElement>('textarea.nv-fp-code-area')
    const sample = parts.slice(0, 32)
    marker = editor ? prose(editor, sample) : field ? source(field, sample) : undefined
    ready(marker?.go)
    observer.observe(paper, { subtree: true, childList: true, characterData: true })
  }
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(refresh)
  }
  refresh()
  paper.addEventListener('input', schedule)
  return () => {
    paper.removeEventListener('input', schedule)
    observer.disconnect()
    if (frame) cancelAnimationFrame(frame)
    marker?.clear()
  }
}
