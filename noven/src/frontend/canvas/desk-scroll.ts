/**
 * Hold the sticker under the pointer when scrolling a long desk. Snapshot the
 * scroll limit before lifting it so the moving sticker cannot extend the page
 * forever. The caller drives frames only while the pointer is at an edge.
 */
export function scrollGrip(stage: HTMLElement) {
  const start = stage.scrollTop
  const bottom = Math.max(0, stage.scrollHeight - stage.clientHeight)
  const edge = Math.min(54, stage.clientHeight / 6)
  let last = 0
  return {
    offset: () => stage.scrollTop - start,
    step(y: number, time: number) {
      const height = stage.clientHeight
      const distance = y < edge ? y - edge : Math.max(0, y - height + edge)
      if (!distance || !edge || y < 0 || y >= height) {
        last = 0
        return false
      }
      const elapsed = last ? Math.min(32, time - last) : 16
      last = time
      const before = stage.scrollTop
      const delta = Math.sign(distance) * Math.max(1, Math.round(elapsed * (distance / edge) ** 2))
      const next = Math.min(bottom, Math.max(0, before + delta))
      if (next === before) return false
      stage.scrollTop = next
      return stage.scrollTop !== before
    }
  }
}

export type DeskCover = () => DOMRect | null
type Box = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>

/** The child frame rounds its inner size while a moving sidebar can leave a fractional outer edge. */
export function paperViewport(board: Box, frame: Box, windowWidth:number, windowHeight:number) {
  const left=Math.max(0,board.left,-frame.left)
  const top=Math.max(0,board.top,-frame.top)
  const right=Math.min(frame.width,board.left+board.width,windowWidth-frame.left)
  const bottom=Math.min(frame.height,board.top+board.height,windowHeight-frame.top)
  if(right<=left || bottom<=top)return
  return {left,top,right,bottom,width:right-left,height:bottom-top}
}

/** The input may cover the object. Compute the exposed intersection without moving the viewport. */
export function exposedPaper(sheet: Box, viewport: Box, mask?: Box | null) {
  const left = Math.max(sheet.left, viewport.left)
  const top = Math.max(sheet.top, viewport.top)
  const right = Math.min(sheet.left + sheet.width, viewport.left + viewport.width)
  const bottom = Math.min(sheet.top + sheet.height, viewport.top + viewport.height)
  if (right <= left || bottom <= top) return false
  return (
    !mask ||
    mask.left > left ||
    mask.top > top ||
    mask.left + mask.width < right ||
    mask.top + mask.height < bottom
  )
}

/** Clip in both documents. A hidden tab, parked player, covered point or other desk may not attract attention. */
export function visibleSpot(node: HTMLElement | null | undefined, cover: DeskCover) {
  if (!node?.isConnected || node.closest('[hidden],[inert],[data-parked="1"],.morph-out')) return
  const doc = node.ownerDocument
  const frame = doc === document ? null : doc.defaultView?.frameElement
  if (document.hidden || doc.hidden || (doc !== document && !frame?.isConnected)) return
  const base = frame?.getBoundingClientRect()
  const rect = node.getBoundingClientRect()
  const mx = base?.left ?? 0,
    my = base?.top ?? 0
  const left = Math.max(0, mx, mx + rect.left),
    top = Math.max(0, my, my + rect.top)
  const right = Math.min(innerWidth, base?.right ?? innerWidth, mx + rect.right)
  const bottom = Math.min(innerHeight, base?.bottom ?? innerHeight, my + rect.bottom)
  const mask = cover()
  if (right - left < 10 || bottom - top < 10) return
  // Leave the file name, action and title readable even on a single-row sticker.
  const title = node.matches('.capsule.active,.hall-title,#folder-path')
  const card = node.matches('article.sticker')
  for (const [u, v] of [
    [title ? 0.95 : card ? 0.66 : 0.35, title || card ? 0.88 : 0.38],
    [0.76, 0.57],
    [0.16, 0.75],
    [0.54, 0.14]
  ] as const) {
    const x = left + u * (right - left),
      y = top + v * (bottom - top)
    if (mask && x >= mask.left && x <= mask.right && y >= mask.top && y <= mask.bottom) continue
    if (frame && document.elementFromPoint(x, y) !== frame) continue
    if (node.contains(doc.elementFromPoint(x - mx, y - my)))
      return { node, box: { left, top, right, bottom }, at: { x, y } }
  }
}

// Share the real point of contact with the pointer, even on a sliver above the composer.
export function faceContact(node: HTMLElement, cover: DeskCover) {
  const spot = visibleSpot(node, cover)
  if (!spot) return
  const box = node.getBoundingClientRect()
  const frame = node.ownerDocument.defaultView?.frameElement?.getBoundingClientRect()
  return {
    x: (spot.at.x - (frame?.left ?? 0) - box.left) / box.width,
    y: (spot.at.y - (frame?.top ?? 0) - box.top) / box.height
  }
}
