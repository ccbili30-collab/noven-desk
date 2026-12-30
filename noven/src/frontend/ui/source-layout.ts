/** Match the textarea's content box, including the space taken by its scrollbar.
 * @param field The original editor, always the sole owner of its value and caret.
 * @param layer A non-interactive sibling that measures or marks text.
 */
export function fitSourceLayout(field: HTMLTextAreaElement, layer: HTMLElement) {
  const style = getComputedStyle(field)
  Object.assign(layer.style, {
    left: field.offsetLeft + 'px',
    top: field.offsetTop + 'px',
    width: field.clientWidth + 'px',
    height: field.clientHeight + 'px',
    font: style.font,
    padding: style.padding,
    lineHeight: style.lineHeight,
    tabSize: style.tabSize,
    whiteSpace: style.whiteSpace,
    overflowWrap: style.overflowWrap,
    wordBreak: style.wordBreak,
    letterSpacing: style.letterSpacing,
    wordSpacing: style.wordSpacing,
    textRendering: style.textRendering,
    direction: style.direction
  })
}

/** A soft wrap belongs to the preceding logical line. Measure only the visible
 * numbers and a binary search for the first one, even for very long documents.
 * @param field The browser's plain-text editor.
 * @param gutter Visible row labels.
 * @param starts Offsets of the first character after each real line break.
 * @returns Cleanup for this value of the field.
 */
export function numberSourceLines(field: HTMLTextAreaElement, gutter: HTMLElement, starts: number[]) {
  const layer = document.createElement('div')
  layer.className = 'nv-doc-ruler'
  layer.setAttribute('aria-hidden', 'true')
  // The last newline gives even a trailing empty line a measurable position.
  const text = document.createTextNode(field.value + '\n')
  layer.append(text)
  field.after(layer)
  const range = document.createRange()
  let height = 0
  const positions = new Map<number, number>()
  const position = (i: number) => {
    const known = positions.get(i)
    if (known !== undefined) return known
    range.setStart(text, starts[i]!)
    range.setEnd(text, starts[i]! + 1)
    const top = (range.getClientRects()[0]?.top ?? range.getBoundingClientRect().top) - layer.getBoundingClientRect().top
    positions.set(i, top)
    return top
  }
  const sync = () => {
    if (!height || !field.clientHeight) return
    const zero = position(0) + field.scrollTop
    const bottom = zero + field.clientHeight
    let lo = 0, hi = starts.length
    while (lo < hi) {
      const i = (lo + hi) >>> 1
      if (position(i) + height < zero) lo = i + 1
      else hi = i
    }
    const rows = document.createDocumentFragment()
    for (let i = lo; i < starts.length; i++) {
      const top = position(i)
      if (top > bottom) break
      const number = document.createElement('span')
      number.textContent = String(i + 1)
      number.style.top = top - zero + 'px'
      rows.append(number)
    }
    gutter.replaceChildren(rows)
  }
  const fit = () => {
    fitSourceLayout(field, layer)
    height = parseFloat(getComputedStyle(field).lineHeight)
    gutter.style.lineHeight = height + 'px'
    positions.clear()
    sync()
  }
  const resize = new ResizeObserver(fit)
  resize.observe(field)
  field.addEventListener('scroll', sync)
  fit()
  return () => {
    resize.disconnect()
    field.removeEventListener('scroll', sync)
    layer.remove()
  }
}
