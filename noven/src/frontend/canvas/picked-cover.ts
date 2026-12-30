import { faceOwner, setStickerFace, type DeskTile } from 'noven-ledger/workspace-board'
import { layoutStorageKey } from 'noven-ledger/workspace-model'
import { type LayoutSession } from './layout-session.ts'
import { physicalDesk, relinquish } from './physical-desk.ts'
import { showFaceTrial, type Choice } from './face-trial.ts'
import { storeProjectImage } from './spatial-media.ts'
import { acceptFace } from './accept-face.ts'

type Pick = {
  doc: Document
  root: string
  cap: string
  tile: DeskTile
  url: string
  writer: LayoutSession
  observed: Readonly<Record<string,string>> | undefined
  failed: (error:unknown)=>void
}

/** A picked image stays in memory until the author accepts it. The camera,
 * image picker and a generated illustration never implicitly approve each other. */
export function pickedCover({doc,root,cap,tile,url,writer,observed,failed}:Pick) {
  const grip = physicalDesk.get(doc)
  if (!grip) return
  const {scope} = grip.describe()
  const history=grip.history()
  const original=faceOwner(tile)
  if (!original) return
  const find=()=>{
    const here=grip.describe()
    if (here.scope!==scope || here.root!==root || here.cap!==cap) return
    return grip.tiles().find(item=>item.id===tile.id && faceOwner(item)===original &&
      item.fileId===tile.fileId && item.portalTarget?.fileId===tile.portalTarget?.fileId)
  }
  const current=()=>{
    const actual=find()
    return !!actual && tile.coverUrl===actual.coverUrl &&
      tile.illustration?.art===actual.illustration?.art && tile.illustration?.caption===actual.illustration?.caption
  }
  if (!current()) return
  const abort=new AbortController()
  const {signal}=abort
  let writing=false
  function done() {
    surface?.dispose()
    abort.abort()
  }
  const choose=async (choice:Choice)=>{
    if(writing || signal.aborted) return
    if(choice==='decline') {done();return}
    if(!current() || writer.get().status!=='ready') {done();failed(relinquish());return}
    writing=true
    surface?.stage('saving')
    try {
      const before=writer.get().data
      const image=await storeProjectImage(root,url)
      if(!image)throw new Error('Cover could not be stored')
      await acceptFace({
        tile, writer, observed, signal, history, key:layoutStorageKey(before,'noven.sp3:'+scope),
        before, next:setStickerFace(before,tile,'cover',image), current,
        canUndo:()=>!!find() && !grip.describe().busy, onFailure:()=>surface?.stage('failed')
      })
    } catch(error) {
      if (!signal.aborted) failed(error)
    } finally {
      done()
    }
  }
  const surface=showFaceTrial({doc,tile,current:()=>writing ? !!find() : current(),decide:choice=>void choose(choice),cover:url})
  if (!surface) {failed(relinquish());return}
  doc.addEventListener('noven-board-changed',()=>{if(!writing && !current())done()},{signal})
  doc.defaultView?.addEventListener('pagehide',done,{signal})
}
