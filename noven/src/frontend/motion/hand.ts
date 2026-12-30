/**
 * [设计意图] 后排沿弧线翻到前面，前排只抬起。完整抽出与收回复用打磨过的两条路径。
 * 中途反向只改变时间方向，保留离手那一帧的位置、层次和角度。承载点击的牌框始终不动。
 * 调用者按需推进，返回 false 时无需为这张牌保留动画帧。
 */
type Clearance = { clearance: number; sideKick: number }
type Card = Clearance & {
  phase: 'in' | 'out' | 'drawing' | 'tucking'
  elapsed: number
  onTop: boolean
  raised: boolean
}

function create(): Card {
  return { phase: 'in', elapsed: 0, onTop: false, raised: false, clearance: 0, sideKick: 0 }
}

function lift(card: Card, spec: Clearance) {
  if (card.phase === 'in') {
    card.phase = 'drawing'
    card.elapsed = 0
    card.clearance = spec.clearance
    card.sideKick = spec.sideKick
    card.onTop = !spec.clearance
  }
  card.raised = true
}

function lower(card: Card) {
  if (card.phase === 'out') {
    card.phase = 'tucking'
    card.elapsed = 0
  }
  card.raised = false
}

function duration(card: Card) {
  if (card.phase === 'drawing') return card.clearance ? 250 : 170
  return card.clearance ? 230 : 160
}

const ease = (t: number, power: number) => 1 - Math.pow(1 - t, power)

function advance(card: Card, ms: number, reduced: boolean): boolean {
  if (card.phase === 'in' || card.phase === 'out') return false
  const draw = card.phase === 'drawing'
  const forward = draw === card.raised
  const end = duration(card)
  card.elapsed += forward ? ms : -ms
  if (reduced || (forward ? card.elapsed >= end : card.elapsed <= 0)) {
    card.phase = card.raised ? 'out' : 'in'
    card.onTop = card.raised
    return false
  }
  const crossed = ease(card.elapsed / end, 3.2) >= 0.48
  card.onTop = draw ? !card.clearance || crossed : !crossed
  return true
}

function pose(card: Card, angle: number) {
  const { clearance: gap, sideKick: side, phase } = card
  const y = gap ? -18 : -12
  const rotation = -angle * 0.48
  if (phase === 'in') return { dx: 0, dy: 0, drot: 0, sc: 1 }
  if (phase === 'out') return { dx: 0, dy: y, drot: rotation, sc: 1.032 }

  const t = card.elapsed / duration(card)
  const draw = phase === 'drawing'
  const lift = draw ? ease(t, gap ? 4 : 5) : 1 - ease(t, 4)
  const sc = 1 + 0.032 * lift
  if (!gap) return { dx: 0, dy: y * lift, drot: rotation * lift, sc }

  // Cubic Bézier weights. The return arc is deliberately shallower.
  const u = ease(t, 3.2)
  const v = 1 - u
  const a = 3 * v * v * u
  const b = 3 * v * u * u
  const turn = Math.sin(u * Math.PI) * Math.sign(side) * (draw ? 3.2 : 2.4)
  return {
    dx: side * (draw ? a * 1.15 + b * 0.28 : a * 0.4 + b * 0.9),
    dy: draw ? y * u ** 3 - gap * (a * 1.65 + b * 1.05) : y * v ** 3 - gap * (a * 1.02 + b * 1.12),
    drot: rotation * lift + turn,
    sc,
  }
}

export const hand = { create, lift, lower, advance, pose, settleMs: 140 } as const
