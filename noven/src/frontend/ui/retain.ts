import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
const scrolls = new Map<string, number>()

/**
 * Keep a scroller's offset across unmounts: restored before paint when the
 * element remounts under the same key, recorded on every scroll.
 * @param ref - the scrolling element.
 * @param key - retention key (e.g. `${sessionId}|${tabKey}`); undefined disables retention.
 * @param ready - restore only once content is there (a snapshot rendered); defaults to true.
 */
export function useRetainedScroll(ref: RefObject<HTMLElement | null>, key: string | undefined, ready = true): void {
  const restored = useRef<string | undefined>(undefined)
  useLayoutEffect(() => {
    const el = ref.current
    if (el === null || key === undefined || !ready || restored.current === key) return
    restored.current = key
    const top = scrolls.get(key)
    if (top !== undefined) el.scrollTop = top
  }, [key, ready, ref])
  useEffect(() => {
    const el = ref.current
    if (el === null || key === undefined) return
    const record = (): void => { scrolls.set(key, el.scrollTop) }
    el.addEventListener('scroll', record, { passive: true })
    return () => { el.removeEventListener('scroll', record) }
  }, [key, ref])
}
