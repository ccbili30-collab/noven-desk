import { createSnapshotStore } from 'noven-store'
import type { StudioTrial } from '../../protocol/studio-work.d.ts'
import type { DeskRequest } from '../../protocol/live-desk.ts'
import { type DeskView } from '../canvas/desk-binding.ts'
import { proposeFace, adoptFace, type readDesk } from '../canvas/desk-arrange.ts'
import type { DeskCover } from '../canvas/desk-scroll.ts'
import { showFaceTrial, type Choice } from '../canvas/face-trial.ts'

type Receipt = ReturnType<typeof readDesk>['receipt']
type Offer = {
  abort: AbortController
  decide: (choice: Choice) => void
  reveal: () => void
  dispose: () => void
}

/**
 * A decision lives in the room, not in its chat transcript. The tool returns
 * immediately. Its lifetime cannot approve a write, or resurrect a discarded one.
 */
export function nativeTrial(obstruction:DeskCover){
  const state=createSnapshotStore<StudioTrial|null>(null)
  let offer: Offer | undefined
  let resultStamp: string | undefined
  let outcome: { id: string; status: 'declined' | 'saved' | 'expired' } | undefined
  function clear(){
    const previous=offer
    offer=undefined
    previous?.dispose()
    previous?.abort.abort()
    state.set(null)
  }
  function present(request:DeskRequest, receipt:Receipt, view:DeskView, refresh:()=>DeskView|undefined) {
    if (offer) return
    const { tile,caption }=proposeFace(view, request, receipt)
    const { doc,grip }=view
    if (!doc || !grip) return
    const root=view.frame.root
    const abort=new AbortController()
    const id=request.id
    const title=tile.displayTitle || tile.title
    const phase=(value:StudioTrial['phase'])=>{
      if (offer?.abort!==abort) return
      surface?.stage(value)
      state.set({id,title,caption,page:view.cap.label,phase:value})
    }
    const finish=(status: NonNullable<typeof outcome>['status'])=>{
      if (offer?.abort!==abort) return
      resultStamp=view.stamp
      outcome={id:tile.id,status}
      clear()
    }
    const decide=(choice:Choice)=>{
      const current=state.getSnapshot()
      if (offer?.abort!==abort) return
      if (!current) {
        if(choice==='decline')finish('expired')
        return
      }
      if (current.phase==='saving' || current.phase==='failed') return
      if(choice==='decline') { finish(current.phase==='preview'?'declined':'expired'); return }
      if (current.phase!=='preview' || !surface?.ready()) return
      const desk=refresh()
      if (!desk || desk.fingerprint!==receipt.fingerprint) { phase('stale'); return }
      phase('saving')
      void adoptFace(desk,request,receipt,abort.signal,()=>phase('failed')).then(
        ()=>finish('saved'),
        ()=>phase('stale')
      )
    }
    const surface=showFaceTrial({
      doc,tile,decide,obstruction,
      onReady:()=>{
        if(offer?.abort!==abort)return
        const latest=refresh()
        phase(latest && latest.fingerprint!==receipt.fingerprint ? 'stale' : 'preview')
      },
      current:()=>{
        const now=grip.describe()
        return now.root===root && now.cap===view.cap.id && now.scope===view.place.scope &&
          grip.tiles().some(entry=>entry.id===tile.id && entry.fileId===tile.fileId && !entry.unavailable)
      }
    })
    if (!surface) return
    const watch=()=>{
      if(offer?.abort!==abort || state.getSnapshot()?.phase!=='preview') return
      const live = refresh()
      if (live && live.fingerprint!==receipt.fingerprint) phase('stale')
    }
    const unsubscribe=view.place.writer.subscribe(watch)
    doc.addEventListener('noven-board-changed',watch,{signal:abort.signal})
    offer={
      abort,decide,
      reveal(){
        if (abort.signal.aborted) return
        const desk = refresh()
        if (!desk || desk.fingerprint!==receipt.fingerprint) {
          if (state.getSnapshot()?.phase==='preview') phase('stale')
          return
        }
        desk.place.reveal?.(desk.frame.room, desk.cap.id, tile.id, ()=>{
          if(abort.signal.aborted || offer?.abort!==abort || state.getSnapshot()?.phase!=='preview')return false
          const latest=refresh()
          if(!latest || latest.fingerprint!==receipt.fingerprint){phase('stale');return false}
          surface.reveal()
          return true
        })
      },
      dispose(){unsubscribe();surface.dispose()}
    }
    outcome=undefined
    if (surface.ready()) phase('preview')
    return tile.id
  }
  return {
    state, present,
    reveal(id:string){
      if(state.getSnapshot()?.id===id)offer?.reveal()
    },
    decide(id:string,choice:Choice){
      if (state.getSnapshot()?.id===id) offer?.decide(choice)
    },
    result(stamp:string){return stamp===resultStamp ? outcome : undefined},
    reset(){outcome=undefined;clear()}
  }
}
