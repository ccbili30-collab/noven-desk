import { useSyncExternalStore } from 'react'
import {referenceLimit, linkedAddresses, type WorkspaceReference } from 'noven-protocol'
import { workspaceIndex } from 'noven-ledger/workspace-model'
import { spatialBridge } from '../canvas/spatial-bridge.ts'
import { ActionButton } from '../ui/Actions.tsx'
import { fileGlyphFor } from '../ui/fileGlyph.tsx'
import { glyph,Button } from '../ui/primitives.tsx'
import type { DisplayReference } from '../canvas/desk-context.ts'
import type { ThreadProps } from './Panel.tsx'
import { detach } from './draft-address.ts'
import { words as t } from './words.ts'

type Pins = Pick<ThreadProps, 'refs' | 'pin' | 'desk'>

export function useStaleReferences({desk,refs}:Pick<Pins,'desk'|'refs'>){
  const tree=desk.tree.hooks.tree
  const snapshot=useSyncExternalStore(tree.subscribe,tree.getSnapshot)
  return refs.filter(ref=>{
    if(ref.unavailable||snapshot?.scope!==ref.root)return true
    const index=workspaceIndex(snapshot)
    return [[ref.path,ref.fileId],[ref.room,ref.roomId],[ref.desk,ref.deskId]].some(([path,id])=>{
      if(!path)return false
      const row=index.byPath.get(path)
      return !id||row?.fileId!==id||row.hidden
    })
  })
}

/** Keep the navigation target distinct from the remove button. The desk resolves
 * the current file identity or sticker before navigating to the original. */
export function Reference({
  desk,
  item,
  remove,stale=false,
}: Pick<Pins, 'desk'> & { stale?:boolean; item: DisplayReference; remove?: () => void }) {
  function open() {
    const project = desk.projectFocus.getSnapshot()
    if (!project || item.root !== project.root) return
    const snapshot = desk.tree.hooks.tree.getSnapshot()
    if (snapshot?.scope !== project.root) return
    spatialBridge.dispatch({
      kind: 'openReference',
      root: item.root,
      sessionId: project.sessionId,
      ref: item,
    })
  }
  return <ReferenceChip item={item} open={open} {...(remove&&{remove})} stale={stale}/>
}

export function ReferenceChip({item,open,remove,stale=false}:{
  item:DisplayReference; open:()=>void; remove?:()=>void; stale?:boolean
}){
  const canOpen = item.path || item.stickerId || item.desk
  if (!remove && !canOpen && !item.room) return null
  const name = item.label || item.path || item.desk
  return (
    <span className="nv-chat-ref" data-reference={item.kind} data-unavailable={stale||undefined}>
      <Button variant="plain"
        onClick={open}
        disabled={!canOpen||stale}
        title={item.path ? item.root + '/' + item.path : item.url || item.desk || name}
      >
        {item.folder?glyph('folder'):item.path?fileGlyphFor(item.path):glyph(item.url||item.webKey?'globe':'pin')}
        <span>{name}{stale&&' · '+t.changedFile}</span>
      </Button>
      {remove && <ActionButton action="detach" hit={24} onClick={remove}/>}
    </span>
  )
}

export function References({ desk, refs, pin, original = false,stale=[] }: Pins & { original?: boolean;stale?:WorkspaceReference[] }) {
  if (!refs.length) return null
  return (
    <div className="nv-chat-refs">
      {refs.length>referenceLimit && <span role="alert">{t.referenceLimit
        .replace('{count}',String(refs.length)).replace('{max}',String(referenceLimit))}</span>}
      {refs.map((item, i) => (
        <Reference key={item.stickerId||item.fileId||i} desk={desk} item={item} stale={stale.includes(item)} remove={() => pin((rows) => detach(rows, item))} />
      ))}
      {original && <small>{t.addresses}</small>}
    </div>
  )
}

/** External chats can receive plain text. Do not silently attach file contents or
 * replace a file that was moved while the author was writing. */
export function referenceText({ desk, root, refs }: Pick<ThreadProps, 'desk' | 'root' | 'refs'>): string | undefined {
  if (!refs.length) return ''
  const snapshot = desk.tree.hooks.tree.getSnapshot()
  if (snapshot?.scope !== root) return
  const index = workspaceIndex(snapshot)
  for(const ref of refs){
    if(!ref.path)continue
    const row=index.byPath.get(ref.path)
    if(!row||row.hidden||row.fileId!==ref.fileId)return
  }
  return linkedAddresses(root,refs)
}
