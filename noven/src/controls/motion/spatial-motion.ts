/**
 * Noven Unified Spatial Motion Hub (Single Source of Truth).
 * Implements the X / Y / Z 3-Axis Spatial Continuity Law:
 * - Y-axis: vertical navigation (sidebar, settings nav)
 * - X-axis: horizontal tabs (canvas tabs, segmented controls)
 * - Z-axis: depth morphs (origin trigger -> modal, card -> detail preview)
 * - True-radius clip-path interpolation (no scale+999px circle-to-square snap)
 * - Global prefers-reduced-motion respect
 */
import { useLayoutEffect, useRef, useState, type RefObject } from 'react'

import { duration as SPATIAL_DUR, easing } from './timing.ts'
const SPATIAL_EASE = easing.out
const SPATIAL_EASE_EXIT = easing.in

/** Screen bounds and corner radius captured before opening a detail view. */
export interface OriginSnapshot {
  readonly top: number
  readonly left: number
  readonly width: number
  readonly height: number
  readonly radius: number
}

const originRegistry = new Map<string, OriginSnapshot>()

/**
 * Check the current display preference when starting a transition.
 * @returns True when the browser requests less motion.
 */
export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/**
 * Record an element's exact viewport rect before a Z-axis morph transition.
 * @param key Identifier shared by the opening control and the detail panel.
 * @param el Element participating in the transition.
 * @param radius Corner radius of the source in pixels.
 */
export function recordOriginRect(key: string, el: HTMLElement | null, radius = 14): void {
  if (el === null) return
  const r = el.getBoundingClientRect()
  if (r.width <= 0 || r.height <= 0) return
  originRegistry.set(key, {
    top: r.top,
    left: r.left,
    width: r.width,
    height: r.height,
    radius,
  })
}

/**
 * Read the last recorded origin snapshot (retained for symmetric close).
 * @param key Identifier shared by the opening control and the detail panel.
 * @returns Last recorded source geometry or undefined when no capture exists.
 */
export function getOriginRect(key: string): OriginSnapshot | undefined {
  return originRegistry.get(key)
}

/**
 * Measure the first visible element matching selector as an OriginSnapshot.
 * @param selector Selector for the original control in the current document.
 * @returns A visible matching element's geometry, if one can be measured.
 */
export function measureSelectorOrigin(selector: string): OriginSnapshot | undefined {
  if (typeof document === 'undefined') return undefined
  const list = document.querySelectorAll<HTMLElement>(selector)
  for (const el of list) {
    const r = el.getBoundingClientRect()
    if (r.width > 0 && r.height > 0) {
      const radius = Math.min(20, Math.round(Math.min(r.width, r.height) / 2))
      return { top: r.top, left: r.left, width: r.width, height: r.height, radius }
    }
  }
  return undefined
}

/**
 * Compute GPU clip-path inset(T R B L round Rpx) relative to a target panel's rect.
 * @param panelEl Panel whose visible region expands or contracts.
 * @param origin Captured source rectangle and corner radius.
 * @returns A rounded inset relative to the panel, or undefined for unusable bounds.
 */
export function computeOriginInset(panelEl: HTMLElement, origin: OriginSnapshot): string | undefined {
  const m = panelEl.getBoundingClientRect()
  if (m.width <= 0 || m.height <= 0) return undefined
  const w = Math.min(m.width, Math.max(24, origin.width))
  const h = Math.min(m.height, Math.max(24, origin.height))
  const top = Math.max(0, Math.min(m.height - h, origin.top - m.top))
  const left = Math.max(0, Math.min(m.width - w, origin.left - m.left))
  const right = Math.max(0, m.width - left - w)
  const bottom = Math.max(0, m.height - top - h)
  return `inset(${top}px ${right}px ${bottom}px ${left}px round ${origin.radius}px)`
}

/**
 * Z-axis true-radius origin morph open (GPU clip-path, zero text stretching).
 * @param panelEl Panel whose visible region expands or contracts.
 * @param origin Captured source rectangle and corner radius.
 * @param opts Optional timing, corner radius and backdrop element.
 * @returns Cleanup for the opening transition.
 */
export function animateOriginOpen(
  panelEl: HTMLElement | null,
  origin: OriginSnapshot | undefined,
  opts?: { readonly endRadius?: number; readonly duration?: number; readonly maskEl?: HTMLElement | null },
): () => void {
  if (panelEl === null || typeof panelEl.animate !== 'function' || prefersReducedMotion()) return () => {}
  const endRadius = opts?.endRadius ?? 16
  const duration = opts?.duration ?? SPATIAL_DUR.scene
  const maskAnim = opts?.maskEl !== undefined && opts.maskEl !== null && typeof opts.maskEl.animate === 'function'
    ? opts.maskEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: SPATIAL_DUR.ui, easing: SPATIAL_EASE })
    : undefined
  const startInset = origin !== undefined ? computeOriginInset(panelEl, origin) : undefined
  const anim = startInset !== undefined
    ? panelEl.animate([
      { clipPath: startInset, opacity: 0.88 },
      { clipPath: `inset(0px 0px 0px 0px round ${endRadius}px)`, opacity: 1 },
    ], { duration, easing: SPATIAL_EASE })
    : panelEl.animate([
      { opacity: 0, transform: 'translateY(8px) scale(0.96)' },
      { opacity: 1, transform: 'none' },
    ], { duration: SPATIAL_DUR.ui, easing: SPATIAL_EASE })
  return () => {
    anim.cancel()
    maskAnim?.cancel()
  }
}

