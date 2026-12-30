import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import {
  createDomTextSearchHighlights,
  findDomTextSearchRanges,
} from '../../controls/search/dom-text-search-highlights.ts'
import { isTextSearchQueryTooLarge } from '../../controls/search/text-match-ranges.ts'
import {ActionButton} from '../ui/Actions.tsx'
import { Input } from '../ui/primitives.tsx'
import { words as t } from './words.ts'

const paint = createDomTextSearchHighlights({ match: 'nv-find-match', active: 'nv-find-current' })
const ceiling = 2000

/** Search visible prose, including highlighted code. Ranges leave the underlying selection and copy target intact. */
export function FindBar({
  column,
  detach,
  close,
  more,
  partial,
}: {
  column: RefObject<HTMLElement>
  detach: RefObject<() => void>
  close(): void
  more(): void
  partial: boolean
}) {
  const [query, edit] = useState('')
  const [count, update] = useState('')
  const step = useRef<(delta: number) => void>()
  const bar = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => bar.current?.querySelector('input')?.focus(), [])
  useLayoutEffect(() => {
    const root = column.current
    const viewport = root?.parentElement
    if (!root || !viewport || !query.trim() || isTextSearchQueryTooLarge(query)) {
      update(isTextSearchQueryTooLarge(query) ? t.tooLongFind : '')
      return
    }
    let ranges: Range[] = []
    let index = 0
    const owner = {}
    function show(scroll: boolean) {
      const range = ranges[index]
      paint.setActive(owner, range)
      update(range ? index + 1 + '/' + ranges.length + (ranges.length >= ceiling ? '+' : '') : t.noHits)
      if (!scroll || !range || !viewport) return
      const rect = range.getBoundingClientRect()
      const visible = viewport.getBoundingClientRect()
      detach.current?.()
      if (rect.top < visible.top + 12 || rect.bottom > visible.bottom - 12) {
        viewport.scrollTop += rect.top - visible.top - viewport.clientHeight / 2
      }
      const horizontal = range.startContainer.parentElement?.closest('pre, .nv-prose-table')
      if (horizontal && horizontal.scrollWidth > horizontal.clientWidth) {
        const area = horizontal.getBoundingClientRect()
        if (rect.left < area.left || rect.right > area.right)
          horizontal.scrollLeft += rect.left - area.left - horizontal.clientWidth / 2
      }
    }
    function matches(initial = false) {
      if (!root) return
      const previous = ranges[index]
      const node = previous?.startContainer
      const offset = previous?.startOffset
      ranges = findDomTextSearchRanges(root, query, {
        joinedTextSelector: 'p, pre, li, td, th, h1, h2, h3, h4, h5, h6',
        rejectElement: (el) => !el.closest('.nv-reply-body') || !!el.closest('button[aria-label],.nv-chat-attachment'),
        reuse: ranges,
        maxRanges: ceiling,
        matchOptions: { foldSearchVariants: true },
      })
      const kept = ranges.findIndex((r) => r.startContainer === node && r.startOffset === offset)
      index = kept >= 0 ? kept : Math.max(0, Math.min(index, ranges.length - 1))
      paint.setMatches(owner, ranges)
      show(initial || (!previous && ranges.length > 0))
    }
    step.current = (delta) => {
      if (!ranges.length) return
      index = (index + delta + ranges.length) % ranges.length
      show(true)
    }
    matches(true)
    let timer: number | undefined
    const observer = new MutationObserver(() => {
      if (timer !== undefined) return
      timer = window.setTimeout(() => {
        timer = undefined
        matches()
      }, 120)
    })
    observer.observe(root, { childList: true, subtree: true, characterData: true })
    return () => {
      observer.disconnect()
      clearTimeout(timer)
      step.current = undefined
      paint.clear(owner)
    }
  }, [column, query, detach])
  return (
    <div className="nv-chat-find" ref={bar}>
      <Input
        aria-label={t.find}
        placeholder={partial ? t.findHere : t.find}
        value={query}
        onChange={(event) => {
          edit(event.target.value)
          if (event.target.value.trim()) more()
        }}
        onKeyDown={(event) => {
          if (!['Enter','ArrowUp','ArrowDown'].includes(event.key) || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
          event.preventDefault()
          step.current?.(event.shiftKey || event.key==='ArrowUp' ? -1 : 1)
        }}
      />
      <small role="status">{count}</small>
      <ActionButton action="previousHit" hit={24} onClick={()=>step.current?.(-1)}/>
      <ActionButton action="nextHit" hit={24} onClick={()=>step.current?.(1)}/>
      <ActionButton action="endFind" hit={24} onClick={close}/>
    </div>
  )
}
