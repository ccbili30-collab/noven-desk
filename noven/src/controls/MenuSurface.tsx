/** Shared menu material and the macOS backing that lets Chromium blur transparent windows. */
import { forwardRef, useId, useLayoutEffect, useRef, type ComponentPropsWithoutRef, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import { animatePopoverEnter } from './motion/spatial-motion.ts'
import css from './MenuSurface.module.css'

/** Menu containers preserve native div props and refs. */
export interface MenuSurfaceProps extends ComponentPropsWithoutRef<'div'> {
  /** Match the shared compact menu's smaller outer radius. */
  compact?: boolean
  /** Portal the visible menu surface into document.body so ancestor overflow/stacking contexts cannot clip it. */
  portal?: boolean
}

/**
 * Paint a menu and, on native macOS, an opaque backing behind page content within its bounds.
 * CSS anchors keep each backing aligned during placement, resizing, and nested-menu movement. Web mirrors use only the menu material.
 * @param props - Div content and placement, and compact geometry.
 * @param ref - The visible menu div, excluding the non-interactive backing.
 * @returns Menu content plus a backing portal removed with the menu.
 */
export const MenuSurface = forwardRef<HTMLDivElement, MenuSurfaceProps>(function MenuSurface({
  compact = false, portal = false, className, style, children, ...props
}, ref) {
  const id = useId()
  const surfaceRef = useRef<HTMLDivElement | null>(null)
  const backingRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    // Nested React portals can insert the backing before its anchor. CSS anchor
    // positioning requires the anchor to precede the positioned element.
    // The portal ref is attached before layout effects run.
    document.body.appendChild(backingRef.current!)
    animatePopoverEnter(surfaceRef.current)
  }, [])
  const setRefs = (node: HTMLDivElement | null): void => {
    surfaceRef.current = node
    if (typeof ref === 'function') ref(node)
    else if (ref !== null) ref.current = node
  }
  const anchorStyle: CSSProperties & { '--nv-menu-anchor': string } = {
    '--nv-menu-anchor': `--nv-menu-${id.replaceAll(':', '')}`,
  }
  const surface = (
    <div {...props} ref={setRefs} data-menu-material="translucent"
      className={clsx(css.surface, compact && css.compact, className)} style={{ ...style, ...anchorStyle }}>
      <div aria-hidden="true" className={css.material} />
      {children}
    </div>
  )
  return <>
    {portal ? createPortal(surface, document.body) : surface}
    {createPortal(
      <div ref={backingRef} aria-hidden="true" data-menu-backing="" className={clsx(css.backing, compact && css.compact)}
        style={{ ...anchorStyle, visibility: style?.visibility }} />,
      document.body,
    )}
  </>
})
