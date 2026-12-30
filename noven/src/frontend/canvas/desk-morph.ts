import { iconMarkup } from '../../controls/icons/markup.ts'
import { bindPull, interval, splitDriver } from '../../controls/motion/split.ts'
import { duration, easing, motionPreference } from '../../controls/motion/timing.ts'
import { blendBox, frameBox, fitBox, layer, transfer, type Box } from '../../controls/motion/transfer.ts'

export const addOrigin = '.sw-board-empty button,#empty-add.show,#empty-add.rest'

/** The resting plus starts a new row. Keep its corner clear of the writing one row above. */
export function foldOrigin(button: Element | undefined, anchor: Box, width: number, height: number) {
  if (button?.matches('#empty-add.rest')) return {left:anchor.left, top:anchor.top}
  return {left:anchor.left + (anchor.width - width) / 2, top:anchor.top + (anchor.height - height) / 2}
}

function paintSticker(node: HTMLElement, from: Box, to: Box, t: number) {
  const box = blendBox(from, to, t)
  const sx = to.width / Math.max(1,box.width), sy = to.height / Math.max(1,box.height)
  node.style.transform = fitBox(box, to)
  node.style.borderRadius = (14 * sx) + 'px / ' + (14 * sy) + 'px'
  const plus = node.querySelector('svg')!
  plus.style.transform = 'scale(' + sx + ',' + sy + ')'
  plus.style.opacity = String(1-interval(t,.35,.95))
}
/** During a pull the real button must retain capture, including at the edge of the frame. */
function preview(button: HTMLElement, frame: Element) {
  const host = frame.getBoundingClientRect()
  const start = frameBox(frame, button)
  const width = Math.min(224, host.width-16)
  const height = 94
  const at = foldOrigin(button, start, width, height)
  const target = {
    width, height,
    left: Math.max(host.left + 8, Math.min(host.right - width - 8, at.left)),
    top: Math.max(host.top + 8, Math.min(host.bottom - height - 68, at.top)),
  }
  const scene = layer('nv-pull-copy', target)
  scene.innerHTML = iconMarkup('plus')
  button.dataset.pulling = ''
  const track = transfer()
  const driver = splitDriver(t => {
    paintSticker(scene, start, target, t)
    if (!t) track.stop()
  })
  track.cleanup(() => {
    driver.dispose()
    scene.remove()
    delete button.dataset.pulling
    previews.delete(button)
  })
  return { driver, track, scene }
}
const previews = new WeakMap<HTMLElement, ReturnType<typeof preview>>()

/** Bind the grid plus without taking over keyboard activation or ordinary clicks. */
export function bindStickerPull(button: HTMLElement, open: () => void) {
  bindPull(button, true, value => {
    const frame = button.ownerDocument.defaultView?.frameElement
    if (!frame || motionPreference().matches) return
    let active = previews.get(button)
    if (!active) {
      active = preview(button, frame)
      previews.set(button, active)
    }
    active.driver.seek(value)
  }, commit => {
    const active = previews.get(button)
    if (commit) open()
    else active?.driver.move(0, duration.settle)
    active?.track.endAfter(duration.expand)
  })
}

export function deskAnchor(node: Element, origin: string) {
  const host = node.closest('.nv-desk-fold')?.parentElement
  const frame = host?.querySelector<HTMLIFrameElement>('.nv-sp-frame')
  const doc = frame?.contentDocument
  if (!frame || !doc) return
  const anchor = Array.from(doc.querySelectorAll<HTMLElement>(origin)).find(el => el.getClientRects().length)
  if (anchor) return { frame, anchor }
}

/** Continue from the exact plus under the pointer, keeping typed letters at their native size. */
export function unfoldSticker(node: HTMLElement, origin: string) {
  const source = deskAnchor(node, origin)
  if (!source || motionPreference().matches) return
  const active = previews.get(source.anchor)
  const target = node.getBoundingClientRect()
  const start = active?.scene.getBoundingClientRect() ?? frameBox(source.frame, source.anchor)
  active?.track.stop()
  const track = transfer()
  const skin = layer('nv-sticker-paper', target)
  const ms = duration.lift
  track.draw(skin,[
    {transform:fitBox(start,target),opacity:1,borderColor:'var(--nv-accent)'},
    {transform:'none',opacity:1,offset:.72},{transform:'none',opacity:0},
  ],ms,easing.out)
  track.draw(node,[{opacity:0},{opacity:0,offset:.14},{opacity:1,offset:.83},{opacity:1}],ms,'linear')
  node.addEventListener('beforeinput',track.stop)
  track.cleanup(()=>{skin.remove();node.removeEventListener('beforeinput',track.stop)})
  track.endAfter(ms)
  return track.stop
}

export function foldSticker(node: HTMLElement, origin: string) {
  const source = deskAnchor(node, origin)
  if (!source || motionPreference().matches) return
  const start = node.getBoundingClientRect()
  const end = frameBox(source.frame, source.anchor)
  const track = transfer()
  const skin = layer('nv-sticker-paper', start)
  track.draw(skin,[{transform:'none',opacity:1},{transform:fitBox(end,start),opacity:0}],duration.panel)
  track.cleanup(()=>skin.remove())
  track.endAfter(duration.panel)
}

