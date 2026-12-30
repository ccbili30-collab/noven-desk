import { clearFinish, faceReveal, workFinish } from '../../controls/motion/work-finish.ts'
import { iconMarkup } from '../../controls/icons/markup.ts'
import { duration, easing, motionPreference } from '../../controls/motion/timing.ts'
import {
  paperGesture,
  workPointer,
  workFrames,
  workTime,
  type Route,
  type Sheet
} from '../../controls/motion/work-motion.ts'
import type { DeskTile } from 'noven-ledger/workspace-board'
import { exposedPaper, faceContact, type DeskCover } from './desk-scroll.ts'
import type { Board } from './physical-desk.ts'

export type DeskChange = { kind: string; id: string }
const moved = (a: Sheet, b: Sheet) => a.left !== b.left || a.top !== b.top
const resized = (a: Sheet, b: Sheet) => a.width !== b.width || a.height !== b.height
const sourceName = (tile: DeskTile) =>
  tile.portalTarget?.id.replace(/^(file|dir)-/, '') ?? tile.path ?? tile.folderPath

/** A folded directory may indicate work, but it must never become the source of a link. */
export function workRow(tile: DeskTile) {
  const id = tile.portalTarget?.fileId ?? tile.fileId
  const path = sourceName(tile)
  if (!path || !id) return
  const row = document.querySelector<HTMLElement>(
    '.nv-stree-row[data-entry-path="' +
      CSS.escape(path) +
      '"][data-entry-id="' +
      CSS.escape(id) +
      '"]'
  )
  if (!row || !row.offsetWidth) return
  const rect = row.getBoundingClientRect()
  if (
    row.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2))
  )
    return row
}

