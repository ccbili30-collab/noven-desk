import { useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'
import { animateOriginOpen, animateOriginClose } from '../../controls/motion/spatial-motion.ts'
import { duration } from '../../controls/motion/timing.ts'
import { startLift } from '../../controls/pointer-drag.ts'
import { saved, stash } from './memory.ts'

type Place = { x:number; y:number; width:number; height:number }
type Part = 'card' | 'corner'
const clamp = (value:number, max:number, min=0) => Math.max(min, Math.min(max, value))

function stored(key: string, card: HTMLElement): Place {
  const style = getComputedStyle(card)
  try {
    const data = JSON.parse(saved(key) || 'null')
    if (data && [data.x, data.y, data.width, data.height].every(Number.isFinite)) return {
      x:clamp(data.x,1), y:clamp(data.y,1), width:clamp(data.width,960,368), height:clamp(data.height,1500,parseFloat(style.getPropertyValue('--nv-floating-min-height'))),
    }
  } catch { /* Invalid preferences don't prevent opening a conversation. */ }
  const value = (key:string) => parseFloat(style.getPropertyValue('--card-' + key))
  return {x:value('x'), y:value('y'), width:value('w'), height:value('h')}
}

/** Proportions refer only to the free space on the desk, never to the navigation.
 * Changing the window size constrains the rendering without writing a new preference.
 * A pointer move only touches geometry, not the transcript or its subscribers. */
export function useDeskCard(frame:RefObject<HTMLElement>, key:string, active:boolean, folded:boolean) {
  const abort = useRef<() => void>()
  const current = useRef<Place>()
  const animation = useRef<() => void>()
  const previous = useRef(folded)
  function paint(place:Place, commit=false) {
    const card = frame.current
    if (!card) return
    const {x,y,width,height} = place
    card.style.setProperty('--card-x', String(x))
    card.style.setProperty('--card-y', String(y))
    card.style.setProperty('--card-w', width+'px')
    card.style.setProperty('--card-h', height+'px')
    if (commit) {
      card.toggleAttribute('data-left-corner', x>.5)
      card.toggleAttribute('data-top-corner', y>.5)
      current.current = place
    }
  }
  // Fold the outline toward the same anchor. No scaling or replay of text.
  function origin(card: HTMLElement) {
    const rect = card.getBoundingClientRect()
    const style = getComputedStyle(card)
    const width = Math.min(rect.width,parseFloat(style.getPropertyValue('--sticker-width')))
    const height = parseFloat(style.getPropertyValue('--nv-bar-height'))
    const {x,y} = current.current ?? stored(key,card)
    const gap = (side:string) => (parseFloat(style.getPropertyValue('--nv-paper-'+side)) || 0)
      - parseFloat(style.getPropertyValue('--card-'+side))
    const shift = gap('top')*(1-y)-gap('bottom')*y
    return { width, height, radius:parseFloat(style.borderTopLeftRadius),
      left:rect.left+(rect.width-width)*x, top:rect.top+(rect.height-height)*y+shift }
  }
  function tuck(done:()=>void) {
    const card = frame.current
    if (!card || !active || folded) return
    animation.current?.()
    const target = origin(card)
    animation.current = animateOriginClose(card,target,done,{startRadius:target.radius,duration:duration.fast})
  }
  useLayoutEffect(() => {
    const card = frame.current
    const shouldOpen = previous.current && !folded
    previous.current = folded
    if (!active || !card) return
    paint(stored(key,card),true)
    if (shouldOpen) {
      const target = origin(card)
      animation.current = animateOriginOpen(card,target,{endRadius:target.radius,duration:duration.switch})
    }
    return () => {
      abort.current?.()
      abort.current = undefined
      animation.current?.()
      animation.current = undefined
    }
  }, [key,active,folded])
  function measure(part:Part) {
    const card = frame.current
    const desk = card?.parentElement
    if (!card || !desk) return
    const box = card.getBoundingClientRect()
    const bounds = desk.getBoundingClientRect()
    const style = getComputedStyle(card)
    const inset = (side:string) => parseFloat(style.getPropertyValue('--card-'+side))
    const edge = inset('edge'), start = inset('top')
    const w = bounds.width-edge*2, h = bounds.height-edge*2-start-inset('bottom')
    const left = box.left - bounds.left - edge, top = box.top - bounds.top - edge - start
    const initial = current.current ?? stored(key,card)
    const fromLeft = initial.x > .5, fromTop = initial.y > .5
    function offset(value:number, space:number, fallback:number) {
      return space > 0 ? clamp(value / space,1) : fallback
    }
    return (dx:number, dy:number, commit:boolean) => {
      let next:Place
      if (part === 'card') {
        next = {...initial, x:offset(left+dx,w-box.width,initial.x), y:offset(top+dy,h-box.height,initial.y)}
      } else {
        const right = left + box.width, bottom = top + box.height
        const width = clamp(box.width + (fromLeft ? -dx : dx), Math.min(960,fromLeft?right:w-left),368)
        const height = clamp(box.height+(fromTop ? -dy : dy), Math.min(1500,fromTop?bottom:h-top),parseFloat(style.getPropertyValue('--nv-floating-min-height')))
        next = {width,height, x:offset(fromLeft?right-width:left,w-width,initial.x),
          y:offset(fromTop?bottom-height:top,h-height,initial.y)}
      }
      paint(next,commit)
      if (commit) stash(key,JSON.stringify(next))
    }
  }
  function drag(part:Part, e:PointerEvent) {
    if (!active || e.button !== 0 || !e.isPrimary) return
    const move=measure(part)
    if (!move) return
    const {clientX, clientY} = e
    abort.current?.()
    const release = () => frame.current?.removeAttribute('data-dragging')
    abort.current = startLift(e, {
      grab() { frame.current?.setAttribute('data-dragging',part); return true },
      move(x,y) { move(x-clientX,y-clientY,false) },
      release(x,y) { move(x-clientX,y-clientY,true); release() },
      cancel() { if (current.current) paint(current.current); release() },
    })
  }
  function nudge(part:Part, e:KeyboardEvent) {
    if (e.target !== e.currentTarget || !active || e.altKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return
    const step = e.shiftKey ? 1 : 16
    const x = e.key==='ArrowLeft'?-step:e.key==='ArrowRight'?step:0
    const y = e.key==='ArrowUp'?-step:e.key==='ArrowDown'?step:0
    if (!x && !y) return
    e.preventDefault()
    e.stopPropagation()
    measure(part)?.(x,y,true)
  }
  return {drag,nudge,tuck}
}
