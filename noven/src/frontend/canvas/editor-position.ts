import {useLayoutEffect,type RefObject} from 'react'
import {readColdSync,writeCold} from '../ui/cold-store.ts'

interface Mark {from:number;to:number;size:number}
interface Place extends Mark {top:number;height:number}
interface Selection{
  read:()=>Mark
  restore:(place:Mark)=>void
}

function valid(value:unknown):value is Place{
  return !!value&&typeof value==='object'&&['top','height','size','from','to'].every(key=>{
    const item=Object.getOwnPropertyDescriptor(value,key)?.value
    return typeof item==='number'&&Number.isFinite(item)&&item>=0
  })
}

/** Restore the same selection without focusing the editor. No manuscript text leaves the draft store.
 * Save on actual departure or window close, never on every scroll event or keystroke. */
export function useEditorPosition(view:RefObject<HTMLElement|null>,key:string|undefined,selection:Selection){
  useLayoutEffect(()=>{
    const element=view.current
    if(!element||!key)return
    const previous=readColdSync('work-position',key)
    const save=()=>{
      const mark=selection.read()
      const value:Place={...mark,top:Math.max(0,element.scrollTop),height:element.scrollHeight}
      writeCold('work-position',key,value)
    }
    let pending=0
    if(valid(previous)){
      const mark=selection.read()
      if(mark.size===previous.size&&previous.from<=mark.size&&previous.to<=mark.size&&
        Number.isSafeInteger(previous.from)&&Number.isSafeInteger(previous.to))selection.restore(previous)
      const position=()=>{
        element.scrollTop=previous.height?previous.top*element.scrollHeight/previous.height:previous.top
      }
      position()
      if(previous.top>0&&element.scrollHeight<=element.clientHeight)pending=requestAnimationFrame(position)
    }
    window.addEventListener('pagehide',save)
    return ()=>{
      if(pending)cancelAnimationFrame(pending)
      window.removeEventListener('pagehide',save)
      save()
    }
  },[view,key,selection])
}
