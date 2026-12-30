import {parseWorkspaceReference,referenceLimit} from 'noven-protocol'
import {checkSubmittedWorkspace} from 'noven-ledger/workspace'

/** Reject a replaced address before any program receives it. Later tool calls
 * can follow a proven rename, but submission must match the label the author saw. */
export async function submittedReferences(root:string,items:unknown){
  if(items===undefined)return []
  if(!Array.isArray(items)||items.length>referenceLimit)throw new Error('请检查作品选区。')
  const originals=items.map(item=>{
    const ref=parseWorkspaceReference(item)
    if(!ref||ref.root!==root)throw new Error('无法确认作品位置。')
    return ref
  })
  if(!originals.length)return []
  const verified=await checkSubmittedWorkspace(root,originals)
  if(verified.some((item,i)=>item.path!==originals[i]?.path||item.desk!==originals[i]?.desk||item.room!==originals[i]?.room)){
    throw new Error('引用的原件已移动，请重新选择。')
  }
  return [...verified]
}
