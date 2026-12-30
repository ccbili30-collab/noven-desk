/**
 * Weak scroll cues. Every scroller in the shell loses its track and gutter;
 * while one is actually being moved the controller paints a 2px thumb beside
 * it — only for local vertical ranges long enough to be dragged — and fades it
 * out again. Nothing is drawn while nothing moves.
 * @module noven-shell/client/scroll-cues
 */
import { useEffect } from 'react'

const CUE_CLASS = 'nv-scroll-cue'
const RANGE_MIN = 320
const HEIGHT_MIN = 80
const THUMB_MIN = 28
const FADE_MS = 900
const MAX_CUES = 2

/** Fixed-position placement of one cue for a scroller state. */
export interface CueGeometry {
  /** Viewport top of the thumb, in CSS pixels. */
  readonly top: number
  /** Thumb height, in CSS pixels. */
  readonly height: number
  /** Viewport left of the 2px thumb, in CSS pixels. */
  readonly left: number
}

/**
 * Place a cue against a scroller's border box.
 * @param box - Scroller border box in viewport coordinates.
 * @param scrollTop - Current vertical offset.
 * @param scrollHeight - Full content height.
 * @param clientHeight - Visible height.
 * @returns Thumb top, height, and left for the fixed overlay.
 */
export function cueGeometry(
  box: { readonly top: number; readonly height: number; readonly right: number },
  scrollTop: number,
  scrollHeight: number,
  clientHeight: number,
): CueGeometry {
  const content = Math.max(1, scrollHeight)
  const visible = Math.max(1, Math.min(clientHeight, content))
  const height = Math.max(THUMB_MIN, Math.round(box.height * (visible / content)))
  const range = Math.max(1, scrollHeight - clientHeight)
  const ratio = Math.min(1, Math.max(0, scrollTop / range))
  return {
    top: box.top + Math.round(ratio * Math.max(0, box.height - height)),
    height: Math.min(height, Math.round(box.height)),
    left: box.right - 4,
  }
}

function cueColor(target: HTMLElement) {
  const match = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/u.exec(getComputedStyle(target).color)
  if (match === null) return 'color-mix(in srgb, var(--nv-primary-text) 32%, transparent)'
  // Rebuild the measured text color without its alpha, then mix to 32%.
  const channels = [match[1], match[2], match[3]].map(part => String(Number(part) / 255)).join(' ')
  return `color-mix(in srgb, color(srgb ${channels}) 32%, transparent)`
}

/**
 * Mount the one scroll affordance the product keeps: a thumb that exists only
 * while a long local vertical scroller moves.
 * @returns No DOM of its own; a fixed host element is appended to `body`.
 */
export function ScrollCueEffects(): null {
  useEffect(() => {
    if (typeof document === 'undefined') return
    const host = document.createElement('div')
    host.className = 'nv-scroll-cue-host'
    host.setAttribute('aria-hidden', 'true')
    document.body.append(host)
    const cues = new Map<Element, { el: HTMLElement; timer: number }>()

    const makeCue = (): HTMLElement => {
      const el = document.createElement('i')
      el.className = CUE_CLASS
      host.append(el)
      return el
    }

    const paint = (target: HTMLElement, el: HTMLElement): void => {
      const box = target.getBoundingClientRect()
      const geometry = cueGeometry({ top: box.top, height: box.height, right: box.right }, target.scrollTop, target.scrollHeight, target.clientHeight)
      el.style.top = `${String(geometry.top)}px`
      el.style.left = `${String(geometry.left)}px`
      el.style.height = `${String(geometry.height)}px`
      el.style.background = cueColor(target)
      el.dataset.on = ''
    }

    const onScroll = (event: Event): void => {
      const target = event.target
      if (!(target instanceof HTMLElement)) return
      if (target === document.documentElement || target === document.body) return
      // Menus and listboxes are short lived; a thumb there is noise.
      if (target.closest('[role="menu"], [role="listbox"]') !== null) return
      if (target.scrollHeight - target.clientHeight < RANGE_MIN) return
      if (target.clientHeight < HEIGHT_MIN) return
      let entry = cues.get(target)
      if (entry === undefined) {
        if (cues.size >= MAX_CUES) return
        entry = { el: makeCue(), timer: 0 }
        cues.set(target, entry)
      }
      window.clearTimeout(entry.timer)
      paint(target, entry.el)
      entry.timer = window.setTimeout(() => { entry?.el.removeAttribute('data-on') }, FADE_MS)
    }

    document.addEventListener('scroll', onScroll, { capture: true, passive: true })
    return () => {
      document.removeEventListener('scroll', onScroll, { capture: true })
      for (const entry of cues.values()) window.clearTimeout(entry.timer)
      cues.clear()
      host.remove()
    }
  }, [])
  return null
}
