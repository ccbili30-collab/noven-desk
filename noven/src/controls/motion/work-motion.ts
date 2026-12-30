/**
 * [设计意图] 让人看见助手如何施力，同时保留自己的鼠标。纸面姿态和指针接触点来自同一条运动轨迹。
 * 尺寸变化要重排文字，所以两者在同一轮布局更新位置。只为可见对象做有限次采样。
 * 不能派发输入事件或等待画面写入。以后优化绘制方式时仍需逐帧核对握点、让位与落定。
 */
import { duration, motionPreference } from './timing.ts'
import { poseTip,type TipPose } from './work-glyph.ts'
import { drawHands, flex, hand, wakeAt } from './mint-hand.ts'

export type Sheet = { left: number; top: number; width: number; height: number }
export type Contact = { x: number; y: number }
export const workTime = duration.switch + duration.place + duration.snap
export const contactTime = duration.switch / workTime

/** A translated paper flexes along its travel axis. Resize reflows at the fixed corner. */
export function paperGesture(from: Sheet, to: Sheet, sizing: boolean, yielding: boolean) {
  const dx = to.left - from.left,
    dy = to.top - from.top
  const dw = to.width - from.width,
    dh = to.height - from.height
  const distance = Math.hypot(dx, dy)
  const range = Math.min(1, distance / Math.max(1, from.width * 0.8))
  const tilt = -Math.sign(dx) * range
  const horizontal = Math.abs(dx) >= Math.abs(dy)
  const poses: { paper: Keyframe; at: Contact; offset: number }[] = []
  const count = 36
  for (let j = 0; j <= count; j++) {
    const time = j / count
    const clamp = (x: number) => Math.max(0, Math.min(1, x))
    const smooth = (x: number) => x * x * (3 - 2 * x)
    const phase = clamp((time - contactTime - (yielding ? 0.02 : 0.07)) / 0.5)
    const travel = smooth(phase)
    const press = Math.sin(Math.PI * clamp((time - contactTime + 0.034) / 0.115))
    const flight = Math.sin(Math.PI * travel)
    const impact = clamp((time - contactTime - 0.57) / 0.175)
    const settle = Math.sin(impact * Math.PI * 1.65) * (1 - impact)
    const pull = yielding ? 0 : range * flight * (sizing ? 0.56 : 1)
    const lift = -pull * 15
    const scale = sizing || yielding ? 1 : 1 - press * 0.021 + pull * 0.007
    const sx = scale + (horizontal ? 0.053 : -0.024) * pull + (sizing ? 0 : 0.032) * settle
    const sy = scale + (horizontal ? -0.024 : 0.053) * pull - (sizing ? 0 : 0.05) * settle
    const angle = yielding ? 0 : tilt * (flight * 2.4 - settle * 0.6) * (sizing ? 0.35 : 1)
    const left = from.left + dx * travel,
      top = from.top + dy * travel + lift
    const width = from.width + dw * (travel + settle * 0.043),
      height = from.height + dh * (travel + settle * 0.043)
    const x = sizing ? width / 2 - 5 : -width * 0.145
    const y = sizing ? height / 2 - 5 : -height * 0.09
    const rad = (angle * Math.PI) / 180
    const at = {
      x: left + width / 2 + x * sx * Math.cos(rad) - y * sy * Math.sin(rad),
      y: top + height / 2 + x * sx * Math.sin(rad) + y * sy * Math.cos(rad)
    }
    const paper = {
      left: left + 'px',
      top: top + 'px',
      width: width + 'px',
      height: height + 'px',
      offset: time,
      transform: 'rotate(' + angle + 'deg) scale(' + sx + ',' + sy + ')'
    }
    poses.push({ paper, at, offset: time })
  }
  return poses
}

/** If this display lacks an animation engine the ordinary, static update remains authoritative. */
export function workFrames(
  node: HTMLElement,
  frames: Keyframe[],
  options: KeyframeAnimationOptions
) {
  if (motionPreference().matches || document.hidden || node.ownerDocument.hidden) return
  try {
    return node.animate(frames, options)
  } catch {
    return
  }
}
// Both the inspection layer and the embedded desk use the same window coordinates
// for the handoff. Paper poses themselves remain in local, scroll-relative units.
const lastContact = new WeakMap<Document, Contact & { tile: string | undefined }>()
export function pointOfContact(): Contact | undefined {
  const at = lastContact.get(document)
  return at && { x: at.x, y: at.y }
}
export function seedContact(at: Contact) {
  lastContact.set(document, { x: at.x, y: at.y, tile: undefined })
}
export function lastPaper() {
  return lastContact.get(document)?.tile
}
export function forgetContact() {
  lastContact.delete(document)
}
export type Route = {
  tile?: string
  at: Contact
  /** End of a visible text selection, in the same coordinates as the first character. */
  sweep?: Contact
  path?: ReturnType<typeof paperGesture> | undefined
}
const mix = (a: Contact, b: Contact, u: number) => ({
  x: a.x + (b.x - a.x) * u,
  y: a.y + (b.y - a.y) * u
})
function smooth(t: number) {
  const u = Math.max(0, Math.min(1, t))
  return u * u * (3 - 2 * u)
}
// A document owns one resting pointer. Animated gestures replace it for exactly their lifetime.
const gestures = new Set<HTMLElement>()
let retained: Contact | undefined
let rest: HTMLElement | undefined
let pose: TipPose = 'arrow'

