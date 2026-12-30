import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { ActionButton } from '../ui/Actions.tsx'
import { useEntryKeys } from '../ui/use-entry-keys.ts'
import { foldOrigin } from './desk-morph.ts'
import { onBlankBackground } from '../ui/blank-background.ts'
import './desk-fold.css'

type Props={
  title:string
  origin:string
  children: ReactNode
  footer?:ReactNode
  className?:string
  busy?:boolean
  inline?:boolean
  close():void
}

/** Keep keyboard editing in the parent document and the form on the chosen item as the canvas moves. */
export function DeskFold({title,origin,children,footer,className='',busy,inline,close}:Props){
  const panel=useRef<HTMLElement>(null)
  useEntryKeys(panel)
  useLayoutEffect(()=>{
    const node=panel.current
    if(!busy && node && !node.contains(document.activeElement)){
      node.querySelector<HTMLElement>('input:not(:disabled), [data-modal-autofocus], button:not([data-action=close])')?.focus({preventScroll:true})
    }
  },[busy,origin])
  const actions=useRef({busy,close})
  actions.current={busy,close}
  useLayoutEffect(()=>{
    const node=panel.current
    const host=node?.parentElement
    const frame=host?.querySelector<HTMLIFrameElement>('.nv-sp-frame')
    const doc=frame?.contentDocument
    if(!node||!host||!doc||!frame)return
    const active=Array.from(doc.querySelectorAll<HTMLElement>(origin)).find(el=>el.getClientRects().length>0)
    let anchor=active?.getBoundingClientRect()
    function place(){
      if(!node||!host)return
      if(active?.offsetWidth)anchor=active.getBoundingClientRect()
      const x=anchor?.width?anchor.x+anchor.width/2:host.clientWidth/2
      const y=anchor?.height?anchor.y+anchor.height/2:host.clientHeight/2
      const face=node.querySelector<HTMLElement>('.nv-desk-name')
      const box=anchor?.width ? anchor : {left:x,top:y,width:0,height:0}
      const at=foldOrigin(active,box,node.offsetWidth,face?.offsetHeight??node.offsetHeight)
      const left=Math.max(8,Math.min(host.clientWidth-node.offsetWidth-8,at.left))
      const top=Math.max(8,Math.min(host.clientHeight-node.offsetHeight-68,at.top))
      node.style.left=left+'px'
      node.style.top=top+'px'
      const below=host.clientHeight-top-node.offsetHeight-68
      node.toggleAttribute('data-rise', below<220 && top>below)
      node.style.setProperty('--menu-space',Math.max(64,Math.max(top,below)-14)+'px')
      node.style.transformOrigin=(x-left)+'px '+(y-top)+'px'
    }
    node.addEventListener('noven-fold-place',place)
    const dismiss=(event:PointerEvent)=>{
      if(!actions.current.busy&&!node.contains(event.target as Node))actions.current.close()
    }
    const observer=new ResizeObserver(place)
    observer.observe(host)
    observer.observe(node)
    if(active){
      active.style.visibility='hidden'
      observer.observe(active)
    }
    place()
    doc.addEventListener('scroll',place,true)
    const off=inline ? onBlankBackground(()=>{if(!actions.current.busy)actions.current.close()}) : undefined
    if (!inline) {
      doc.addEventListener('pointerdown',dismiss,true)
      document.addEventListener('pointerdown',dismiss,true)
    }
    return ()=>{
      off?.()
      observer.disconnect()
      node.removeEventListener('noven-fold-place',place)
      if(active){
        active.style.visibility=''
        doc.dispatchEvent(new Event('noven-entry-closed'))
      }
      doc.removeEventListener('scroll',place,true)
      doc.removeEventListener('pointerdown',dismiss,true)
      document.removeEventListener('pointerdown',dismiss,true)
    }
  },[origin,inline])
  return <section ref={panel} className={'nv-desk-fold '+className} aria-label={title}
    onKeyDown={event=>{
      if(event.key==='Escape' && !busy && !event.nativeEvent.isComposing && !event.defaultPrevented){
        event.preventDefault()
        event.stopPropagation()
        close()
      }
    }}>
    {!inline&&<header><strong>{title}</strong><ActionButton action="close" hit={24} disabled={busy} onClick={close}/></header>}
    {children}
    {footer && <footer>{footer}</footer>}
  </section>
}
