/**
 * panel-ghost — clones the outgoing `.nv-page` into a fixed overlay right
 * before a panel switch, then lets the real unmount happen underneath while
 * the clone drifts out. React swaps panels in one frame, so without this the
 * old page never gets an exit; the ghost turns that hard cut into a crossfade.
 * @module noven-shell/client/panel-ghost
 */

import { duration } from '../controls/motion/timing.ts'

/** Called only when leaving a visible page. An inert copy must never
 * compete with a live control for a label, focus or an input event. */
export function capturePanelGhost(): void {
  document.querySelector('.nv-ghost')?.remove()
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const page = document.querySelector<HTMLElement>('#root .nv-page')
  if (page === null || page.classList.contains('nv-create-page')) return
  const rect = page.getBoundingClientRect()
  if (rect.width === 0 || rect.height === 0) return

  const ghost = document.createElement('div')
  ghost.className = 'nv-ghost'
  ghost.inert = true
  ghost.setAttribute('aria-hidden', 'true')
  ghost.style.cssText = `position:fixed;left:${rect.left}px;top:${rect.top}px;` +
    `width:${rect.width}px;height:${rect.height}px;overflow:hidden;pointer-events:none;`
  const clone = page.cloneNode(true) as HTMLElement
  clone.style.height = `${rect.height}px`
  clone.style.viewTransitionName = 'none'
  ghost.append(clone)
  document.body.append(ghost)
  clone.scrollTop = page.scrollTop
  // Inner scroll regions do not clone: a stale to-top snapshot over a
  // mid-scroll pane reads as a jump when the ghost drops. The cloned tree
  // keeps the live order, so index-for-index copies carry every offset.
  const live = page.querySelectorAll<HTMLElement>('*')
  const frozen = clone.querySelectorAll<HTMLElement>('*')
  live.forEach((element, index) => {
    const copy = frozen[index]
    copy?.removeAttribute('id')
    if (copy && (element.scrollTop !== 0 || element.scrollLeft !== 0)) {
      copy.scrollTop = element.scrollTop
      copy.scrollLeft = element.scrollLeft
    }
  })
  // Guarantee removal even when the window goes into the background.
  requestAnimationFrame(() => ghost.classList.add('nv-ghost-out'))
  ghost.addEventListener('transitionend', event => { if (event.target === ghost) ghost.remove() })
  window.setTimeout(() => ghost.remove(), duration.expand + duration.fast)
}
