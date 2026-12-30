import type { WorkspaceReference } from 'noven-ledger/workspace-model'
import type { Desk } from '../desk.ts'
import { deskReference } from '../canvas/desk-context.ts'

type Active={root:string;directoryId?:string|undefined;session:string;port:MessagePort}

/** Only a display name and a single-use handle go to the empty pane. Resolve the
 * real reference once more on click. No model input, clipboard or automatic send. */
export function roomSelection(source:()=>Active|undefined,attach:(ref:WorkspaceReference)=>boolean) {
  let desk:Desk|undefined, release:(()=>void)|undefined
  let last='', id=''
  function read(){
    const owner=source()
    const project=desk?.projectFocus.getSnapshot()
    if(!owner || project?.root!==owner.root || !owner.directoryId)return
    const frame=desk?.desks.current(project.sessionId,owner.root,'placement')
    const ref=frame && deskReference(frame)
    const valid=ref && !ref.unavailable && ((ref.fileId && ref.path)||ref.url) ? ref : undefined
    const label=valid && (frame?.sticker && !frame.focus && frame.sticker.displayTitle || valid.label)
    const key=JSON.stringify([owner.root,owner.directoryId,owner.session,valid?.viewId,
      valid?.fileId,valid?.path,valid?.url,valid?.stickerId,label])
    return {owner,ref:valid,key,label}
  }
  function sync(){
    const now=read()
    if(!now){last=id='';return}
    if(now.key===last)return
    last=now.key
    const {owner,label,ref}=now
    id=ref ? crypto.randomUUID() : ''
    owner.port.postMessage({kind:'selection',root:owner.root,directoryId:owner.directoryId,
      session:owner.session,selection:ref && label?{id,label:label.slice(0,240),folder:!!ref.folder}:null})
  }
  return {
    connect(next:Desk){
      release?.()
      desk=next
      release=next.desks.subscribe(sync)
      sync()
    },
    sync,
    take(handle:unknown){
      const now=read()
      if(!now?.ref || !id || id!==handle || now.key!==last){sync();return}
      id=''
      attach(now.ref)
      last=''
      sync()
    },
    close(){release?.();desk=undefined;last=id=''}
  }
}
