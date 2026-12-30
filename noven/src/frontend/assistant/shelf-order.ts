import { useLayoutEffect, useRef, useState } from 'react'
import type {RemoteLocation} from '../../protocol/studio-shelf.d.ts'
import {saved,stash} from './memory.ts'
import {useShelfCovers} from './shelf-covers.ts'

const key='noven.shelf.order'
type Arrangement = {
  order:readonly string[]
  pinned:readonly string[]
  usual:readonly string[]
}
function selected(ids:readonly string[],id:string,include:boolean){
  if(ids.includes(id)===include)return ids
  return include?[...ids,id]:ids.filter(item=>item!==id)
}
function parsed(raw:string):unknown {
  try { return JSON.parse(raw||'null') }
  catch { return null }
}
function ids(list:unknown){
  return Array.isArray(list)?[...new Set(list.filter((v):v is string=>typeof v==='string'&&!!v))]:[]
}

/** Preserve manual pins and the last visible order when opening an older profile. */
export function restoreShelf(raw:string,pins:string,recent:string):Arrangement{
  const layout=parsed(raw)
  if(layout && typeof layout==='object' && 'order' in layout && Array.isArray(layout.order) &&
    'pinned' in layout && Array.isArray(layout.pinned) && 'usual' in layout && Array.isArray(layout.usual)){
    return {order:ids(layout.order),pinned:ids(layout.pinned),usual:ids(layout.usual)}
  }
  const pinned=ids(parsed(pins))
  return {order:Array.isArray(layout)?ids(layout):[...new Set([...pinned,...ids(parsed(recent))])],pinned,usual:[]}
}

export function shelfOrder(previous:readonly string[],available:readonly string[],parents?:ReadonlyMap<string,string>){
  const known=new Set(previous)
  if(available.every(id=>known.has(id)))return previous
  const next=[...previous]
  for(const id of available){
    if(known.has(id))continue
    known.add(id)
    const parent=parents?.get(id)
    if(!parent||!known.has(parent)){next.push(id);continue}
    let index=next.indexOf(parent)+1
    while(index<next.length&&parents?.get(next[index]!)===parent)index++
    next.splice(index,0,id)
  }
  return next
}
export function moveProject(order:readonly string[],from:string,to:string,after:boolean){
  if(from===to||!order.includes(from)||!order.includes(to))return order
  const next=order.filter(id=>id!==from)
  next.splice(next.indexOf(to)+Number(after),0,from)
  return next
}

/** A drop takes the destination row’s visible group. In computer view, the usual group stays private. */
export function arrangeProject(layout:Arrangement,from:string,to:string,after:boolean,hosts?:ReadonlyMap<string,string>){
  if(hosts && hosts.get(from)!==hosts.get(to))return layout
  const order=moveProject(layout.order,from,to,after)
  if(order===layout.order)return layout
  const pinned=selected(layout.pinned,from,layout.pinned.includes(to))
  const usual=hosts||pinned.includes(from)?layout.usual:selected(layout.usual,from,layout.usual.includes(to))
  return {order,pinned,usual}
}

/** Move display choices once, without displacing a project the user already arranged. */
export function adoptPlaces(previous:Arrangement,places:readonly Pick<RemoteLocation,'key'|'previousKey'>[]){
  if(!places.some(place=>place.previousKey))return {layout:previous}
  const known=new Set(previous.order)
  const active=new Set(places.map(place=>place.key))
  const updates=new Map<string,string>()
  const origins=new Map<string,string>()
  for(const {key,previousKey} of places){
    if(!previousKey||known.has(key)||active.has(previousKey)||!known.has(previousKey))continue
    updates.set(previousKey,key)
    origins.set(key,previousKey)
  }
  if(!updates.size)return {layout:previous}
  const replace=(keys:readonly string[])=>keys.map(key=>updates.get(key)??key)
  const layout={order:replace(previous.order),pinned:replace(previous.pinned),usual:replace(previous.usual)}
  return {layout,origins}
}

/** Only explicit user actions change the order of known projects. Save membership and order in one write. */
export function useShelfOrder(keys:string[],save:(name:string,value:string)=>boolean,groups?:ReadonlyMap<string,string>,parents?:ReadonlyMap<string,string>,places:readonly RemoteLocation[]=[]){
  const [stored,set]=useState(()=>restoreShelf(saved(key),saved('noven.shelf.pins'),saved('noven.shelf.recent')))
  const {layout:before,origins}=adoptPlaces(stored,places)
  const order=shelfOrder(before.order,keys,parents)
  useLayoutEffect(()=>{
    if(order===stored.order)return
    const added={...before,order}
    set(added)
    stash(key,JSON.stringify(added))
  },[order,before,stored])
  const {covers,refreshCovers}=useShelfCovers(order,origins)
  const current={...before,order}
  const {pinned,usual}=current
  const pinnedSet=new Set(pinned), usualSet=new Set(usual)
  const marked=(id:string)=>pinnedSet.has(id)
  const favorite=(id:string)=>usualSet.has(id)
  const section=(id:string)=>marked(id)?0:!groups&&favorite(id)?1:2
  const positions=new Map(order.map((id,index)=>[id,index]))
  const [drop,show]=useState<{id:string;after:boolean}>()
  const dragged=useRef<string|undefined>(undefined)
  function change(next:Arrangement){
    if(next!==current && save(key,JSON.stringify(next)))set(next)
  }
  function clear(){
    dragged.current=undefined
    show(undefined)
  }
  function allowed(id:string){
    const from=dragged.current
    if(from && from!==id && groups?.get(from)===groups?.get(id))return from
  }
  function below(event:React.DragEvent){
    const rect=event.currentTarget.getBoundingClientRect()
    return event.clientY>rect.y+rect.height/2
  }
  return {
    compare:(a:string,b:string)=>section(a)-section(b)||(positions.get(a)??0)-(positions.get(b)??0),
    marked,section,favorite,covers,refreshCovers,
    pin:(id:string)=>change({...current,pinned:selected(pinned,id,!marked(id))}),
    toggleFavorite:groups?undefined:(id:string)=>change({...current,pinned:selected(pinned,id,false),usual:selected(usual,id,!favorite(id))}),
    reorder:(from:string,to:string,after:boolean)=>change(arrangeProject(current,from,to,after,groups)),
    drag:(id:string)=>({
      draggable:true,
      'data-drag-edge':drop?.id===id?drop.after?'after':'before':undefined,
      onDragStart(event:React.DragEvent){
        event.dataTransfer.effectAllowed='move'
        event.dataTransfer.setData('application/x-noven-shelf','project')
        dragged.current=id
      },
      onDragOver(event:React.DragEvent){
        if(!allowed(id)){if(drop)show(undefined);return}
        event.preventDefault()
        event.dataTransfer.dropEffect='move'
        const after=below(event)
        if(drop?.id!==id||drop.after!==after)show({id,after})
      },
      onDrop(event:React.DragEvent){
        const from=allowed(id)
        if(!dragged.current)return
        event.preventDefault()
        event.stopPropagation()
        if(from)change(arrangeProject(current,from,id,below(event),groups))
        clear()
      },
      onDragEnd:clear,
    })
  }
}
