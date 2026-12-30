import type { ShellT } from '../locales.ts'
import { Menu } from '../ui/primitives.tsx'
import { actionItem } from '../ui/Actions.tsx'
import { removePermanently } from './permanent.ts'
import { spatialTrash } from './spatial-trash.ts'

export type TrashTarget={id:string;node:HTMLElement}

/** Both trash views restore by original identity. A menu never selects by file name. */
export function TrashMenu({root,target,close,t,refresh}:{
  root:string;target:TrashTarget;close():void;t:ShellT;refresh?():void
}){
  const {node,id}=target
  const item=spatialTrash.getItems(root).find(row=>row.id===id)
  if(!item)return null
  const items=[actionItem('restore')]
  if(!item.recoverOnly)items.push(actionItem('purge',{label:t('spatial.trash.purge')+'…'}))
  const anchor=()=>{
    const r=node.getBoundingClientRect()
    const frame=node.ownerDocument.defaultView?.frameElement?.getBoundingClientRect()
    return new DOMRect((frame?.x??0)+r.x,(frame?.y??0)+r.y,r.width,r.height)
  }
  return <Menu open autoFocus compact portal anchor={null} anchorElement={node} align="end" getAnchorRect={anchor}
    items={items} onClose={close} onSelect={key=>{
      close()
      const work=key==='restore'?spatialTrash.restore(root,id):removePermanently(t,root,id)
      void work.then(()=>refresh?.())
    }}/>
}
