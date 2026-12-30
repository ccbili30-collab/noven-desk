import { useLayoutEffect, useState, type RefObject } from 'react'
import { Button } from '../ui/primitives.tsx'
import { findActiveNativeChatRailItem } from './orca/native-chat-active-rail-item.ts'

/** Follow visible user turns only. Loading older rows remeasures the ticks against the same viewport. */
export function MessageRail({viewport,column,detach,revision}:{
  viewport:RefObject<HTMLDivElement>; column:RefObject<HTMLDivElement>
  detach:{current:()=>void}; revision:string
}) {
  const [active,select]=useState<string|null>(null)
  const [prompts,setPrompts]=useState<HTMLElement[]>([])
  useLayoutEffect(()=>{
    const log=viewport.current, content=column.current
    if(!log||!content)return
    const turns=Array.from(content.querySelectorAll<HTMLElement>(':scope > article[data-reply="user"]'))
    setPrompts(turns)
    if(turns.length<2)return
    const ticks=turns.map((_,slotIndex)=>({id:String(slotIndex),slotIndex}))
    let offsets:number[]=[]
    function sync(){
      if(!log)return
      const {scrollTop,clientHeight,scrollHeight}=log
      const virtualItems=offsets.map((start,index)=>({start,index,end:offsets[index+1]??scrollHeight}))
      select(findActiveNativeChatRailItem({ticks,slots:[],virtualItems,scrollTop,clientHeight,scrollHeight,previousActiveId:null}))
    }
    const measure=()=>{
      const origin=log.getBoundingClientRect().top-log.scrollTop
      offsets=turns.map(el=>el.getBoundingClientRect().top-origin-12)
      sync()
    }
    const observer=new ResizeObserver(measure)
    observer.observe(content)
    observer.observe(log)
    log.addEventListener('scroll',sync,{passive:true})
    measure()
    return ()=>{observer.disconnect();log.removeEventListener('scroll',sync)}
  },[viewport,column,revision])
  if(prompts.length<2)return null
  return <div className="nv-turn-rail">
    {prompts.map((el,i)=>{
      const title=el.querySelector('.nv-reply-body')?.textContent?.trim().slice(0,140)
      return <Button variant="plain" key={i} title={title} aria-label={title}
        aria-current={active===String(i)?'location':undefined}
        onClick={()=>{
          const log=viewport.current
          if(!el.isConnected||!log)return
          detach.current()
          log.scrollTop+=el.getBoundingClientRect().top-log.getBoundingClientRect().top-12
        }}/>
    })}
  </div>
}