/** Only visual resources belong to this lifetime. No animation can commit, delay or roll back a layout. */
export function performOnDesk(
  doc: Document,
  board: Board,
  after: readonly DeskTile[],
  edits: readonly DeskChange[],
  cover: DeskCover,
  cleanup: Array<() => void>,
  landed: Array<() => void>
) {
  const { board: surface, colW } = board.metrics()
  const stage = doc.getElementById('stage-wrap')!
  const viewport = stage.getBoundingClientRect()
  const frame = doc.defaultView!.frameElement!.getBoundingClientRect()
  const area = surface.getBoundingClientRect()
  const mask = cover()
  const reduced = motionPreference().matches
  const visible = (rect: Sheet) =>
    exposedPaper(
      { ...rect, left: rect.left + area.left + frame.left, top: rect.top + area.top + frame.top },
      {
        left: viewport.left + frame.left,
        top: viewport.top + frame.top,
        width: stage.clientWidth,
        height: stage.clientHeight
      },
      mask
    )
  const before = new Map(board.tiles().map((tile) => [tile.id, tile]))
  const direct = new Map(edits.map((edit) => [edit.id, edit.kind]))
  const list = after
    .map((tile) => {
      const prev = before.get(tile.id)
      const destination = board.rectOf(tile, colW)
      const origin = prev ? board.rectOf(prev, colW) : { ...destination }
      const label = prev && (prev.title !== tile.title || prev.displayTitle !== tile.displayTitle)
      const illustration = prev && prev.illustration?.art !== tile.illustration?.art
      const caption =
        prev && !illustration && prev.illustration?.caption !== tile.illustration?.caption
      return { tile, prev, destination, origin, label, illustration, caption }
    })
    .filter(
      (item) =>
        !item.prev ||
        item.label ||
        item.illustration ||
        item.caption ||
        moved(item.origin, item.destination) ||
        resized(item.origin, item.destination)
    )
  const animate = (
    node: HTMLElement,
    poses: Keyframe[],
    ms: number,
    delay = 0,
    ease = 'linear'
  ) => {
    if (reduced) return
    const motion = workFrames(node, poses, { duration: ms, delay, easing: ease, fill: 'both' })
    if (motion) cleanup.push(() => motion.cancel())
    return motion
  }
  const mark = (node: HTMLElement, kind: string) => {
    node.dataset.hand = kind
    cleanup.push(() => {
      delete node.dataset.hand
    })
  }
  const attach = (host: HTMLElement, child: HTMLElement) => {
    host.append(child)
    cleanup.push(() => child.remove())
  }
  const changeLine = (line: HTMLElement | null, value: string, delay: number) => {
    if (!line || reduced || line.childElementCount || !line.offsetHeight) return
    const text = line.textContent
    const old = doc.createElement('span')
    const next = doc.createElement('span')
    line.classList.add('nv-work-line')
    old.setAttribute('aria-hidden', 'true')
    old.textContent = text
    next.textContent = value
    line.replaceChildren(old, next)
    cleanup.push(() => {
      line.classList.remove('nv-work-line')
      if (line.contains(next)) line.textContent = text
    })
    const hiding = animate(
      old,
      [{ opacity: 1 }, { opacity: 0, transform: 'translateY(-4px)' }],
      duration.snap,
      delay + duration.switch,
      easing.standard
    )
    if (!hiding) old.hidden = true
    animate(
      next,
      [
        { opacity: 0, transform: 'translateY(4px)' },
        { opacity: 1, transform: 'translateY(0)' }
      ],
      duration.scene,
      delay + duration.lift,
      easing.out
    )
  }
  const touched = new Set<HTMLElement>()
  const hands: Route[] = []
  let index = 0,
    order = 0
  // Only directly manipulated papers receive a hand. Neighbours yield on their own.
  list.sort((a, b) => Number(direct.has(b.tile.id)) - Number(direct.has(a.tile.id)))
  for (const { tile, prev, origin, destination, label, illustration, caption } of list) {
    const row = workRow(tile)
    const primary = direct.get(tile.id)
    const sizing = resized(origin, destination)
    const moving = moved(origin, destination) || sizing
    const kind = !prev
      ? 'portal'
      : primary === 'compose'
        ? primary
        : sizing
          ? 'size'
          : moving
            ? 'move'
            : illustration
              ? 'face'
              : caption
                ? 'caption'
                : 'label'
    if (row && !touched.has(row)) {
      mark(row, kind)
      touched.add(row)
    }
    if (!visible(origin) && !visible(destination)) continue
    const delay = primary ? 0 : Math.min(index++, 3) * duration.stagger
    const el = prev
      ? board.element(tile.id)
      : board.facePreview(tile, tile.displayTitle || tile.title)
    if (!el || el.dataset.parked === '1') continue
    if (!prev) {
      el.classList.add('nv-link-flight')
      el.inert = false
      el.dataset.id = tile.id
      el.dataset.link = 'true'
      const glyph = doc.createElement('i')
      glyph.innerHTML = iconMarkup('link')
      el.prepend(glyph)
      board.setRect(el, destination)
      attach(surface, el)
      if (row) {
        const source = row.getBoundingClientRect()
        const tag = document.createElement('span')
        tag.className = 'nv-drop-label'
        tag.dataset.zone = 'tree'
        tag.setAttribute('aria-hidden', 'true')
        tag.innerHTML = iconMarkup('link')
        tag.append(sourceName(tile)?.split('/').at(-1) ?? '')
        tag.style.left = source.left + 'px'
        tag.style.top = source.top + 'px'
        attach(document.body, tag)
        animate(
          tag,
          [
            { opacity: 1, transform: 'translateX(0)' },
            { opacity: 0, transform: 'translateX(' + (frame.left - source.left) + 'px)' }
          ],
          duration.panel,
          delay,
          easing.standard
        )
        Object.assign(origin, {
          left: -area.left,
          top: source.top - frame.top - area.top,
          width: source.width,
          height: source.height
        })
      }
      animate(el, [{ opacity: 0 }, { opacity: 1 }], duration.scene, delay, easing.out)
    }
    let faceReady = true
    clearFinish(el)
    for (const line of el.querySelectorAll<HTMLElement>('.st-title,.tc-title,figcaption'))
      clearFinish(line)
    if (primary && !reduced && visible(destination)) {
      const stagger = Math.min(order++, 3) * duration.swap
      landed.push(() => {
        const final = board.element(tile.id)
        if (!final || final.dataset.parked === '1' || final.classList.contains('is-live')) return
        const line =
          !illustration && (label || caption)
            ? final.querySelector<HTMLElement>(
                caption ? '.nv-illustration figcaption' : '.st-title,.tc-title'
              )
            : null
        if (line) workFinish(line, 'line', stagger)
        if (faceReady && (!line || moving))
          workFinish(final, illustration ? 'face' : 'paper', stagger)
      })
    }
    touched.add(el)
    mark(el, kind)
    if (primary) {
      el.dataset.leading = 'true'
      cleanup.push(() => {
        delete el.dataset.leading
      })
    }
    const guiding = !!primary
    const path =
      moving || !prev
        ? paperGesture(origin, destination, !!prev && sizing, !primary || primary === 'compose')
        : undefined
    if (path) {
      animate(
        el,
        path.map((p) => p.paper),
        workTime,
        delay
      )
      if (guiding && !hands.length && primary !== 'compose') {
        const ghost = doc.getElementById('snap-ghost')!
        ghost.classList.add('show')
        board.setRect(ghost, destination)
        cleanup.push(() => ghost.classList.remove('show'))
      }
    }
    const contact = illustration && !path ? faceContact(el, cover) : undefined
    if (illustration && !el.classList.contains('is-live')) {
      const reveal = path
        ? sizing
          ? faceReveal(0.98, 0.98)
          : faceReveal(0.355, 0.41)
        : faceReveal(contact?.x ?? 0.66, contact?.y ?? 0.38)
      if (tile.illustration || tile.coverUrl) {
        const title = el.querySelector('.st-title,.tc-title')?.textContent
        const paper = board.facePreview(
          tile,
          label ? tile.displayTitle || tile.title : title || tile.title,
          tile.illustration ? undefined : tile.coverUrl
        )
        attach(el, paper)
        if (paper.classList.contains('nv-photo-sheet')) paper.style.flexDirection = 'column'
        const images = [...paper.querySelectorAll('img')]
        if (!images.length) animate(paper, reveal, duration.place, duration.switch + delay)
        else {
          // The disk transaction never waits for decoding. No sheen on a broken or unpainted face.
          faceReady = false
          paper.style.visibility = 'hidden'
          const started = performance.now()
          for (const image of images) image.loading = 'eager'
          void Promise.all(images.map((image) => image.decode())).then(
            () => {
              if (!paper.isConnected || !images.every((image) => image.naturalWidth > 0)) return
              faceReady = true
              paper.style.visibility = ''
              animate(
                paper,
                reveal,
                duration.place,
                Math.max(0, duration.switch + delay - (performance.now() - started))
              )
            },
            () => {}
          )
        }
      } else {
        const face = el.querySelector<HTMLElement>(':scope > .nv-illustration')
        if (face) animate(face, reveal.reverse(), duration.place, duration.switch + delay)
      }
    }
    if (label) {
      changeLine(
        el.querySelector(':scope > .st-head .st-title,.tc-title'),
        tile.displayTitle || tile.title,
        delay
      )
    }
    if (caption && tile.illustration) {
      changeLine(
        el.querySelector(':scope > .nv-illustration figcaption'),
        tile.illustration.caption,
        delay
      )
    }
    if (guiding) {
      const line = caption
        ? el.querySelector('figcaption')
        : label
          ? el.querySelector('.st-title')
          : null
      const spot = line?.getBoundingClientRect()
      const at =
        path?.[0]?.at ??
        (spot?.width && !illustration
          ? {
              x: spot.left - area.left + Math.min(spot.width * 0.7, 120),
              y: spot.top - area.top + spot.height * 0.75
            }
          : {
              x: origin.left + origin.width * (illustration ? (contact?.x ?? 0.66) : 0.65),
              y: origin.top + (illustration ? origin.height * (contact?.y ?? 0.38) : 34)
            })
      hands.push({ tile: tile.id, at, path })
    }
    const pending = doc.createElement('span')
    pending.className = 'nv-desk-pending'
    pending.setAttribute('aria-hidden', 'true')
    pending.innerHTML = iconMarkup('clock')
    attach(el, pending)
    animate(
      pending,
      [{ opacity: 0 }, { opacity: 1 }],
      duration.micro,
      duration.place + duration.switch
    )
  }
  if (hands.length) {
    const release = workPointer(surface, hands)
    if (release) cleanup.push(release)
  }
  return touched
}
