import { duration, motionPreference } from './timing.ts'
import { drawHands, flex, hand, handPivot, wakeAt } from './mint-hand.ts'
import type { Contact } from './work-motion.ts'

/** Coordinates are relative to the studio, never the OS pointer. Only the host sees the send key. */
export type SendSeat = Contact & { left: number; top: number; right?: number; dock: boolean }
export type Passage =
  | { way: 'clear' }
  | { way: 'out' | 'in'; home: SendSeat; tip: Contact; at: number }

export function isSeat(value: unknown): value is SendSeat {
  if (!value || typeof value !== 'object') return false
  const p = value as Partial<SendSeat>
  return typeof p.dock === 'boolean' && (p.right===undefined || Number.isFinite(p.right)) && [p.x, p.y, p.left, p.top].every(Number.isFinite)
}

export function readyPoint(home: SendSeat): Contact {
  return {
    x: Math.max(8, home.right!==undefined ? home.right+42 : home.dock ? home.left - 42 : home.x - 48),
    y: Math.max(8, home.dock ? home.y - 62 : home.top - 46)
  }
}

export type Flight = Exclude<Passage, { way: 'clear' }>
export const stamp = () => performance.timeOrigin + performance.now()
const smooth = (u: number) => {
  const t = Math.min(1, Math.max(0, u))
  return t * t * (3 - 2 * t)
}
export function progress(f: Flight) {
  return Math.min(1, Math.max(0, (stamp() - f.at) / (f.way === 'out' ? duration.glide : duration.place)))
}

export function flightPoint(f: Flight, t: number) {
  const outgoing = f.way === 'out'
  const u = smooth(outgoing ? (t - 0.09) / 0.84 : (1 - t) / 0.94)
  const x = f.home.x - handPivot, y = f.home.y - handPivot
  const rise = Math.min(46, Math.hypot(f.tip.x - x, f.tip.y - y) * 0.18)
  return {
    x: x + (f.tip.x - x) * u,
    y: y + (f.tip.y - y) * u - Math.sin(u * Math.PI) * rise
  }
}

/** Draw above the real input only during the crossing. No per-frame window messages. */
export function flyHand(layer: HTMLElement, flight: Flight, locate: () => SendSeat | undefined) {
  const reduced = motionPreference()
  if (reduced.matches || document.hidden) return
  const out = flight.way === 'out'
  const path = () => Array.from({ length: 37 }, (_, i) => flightPoint(flight, i / 36))
  let route = out ? path() : undefined
  const body = hand(flightPoint(flight, 0))
  const node = document.createElement('span')
  node.dataset.studioFlight = flight.way
  node.setAttribute('aria-hidden', 'true')
  layer.append(node)
  const draw = drawHands(node, [body])
  let previous = performance.now()
  let frame = 0
  const close = () => {
    cancelAnimationFrame(frame)
    node.remove()
    reduced.removeEventListener('change', close)
    document.removeEventListener('visibilitychange', close)
  }
  const tick = () => {
    if (!node.isConnected || document.hidden || reduced.matches) return close()
    const now = performance.now()
    const t = progress(flight)
    const target = locate()
    if (!out) {
      if (!target) return close()
      flight.home = target
    } else if (target) {
      const tip = readyPoint(target)
      if (tip.x !== flight.tip.x || tip.y !== flight.tip.y) {
        flight.tip = tip
        route = path()
      }
    }
    const distance = out ? t : 1 - t
    const p = flightPoint(flight, t)
    flex(body, p, Math.sin(Math.PI * Math.min(1, distance / 0.32)), (now - previous) / 1000)
    previous = now
    body.angle = (Math.PI / 4) * (1 - smooth(distance / 0.59))
    const rest = out ? Math.max(0, stamp() - flight.at - duration.glide) : 0
    body.wake = wakeAt(route ?? path(), t, out ? duration.glide : duration.place, rest)
    node.style.transform = 'translate3d(' + (p.x - 3) + 'px,' + (p.y - 3) + 'px,0)'
    draw()
    if (t < 1 || (out && rest < duration.fade)) frame = requestAnimationFrame(tick)
    else if (!out) close()
  }
  reduced.addEventListener('change', close)
  document.addEventListener('visibilitychange', close)
  tick()
  return close
}
