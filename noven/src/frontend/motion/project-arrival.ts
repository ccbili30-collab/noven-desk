import { duration, easing, motionPreference } from '../../controls/motion/timing.ts'
import { frameBox, fitBox, liftLamp, layer, transfer, type Box } from '../../controls/motion/transfer.ts'
import type { ProjectRow } from '../projects-api.ts'
import './project-arrival.css'

function origin(el: Element): Box {
  const {left, top, width, height} = el.getBoundingClientRect()
  return {left,top,width,height}
}

/** Move one title. Match the row's width and typography before the real label takes over. */
function landTitle(track: ReturnType<typeof transfer>, copy: HTMLElement, from: Box, target: Element, to: Box, ms: number) {
  const type = getComputedStyle(target)
  const start = {
    left:from.left+'px', top:from.top+'px', width:from.width+'px', height:from.height+'px',
    lineHeight:from.height+'px', fontSize:copy.style.fontSize || '15px', fontWeight:copy.style.fontWeight || '600',
  }
  const end = {
    left:to.left+'px', top:to.top+'px', width:to.width+'px', height:to.height+'px',
    lineHeight:to.height+'px', fontSize:type.fontSize, fontWeight:type.fontWeight,
  }
  track.draw(copy, [
    {...start, opacity:1, easing:easing.in}, {...end, opacity:1, offset:.87}, {...end,opacity:0},
  ], ms, 'linear')
  track.draw(target,[{opacity:0},{opacity:0,offset:.87},{opacity:1}],ms,'linear')
}

/** Prepare the paper and the workspace once. Their timelines continue while the desk mounts. */
function openPaper(track: ReturnType<typeof transfer>, desk: HTMLElement, room: HTMLElement, cover: HTMLElement, box: Box, ms: number) {
  const delay = duration.swap / ms
  const inside = (a:number) => Math.max(0,a)+'px'
  const grow = (from: Keyframe,to: Keyframe) => [
    from, {...from, offset:delay, easing:easing.in}, to,
  ]
  track.draw(desk,[{opacity:1},{opacity:1,offset:.54},{opacity:0,offset:.87},{opacity:0}],ms,'linear')
  const paper = track.draw(desk,[],ms,'linear')
  const reveal = track.draw(room,[],ms,'linear')
  track.draw(desk,[{scale:1},{scale:1.035},{scale:1}],duration.shift,'ease-in-out')
  room.setAttribute('data-unfolding','')
  let last: Box | undefined
  const place = () => {
    const to = origin(room)
    if (!to.width || !to.height) return
    if (last && to.width===last.width && to.height===last.height && to.top===last.top && to.left===last.left) return
    last = to
    cover.style.left = to.left+'px'
    Object.assign(desk.style, {left:to.left+'px',top:to.top+'px',width:to.width+'px',height:to.height+'px'})
    const clip = [
      box.top - to.top, to.left + to.width - box.left - box.width,
      to.top + to.height - box.top - box.height, box.left - to.left,
    ].map(inside).join(' ')
    if (reveal?.effect instanceof KeyframeEffect) {
      reveal.effect.setKeyframes(grow({clipPath:'inset('+clip+' round 12px)'},{clipPath:'inset(0px round 0px)'}))
    }
    if (paper?.effect instanceof KeyframeEffect) {
      // A single painted surface keeps the light intact. Split the stretch evenly across both poses.
      desk.style.borderRadius = 12 * Math.sqrt(to.width / box.width) + 'px / ' + 12 * Math.sqrt(to.height / box.height) + 'px'
      paper.effect.setKeyframes(grow({transform:fitBox(box,to)},{transform:'none'}))
    }
  }
  place()
  const resize = new ResizeObserver(place)
  resize.observe(room)
  track.cleanup(() => {resize.disconnect();room.removeAttribute('data-unfolding')})
}