/**
 * Z-axis symmetric faster close back into the origin rect, invoking onDone on finish or cancel.
 * @param panelEl Panel whose visible region expands or contracts.
 * @param origin Captured source rectangle and corner radius.
 * @param onDone Called when the closing transition finishes or is cancelled.
 * @param opts Optional timing, corner radius and backdrop element.
 * @returns Cleanup for the closing transition.
 */
export function animateOriginClose(
  panelEl: HTMLElement | null,
  origin: OriginSnapshot | undefined,
  onDone: () => void,
  opts?: { readonly startRadius?: number; readonly duration?: number; readonly maskEl?: HTMLElement | null },
): () => void {
  if (panelEl === null || typeof panelEl.animate !== 'function' || prefersReducedMotion()) {
    onDone()
    return () => {}
  }
  let settled = false
  const finish = (): void => {
    if (settled) return
    settled = true
    onDone()
  }
  const startRadius = opts?.startRadius ?? 16
  const duration = opts?.duration ?? SPATIAL_DUR.ui
  const maskAnim = opts?.maskEl !== undefined && opts.maskEl !== null && typeof opts.maskEl.animate === 'function'
    ? opts.maskEl.animate([{ opacity: 1 }, { opacity: 0 }], { duration: SPATIAL_DUR.fast, easing: SPATIAL_EASE_EXIT, fill: 'forwards' })
    : undefined
  const endInset = origin !== undefined ? computeOriginInset(panelEl, origin) : undefined
  const anim = endInset !== undefined
    ? panelEl.animate([
      { clipPath: `inset(0px 0px 0px 0px round ${startRadius}px)`, opacity: 1 },
      { clipPath: endInset, opacity: 0.2 },
    ], { duration, easing: SPATIAL_EASE, fill: 'forwards' })
    : panelEl.animate([
      { opacity: 1, transform: 'none' },
      { opacity: 0, transform: 'translateY(6px) scale(0.97)' },
    ], { duration: SPATIAL_DUR.fast, easing: SPATIAL_EASE_EXIT, fill: 'forwards' })
  anim.onfinish = finish
  anim.oncancel = finish
  return () => {
    settled = true
    anim.cancel()
    maskAnim?.cancel()
  }
}

/**
 * Origin-aware popover / menu entrance (used globally by MenuSurface).
 * @param el Element participating in the transition.
 */
export function animatePopoverEnter(el: HTMLElement | null): void {
  if (el === null || typeof el.animate !== 'function' || prefersReducedMotion()) return
  el.animate([
    { opacity: 0, transform: 'scale(0.96) translateY(-4px)' },
    { opacity: 1, transform: 'none' },
  ], { duration: SPATIAL_DUR.fast, easing: SPATIAL_EASE })
}

/**
 * Measure and slide an active highlight pill along the Y axis inside a nav list.
 * @param listRef Container holding the selectable controls.
 * @param activeKey Identity of the selected control.
 * @param count Number of controls that can affect the measured layout.
 * @param activeSelector Selector for the active control within the container.
 * @returns Position and dimensions for the indicator behind the selected tab.
 */
export function useSlidingPill(
  listRef: RefObject<HTMLElement | null>,
  activeKey: string | undefined,
  count: number,
  activeSelector = 'button[aria-current="true"]',
): { readonly top: number; readonly height: number; readonly ready: boolean } {
  const [pill, setPill] = useState({ top: 0, height: 38, ready: false })
  useLayoutEffect(() => {
    const list = listRef.current
    if (list === null) return
    const measure = (): void => {
      const btn = list.querySelector<HTMLElement>(activeSelector)
      if (btn === null) return
      setPill(prev => prev.top === btn.offsetTop && prev.height === btn.offsetHeight && prev.ready
        ? prev
        : { top: btn.offsetTop, height: btn.offsetHeight, ready: true })
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(list)
    return () => { observer.disconnect() }
  }, [listRef, activeKey, count, activeSelector])
  return pill
}

/**
 * Track directional movement synchronously during render (zero 1-frame lag).
 * @param activeIdx Current position in the ordered list.
 * @returns The direction of travel between consecutive selected indices.
 */
export function useAxisDirection(activeIdx: number): 'forward' | 'backward' {
  const stateRef = useRef<{ idx: number; dir: 'forward' | 'backward' }>({ idx: activeIdx, dir: 'forward' })
  if (activeIdx !== stateRef.current.idx) {
    stateRef.current = {
      idx: activeIdx,
      dir: activeIdx > stateRef.current.idx ? 'forward' : 'backward',
    }
  }
  return stateRef.current.dir
}
