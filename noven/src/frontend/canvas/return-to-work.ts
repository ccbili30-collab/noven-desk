import {useLayoutEffect,useRef} from 'react'
import {readable,returnAddress,type Address} from './work-address.ts'
import {workspaceIndex,type WorkspaceSnapshot} from 'noven-ledger/workspace-model'
import {forgetCold,forgetColdWhere,readColdSync,writeCold} from '../ui/cold-store.ts'
import type {FocusOverlay,ProjectFocus} from '../canvas.tsx'
import {spatialBridge} from './spatial-bridge.ts'

/** Persist only when a user actually moves. Cache publication and assistant visits do not choose a new destination. */
export function useReturnToWork(project:ProjectFocus,tree:WorkspaceSnapshot|undefined,enabled:boolean,
  folder:string|null,setRoom:(path:string|null)=>void,focus:FocusOverlay|null,setFocus:(value:FocusOverlay|null)=>void){
  const address=JSON.stringify([project.root,project.directoryId,project.workspaceId])
  const prior=useRef<{address:string,stamp:string}>()
  useLayoutEffect(()=>{
    if(!enabled){
      if(prior.current?.stamp!=='off'){
        forgetCold('work-position',address)
        prior.current={address,stamp:'off'}
      }
      return
    }
    if(!project.directoryId||tree?.scope!==project.root||tree.failed||tree.preview)return
    if(prior.current?.address!==address){
      const place=returnAddress(readColdSync('work-position',address),tree)
      prior.current={address,stamp:JSON.stringify(place)}
      if(!spatialBridge.pending(project.root,project.sessionId)){
        if(place.folder&&!folder)setRoom(place.folder.path)
        if(place.file&&!focus)setFocus({kind:'doc',...place.file,title:place.file.path.split('/').at(-1)??place.file.path})
        if(place.folder||place.file)return
      }
    }
    if(tree.issues?.length && ((focus?.kind==='doc' && focus.unavailable) || (folder && !workspaceIndex(tree).byPath.get(folder)?.fileId)))return
    const next:Address={}
    const index=workspaceIndex(tree)
    if(folder){
      const row=index.byPath.get(folder)
      if(row?.fileId&&row.dir)next.folder={path:folder,fileId:row.fileId}
    }
    if(focus?.kind==='doc'&&focus.fileId&&!focus.unavailable&&
      index.byPath.get(focus.path)?.fileId===focus.fileId&&readable(focus.path)){
      next.file={path:focus.path,fileId:focus.fileId,...(focus.manualSource&&!focus.sourceAt&&{manualSource:true})}
    }
    const stamp=JSON.stringify(next)
    if(prior.current.stamp===stamp)return
    prior.current={address,stamp}
    if(next.folder||next.file)writeCold('work-position',address,next)
    else forgetCold('work-position',address)
  },[enabled,address,project,tree,folder,setRoom,focus,setFocus])
}

export function forgetWorkPositions(root:string){
  const start=JSON.stringify([root]).slice(0,-1)+','
  forgetColdWhere('work-position',key=>key.startsWith(start))
}