/** Called after registration, while the outgoing field is still measurable. */
export function projectArrival(project: ProjectRow, current: () => string | undefined, lamp?: (from: Box) => void) {
  if (motionPreference().matches || document.hidden) return
  const start = document.querySelector<HTMLElement>('.nv-workspace > .nv-start')
  const form = document.querySelector<HTMLElement>('.nv-world-form[aria-busy=true]')
  const source = form?.querySelector<HTMLElement>('.nv-name-line, [data-make=open]') ?? start?.querySelector<HTMLElement>('.sq-create')
  if (!source?.offsetWidth || !source.offsetHeight) return
  const box = origin(source)
  const field = form?.querySelector('input')
  const text = field?.name === 'title' ? origin(field) : box
  const track = transfer()
  if (!start) {
    const mark = layer('nv-project-badge', box)
    const caption = layer('nv-project-title', text)
    caption.textContent = project.title
    caption.style.lineHeight = text.height+'px'
    if (field?.name === 'title') {
      const style = getComputedStyle(field)
      caption.style.fontSize = style.fontSize
      caption.style.fontWeight = style.fontWeight
    }
    track.cleanup(() => {mark.remove(); caption.remove()})
    track.untilReady(() => {
      if (current() !== project.root) { track.stop(); return true }
      // Registration can render the row one frame before the naming controls leave the shelf.
      if (form?.isConnected) return false
      const slot = document.querySelector<HTMLElement>('.nv-work-threads section[data-here=true]')
      if (slot?.dataset.project !== project.root) return false
      const visible = (selector: string) => Array.from(slot.querySelectorAll(selector))
        .find(node => node.getClientRects().length)
      const title = visible('.nv-threads-title .nv-place-text strong')
      const badge = visible('.nv-threads-title .nv-shelf-cover')
      if (!title || !badge) return false
      const dest = origin(badge)
      if (!dest.width || !dest.height) return false
      const name = origin(title)
      const radius = parseFloat(getComputedStyle(badge).borderTopLeftRadius) || 0
      // Let the name leave the field before its right edge travels across the text.
      const release = {borderColor:'transparent', boxShadow:'none'}
      const resting = {
        ...release, transform:fitBox(dest,box), backgroundColor:'var(--nv-accent)',
        borderRadius:radius * box.width / dest.width + 'px / ' + radius * box.height / dest.height + 'px',
      }
      track.draw(mark, [
        {transform:'scale(1.025)',easing:easing.out},
        {...release,transform:'scale(1)',backgroundColor:'var(--nv-surface)',offset:.18,easing:easing.in},
        {backgroundColor:'var(--nv-surface)',offset:.45},
        {...resting,opacity:1,offset:.72}, {...resting,opacity:0},
      ], duration.expand, 'linear')
      track.draw(badge,[{opacity:0},{opacity:0,offset:.65},{opacity:1}],duration.expand,'linear')
      landTitle(track, caption, text, title, name, duration.expand)
      return true
    })
    track.endAfter(duration.pan + duration.lift)
    return
  }

  const cover = layer('nv-room-out', origin(start))
  const photo = start.querySelector('img')
  if (photo) {
    const still = layer('nv-room-photo', origin(photo))
    still.append(photo.cloneNode())
    track.cleanup(() => still.remove())
    track.draw(still, [{opacity:1},{opacity:0,transform:'scale(1.015)'}],duration.reveal,easing.out)
  }
  const lampCard = start.querySelector<HTMLElement>('.sq-agent')
  const seat = lampCard?.offsetWidth ? origin(lampCard) : undefined
  if (seat && lamp) lamp(seat)
  const land = seat && !lamp ? liftLamp(seat, track) : undefined
  const desk = layer('nv-project-paper', box)
  const caption = layer('nv-project-title', text)
  caption.textContent = project.title
  caption.style.lineHeight = text.height+'px'
  track.cleanup(() => {cover.remove();desk.remove();caption.remove()})
  track.draw(cover, [{opacity:1},{opacity:1,offset:.25},{opacity:0}], duration.pan)
  const time = duration.expand + duration.glide
  let named = false, unfolded = false, seated = !seat || !!lamp, opened = false
  track.untilReady(ms => {
    if (current() !== project.root) { track.stop(); return true }
    const room = document.querySelector<HTMLElement>('.nv-workspace > .nv-room:not([hidden]):not([data-covered])')
    if (!room) return false
    if (!opened) {
      opened = true
      openPaper(track, desk, room, cover, box, time)
      for (const part of document.querySelectorAll('.nv-side .nv-shelf, .nv-side .nv-handle .nv-mode')) {
        track.draw(part,[{opacity:0},{opacity:0,offset:.3},{opacity:1}],duration.settle,'linear')
      }
    }
    const frame = room.querySelector<HTMLIFrameElement>('.nv-sp-frame')
    if (!unfolded && frame) {
      const fan = frame.contentDocument?.querySelector<HTMLElement>('.hs-fan')
      if (fan?.offsetWidth) {
        unfolded = true
        const at = frameBox(frame, fan)
        fan.style.setProperty('--fan-x', (box.left + box.width / 2 - at.left) + 'px')
        fan.style.setProperty('--fan-y', (box.top + box.height / 2 - at.top) + 'px')
        fan.style.setProperty('--fan-delay', Math.max(0, duration.hint - ms) + 'ms')
      }
    }
    const editor = seated ? undefined : document.querySelector<HTMLElement>('.nv-chat .nv-compose,.nv-chat .nv-chat-welcome,.nv-side .nv-mode[data-action=chat]')
    if (!seated && seat && editor?.offsetWidth) {
      seated = true
      land?.(editor)
    }
    const title = frame?.contentDocument?.querySelector<HTMLElement>('.eh-title') ??
      frame?.contentDocument?.querySelector<HTMLElement>('.hall-title')
    if (!named && frame && title?.offsetWidth && ms > duration.shift) {
      named = true
      landTitle(track, caption, text, title, frameBox(frame, title), duration.pan)
    }
    if (ms >= time && !named) track.draw(caption,[{opacity:1},{opacity:0}],duration.fade,easing.out)
    return ms >= time || (unfolded && seated && named)
  })
  track.endAfter(time + duration.blink)
}
