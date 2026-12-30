import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { MenuSurface } from '../../controls/MenuSurface.tsx'
import { ActionButton } from './Actions.tsx'
import { issueText as copy } from '../assistant/words.ts'
import './problem.css'

type Props = {
  button: HTMLElement
  title: string
  description?: string | undefined
  message: string
  code?: string | undefined
  compact?: boolean
  children: ReactNode
  close: () => void
}

/** One anchored, read-only explanation. The action area is deliberately separate. */
export function IssueNote({button,title,description,message,code,close,children,compact}:Props) {
  const box=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const el=box.current
    if (!el) return
    button.setAttribute('aria-expanded','true')
    const from=button.ownerDocument
    const frame=from.defaultView?.frameElement
    const abort=new AbortController()
    const options={signal:abort.signal,capture:true}
    function align(){
      if(!el || !button.isConnected || !button.getClientRects().length) {close();return}
      const rect=button.getBoundingClientRect()
      const offset=from===document ? null : frame?.getBoundingClientRect()
      const x=rect.left+rect.width/2+(offset?.left??0)
      const y=rect.top+(offset?.top??0)
      el.style.left=Math.max(8,Math.min(innerWidth-el.offsetWidth-8,x-el.offsetWidth/2))+'px'
      const above=y-el.offsetHeight-6
      el.style.top=Math.max(8,Math.min(innerHeight-el.offsetHeight-8,
        y+rect.height+el.offsetHeight+10<innerHeight ? y+rect.height+6 : above))+'px'
    }
    const resize=new ResizeObserver(align)
    resize.observe(el)
    for(const host of new Set([from,document])){
      host.addEventListener('pointerdown',event=>{
        if (!el.contains(event.target as Node) && !button.contains(event.target as Node)) close()
      },options)
      host.addEventListener('keydown',event=>{
        if (event.key!=='Escape'|| event.isComposing || event.defaultPrevented) return
        event.preventDefault()
        event.stopPropagation()
        close()
        button.focus({preventScroll:true})
      },options)
      host.addEventListener('scroll',align,options)
      host.addEventListener('noven-board-changed',align,options)
    }
    window.addEventListener('resize',align,options)
    align()
    el.focus({preventScroll:true})
    return ()=>{button.removeAttribute('aria-expanded');resize.disconnect();abort.abort()}
  },[button,close])
  return (
    <MenuSurface portal className="nv-problem" data-inline={compact||undefined} ref={box} role="region" aria-label={copy.cause} tabIndex={-1}>
      <div className="nv-problem-head">
        <strong dir="auto" title={description}>{title}</strong>
        {compact && children}
        <ActionButton action="fold" label={copy.fold} onClick={()=>{close();button.focus({preventScroll:true})}}/>
      </div>
      <p aria-live="polite">{message}</p>
      {code && <details><summary>{copy.detail}</summary><code>{code}</code></details>}
      {!compact && <div className="nv-problem-actions">{children}</div>}
    </MenuSurface>
  )
}
