import { lstat, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { registryRow } from '../ledger/registry.ts'
import { projectDirectoryId, projectEntry, projectParts } from '../ledger/project-files.ts'
import { workspaceParent } from '../ledger/workspace-parent.ts'
import { documentVersion, workIdentity } from '../ledger/document-identity.ts'
import { workspaceInventory } from '../ledger/workspace-inventory.ts'
import { locateWorkspaceEntry } from '../ledger/workspace-model.ts'
import { readTrashIndex } from '../ledger/trash-index.ts'
import { atAddress } from '../ledger/workspace-targets.ts'
import type { StudioAddress, StudioInspection } from '../protocol/studio-work.d.ts'

/**
 * [设计意图] 指向的是本轮写入后的那个原件，旧操作不能重新认领同路径的替代品。
 * 除文件身份以外，沿用本地时钟核对首次观察与修改时间。验不出的记录只供历史对照。
 * 文件或项目换过都要重新选择，既不跨越目录链接，也不向助手透露工作室凭证。
 */
export async function studioFileVersion(root:string,path:string,at:number) {
  const parts=projectParts(path)
  const parent=await workspaceParent(root,parts,{visible:true})
  const file=join(parent,parts.at(-1)!)
  const entry=await projectEntry(root,file)
  if(!entry?.info.isFile() || !Number.isSafeInteger(at) || at>Date.now())return
  const {revision,changedAt}=documentVersion(entry.info)
  if (changedAt>at) return
  const fileId=(await workIdentity(entry.physical)).id
  return {fileId, mtime:Number(entry.info.mtimeNs)/1e6, revision}
}

// Read-only hints never carry a pin. A move or restore still requires an explicit action by the writer.
async function recover(root:string,ref:NonNullable<StudioAddress['ref']>):Promise<NonNullable<StudioInspection['recovery']>> {
  const {path,fileId,folder}=ref
  if(!fileId||!path)return {kind:'unknown'}
  const parts=projectParts(path)
  let exists=false
  try{
    const parent=await workspaceParent(root,parts,{visible:true})
    const entry=await projectEntry(root,join(parent,parts.at(-1)!))
    exists=!!entry
    if(entry && !!(await atAddress(root,path,folder,fileId)))return {kind:'edited'}
  }catch(e){
    if(['EACCES','EPERM'].includes((e as NodeJS.ErrnoException).code??''))return {kind:'denied'}
  }
  try {
    const {items}=await readTrashIndex(root)
    if(items.some(item=>!item.web && item.fileId===fileId))return {kind:'trash'}
    const here=locateWorkspaceEntry({path,fileId},await workspaceInventory(root,{identities:true}),folder?'folder':'file')
    if (!here.unavailable && here.path!==path && await atAddress(root,here.path,folder,fileId))return {kind:'moved',path:here.path}
  } catch {
    return {kind:'unknown'}
  }
  return {kind:exists?'replaced':'missing'}
}
export async function inspectStudioAddress({root,directoryId,ref,changes,locate,pick}:StudioAddress):Promise<StudioInspection|null>{
  if(!directoryId || !root || await realpath(root)!==root || (await registryRow(root))?.directoryId!==directoryId ||
      await projectDirectoryId(root)!==directoryId)return null
  // 文件选择器没有贴纸身份。发现晚于按下发送的改动，只允许解释原因，不能据此签发原件引用。
  let changedPick=false
  if(pick){
    if(ref || changes || !Number.isSafeInteger(pick.witnessedAt) || pick.witnessedAt>Date.now()) return null
    const parts=projectParts(pick.path)
    const parent=await workspaceParent(root,parts,{visible:true})
    const entry=await projectEntry(root,join(parent,parts.at(-1)!))
    if(!entry)return null
    changedPick=Number(entry.info.ctimeNs/1000000n)>pick.witnessedAt
    if(changedPick && !locate)return null
  }
  if(locate){
    if((!ref&&!changedPick)||changes)return null
    const recovery=ref ? await recover(root,ref) : {kind:'edited'} as const
    if(await projectDirectoryId(root)!==directoryId || (await registryRow(root))?.directoryId!==directoryId)return null
    const git=await lstat(join(root,'.git')).catch(()=>undefined)
    return {kind:git?.isDirectory()||git?.isFile()?'git':'folder',originals:[],recovery}
  }
  if(ref){
    if(!ref.fileId || !ref.path || !await atAddress(root,ref.path,ref.folder,ref.fileId))return null
    if(ref.revision!==undefined || ref.witnessedAt!==undefined) {
      // A manuscript can keep its identity through a normal save. Verify the version
      // at submission too, including the interval spent uploading other attachments.
      const current=await studioFileVersion(root,ref.path,ref.witnessedAt??Date.now())
      if(current?.fileId!==ref.fileId || (ref.revision!==undefined && current.revision!==ref.revision))return null
    }
  }
  const git=await lstat(join(root,'.git')).catch(()=>undefined)
  const originals:StudioInspection['originals']=[]
  if(changes) {
    if(!Array.isArray(changes) || changes.length>24)return null
    for (const {id,path,witnessedAt} of changes){
      const file=await studioFileVersion(root,path,witnessedAt).catch(()=>undefined)
      if(file)originals.push({id,path,file})
    }
  }
  if (await projectDirectoryId(root)!==directoryId)return null
  return {kind:git?.isDirectory() || git?.isFile() ? 'git' : 'folder', originals}
}
