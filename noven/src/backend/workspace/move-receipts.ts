import { randomUUID } from 'node:crypto'
import { dirname } from 'node:path'
import { projectDirectoryId, SelectionChanged, type AuthorizeMove } from 'noven-ledger'
import type { OriginalPlacement } from 'noven-ledger/workspace'
import { relocate, rememberOriginal } from './relocate.ts'

type MoveRecord={
  root:string
  from:string
  to:string
  parentId:string
  fileId:string
  placement:OriginalPlacement
  expires:number
}
const recent=new Map<string,MoveRecord>()

/**
 * [设计意图] 只在用户拖入真实目录时提供一次短时撤销。服务器保存原件位置，
 * 不接收客户端指定的历史布局。撤销沿用原有移动、授权与重名保护，不能覆盖同名原件。
 * 调用方在项目队列内核对本次移动两端，撤销时还要核对原父目录没有被替换。
 */
export async function moveWithReceipt(
  root:string, from:string, to:string, selected:import('node:fs').BigIntStats,
  body:Record<string,unknown>, authorize?:AuthorizeMove
) {
  const {fileId,undoMove}=body
  for(const [id,item] of recent)if(item.expires<=Date.now())recent.delete(id)
  if(undoMove!==undefined){
    const original=typeof undoMove==='string'?recent.get(undoMove):undefined
    if(!original || original.root!==root || original.fileId!==fileId || original.to!==from || original.from!==to ||
       original.parentId!==await projectDirectoryId(dirname(to))) throw new SelectionChanged()
    await relocate(root,from,to,selected,{unwrapped:false,restore:original.placement},authorize)
    recent.delete(undoMove as string)
    return {}
  }
  if(body.offerUndo!==true || from===to || typeof fileId!=='string'){
    await relocate(root,from,to,selected,undefined,authorize)
    return {}
  }
  const parentId=await projectDirectoryId(dirname(from))
  if(!parentId)throw new SelectionChanged()
  const placement=await rememberOriginal(root,from)
  const id=randomUUID()
  await relocate(root,from,to,selected,undefined,authorize)
  if(recent.size>=64)recent.delete(recent.keys().next().value!)
  recent.set(id,{root,from,to,parentId,fileId,placement,expires:Date.now()+30_000})
  return {undoMove:id}
}
