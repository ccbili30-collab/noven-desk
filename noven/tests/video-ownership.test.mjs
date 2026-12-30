import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { resolve } from 'node:path'
import test from 'node:test'
import { build } from 'esbuild'

const {outputFiles}=await build({
  absWorkingDir:resolve(import.meta.dirname,'..'),tsconfig:'tsconfig.json',
  bundle:true,platform:'node',format:'esm',write:false,
  entryPoints:['src/frontend/canvas/project-video.ts'],
})
const {mountProjectVideo,linkProjectVideo}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'))

test('a canceled seek and a gesture between chat visits both prevent a late play', {timeout:3000},async(t)=>{
  const pending=Promise.withResolvers()
  class WaitingVideo extends EventTarget {
    seeking=true
    played=0
    currentTime=1.25
    readyState=1
    HAVE_METADATA=1
    HAVE_CURRENT_DATA=2
    addEventListener(event,...args) {
      if (event==='canplay') pending.resolve()
      super.addEventListener(event,...args)
    }
    play(){this.played++}
    pause(){}
    remove(){this.parentNode=null}
    removeAttribute(){}
    load(){}
  }
  globalThis.document={createElement:()=>new WaitingVideo()}
  globalThis.ResizeObserver=class {observe(){} disconnect(){}}
  t.after(()=>{delete globalThis.document;delete globalThis.ResizeObserver})
  const host={append(video){this.video=video;video.parentNode=this}}
  const source={id:'live',file:'A.mp4',fileId:'abc',width:200,height:100}
  const remove=mountProjectVideo(host,'/desk',source.file,source.fileId,'local',()=>{})
  t.after(remove)
  function visit(){
    const {port1,port2}=new MessageChannel()
    const close=linkProjectVideo('/desk','dir',source,port1,()=>true,async()=>true,()=>{})
    t.after(()=>{close();port2.close()})
    const next=async()=> (await once(port2,'message'))[0]
    const play=request=>port2.postMessage({kind:'request',movie:{id:source.id,by:'assistant',input:{action:'play'},request}})
    return {close,next,play,port2}
  }
  const first=visit()
  assert.equal((await first.next()).kind,'file')
  first.play('old')
  await pending.promise
  first.port2.postMessage({kind:'cancel',request:'old'})
  assert.deepEqual(await first.next(),{kind:'reply',request:'old',reply:{problem:'detached'}})
  host.video.seeking=false
  host.video.readyState=2
  host.video.dispatchEvent(new Event('seeked'))
  first.close()
  host.video.dispatchEvent(new Event('pointerdown'))
  const back=visit()
  assert.equal((await back.next()).kind,'file')
  back.port2.postMessage({kind:'control',by:'assistant'})
  assert.equal((await back.next()).kind,'take')
  back.play('new')
  assert.deepEqual(await back.next(),{kind:'reply',request:'new',reply:{problem:'taken'}})
  assert.equal(host.video.played,0)
  back.close()
})
