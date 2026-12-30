import {parentDir,type WorkspaceEntry,type WorkspaceIndex} from 'noven-ledger/workspace-model'
import {fmt,type ShellT} from '../locales.ts'
import {canMoveTo} from './folder-target.ts'
import {folderOp} from '../workspace-api.ts'
import {placementFailure} from './LayoutNotice.tsx'
import {command} from '../ui/action-locales.ts'
import {notifyUndo} from '../ui/interact.tsx'
import {spatialBridge} from './spatial-bridge.ts'
import type {LayoutSession} from './layout-session.ts'

interface Move {
  root:string
  from:string
  fileId:string | undefined
  toDir:string
  toDirId:string | undefined
}
interface Workspace {
  t:ShellT
  index:WorkspaceIndex<WorkspaceEntry>
  layout:LayoutSession
  reload:()=>Promise<void>
}

/**
 * [设计意图] 拖到文件夹上是真实移动，树与贴纸走同一条路。
 * 撤销也核实原件和原目录身份，保留期间其他文件的改动。
 */
export async function moveOriginal({root,from,fileId,toDir,toDirId}:Move,{index,t,reload,layout}:Workspace) {
  if(!fileId||index.byPath.get(from)?.fileId!==fileId||!toDirId||index.byPath.get(toDir)?.fileId!==toDirId||
     !index.byPath.get(toDir)?.dir||!canMoveTo(from,toDir))return
  const back=parentDir(from)
  const backId=index.byPath.get(back)?.fileId
  if(back&&!backId)return
  const {path,undoMove}=await folderOp({root},{op:'move_into_folder',from,fileId,toDir,toDirId,offerUndo:true})
  if(!path)return
  spatialBridge.dispatch({root,kind:'relocated',from,to:path})
  const name=from.slice(from.lastIndexOf('/')+1)
  const undo=async()=>{
    try {
      await layout.flush()
      const result=await folderOp({root},{op:'move_into_folder',from:path,fileId,toDir:back,toDirId:backId,undoMove})
      if(result.path) spatialBridge.dispatch({root,kind:'relocated',from:path,to:result.path})
      await reload()
    } catch(reason) {
      placementFailure(layout,t,name)(reason)
    }
  }
  notifyUndo({
    text:fmt(t,'spatial.air.moved',{name,where:toDir}),moved:{name,where:toDir},
    ...(undoMove&&{undoLabel:command('undoMove').label,undo}),
    holdMs:6000,
  })
  await reload()
}
