import { useCallback, useLayoutEffect, useRef, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react'
import type { WorkspaceReference } from 'noven-protocol'
import { createSnapshotStore } from 'noven-store'
import type { Desk } from '../desk.ts'
import { deskReference } from '../canvas/desk-context.ts'
import type { Address } from './inbox.ts'

export interface Caret {
  current?: { start:number;end:number;direction:'forward'|'backward'|'none';top:number }
}
type References=WorkspaceReference[]

function address(){
  const caret:Caret={}
  const refs=createSnapshotStore<References>([])
  const points=createSnapshotStore<{text:string}[]>([])
  return {caret,refs,points,queued:new Map<string,References>(),assigned:''}
}

/** [设计意图] 现场引用和插入点只活在这个窗口。每条会话自有地址，迟到的发送回执
 * 只能清掉同一地址中实际带走的引用。重开时不从磁盘恢复文件权限或猜测上次选区。 */
export function useDraftAddress(scope:string|undefined,active:Address|undefined,desk:Desk){
  const book=useRef(new Map<string,ReturnType<typeof address>>()).current
  const key=JSON.stringify([scope,active?.kind,active?.id])
  function entry(at:string){
    let slot=book.get(at)
    if(!slot){slot=address();book.set(at,slot)}
    return slot
  }
  const row=entry(key)
  const visible=useRef<typeof row>()
  useLayoutEffect(()=>{
    visible.current=row
    return ()=>{visible.current=undefined}
  },[row])
  /* [设计意图] 预览里的「指给助手」先核对源码再落笔。选择跟着点击时的草稿，
   * 首次发送才有对话编号，因此给旧地址记一次去向，留给迟到的结果。换到另一
   * 段对话时不抢焦点。待插入的位置与现场引用一样只存本窗口，不替人发送。 */
  const point=useSyncExternalStore(row.points.subscribe,row.points.getSnapshot)[0]
  function clearPoint(){
    const list=row.points.getSnapshot()
    if(point && list[0]===point)row.points.set(list.slice(1))
  }
  function enqueue(text:string){
    const owner=row.assigned?entry(row.assigned):row
    owner.points.set([...owner.points.getSnapshot(),{text}])
    return owner===visible.current
  }
  function assigned(id:string){
    if(active?.kind!=='local' || active.id || !id || book.get(key)!==row)return
    row.assigned=JSON.stringify([scope,'local',id])
    book.delete(key)
    const list=row.points.getSnapshot()
    if(list.length){
      const target=entry(row.assigned).points
      row.points.set([])
      target.set([...target.getSnapshot(),...list])
    }
  }
  const refs=useSyncExternalStore(row.refs.subscribe,row.refs.getSnapshot)
  const local = active?.kind==='local'
  const target = row.refs
  const pin=useCallback<Dispatch<SetStateAction<References>>>(change=>{
    const previous=target.getSnapshot()
    let next=typeof change==='function'?change(previous):change
    // The first attachment can precede the first keystroke. Capture only the desk,
    // never an unrelated file currently open under the picker. Restored batches
    // already belong to a previous message and never adopt today's location.
    if(local && !previous.length && typeof change==='function' && next[0]?.kind==='reference'){
      const frame=desk.desks.current(desk.projectFocus.getSnapshot()?.sessionId,next[0].root)
      const deskOnly=frame&&deskReference({...frame,focus:undefined,sticker:undefined})
      if(deskOnly?.room)next=[deskOnly,...next]
    }
    target.set(next)
  },[local,desk,target])
  return {refs,pin,caret:row.caret,queued:row.queued,point,clearPoint,enqueue,assigned}
}

/** A manually attached original can replace an automatic selection without
 * losing its destination or the identity of the window that started the turn. */
export function locationOf(item:WorkspaceReference):WorkspaceReference{
  const {root,room,roomId,desk,deskId,viewId}=item
  return {kind:'selection',root,label:desk?.split('/').at(-1)||room||item.label,
    ...(room!==undefined&&{room}),...(roomId&&{roomId}),...(desk&&{desk}),...(deskId&&{deskId}),...(viewId&&{viewId})}
}

/**
 * 去掉所指的对象，仍在原工作台写作。只有再移除图钉才放弃这个地址。
 * 从原引用取位置，不能从发送时恰好打开的页签补，也不转交被取消的文件权限。
 */
export function detach(rows: References, item: WorkspaceReference): References {
  const subject = item.path || item.stickerId || item.fileId || item.url || item.unavailable
  if (item.kind === 'selection' && item.room && subject) {
    return rows.map(row => row === item ? locationOf(item) : row)
  }
  return rows.filter(row => row !== item)
}

export function attach(rows:References,...additions:References){
  const next=rows.slice()
  for(const ref of additions){
    const duplicate=next.findIndex(item=>item.root===ref.root && (ref.fileId?item.fileId===ref.fileId:
      ref.stickerId?item.stickerId===ref.stickerId:ref.path?item.path===ref.path:!!ref.url&&ref.url===item.url))
    if(duplicate===-1) next.push(ref)
    else if(next[duplicate]?.kind==='selection') {
      const selected = next[duplicate]!
      next[duplicate]=ref
      if(selected.room)next.unshift(locationOf(selected))
    }
  }
  return next
}
