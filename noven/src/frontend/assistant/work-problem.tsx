import { IssueNote } from '../ui/IssueNote.tsx'
import type { Work } from '../../protocol/studio-work.d.ts'
import { useSyncExternalStore } from 'react'
import { workspaceIndex } from 'noven-ledger/workspace-model'
import { ActionButton } from '../ui/Actions.tsx'
import type { Desk } from '../desk.ts'
import { useTrash } from '../canvas/spatial-trash.ts'
import { spatialBridge } from '../canvas/spatial-bridge.ts'
import { issueText as copy, studioCopy } from './words.ts'

export type ProblemLocation = { item:string; path?:string; button:HTMLElement }

type Props={
  work:Work
  desk:Desk
  root:string
  location:ProblemLocation
  close:()=>void
  history:()=>void
  cite:(path:string)=>void
}

/** Place an explanation beside its verified source without scrolling either
 * pane. Only an explicit second gesture can attach anything to the draft. */
export function WorkProblem({work,desk,root,location,close,history,cite}:Props) {
  const {button}=location
  const problem=work.problem
  const source=desk.tree.hooks.tree
  const snapshot=useSyncExternalStore(source.subscribe,source.getSnapshot)
  const trash=useTrash(root)
  if (!problem || problem.item!==location.item) return null
  const step=work.step?.id===problem.item ? work.step : null
  const path=location.path ?? (step?.paths.length===1?step.paths[0]:undefined)
  const original=step?.originals?.find(entry=>entry.path===path)?.file
  const rows=snapshot?.scope===root?workspaceIndex(snapshot).byPath:undefined
  const row=path?rows?.get(path):undefined
  const candidates=original&&rows ? [...rows.values()].filter(r=>!r.hidden && r.fileId===original.fileId):[]
  const target=original && row?.fileId===original.fileId && !row.hidden ? row : candidates.length===1 ? candidates[0] : undefined
  const held=original && !target ? trash.items.find(item=>!item.web && item.fileId===original.fileId):undefined
  const current=target && target.path===path && target.mtime===original?.mtime
  const write=step?.action==='write'
  const cause=problem.cause==='permission' ? write?copy.writeDenied:step?.action==='read'?copy.readDenied:copy.permission : copy[problem.cause]
  const message=held?copy.held:target && target.path!==path?copy.moved:
    target && !current?copy.changedFile:original&&row&&row.fileId!==original.fileId?copy.replaced:cause
  const historyTitle=problem.item===work.turn ? studioCopy.opened : copy.history
  const reveal=()=>{
    close()
    if(desk.projectFocus.getSnapshot()?.root!==root)return
    if(held)spatialBridge.dispatch({root,kind:'revealTrash',id:held.id})
    else if(target)spatialBridge.dispatch({root,kind:'revealEntry',path:target.path})
  }
  return (
    <IssueNote compact button={button} title={path?.split('/').pop() || studioCopy.failed}
      description={path} message={write ? copy.notWritten+' · '+message : message} close={close}>
      {current && path && <ActionButton action="quote" label={copy.cite} onClick={()=>{close();cite(path)}}/>}
      {!current && (held||target) && <ActionButton action={held?'trash':'locate'} label={held?copy.trash:copy.locate} onClick={reveal}/>}
      <ActionButton action="chat" label={historyTitle} title={problem.code?historyTitle+' · '+problem.code:historyTitle}
        onClick={()=>{close();history()}}/>
    </IssueNote>
  )
}
