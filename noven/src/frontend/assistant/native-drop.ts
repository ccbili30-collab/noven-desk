import type { Desk } from '../desk.ts'
import { spatialPhysics } from '../canvas/spatial-physics.ts'
import { notifyUndo } from '../ui/interact.tsx'
import type { WorkspaceReference } from 'noven-ledger/workspace-model'
import { droppedReferences } from './reference-source.ts'
import { words } from './words.ts'

/** The native pane is alongside our frame. Both its bounds and the hand use the same window coordinates. */
export function nativeDrop(desk:Desk, root:string, panel:()=>DOMRect|null,
  preview:(label:string)=>void, attach:(...refs:WorkspaceReference[])=>boolean) {
  let hover = ''
  const release = spatialPhysics.registerDropZone({
    id:'native-composer',
    kind:'composer-spoke',fieldRadius:0,inhaleMargin:0,
    getRect:panel,
    visibleAt:()=>true,
    accepts:entity=>entity.root===root && !!(entity.fileId || entity.entries?.length || entity.isPortal || entity.url),
    onFieldUpdate(entity,hit) {
      const next=hit?.inside ? entity?.label || words.dropReference : ''
      if (next!==hover) {hover=next; preview(next)}
      if (hit?.inside) return words.dropReference
    },
    onDrop(entity) {
      const refs=droppedReferences(desk,root,entity)
      if(!refs.length || !attach(...refs)) notifyUndo({text:words.invalid})
      // Consumed even on a stale reference. There must be no fallback move or parked copy.
      return true
    }
  })
  return ()=>{
    release()
    if (hover) preview('')
  }
}
