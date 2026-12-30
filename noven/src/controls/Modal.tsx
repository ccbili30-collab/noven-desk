import { useCallback, useLayoutEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import { Button } from './Button.tsx'
import { Icon } from './icons/index.tsx'
import { animateOriginClose, animateOriginOpen } from './motion/spatial-motion.ts'
import { useModalLayer } from './useModalLayer.ts'
import css from './Modal.module.css'

interface ModalBaseProps {
  open: boolean
  busy?: boolean
  onClose: () => void
  title: string
  description?: string
  children?: ReactNode
  footer?: ReactNode
  className?: string
  contentClassName?: string
  shortcutModal?: string
  backdropBlur?: boolean
}

type ModalProps = ModalBaseProps & (
  | { headless: true; closeLabel?: never }
  | { headless?: false; closeLabel: string }
)

/**
 * Render a centered, body-portaled modal over a blurred page mask.
 * @param props.busy - retain a visible dialog and its error area while an operation cannot be interrupted.
 * @param props.open - whether the dialog is showing.
 * @param props.onClose - application close command, Escape, or mask click; while a menu is open inside the
 * dialog, Escape belongs to that menu first.
 * @param props.title - dialog heading (aria-label in every mode).
 * @param props.closeLabel - localized accessible close-button label.
 * @param props.description - optional supporting sentence under the title.
 * @param props.children - dialog body; mark its initial-focus control with
 * data-modal-autofocus instead of React autoFocus to preserve return focus.
 * @param props.footer - action row (Cancel / Create).
 * @param props.contentClassName - optional class for a scrollable content region.
 * @param props.backdropBlur - disable when the caller already blurs the page; defaults to true.
 * @param props.shortcutModal - command scope allowed by shortcut owners; unnamed
 * dialogs block application commands unless their owner allows the "other" scope.
 * @param props.headless - render children directly in the card (no default
 * header/close/body chrome); mask, card, Escape, and aria-label remain.
 * @returns null when closed; otherwise the overlay tree.
 */
export function Modal({
  open, busy = false, onClose, title, closeLabel, description, children, footer, className, contentClassName,
  headless = false, backdropBlur = true, shortcutModal,
}: ModalProps) {
  const dialog = useRef<HTMLDivElement>(null)
  const maskRef = useRef<HTMLDivElement>(null)
  const closingRef = useRef(false)
  const cancelCloseRef = useRef<(() => void) | undefined>(undefined)

  useLayoutEffect(() => {
    cancelCloseRef.current?.()
    cancelCloseRef.current = undefined
    closingRef.current = false
    if (!open) return
    const cancelOpen = animateOriginOpen(dialog.current, undefined, { maskEl: maskRef.current })
    return () => {
      cancelOpen()
      cancelCloseRef.current?.()
    }
  }, [open])

  useLayoutEffect(() => {
    if (!busy) return
    cancelCloseRef.current?.()
    closingRef.current = false
    cancelCloseRef.current = undefined
  }, [busy])

  const requestClose = useCallback(() => {
    if (busy || closingRef.current) return
    closingRef.current = true
    cancelCloseRef.current = animateOriginClose(dialog.current, undefined, () => {
      const cancel = cancelCloseRef.current
      closingRef.current = false
      cancelCloseRef.current = undefined
      onClose()
      // A caller may reject a dismissal. A retained form must not stay transparent.
      if (cancel) requestAnimationFrame(cancel)
    }, { maskEl: maskRef.current })
  }, [busy, onClose])

  useModalLayer(dialog, open, requestClose)

  if (!open) return null

  return createPortal((
    <div className={css.root} role="presentation">
      <div ref={maskRef} className={css.mask} style={backdropBlur ? undefined : { backdropFilter: 'none' }} aria-hidden="true" onClick={requestClose} />
      <div
        ref={dialog}
        tabIndex={-1}
        data-shortcut-modal={shortcutModal}
        className={clsx(css.dialog, className)}
        role="dialog"
        aria-modal="true"
        aria-busy={busy || undefined}
        aria-label={title}
      >
        {headless
          ? children
          : (
            <>
              <div className={clsx(css.content, contentClassName)}>
                <div className={css.header}>
                  <h2 className={css.title} title={title}>{title}</h2>
                  <Button variant="plain" className={css.close} aria-label={closeLabel} disabled={busy} onClick={requestClose}>
                    <Icon name="x" />
                  </Button>
                </div>
                {(description||children!=null)&&<div className={css.body}>
                  {description && <p className={css.description}>{description}</p>}
                  {children}
                </div>}
              </div>
              {footer !== undefined && <div className={css.footer}>{footer}</div>}
            </>
          )}
      </div>
    </div>
  ), document.body)
}
