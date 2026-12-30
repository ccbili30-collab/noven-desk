import { cubicBezier } from 'motion'
import { duration, easing, motionPreference } from './timing.ts'

const phase = (value: number, from = 0, to = 1) => Math.max(0, Math.min(1, (value - from) / (to - from)))
export function interval(value: number, from: number, to: number) {
  const t = phase(value, from, to)
  return t * t * (3 - 2 * t)
}
const pulse = (value: number, from: number, to: number) => Math.sin(Math.PI * phase(value, from, to))
function curve(name: 'out' | 'spring') {
  const [x1, y1, x2, y2] = easing[name].slice(13, -1).split(',').map(Number)
  return cubicBezier(x1!, y1!, x2!, y2!)
}
const release = curve('out')
const spring = curve('spring')

/** One continuous contour until the neck closes. Rotate the coordinates, not the labels. */
export function splitOutline(width: number, height: number, t: number, vertical = false, gap = 8) {
  const w = vertical ? height : width
  const h = vertical ? width : height
  const radius = Math.min(vertical ? 19 : 12, h * .49, w * .2)
  const pinch = interval(t, .085, .52)
  const split = t >= .52
  const j = phase(t, .52, 1)
  const relax = release(j)
  const stretch = phase(j, 0, .95)
  const seam = gap / 2 * (.64 * release(stretch) + .36 * spring(stretch)) + Math.min(4, gap * .45) * pulse(j, 0, .75)
  const a = w / 2 - seam
  const d = h / 2
  const m = (1 - relax) * pinch
  const b = a - Math.min(d * .47, radius) * m
  const k = Math.min(radius * pinch, d * .62)
  const depth = pinch * d
  const bend = Math.min(depth - k, Math.max(4, d * .4)) * m
  const run = k + Math.min(14, d * .32) * m
  const r = radius
  let shape = ''
  for (const reverse of [false, true]) {
    function point(command: string, ...values: number[]) {
      shape += command
      for (let i = 0; i < values.length; i += 2) {
        const x = vertical ? values[i + 1]! : values[i]!
        const y = vertical ? values[i]! : values[i + 1]!
        shape += (reverse ? width - x : x).toFixed(2) + ' ' + (reverse ? height - y : y).toFixed(2) + ' '
      }
    }
    point(reverse && !split ? 'L' : 'M', a, depth)
    point('C', b + (a - b) * .18, depth, b, k + bend, b, k)
    point('C', b, k * .32, b - k * .34, 0, b - run, 0)
    point('L', r, 0)
    point('C', r * .39, 0, 0, r * .39, 0, r)
    point('L', 0, h - r)
    point('C', 0, h - r * .39, r * .39, h, r, h)
    point('L', b - run, h)
    point('C', b - k * .34, h, b, h - k * .32, b, h - k)
    point('C', b, h - k - bend, b + (a - b) * .18, h - depth, a, h - depth)
    if (split) shape += 'Z'
  }
  return split ? shape : shape + 'Z'
}

/** Drive paint only. The last drawn value, including a partial drag, starts the next move. */
export function splitDriver(draw: (value: number) => void, initial = 0) {
  const reduced = motionPreference()
  let value = initial, to = initial, frame = 0
  function stop() {
    cancelAnimationFrame(frame)
    frame = 0
  }
  function seek(next: number) {
    stop()
    to = value = phase(next)
    draw(value)
  }
  function finish() {
    if (reduced.matches && frame) seek(to)
  }
  function move(next: number, ms: number = duration.expand) {
    if (to === next && frame) return
    stop()
    const start = value
    const length = Math.abs(next - start) * ms
    if (reduced.matches || length < 1) return seek(next)
    to = next
    const at = performance.now()
    const tick = (now: number) => {
      const t = phase((now - at) / length)
      if (t >= 1) return seek(next)
      value = start + (next - start) * t
      frame = requestAnimationFrame(tick)
      draw(value)
    }
    frame = requestAnimationFrame(tick)
  }
  reduced.addEventListener('change', finish)
  return { move, seek, get value() { return value }, dispose() {
    stop()
    reduced.removeEventListener('change', finish)
  } }
}

/** The shared backing changes outline without resizing either hit area. */
export function paintSplit(sheet: HTMLElement, width: number, height: number, t: number, vertical: boolean) {
  const squash = pulse(t, 0, .43), rebound = pulse(t, .39, .93)
  const c = sheet.style
  c.clipPath = t === 0 ? '' : 'path("' + splitOutline(width, height, t, vertical, vertical ? 10 : 8) + '")'
  c.transform = t === 0 || t === 1 ? '' : `scale(${1 - .024 * squash + .013 * rebound}, ${1 - .065 * squash + .026 * rebound})`
  c.setProperty('--light-start', (41 + 40 * interval(t, .10, .80)) + '%')
  c.setProperty('--glint', String(1 - .42 * interval(t, .19, .8)))
}

/** Preserve native button clicks and keyboard activation. Only a deliberate pull takes capture. */
export function bindPull(
  button: HTMLElement, vertical: boolean,
  drag: (progress: number) => void, settle: (open: boolean) => void,
) {
  const events = new AbortController()
  const { signal } = events
  const host = button.ownerDocument.defaultView!
  let down: PointerEvent | undefined, gesture: AbortController | undefined
  let pulled = false, suppress = false
  function distance(e: PointerEvent) {
    return Math.abs(vertical ? e.clientY - down!.clientY : e.clientX - down!.clientX)
  }
  // Travel starts at the gesture threshold. A press or a few pixels of jitter is still a click.
  const threshold = 5
  const progress = (e: PointerEvent) => phase((distance(e) - threshold) / 84)
  function release() {
    const id = down?.pointerId
    down = undefined
    gesture?.abort()
    gesture = undefined
    if (id !== undefined && button.hasPointerCapture(id)) button.releasePointerCapture(id)
  }
  function cancel() {
    if (!down) return
    release()
    suppress = true
    if (pulled) settle(false)
  }
  button.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button || down || e.defaultPrevented) return
    suppress = pulled = false
    down = e
    gesture = new AbortController()
    const options = { signal: gesture.signal }
    host.addEventListener('pointermove', move, options)
    host.addEventListener('pointerup', up, options)
    button.addEventListener('lostpointercapture', cancel, options)
    host.addEventListener('pointercancel', ev => { if (down?.pointerId === ev.pointerId) cancel() }, options)
    host.addEventListener('keydown', ev => { if (ev.key === 'Escape') cancel() }, options)
    host.addEventListener('blur', cancel, options)
    host.addEventListener('pagehide', cancel, options)
  }, { signal })
  function move(e: PointerEvent) {
    if (down?.pointerId !== e.pointerId) return
    if (!(e.buttons & 1) || !button.isConnected) return cancel()
    if (!pulled && distance(e) <= threshold) return
    if (!pulled) button.setPointerCapture(e.pointerId)
    pulled = true
    drag(progress(e))
  }
  function up(e: PointerEvent) {
    if (e.pointerId !== down?.pointerId) return
    const open = pulled && button.isConnected && distance(e) >= 31
    release()
    suppress = pulled
    if (pulled) settle(open)
  }
  button.addEventListener('click', e => {
    if (!suppress || !e.detail) return
    e.stopImmediatePropagation()
    e.preventDefault()
    suppress = false
  }, { capture: true, signal })
  return () => { release(); events.abort() }
}
