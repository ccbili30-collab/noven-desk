import { useLayoutEffect, useRef, useState } from 'react'
import {
  distanceFromBottom,
  geometryOf,
  hasMeasurableViewport,
  isModifiedScrollKey,
  nextFollowingEnd,
  readerGestureLeavesEnd,
  shouldShowJumpToLatest,
  type ScrollGeometry,
} from './autoscroll.ts'

/** [设计意图] 跟随末尾由人的滚动意图决定。换行、代码着色、打开键盘和输入框增高
 * 只改变尺寸，不能强迫读者回底。保留浏览器滚动锚定，不在空闲时安排任何帧。 */
export function useReading() {
  const viewport = useRef<HTMLDivElement>(null)
  const column = useRef<HTMLDivElement>(null)
  const [detached, showJump] = useState(false)
  const jump = useRef<() => void>(() => {})
  const detach = useRef<() => void>(() => {})
  useLayoutEffect(() => {
    const element = viewport.current
    const content = column.current
    if (!element || !content) return
    let following = true
    let previous: ScrollGeometry = geometryOf(element)
    const measure = () => {
      previous = geometryOf(element)
      showJump(shouldShowJumpToLatest(following, previous))
    }
    function layout() {
      if (!hasMeasurableViewport(element)) return
      if (following) element.scrollTop = element.scrollHeight
      measure()
    }
    jump.current = () => {
      following = true
      layout()
    }
    detach.current = () => {
      following = false
      measure()
    }
    const scroll = () => {
      if (!hasMeasurableViewport(element)) return
      const geometry = geometryOf(element)
      following = nextFollowingEnd({
        previous,
        geometry,
        following,
        previousDistanceFromEnd: distanceFromBottom(previous),
        programmatic: false,
        settling: false,
      })
      measure()
    }
    const wheel = (event: WheelEvent) => {
      if (readerGestureLeavesEnd({ kind: 'wheel', deltaY: event.deltaY, zoom: event.ctrlKey }, geometryOf(element)))
        following = false
    }
    const key = (event: KeyboardEvent) => {
      if (
        !isModifiedScrollKey(event) &&
        readerGestureLeavesEnd({ kind: 'key', key: event.key, shift: event.shiftKey }, geometryOf(element))
      )
        following = false
    }
    const observer = new ResizeObserver(layout)
    observer.observe(element)
    observer.observe(content)
    element.addEventListener('scroll', scroll, { passive: true })
    element.addEventListener('wheel', wheel, { passive: true })
    element.addEventListener('keydown', key)
    layout()
    return () => {
      observer.disconnect()
      element.removeEventListener('scroll', scroll)
      element.removeEventListener('wheel', wheel)
      element.removeEventListener('keydown', key)
    }
  }, [])
  return { viewport, column, detached, jump, detach }
}
