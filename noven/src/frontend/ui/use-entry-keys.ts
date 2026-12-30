import { type RefObject, useLayoutEffect } from 'react'
import { observeComposition } from '../../controls/keyboard-composition.ts'

/** An inline name owns the closing keystroke of a composition and keeps focus during workspace search. */
export function useEntryKeys(root: RefObject<HTMLElement>) {
  useLayoutEffect(() => {
    const host = root.current
    if (!host) return
    const composition = observeComposition(host.ownerDocument)
    const guard = (event: KeyboardEvent) => {
      const composing = composition.guards(event)
      if ((event.key === 'Enter' || event.key === 'Escape') && (composing || event.repeat)) {
        if (!event.isComposing) event.preventDefault()
        event.stopPropagation()
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    host.addEventListener('keydown', guard, true)
    return () => {
      host.removeEventListener('keydown', guard, true)
      composition.dispose()
    }
  }, [root])
}