/** @param next Current instrument, independent of ongoing travel and the real mouse. */
export function contactPose(next:TipPose='arrow') {
  if (pose===next)return
  pose=next
  for(const node of gestures) {
    if(node.classList.contains('nv-assistant-cursor'))poseTip(node,pose)
  }
  const tip=rest?.firstElementChild
  if(tip instanceof HTMLElement)poseTip(tip,pose)
}
function syncRest() {
  if (!retained || gestures.size || document.hidden) {
    rest?.remove()
    rest = undefined
    return
  }
  const at = pointOfContact() ?? retained
  const x = Math.min(innerWidth - 22,Math.max(2,at.x))
  const y = Math.min(innerHeight - 22,Math.max(2,at.y))
  if (!rest) {
    rest = document.createElement('div')
    rest.className = 'nv-work-presence nv-walk-hand'
    rest.dataset.resting = 'true'
    rest.dataset.parked = ''
    rest.setAttribute('aria-hidden','true')
    document.body.append(rest)
    const tip = document.createElement('span')
    tip.className = 'nv-assistant-cursor'
    rest.append(tip)
    drawHands(tip,[hand({ x, y })])()
    poseTip(tip,pose)
  }
  const tip = rest.firstElementChild
  if (tip instanceof HTMLElement) {
    tip.style.left = x-3+'px'
    tip.style.top = y-3+'px'
  }
}

/** @param at Fallback when no verified object is on screen, or undefined when this visit ends. */
export function retainContact(at?: Contact) {
  retained = at
  syncRest()
}

/** @param node A single gesture or a group of simultaneous hands. @returns Release without losing the last screen position. */
export function occupyContact(node: HTMLElement) {
  gestures.add(node)
  if(node.classList.contains('nv-assistant-cursor'))poseTip(node,pose)
  syncRest()
  return () => {
    node.remove()
    if (gestures.delete(node)) syncRest()
  }
}

export function workPointer(surface: HTMLElement, routes: Route[], approach:number=duration.switch) {
  const doc = surface.ownerDocument
  if (!routes.length || motionPreference().matches || doc.hidden || document.hidden) return
  const node = doc.createElement('span')
  node.className = 'nv-assistant-cursor'
  node.setAttribute('aria-hidden', 'true')
  const area = surface.getBoundingClientRect(),
    frame = doc.defaultView?.frameElement?.getBoundingClientRect()
  const ox = area.left + (frame?.left ?? 0),
    oy = area.top + (frame?.top ?? 0)
  const old = lastContact.get(document),
    first = routes[0]!.at
  const start = old
    ? { x: old.x - ox, y: old.y - oy }
    : first
  const poses = routes.map(({ at, path, sweep }) =>
    Array.from({ length: 37 }, (_, i) => {
      const t = i / 36
      if (t >= contactTime) return sweep
        ? mix(at, sweep, smooth((t * workTime - duration.switch) / duration.place))
        : path?.[i]?.at ?? at
      const u = smooth(t / contactTime)
      const p = mix(start, at, u)
      p.y -= Math.sin(u * Math.PI) * Math.min(16, Math.hypot(at.x - start.x, at.y - start.y) * 0.12)
      return p
    })
  )
  const main = poses[0]!
  for (const route of poses.slice(1))
    for (let i = 0; i <= 36; i++) {
      // Join only after the paper is down. Ease the first few pixels out of the tail.
      const u = Math.min(smooth(i / 8), smooth((36 - i) / 8))
      const base = { x: main[i]!.x + 4, y: main[i]!.y + 4 }
      const target = route[i]!
      // Keep two samples near the shared edge, even across a wide monitor.
      const reach = Math.min(1, 14 / Math.max(1, Math.hypot(target.x - base.x, target.y - base.y)))
      const distance =
        u < 0.24 ? (reach * u) / 0.24 : reach + (1 - reach) * smooth((u - 0.24) / 0.76)
      route[i] = mix(base, target, distance)
    }
  surface.append(node)
  const hands = routes.map(() => hand(start))
  const draw = drawHands(node, hands)
  const movement=workTime * approach / duration.switch
  const motion = workFrames(
    node,
    main.map((p) => ({ left: p.x - 3 + 'px', top: p.y - 3 + 'px' })),
    { duration: movement, fill: 'both' }
  )
  if (!motion) {
    node.remove()
    return
  }
  const release = occupyContact(node)
  let id = 0,
    previous = 0
  const paint = (progress: number) => {
    const time = progress * movement
    const f = progress * 36,
      i = Math.min(35, Math.floor(f))
    const pressure = Math.sin(
      Math.PI * Math.min(1, Math.max(0, (progress - contactTime + 0.034) / 0.115))
    )
    poses.forEach((route, n) => {
      const at = mix(route[i]!, route[i + 1]!, f - i)
      const h = hands[n]!
      h.wake = wakeAt(route, progress, movement)
      flex(h, at, pressure, (time - previous) / 1000)
      if (n)
        h.scale = 0.8 * Math.min(1, Math.hypot(at.x - hands[0]!.x - 4, at.y - hands[0]!.y - 4) / 9)
    })
    previous = time
    lastContact.set(document, { tile: routes[0]!.tile, x: hands[0]!.x + ox, y: hands[0]!.y + oy })
    draw()
  }
  const clear = () => {
    cancelAnimationFrame(id)
    motion.cancel()
    release()
  }
  const tick = () => {
    if (!node.isConnected || doc.hidden || document.hidden || motionPreference().matches) {
      clear()
      return
    }
    const t = motion.effect?.getComputedTiming().progress ?? 0
    if (t * movement !== previous || !previous) paint(t)
    if (t < 1) id = requestAnimationFrame(tick)
  }
  tick()
  return clear
}
