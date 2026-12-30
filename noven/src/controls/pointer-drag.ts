interface PointerStart {
  currentTarget: EventTarget
  target: EventTarget
  pointerId: number
  clientX: number
  clientY: number
  preventDefault(): void
}

interface Lift {
  grab(): boolean
  move(x: number, y: number): void
  release(x: number, y: number): void
  cancel(): void
  /** Release any temporary hit-test surface, even below the threshold. */
  end?(): void
}

/** Every desk object uses the same four-pixel threshold and cancellation rules.
 * Only suppress the click synthesized after a drag, never the next press. */
export function startLift(e: PointerStart, lift: Lift) {
  const anchor = e.currentTarget as HTMLElement
  const { pointerId, clientX: x, clientY: y } = e
  const listeners = new AbortController()
  const { signal } = listeners
  const options = { capture: true, signal }
  let held = false
  e.preventDefault()
  // A fast first move can already be inside the embedded desk, whose events
  // never bubble to this window. Capture at the press, but lift only on motion.
  const grip = e.target instanceof Element ? e.target : anchor
  try { grip.setPointerCapture(pointerId) } catch { /* Synthetic or already released pointer. */ }
  function finish(event?: Event) {
    if (event instanceof PointerEvent && event.pointerId !== pointerId) return
    if (signal.aborted) return
    listeners.abort()
    if (grip.hasPointerCapture(pointerId)) grip.releasePointerCapture(pointerId)
    lift.end?.()
    if (!held) return
    if (event instanceof PointerEvent && event.type === 'pointerup') lift.release(event.clientX, event.clientY)
    else lift.cancel()
  }
  window.addEventListener('pointermove', event => {
    if (event.pointerId !== pointerId) return
    if (!held) {
      if (Math.hypot(event.clientX - x, event.clientY - y) < 4 || !lift.grab()) return
      held = true
      anchor.focus({preventScroll:true})
      const clicks = new AbortController()
      const capture = { capture:true, once:true, signal:clicks.signal }
      window.addEventListener('click', click => {
        clicks.abort()
        if (click.detail > 0) { click.preventDefault(); click.stopPropagation() }
      }, capture)
      window.addEventListener('pointerdown', () => clicks.abort(), capture)
      window.addEventListener('blur', () => clicks.abort(), { signal:clicks.signal })
    }
    lift.move(event.clientX, event.clientY)
  }, options)
  window.addEventListener('pointerup', finish, options)
  window.addEventListener('pointercancel', finish, options)
  grip.addEventListener('lostpointercapture', finish, options)
  window.addEventListener('blur', finish, {signal})
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && held && !event.isComposing) {
      event.preventDefault()
      event.stopPropagation()
      finish()
    }
  }, options)
  return () => finish()
}
