import type { KeyboardEvent } from 'react'
import { applyMarkdownTextEdit, markdownKeyEdit } from './orca/native-chat-markdown-line-edits.ts'
import { stepNativeChatPromptRecall, type NativeChatRecallPosition, type NativeChatSentPrompt } from './orca/native-chat-sent-prompt-history.ts'

export type HistoryEntry = {
  role:string; text:string; kind?:string; pending?:boolean; shortened?:boolean; key?:string; seq?:number
}

// The original app can truncate a turn. Never put a partial instruction into a fresh draft.
function promptsIn(entries:readonly HistoryEntry[]) {
  const prompts:NativeChatSentPrompt[]=[]
  const occurrences=new Map<string,number>()
  for(const item of entries){
    if(item.role!=='user' || (item.kind && item.kind!=='message') || item.shortened || item.pending) continue
    const prompt=item.text.trim()
    if(!prompt || prompts.at(-1)?.prompt===prompt) continue
    // Host keys are hashes of the text, not turn ids. A repeated question is a separate stop.
    const key=item.key ?? String(item.seq ?? prompt)
    const occurrence=occurrences.get(key) ?? 0
    occurrences.set(key,occurrence+1)
    prompts.push({id:key+':'+occurrence,prompt})
  }
  return prompts
}

/** Orca editor operations on the same draft that Noven queues, saves and restores. */
export function composeKey(event:KeyboardEvent<HTMLTextAreaElement>, history:readonly HistoryEntry[],
  position:{current:NativeChatRecallPosition|null}, edit:(value:string)=>void) {
  const {key, currentTarget:input, shiftKey}=event
  if(input.readOnly || event.altKey || event.metaKey || event.ctrlKey) return false
  const {value,selectionStart:start,selectionEnd:end}=input
  if(key==='Enter'||key==='Tab'||key==='ArrowDown'||key==='ArrowRight'){
    const patch=markdownKeyEdit(value,start,end,key,shiftKey)
    if(patch){
      event.preventDefault()
      position.current=null
      const next=applyMarkdownTextEdit(value,patch)
      edit(next)
      requestAnimationFrame(()=>{
        if(input.isConnected && input.value===next) input.setSelectionRange(patch.selection.start,patch.selection.end)
      })
      return true
    }
  }
  if(shiftKey || (key!=='ArrowUp' && key!=='ArrowDown') || start!==end) return false
  if(value && !position.current) return false
  if(value && (key==='ArrowUp'?start!==0:end!==value.length)){
    const line=Number.parseFloat(getComputedStyle(input).lineHeight)
    if(value.includes('\n') || !Number.isFinite(line) || input.scrollHeight>Math.max(input.clientHeight,line)+1) return false
  }
  const step=stepNativeChatPromptRecall({direction:key==='ArrowUp'?'back':'forward',
    prompts:promptsIn(history),position:position.current,draft:value})
  if(!step)return false
  event.preventDefault()
  position.current=step.position
  edit(step.draft)
  requestAnimationFrame(()=>{
    if(input.isConnected && input.value===step.draft) input.setSelectionRange(step.draft.length,step.draft.length)
  })
  return true
}
