import { duration, easing, motionPreference } from './timing.ts'
import { workFrames } from './work-motion.ts'

export function faceReveal(x: number, y: number) {
  const radius = Math.max(x, 1 - x, y, 1 - y) * Math.SQRT2 * 100
  const origin = x * 100 + '% ' + y * 100 + '%'
  // Radius is expressed in percent of the normalized diagonal, including wide strips.
  return [0, 0.44, 1].map((k) => ({ clipPath: 'circle(' + radius * k + '% at ' + origin + ')' }))
}

const traces = new WeakMap<HTMLElement, () => void>()
export function clearFinish(node: HTMLElement) {
  traces.get(node)?.()
}

/** Light never owns the paper. An inspection, new operation or loss of visibility cuts it short. */
export function workFinish(
  node: HTMLElement,
  kind: 'face' | 'paper' | 'line' | 'trial',
  delay = 0
) {
  clearFinish(node)
  const doc = node.ownerDocument
  const preference = motionPreference()
  if (!node.isConnected || doc.hidden || document.hidden || preference.matches) return
  const light = doc.createElement('span')
  light.className = 'nv-work-finish'
  light.dataset.finish = kind
  light.inert = true
  light.setAttribute('aria-hidden', 'true')
  if (kind === 'trial' || kind === 'face') light.append(doc.createElement('span'))
  if (kind !== 'line') node.append(light)
  const life = new AbortController()
  const options = { capture: true, signal: life.signal }
  const beam = light.firstElementChild as HTMLElement | null
  const sweep =
    beam &&
    workFrames(
      beam,
      [
        { transform: 'translateX(-62%)', opacity: 0 },
        { opacity: 1, offset: 0.28 },
        { transform: 'translateX(62%)', opacity: 0 }
      ],
      { duration: duration.pan, delay, easing: easing.standard, fill: 'backwards' }
    )
  const glow =
    kind === 'line'
      ? workFrames(
          node,
          [
            { backgroundColor: 'transparent' },
            {
              backgroundColor: 'color-mix(in srgb, var(--nv-accent) 24%, transparent)',
              offset: 0.12
            },
            { backgroundColor: 'transparent' }
          ],
          { duration: duration.beam, delay }
        )
      : workFrames(
          light,
          [
            { opacity: 0 },
            { opacity: 1, offset: 0.1 },
            { opacity: 0.55, offset: 0.42 },
            { opacity: 0 }
          ],
          { duration: kind === 'face' ? duration.mist : duration.beam, delay, fill: 'backwards' }
        )
  function clear() {
    if (life.signal.aborted) return
    life.abort()
    traces.delete(node)
    glow?.cancel()
    sweep?.cancel()
    light.remove()
  }
  if (!glow) {
    clear()
    return
  }
  traces.set(node, clear)
  glow.finished.then(clear, clear)
  preference.addEventListener('change', clear, options)
  doc.addEventListener('visibilitychange', clear, options)
  doc.addEventListener('pointerdown', clear, options)
  doc.addEventListener('scroll', clear, options)
  doc.addEventListener('keydown', clear, options)
  return clear
}