/** When the occupied rows recenter, move only existing paper. The new item's destination stays measurable. */
export function steadyDesk(node: HTMLElement | null | undefined) {
  const frame=node?.closest('.nv-desk-fold')?.parentElement?.querySelector<HTMLIFrameElement>('.nv-sp-frame')
  const doc=frame?.contentDocument
  const board=doc?.querySelector<HTMLElement>('#grid-board')
  if (!doc || !board || motionPreference().matches) return
  const top=board.getBoundingClientRect().top
  const old=board.matches('.fit-room #grid-board') ? Array.from(board.querySelectorAll<HTMLElement>('.sticker[data-id]'),el=>({el,key:el.dataset.ekey})) : []
  let moving = false
  let selector = ''
  let held: Animation | undefined
  function center() {
    if (!board?.isConnected || !node?.isConnected || motionPreference().matches) return
    const paper = selector && board.querySelector<HTMLElement>(selector)
    if (paper && !held) held=paper.animate([{opacity:0},{opacity:0}],duration.pan)
    if (moving || !old.length) return
    const y=top-board.getBoundingClientRect().top
    if (Math.abs(y)<1) return
    moving = true
    for(const {el,key} of old){
      if(el.isConnected && el.dataset.ekey===key) el.animate([
        {translate:'0 '+y+'px'}, {translate:'0 0'},
      ],{duration:duration.settle,easing:easing.in})
    }
  }
  doc.addEventListener('noven-board-changed',center)
  return {
    identify(id:string){selector='.sticker[data-id="'+CSS.escape(id)+'"]';center()},
    release(){held?.cancel();doc.removeEventListener('noven-board-changed',center)},
  }
}

/** Take the receipt of a committed placement. Never infer which file was created from the title. */
export function landSticker(form: HTMLElement, id: string) {
  const frame = form.closest('.nv-desk-fold')?.parentElement?.querySelector<HTMLIFrameElement>('.nv-sp-frame')
  if (!frame || !form.isConnected || motionPreference().matches) return
  const doc = frame.contentDocument
  const start = form.getBoundingClientRect()
  const input = form.querySelector('input')!
  const label = input.getBoundingClientRect()
  const sheet = layer('nv-sticker-paper', start)
  const title = layer('nv-sticker-caption', label)
  title.textContent = input.value
  const {fontSize, fontWeight} = getComputedStyle(input)
  Object.assign(title.style,{fontSize,fontWeight})
  const track = transfer()
  track.cleanup(() => { sheet.remove(); title.remove() })
  const stop = track.stop
  doc?.addEventListener('pointerdown', stop, true)
  doc?.addEventListener('scroll', stop, true)
  track.cleanup(() => {
    doc?.removeEventListener('pointerdown', stop, true)
    doc?.removeEventListener('scroll', stop, true)
  })
  function arrive() {
    if (!frame?.isConnected || doc !== frame.contentDocument) { stop(); return true }
    const tile = doc?.querySelector<HTMLElement>('.sticker[data-id="' + CSS.escape(id) + '"]')
    if (!tile?.offsetWidth) return false
    const target = frameBox(frame, tile)
    const caption = tile.querySelector<HTMLElement>('.st-title')
    const host = frame.getBoundingClientRect()
    if (target.top >= host.bottom || target.top + target.height < host.top) { stop(); return true }
    const end = caption?.offsetWidth ? frameBox(frame, caption) : target
    const dx=start.left-target.left,dy=start.top-target.top
    // Once registered the real sticker carries its own title. Only its left edge matters.
    title.remove()
    sheet.remove()
    track.draw(tile, [
      {translate:dx+'px '+dy+'px',width:start.width+'px',height:start.height+'px',borderColor:'var(--nv-accent)'},
      {translate:'0px 0px',width:target.width+'px',height:target.height+'px'},
    ],duration.settle,easing.in)
    if (caption?.offsetWidth) {
      const x=label.left-end.left-dx
      const y=label.top-end.top-dy+(label.height-end.height)/2
      const scale = parseFloat(fontSize) / parseFloat(getComputedStyle(caption).fontSize)
      track.draw(caption,[
        {translate:x+'px '+y+'px',transformOrigin:'left center',scale:String(scale)},
        {translate:'0px 0px',transformOrigin:'left center',scale:'1'},
      ],duration.settle,easing.in)
    }
    const next = doc?.querySelector<HTMLElement>('#empty-add.rest')
    track.draw(next, [{opacity:0, transform:'scale(.58)'},{opacity:0, offset:.54},{opacity:1, transform:'none'}], duration.pan, 'linear')
    track.endAfter(duration.pan)
    return true
  }
  if (!arrive()) {
    track.untilReady(arrive)
    track.endAfter(duration.hint)
  }
}
