import { Button } from './Button.tsx'
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './icons/index.tsx'
import css from './ImageLightbox.module.css'

/** Lightbox strings the owner resolves from its own locale namespace. */
export interface ImageLightboxLabels {
  /** Accessible name of the preview dialog. */
  dialog: string
  /** Accessible label of the close control. */
  close: string
}

/**
 * Document-level original-image preview opened by clicking a thumbnail.
 * Closes on Escape, backdrop press, or the close control, and restores focus
 * to the opener on unmount. Rendered through a body portal: an opener inside
 * a transformed or filtered ancestor would otherwise trap the fixed backdrop
 * in that ancestor's box instead of covering the viewport.
 *
 * @param props.src - the original image URL.
 * @param props.alt - the image's alt text.
 * @param props.labels - dialog and close-control strings.
 * @param props.action - optional navigation beside the close control: the
 * preview stays in the conversation, this opens the same file in the
 * product's own surface.
 * @param props.onClose - dismiss callback owned by the opener.
 * @returns the modal preview dialog.
 */
export function ImageLightbox({ src, alt, labels, action, onClose }: {
  src: string
  alt: string
  labels: ImageLightboxLabels
  action?: { readonly label: string; readonly onClick: () => void } | undefined
  onClose: () => void
}) {
  const closeRef = useRef<HTMLButtonElement | null>(null)
  const actionRef = useRef<HTMLButtonElement | null>(null)
  const restoreRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (actionRef.current !== null) actionRef.current.focus()
    else closeRef.current?.focus()
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape') { event.stopPropagation(); onClose() }
      if (event.key === 'Tab') {
        // Two controls share the trap; Tab keeps the keyboard inside it.
        event.preventDefault()
        const next = document.activeElement === actionRef.current ? closeRef.current : actionRef.current
        ;(next ?? closeRef.current)?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      restoreRef.current?.focus()
    }
  }, [onClose])

  return createPortal(
    <div
      className={css.backdrop}
      role="dialog"
      aria-modal="true"
      aria-label={labels.dialog}
    >
      <div className={css.mask} aria-hidden="true" onMouseDown={onClose} />
      <img className={css.image} src={src} alt={alt} />
      {action !== undefined && (
        <Button variant="plain" ref={actionRef} type="button" className={css.action} onClick={action.onClick}>
          {action.label}
        </Button>
      )}
      <Button variant="plain" ref={closeRef} type="button" className={css.close} aria-label={labels.close} onClick={onClose}>
        <Icon name="x" size={16} />
      </Button>
    </div>,
    document.body,
  )
}
