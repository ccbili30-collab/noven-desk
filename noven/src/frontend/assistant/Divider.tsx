import {useLayoutEffect,useRef,useState,type RefObject} from 'react'
import {needsFullWidth, type ChatSurface} from './placement.ts'
import {saved,stash} from './memory.ts'
import {words as t} from './words.ts'

const preference='noven.chat.width'
const minimum=368
const reserve=432+8

function maximum(host:HTMLElement){
  const side=host.querySelector<HTMLElement>('.nv-side')?.offsetWidth??0
  return Math.min(Math.floor(host.clientWidth*.6),host.clientWidth-side-reserve)
}

/** The window only covers the desk if the sidebar and both usable panes can't fit.
 * Constraining the viewport must not overwrite the last width the reader chose. */
export function useChatLayout(frame:RefObject<HTMLElement>, {placement,folded,fold}:ChatSurface){
  const [compact,setCompact]=useState(false)
  const temporary = folded && placement==='split'
  useLayoutEffect(()=>{
    const host=frame.current?.closest<HTMLElement>('.nv-window')
    const width=Number(saved(preference))
    if(width>=minimum)host?.style.setProperty('--chat-width',width+'px')
  },[frame])
  /* [设计意图] 按退出键和拉宽可能在同一帧内完成。临时让位时重新观察实际宽度，
   * 即使前后宽度相同、画面跳过了窄窗，也能恢复并排。手动收起的浮窗保持原状。 */
  useLayoutEffect(()=>{
    const panel=frame.current
    if(!panel?.parentElement)return
    const sync=()=>{
      const narrow=needsFullWidth(panel)
      setCompact(narrow)
      if(temporary && !narrow)fold(false)
    }
    const observer=new ResizeObserver(sync)
    observer.observe(panel.parentElement)
    sync()
    return ()=>observer.disconnect()
  },[frame,temporary,fold])
  return compact
}

/** [设计意图] 指针和键盘共用同一个分界。拖动不重建正文，也不更换编辑器或选区。
 * 松手才记下宽度，失焦、取消和按下退出键都回到抓住时的偏好。 */
export function Divider(){
  const edge=useRef<HTMLDivElement>(null)
  const drag=useRef<{x:number;width:number;pointer:number;initial:string}>()
  function resize(px:number){
    const divider=edge.current
    const host=divider?.closest<HTMLElement>('.nv-window')
    if(!host||!divider||maximum(host)<minimum)return
    const width=Math.max(minimum,Math.min(maximum(host),Math.round(px)))
    host.style.setProperty('--chat-width',width+'px')
    divider.setAttribute('aria-valuenow',String(width))
    return String(width)
  }
  function finish(cancel=false){
    const start=drag.current
    const divider=edge.current
    const host=divider?.closest<HTMLElement>('.nv-window')
    drag.current=undefined
    if(!start||!host||!divider)return
    if(cancel)host.style.setProperty('--chat-width',start.initial)
    else if(host.style.getPropertyValue('--chat-width')!==start.initial)stash(preference,divider.getAttribute('aria-valuenow')??'')
    host.removeAttribute('data-resizing')
    if(divider.hasPointerCapture(start.pointer))divider.releasePointerCapture(start.pointer)
  }
  useLayoutEffect(()=>{
    const divider=edge.current
    const host=divider?.closest<HTMLElement>('.nv-window')
    const panel=divider?.parentElement
    if(!host||!divider||!panel)return
    const observe=new ResizeObserver(()=>{
      divider.setAttribute('aria-valuemax',String(Math.max(minimum,maximum(host))))
      divider.setAttribute('aria-valuenow',String(panel.offsetWidth))
    })
    const cancel=()=>finish(true)
    const key=(event:KeyboardEvent)=>{if(event.key==='Escape'&&drag.current){event.preventDefault();event.stopPropagation();cancel()}}
    observe.observe(panel)
    observe.observe(host)
    window.addEventListener('blur',cancel)
    window.addEventListener('keydown',key,true)
    return ()=>{
      cancel();observe.disconnect()
      host.removeAttribute('data-resizing')
      window.removeEventListener('blur',cancel)
      window.removeEventListener('keydown',key,true)
    }
  },[])
  return <div className="nv-chat-divider" ref={edge} role="separator" aria-orientation="vertical" aria-label={t.resize}
    aria-valuemin={minimum} tabIndex={0}
    onPointerDown={e=>{
      const host=e.currentTarget.closest<HTMLElement>('.nv-window')
      if(e.button!==0||drag.current||!host)return
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      host.setAttribute('data-resizing','')
      drag.current={x:e.clientX,width:e.currentTarget.parentElement!.offsetWidth,pointer:e.pointerId,
        initial:host.style.getPropertyValue('--chat-width')}
    }}
    onPointerMove={e=>{
      const start=drag.current
      if(start?.pointer===e.pointerId)resize(start.width+start.x-e.clientX)
    }}
    onPointerUp={e=>{if(e.pointerId===drag.current?.pointer)finish()}}
    onPointerCancel={()=>finish(true)}
    onLostPointerCapture={()=>finish(true)}
    onDoubleClick={e=>{
      e.currentTarget.closest<HTMLElement>('.nv-window')?.style.removeProperty('--chat-width')
      stash(preference,'')
    }}
    onKeyDown={e=>{
      if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return
      e.preventDefault()
      const width=resize(e.currentTarget.parentElement!.offsetWidth+(e.key==='ArrowLeft'?32:-32))
      if(width)stash(preference,width)
    }}/>
}
