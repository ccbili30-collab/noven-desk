import { useEffect, useState } from 'react'
import { duration } from '../../controls/motion/timing.ts'
import { Tooltip } from './primitives.tsx'

type Hover = { target: HTMLElement; delay: number; key: number }

/** One pair of listeners for the desk. Moving an object between the floating
 * and pinned layers must not destroy a playing document or remount its tools. */
export function NativeHints({doc}:{doc:Document}){
  const [current,set]=useState<Hover>()
  useEffect(()=>{
    let key=0
    const abort=new AbortController()
    const options={capture:true,signal:abort.signal}
    function clear(){set(undefined)}
    function enter(event:PointerEvent|FocusEvent){
      const node=(event.target as Element|null)?.closest?.<HTMLElement>('[data-hint="true"]:enabled')
      if(!node||node.contains(event.relatedTarget as Node|null))return
      const pointer='buttons' in event
      if(pointer?(event.buttons||event.pointerType==='touch'):!node.matches(':focus-visible'))return
      set({target:node,key:++key,delay:pointer?duration.hint:0})
    }
    function leave(event:PointerEvent|FocusEvent){
      const node=(event.target as Element|null)?.closest?.<HTMLElement>('[data-hint="true"]')
      if(node&&!node.contains(event.relatedTarget as Node|null))set(prev=>prev?.target===node?undefined:prev)
    }
    doc.addEventListener('pointerover',enter,options)
    doc.addEventListener('focusin',enter,options)
    doc.addEventListener('pointerout',leave,options)
    doc.addEventListener('focusout',leave,options)
    doc.addEventListener('pointerdown',clear,options)
    doc.addEventListener('click',clear,options)
    doc.addEventListener('keydown',event=>{if(event.key==='Escape')clear()},options)
    doc.addEventListener('scroll',clear,options)
    doc.defaultView?.addEventListener('blur',clear,options)
    return ()=>abort.abort()
  },[doc])
  if(!current||!current.target.isConnected)return null
  return <Tooltip key={current.key} target={current.target} side="top" portal delayMs={current.delay}
    label={()=>current.target.getAttribute('aria-label')||''}/>
}
