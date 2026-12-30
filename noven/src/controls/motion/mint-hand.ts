/** A small, local drawing surface for each free tip. Touching silhouettes share one
 * alpha field and one rim. Never allocate a bitmap the size of the workspace. */
import { duration } from './timing.ts'
import type { Contact } from './work-motion.ts'
const wing = () => ({ x: 0, y: 0, u: 0, v: 0 })
export function hand(at: Contact) {
  return {
    ...at,
    angle: 0,
    vx: 0,
    vy: 0,
    a: wing(),
    b: wing(),
    pressure: 0,
    dp: 0,
    scale: 1,
    wake: [] as Contact[]
  }
}
type Hand = ReturnType<typeof hand>
export function flex(d: Hand, at: Contact, pressure: number, elapsed: number) {
  const dt = Math.min(0.05, Math.max(0.008, elapsed))
  const vx = (at.x - d.x) / dt,
    vy = (at.y - d.y) / dt
  const dx = ((d.vx - vx) * 0.012) / dt - vx,
    dy = ((d.vy - vy) * 0.012) / dt - vy
  Object.assign(d, at, { vx, vy })
  const speed = Math.hypot(dx, dy)
  for (let left = dt; left > 0; left -= 0.004) {
    const h = Math.min(0.004, left)
    d.dp += ((pressure - d.pressure) * 34 * 34 - 35 * d.dp) * h
    d.pressure += h * d.dp
    for (const t of [d.a, d.b]) {
      const force = 1 - ((t === d.a ? dx : dy) / Math.max(850, speed)) * 0.33
      const f = ((pressure ? 0.008 : 0.0055) * force) / (1 + speed / 1050),
        k = t === d.a ? 34 : 29
      t.u += ((dx * f - t.x) * k * k - k * t.u) * h
      t.v += ((dy * f - t.y) * k * k - k * t.v) * h
      t.x += t.u * h
      t.y += t.v * h
    }
  }
}
// 尖端固定，两翼与内凹面分别受力
type Outline = Pick<CanvasRenderingContext2D, 'moveTo' | 'bezierCurveTo' | 'quadraticCurveTo' | 'closePath'>
function outline(ctx: Outline, d: Hand) {
  // Preserve the arrow's notch even if an entire monitor is crossed in a few frames.
  const wingOffset = (v: number) => (v < 0 ? 2.65 * Math.tanh(v / 2.65) : 4 * Math.tanh(v / 4))
  const a = { x: wingOffset(d.a.x), y: wingOffset(d.a.y) }
  const b = { x: wingOffset(d.b.x), y: wingOffset(d.b.y) }
  const p = d.pressure
  const x = 11.8 + a.x - 1.65 * p,
    y = 4.5 + a.y * 0.8 - 0.92 * p,
    u = 4.5 + b.x * 0.8 - 0.92 * p,
    v = 11.8 + b.y - 1.65 * p
  const cx = 7.65 + (a.x + b.x) * 0.29 - 2 * p,
    cy = 7.65 + (a.y + b.y) * 0.29 - 2 * p
  ctx.moveTo(0.1, 2.7)
  ctx.bezierCurveTo(-0.55, 0.5, 0.5, -0.55, 2.7, 0.1)
  ctx.quadraticCurveTo(6 + a.x * 0.15, 1 + a.y * 0.19 - p, x - 1.6, y - 1.85)
  ctx.bezierCurveTo(x + 0.7, y - 1.1, x + 0.4, y + 1.3, x - 1.65, y + 1.8)
  ctx.bezierCurveTo(cx + 0.25, cy - 0.9, cx - 0.9, cy + 0.25, u + 1.8, v - 1.65)
  ctx.bezierCurveTo(u + 1.3, v + 0.4, u - 1.1, v + 0.7, u - 1.85, v - 1.6)
  ctx.quadraticCurveTo(1 + b.x * 0.19 - p, 6 + b.y * 0.15, 0.1, 2.7)
  ctx.closePath()
}

// The resting send mark and the moving tip are two poses of the same silhouette.
export const handPivot = 5.5
export const sendOutline = (() => {
  const parts: string[] = []
  outline({
    moveTo: (...v) => parts.push('M' + v.join(' ')),
    bezierCurveTo: (...v) => parts.push('C' + v.join(' ')),
    quadraticCurveTo: (...v) => parts.push('Q' + v.join(' ')),
    closePath: () => parts.push('Z')
  }, hand({ x: 0, y: 0 }))
  return parts.join('')
})()

