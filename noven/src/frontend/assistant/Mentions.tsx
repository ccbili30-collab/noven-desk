import { useId, useState, type KeyboardEvent, type RefObject } from 'react'
import { workspaceIndex, type WorkspaceEntry } from 'noven-ledger/workspace-model'
import { matchMentionTrigger } from './orca/native-chat-composer-autocomplete.ts'
import { ReferenceOptions, addFiles, referenceRows, type DraftContext } from './ReferencePicker.tsx'
import { notifyUndo } from '../ui/interact.tsx'
import { words as t } from './words.ts'

/** Retain the host's reference identity and selection. Only the completed @ token leaves the prose. */
export function useMentions(context:DraftContext|undefined, input:RefObject<HTMLTextAreaElement>, value:string, edit:(next:string)=>void) {
  const id=useId()
  const [cursor,move]=useState<{value:string; at:number}>()
  const [index,focus]=useState(0)
  const at=cursor?.value===value ? cursor.at : -1
  const token=context && at>0 ? matchMentionTrigger(value.slice(0,at)) : null
  const tree=token && context?.desk.tree.hooks.tree.getSnapshot()
  const rows=tree && tree.scope===context?.root && token ? referenceRows(workspaceIndex(tree).visible, token.query) : []
  const active=Math.min(index,rows.length-1)
  function close(){ move(undefined); focus(0) }
  function update(el:HTMLTextAreaElement){
    if(!context || el.selectionStart!==el.selectionEnd || el.readOnly || document.activeElement!==el) return close()
    const at=el.selectionStart
    if(cursor?.value!==el.value || cursor.at!==at) focus(0)
    move({value:el.value,at})
  }
  function choose(row:WorkspaceEntry) {
    const el=input.current
    if(!el||el.value!==value||!context||!token||el.readOnly)return
    if(!addFiles(context,[row]))return notifyUndo({text:t.invalid})
    const next=value.slice(0,token.start)+value.slice(at)
    close()
    edit(next)
    el.focus()
    requestAnimationFrame(()=>{
      if(el.isConnected && el.value===next) el.setSelectionRange(token.start,token.start)
    })
  }
  function key(e:KeyboardEvent<HTMLTextAreaElement>) {
    if(!token || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey)return false
    if(e.key==='Escape') close()
    else if(rows.length && (e.key==='Enter'||e.key==='Tab')){
      if(!e.repeat && rows[active])choose(rows[active])
    } else if(rows.length && (e.key==='ArrowUp'||e.key==='ArrowDown')){
      focus((active+rows.length+(e.key==='ArrowUp'?-1:1))%rows.length)
    } else return false
    e.preventDefault()
    e.stopPropagation()
    return true
  }
  return {key,close,update,controls:token?id:undefined,option:token&&active>=0?id+'-'+active:undefined,
    menu:token && <div className="nv-reference-picker"><ReferenceOptions {...{id,active,rows,focus,choose}}/></div>}
}