function shape(ctx: CanvasRenderingContext2D, d: Hand) {
  ctx.save()
  ctx.translate(d.x, d.y)
  if (d.angle) {
    ctx.translate(handPivot, handPivot)
    ctx.rotate(d.angle)
    ctx.translate(-handPivot, -handPivot)
  }
  ctx.scale(d.scale, d.scale)
  ctx.beginPath()
  outline(ctx, d)
  ctx.fill()
  ctx.restore()
}
// Sample the same time-indexed path as the grip, including at low frame rates.
// Distance limits the drawing surface. Time limits how long a stopped tip can leave a trace.
export function wakeAt(path: readonly Contact[], progress: number, ms: number, rest = 0) {
  const points: Contact[] = []
  let length = 0
  for (let j = 0; j <= 14; j++) {
    const f = Math.min(1, Math.max(0, progress + (rest - (duration.fade * j) / 14) / ms)) * (path.length - 1)
    const i = Math.min(path.length - 2, Math.floor(f))
    const a = path[i]!,
      b = path[i + 1]!
    const p = { x: a.x + (b.x - a.x) * (f - i), y: a.y + (b.y - a.y) * (f - i) }
    const prev = points.at(-1)
    if (prev) {
      const dx = p.x - prev.x,
        dy = p.y - prev.y
      const step = Math.hypot(dx, dy)
      if (step < 0.5) continue
      if (step + length >= 116) {
        const ratio = (116 - length) / step
        points.push({ x: prev.x + ratio * dx, y: prev.y + ratio * dy })
        length = 116
        break
      }
      length += step
    }
    points.push(p)
    if (!f) break
  }
  return length > 17 ? points : []
}

function trace(ctx: CanvasRenderingContext2D, d: Hand, ink: string) {
  const points = d.wake
  if (!points.length) return
  const end = points.at(-1)!
  const speed = Math.min(1, Math.max(0, (Math.hypot(end.x - d.x, end.y - d.y) - 17) / 74))
  ctx.save()
  ctx.strokeStyle = ink
  ctx.lineCap = 'butt'
  const ghost = hand(d)
  for (let j = points.length - 1; j > 0; j--) {
    const a = points[j]!,
      b = points[j - 1]!
    const weight = 1 - (j - 0.5) / points.length
    ctx.globalAlpha = speed * weight * 0.24
    ctx.lineWidth = (1 + weight * 5) * d.scale
    ctx.beginPath()
    ctx.moveTo(a.x + 5, a.y + 5)
    ctx.lineTo(b.x + 5, b.y + 5)
    ctx.stroke()
    if (
      j === Math.ceil((points.length - 1) * 0.32) ||
      j === Math.ceil((points.length - 1) * 0.68)
    ) {
      Object.assign(ghost, a, { scale: d.scale * (0.6 + 0.35 * weight) })
      ctx.globalAlpha = speed * weight * 0.55
      shape(ctx, ghost)
    }
  }
  ctx.restore()
}
export function drawHands(node: HTMLElement, hands: Hand[]) {
  const doc = node.ownerDocument,
    style = getComputedStyle(node)
  const ink = style.color,
    edge = style.borderTopColor
  const layers = hands.map(() => {
    const canvas = doc.createElement('canvas')
    node.append(canvas)
    return canvas.getContext('2d', { willReadFrequently: true })!
  })
  const S = 4
  return () => {
    const main = hands[0]!
    const groups: Hand[][] = []
    for (const d of hands) {
      const group = groups.find((g) => Math.hypot(d.x - g[0]!.x, d.y - g[0]!.y) < 22)
      if (group) group.push(d)
      else groups.push([d])
    }
    layers.forEach((ctx, i) => {
      const c = ctx.canvas,
        group = groups[i]
      c.hidden = !group
      if (!group) return
      // Keep the water-drop fusion mask small even on a long parallel throw.
      const bounds = group.length === 1 ? [...group, ...group[0]!.wake] : group
      const left = Math.floor(Math.min(...bounds.map((d) => d.x))) - 5
      const top = Math.floor(Math.min(...bounds.map((d) => d.y))) - 5
      const width = Math.ceil(Math.max(...bounds.map((d) => d.x))) - left + 22
      const height = Math.ceil(Math.max(...bounds.map((d) => d.y))) - top + 22
      if (c.width !== width * S || c.height !== height * S) {
        c.width = width * S
        c.height = height * S
      }
      c.style.left = left - main.x + 3 + 'px'
      c.style.top = top - main.y + 3 + 'px'
      c.style.width = width + 'px'
      c.style.height = height + 'px'
      ctx.setTransform(S, 0, 0, S, -left * S, -top * S)
      ctx.clearRect(left, top, width, height)
      ctx.fillStyle = ink
      if (group.length === 1) {
        trace(ctx, group[0]!, ink)
        shape(ctx, group[0]!)
        ctx.strokeStyle = edge
        ctx.lineWidth = 1.65
        ctx.stroke()
        ctx.fill()
        return
      }
      // Threshold a shared blurred mask, then tint the interior separately from the rim.
      ctx.filter = 'blur(' + S * 0.88 + 'px)'
      group.forEach((d) => shape(ctx, d))
      ctx.filter = 'none'
      const image = ctx.getImageData(0, 0, c.width, c.height)
      const data = image.data
      const color = (value: string) => {
        ctx.fillStyle = value
        ctx.fillRect(left, top, 1, 1)
        return ctx.getImageData(1, 1, 1, 1).data
      }
      const fill = color(ink),
        rim = color(edge)
      for (let j = 0; j < data.length; j += 4) {
        const a = data[j + 3]!,
          t = Math.min(1, Math.max(0, (a - 94) / 35))
        for (let n = 0; n < 3; n++) data[j + n] = rim[n]! + (fill[n]! - rim[n]!) * t
        data[j + 3] = (a - 24) * 10
      }
      ctx.putImageData(image, 0, 0)
    })
  }
}
