/** Compare the real sidebar slider in the same HTML document in an isolated browser and desktop. */
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { performance } from 'node:perf_hooks'
import { writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { saveWindow } from './record-window.mjs'
import { engine } from './identity.mjs'

const now=()=>performance.timeOrigin+performance.now()
function startProbe(prepared=false){
  if(!prepared){
    document.querySelector('#bar [data-v=B]').click()
    document.querySelector('#more').click()
  }
  window.taps=[]
  window.motions=[]
  document.addEventListener('pointermove',e=>{
    if(e.buttons===1)window.motions.push({x:e.clientX,at:performance.timeOrigin+performance.now()})
  },true)
  document.addEventListener('pointerdown',e=>window.taps.push([e.clientX,e.clientY,e.target.tagName,e.target.id]),true)
  const bar=document.querySelector('#size')
  const chip=document.createElement('i')
  chip.style.cssText='position:fixed;top:0;left:0;width:22px;height:22px;z-index:999999;pointer-events:none;background:#000'
  if(!prepared)document.body.append(chip)
  const records=[]
  let pending=0
  bar.addEventListener('input',()=>{
    const at=performance.timeOrigin+performance.now()
    const size=Number(bar.value)
    if(document.querySelector('output').textContent!==size+' 像素')return
    const green=(size-246)*2
    chip.style.background=size>290?'rgb(245,'+green+',16)':'rgb(16,'+green+',245)'
    cancelAnimationFrame(pending)
    pending=requestAnimationFrame(()=>{
      const width=document.querySelector('.frame aside').getBoundingClientRect().width
      records.push({at,size,width,motion:window.motions.length,paint:performance.timeOrigin+performance.now()})
    })
  })
  window.measurements=records
}
function dimension(){
  const position=(el)=>{
    const {x,y,width,height}=el.getBoundingClientRect()
    return {x,y,width,height}
  }
  const body=document.querySelector('.scroller')
  return {width:innerWidth,height:innerHeight,ratio:devicePixelRatio,
    bar:position(document.querySelector('#size')),input:position(document.querySelector('.editor textarea')),
    scroll:position(body), scrollHeight:body.scrollHeight, text:document.querySelector('.editor textarea').value}
}
// A frame returned by the mirror may trail changes to the document by more than one paint.
// Observe just the color tag in a decoded image, at the next presentation opportunity.
function watchImage(){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=1
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  const series=window.presented=[]
  document.addEventListener('load',e=>{
    const image=e.target
    if(!image.matches?.('.nv-run-pixels img'))return
    requestAnimationFrame(()=>{
      if(!image.naturalWidth||!image.complete)return
      const x=11*image.naturalWidth/1152, y=11*image.naturalHeight/720
      ctx.drawImage(image,x,y,1,1,0,0,1,1)
      const [r,g,b]=ctx.getImageData(0,0,1,1).data
      const red=r>b
      const last=series.at(-1)
      if(Math.abs(r-b)>125 && (last?.red!==red || Math.abs(g-last.g)>2))series.push({g,red,paint:performance.timeOrigin+performance.now()})
    })
  },true)
}
function stats(list){
  const ordered=list.slice().sort((a,b)=>a-b)
  const value=p=>Number(ordered[Math.ceil(ordered.length*p)-1]?.toFixed(1))
  return {median:value(.50),p95:value(.95),max:value(1)}
}
async function measure({page,read,box,method,instance,openTime}){
  await read(startProbe)
  await delay(410)
  const before=await read(dimension)
  assert(before.width>0 && before.height>0)
  const mirrored=method==='picture'
  if(mirrored)await page.evaluate(watchImage)
  let {bar}=before
  const abs=(rect,x,y=.5)=>[box.x+(rect.x+x*rect.width)*box.width/before.width,box.y+(rect.y+y*rect.height)*box.height/before.height]
  console.log(method,'实际内容尺寸',before,box)
  const durations=[],changes=[],started=now()
  const ends=[]
  const metric=async()=>instance?.evaluate(({app})=>app.getAppMetrics().reduce((total,m)=>({
    cpu:total.cpu+m.cpu.percentCPUUsage,workingMB:total.workingMB+m.memory.workingSetSize/1024
  }),{cpu:0,workingMB:0}))
  const baseline=await metric()
  for(let i=0;i<27;i++){
    const red=i%2===0
    bar=(await read(dimension)).bar
    const xy=abs(bar,red ? .84 : .16)
    await page.mouse.move(...xy)
    const start=now()
    await page.mouse.down()
    await page.mouse.up()
    await delay(250)
    const sample=await read(()=>window.measurements.at(-1))
    if(!(sample?.at>=start-2))console.log('错位',await read(()=>window.taps.slice(-4)),await read(dimension),await page.locator('[data-preview-input]:visible').first().boundingBox({timeout:300}).catch(()=>null))
    assert(sample?.at>=start-2 && (sample.size>290)===red,JSON.stringify({start,sample,i,xy}))
    if(i>=25)ends.push(abs((await read(dimension)).bar,red?.84:.16))
    const frame=mirrored?await page.evaluate(()=>window.presented.at(-1)):sample
    assert(frame?.paint>=start-2 && (!mirrored || frame.red===red),JSON.stringify({start,sample,frame,i}))
    assert(Math.abs(sample.width-sample.size)<3,JSON.stringify(sample))
    if(i>2){
      changes.push(sample.at-start)
      durations.push(frame.paint-start)
    }
  }
  const end=await metric()
  const count=await read(()=>window.measurements.length)
  const displayed=mirrored ? await page.evaluate(()=>window.presented.length) : count
  bar=(await read(dimension)).bar
  await page.mouse.move(...abs(bar,.84))
  await page.mouse.down()
  // Stay inside the active range and ensure the toolbar is stable at both widths.
  assert(Math.abs(ends[1][0]-ends[0][0]-bar.width*.68)<1)
  for(const target of [ends[0],ends[1],ends[0]])await page.mouse.move(...target,{steps:20})
  await page.mouse.up()
  await delay(380)
  const drag=await read(()=>window.measurements.slice())
  const moves=await read(()=>window.motions.slice())
  const live=mirrored?await page.evaluate(()=>window.presented.slice()):drag
  const visible=live.slice(displayed+1).map((frame,index)=>frame.paint-live[displayed+index].paint)
  const pairs=drag.slice(count+1).map((sample,index)=>{
    const previous=drag[count+index]
    return {duration:sample.paint-previous.paint,before:previous.size,after:sample.size,inputs:sample.motion-previous.motion}
  })
  const directions=[]
  for (const pair of pairs){
    const sign=Math.sign(pair.after-pair.before)
    if(sign && directions.at(-1)!==sign)directions.push(sign)
  }
  assert.deepEqual(directions,[-1,1,-1],'单向拖动时没有回跳')
  const gaps=pairs.map(pair=>pair.duration)
  const uninterrupted=pairs.filter(pair=>pair.inputs===1).map(pair=>pair.duration)
  const input=abs((await read(dimension)).input,.15)
  await page.mouse.click(...input)
  await delay(160)
  await page.keyboard.insertText('纸桥，夏日来信。')
  await delay(380)
  const typed=(await read(dimension)).text
  const viewport=await read(dimension)
  await page.mouse.move(...abs(viewport.scroll,.5))
  await page.mouse.wheel(0,560)
  await delay(290)
  const scrolled=await read(()=>document.querySelector('.scroller').scrollTop)
  const elapsed=now()-started
  await metric()
  await delay(1300)
  const idle=await metric()
  const result={method,openTime:Math.round(openTime),presented:live.length-displayed,visibleGaps:visible.length?stats(visible):null,display:[box.width,box.height],intervals:uninterrupted.length?stats(uninterrupted):null,longest:pairs.toSorted((a,b)=>b.duration-a.duration)[0],moves:moves.length,dragGaps:gaps.length?stats(gaps):null,idle,dimensions:[before.width,before.height],ratio:before.ratio,changes,frames:durations,
    change:stats(changes),ready:stats(durations),dragFrames:drag.length-count,lastWidth:drag.at(-1)?.width,
    chinese:typed.includes('夏日来信'),scrolled,elapsed,baseline,end}
  console.log('结果',JSON.stringify(result))
  if(process.env.NOVEN_CAPTURE_DIR) {
    const folder=process.env.NOVEN_CAPTURE_DIR
    writeFileSync(join(folder,method+'.json'),JSON.stringify(result,null,2))
    const path=join(folder,method+'.png')
    if(instance)await saveWindow(instance,page,path)
    else await page.screenshot({path,scale:'device'})
  }
  if(!mirrored)assert(result.chinese && result.lastWidth<276 && result.scrolled>0)
}
export async function measurePrototype(instance,page,project){
  const file='对话原型.html'
  await page.locator('[data-native-chat-prompt-editor=true]:visible').last().waitFor({timeout:16000})
  await page.locator('[data-preview-trigger]:visible').first().click()
  const firstClick=now()
  await page.locator('[data-preview-picker]').getByRole('button',{name:file,exact:true}).click()
  const input=page.locator('[data-preview-input]:visible').first()
  await input.waitFor()
  await page.locator('[data-preview-input] webview:visible,.nv-run-pixels img:visible').first().waitFor()
  const direct=!!await input.locator('webview').count()
  const read=fn=>instance.evaluate(({webContents},expr)=>{
    const guest=webContents.getAllWebContents().find(w=>w.getURL().startsWith('https://preview.noven.invalid/'))
    if(!guest)throw Error('没有收到试用网页')
    return guest.executeJavaScript(expr)
  },'('+fn.toString()+')()')
  if (!direct) await page.locator('.nv-run-pixels img:visible').first().evaluate(img=>img.decode().catch(()=>{}))
  for(let i=0;i<240;i++){
    if(await read(()=>document.querySelector('#size')?.isConnected===true).catch(()=>false))break
    await delay(10)
  }
  const openTime=now()-firstClick
  await delay(480)
  {
    for(let i=0;i<6;i++){
      const {width,height}=await input.boundingBox()
      if(Math.abs(width-1152)<1&&Math.abs(height-720)<1)break
      await instance.evaluate(({BrowserWindow},[dx,dy])=>{
        const win=BrowserWindow.getAllWindows().find(w=>w.webContents.getType()==='window' && !w.webContents.getURL().startsWith('https://preview.'))
        const [w,h]=win.getSize()
        win.setSize(Math.round(w+dx),Math.round(h+dy))
      },[1152-width,720-height])
      await delay(450)
    }
  }
  await measure({page,read,box:await input.boundingBox(),method:direct?'direct':'picture',instance,openTime})
  if(!direct)return
  const {chromium}=createRequire(join(engine,'package.json'))('playwright')
  const browser=await chromium.launch({channel:'chrome',headless:true,args:['--use-mock-keychain','--no-first-run']})
  try {
    const {width,height,ratio}=await read(dimension)
    const tab=await browser.newPage({viewport:{width,height},deviceScaleFactor:ratio})
    await tab.route(/^https?:/,route=>route.abort())
    const firstOpen=now()
    await tab.goto(pathToFileURL(join(project,file)).href)
    await measure({page:tab,read:fn=>tab.evaluate(fn),box:{x:0,y:0,width,height},method:'browser',openTime:now()-firstOpen})
  }finally{await browser.close()}
}

export async function followPrototype({instance,call,page,save}){
  const began=now()
  const {id}=await call({action:'open',file:'对话原型.html'})
  const guest=page.locator('.nv-live-page[data-visible] webview').first()
  await guest.waitFor()
  const openMs=Math.round(now()-began)
  const original=await instance.evaluate(({webContents})=>webContents.getAllWebContents().find(w=>w.getURL().startsWith('https://preview.noven.invalid/'))?.id)
  assert(original,'原型已经运行')
  const read=(fn,arg)=>instance.evaluate(({webContents},[fn,arg,original])=>{
    const target=webContents.fromId(original)
    if(!target||!target.getURL().startsWith('https://preview.noven.invalid/'))throw Error('试用窗口消失')
    return target.executeJavaScript('('+fn+')('+JSON.stringify(arg)+')')
  },[fn.toString(),arg,original])
  const send=input=>call({id,...input})
  const point=(rect,x=.5)=>({x:Math.round(rect.x+x*rect.width),y:Math.round(rect.y+rect.height*.5)})
  for(const selector of ['#bar [data-v=B]','#more']){
    const rect=await read(s=>document.querySelector(s).getBoundingClientRect().toJSON(),selector)
    await send({action:'click',...point(rect)})
  }
  await read(startProbe,true)
  await read(()=>{
    window.resizes=[]
    window.addEventListener('resize',()=>window.resizes.push({w:innerWidth,h:innerHeight,time:performance.now()}))
  })
  async function compare(name) {
    await delay(420)
    await save(name)
    // A single temporary resize can shift the assistant's next target, even if the
    // final viewport looks unchanged. Include the hidden and narrow phases.
    await delay(180)
    assert.deepEqual(await read(()=>window.resizes),[])
  }
  const before=await read(dimension)
  const metrics=()=>instance.evaluate(({app})=>app.getAppMetrics().reduce((acc,m)=>{
    acc.memory+=m.memory.workingSetSize/1024;acc.cpu+=m.cpu.percentCPUUsage
    return acc
  },{memory:0,cpu:0}))
  if(process.argv.includes('--follow-duration')){
    const { compareViews }=await import('./preview-duration-smoke.mjs')
    await compareViews({page,call,send,save,read,dimension,point,metrics,stats,now})
    await send({action:'close'})
    return
  }
  async function pass(visible){
    const flights=[],paint=[]
    await page.evaluate(id=>{
      window.feed={count:0,chars:0}
      window.release=window.api.app.onStudioPreview(({update})=>{
        if(update.type==='frame'&&update.frame.id===id&&update.watch&&update.frame.jpeg&&!update.frame.sight){
          window.feed.count++;window.feed.chars+=update.frame.jpeg.length
        }
      })
    },id)
    await metrics()
    for(let i=0;i<8;i++){
      const bar=(await read(dimension)).bar
      const start=now()
      const result=await send({action:'click',...point(bar,i%2===0?.86:.16)})
      const finish=now()
      assert.equal(result.id,id)
      const actual=await read(()=>window.measurements.at(-1))
      assert(actual?.at>start-1&&Math.abs(actual.size-actual.width)<3&&(actual.size>290)===(i%2===0),JSON.stringify({visible,actual,i}))
      flights.push(finish-start)
      paint.push(actual.paint-actual.at)
    }
    const result={visible,commandRoundtrip:stats(flights),paintAfterInput:stats(paint),usage:await metrics(),recorded:await page.evaluate(()=>{window.release();return window.feed})}
    console.log('跟随开关对照',JSON.stringify(result))
    return result
  }
  await delay(500)
  const shown=await pass(true)
  await compare('跟随-同一份原型')
  await page.locator('[data-preview-deck]:visible').getByRole('button',{name:'收起运行画面'}).first().click()
  await page.locator('[data-preview-deck]:visible').waitFor({state:'hidden'})
  await delay(500)
  const hidden=await pass(false)
  assert.equal(hidden.recorded.count,0)
  await page.locator('[data-preview-trigger]:visible').first().click()
  await guest.waitFor()
  const after=await read(dimension)
  assert.deepEqual([after.width,after.height],[before.width,before.height])
  const width=await instance.evaluate(({BrowserWindow})=>{
    const win=BrowserWindow.getAllWindows().find(w=>w.webContents.getType()==='window')
    const [width,height]=win.getSize()
    win.setSize(1020,height)
    return width
  })
  await delay(520)
  const narrow=await read(dimension)
  assert.deepEqual([narrow.width,narrow.height],[before.width,before.height])
  await send({action:'click',...point(narrow.input)})
  await send({action:'type',text:'六月的读者'})
  const typed=await read(dimension)
  assert(typed.text.includes('六月的读者'))
  await compare('跟随-缩窄后仍能输入')
  const screen=page.locator('[data-preview-pane=page]:visible')
  const hand=screen.locator('[data-preview-input]')
  await screen.getByRole('button',{name:'我来操作',exact:true}).click()
  await hand.waitFor({timeout:4400})
  const current=await guest.boundingBox()
  const caret=point(typed.input,.92)
  await page.mouse.click(current.x+caret.x*current.width/before.width,current.y+caret.y*current.height/before.height)
  await page.waitForFunction(()=>document.activeElement?.matches('.nv-live-page[data-preview-input] webview'),undefined,{timeout:2000})
  await page.keyboard.press('End')
  await page.keyboard.insertText('，七月见')
  const mine=await read(dimension)
  assert.equal(mine.text,typed.text+'，七月见')
  await read(()=>{
    window.held=[]
    for(const k of ['keydown','keyup'])window.addEventListener(k,e=>{ if(e.code==='ArrowRight')window.held.push(k) },true)
  })
  // Exercise the desktop input path. Browser debugging commands bypass before-input-event.
  const directInput=event=>instance.evaluate(({webContents},event)=>{
    const guest=webContents.getAllWebContents().find(w=>w.getURL().startsWith('https://preview.noven.invalid/'))
    guest.sendInputEvent(event)
  },event)
  // A focus change inside the host may not fire a blur event on the guest.
  const composer=page.locator('[data-native-chat-prompt-editor=true]:visible').last()
  await read(()=>{
    window.physical={keydown:[],keyup:[]}
    window.listener=new AbortController()
    for(const type of ['keydown','keyup'])window.addEventListener(type,e=>{
      window.physical[type].push([e.code,e.location])
      e.preventDefault()
    },{capture:true,signal:window.listener.signal})
  })
  const held=[',','.',';','/','[','-','num2','numadd','numdec','numsub','numdiv','nummult']
  for(const keyCode of held)await directInput({type:'keyDown',keyCode})
  await directInput({type:'keyDown',keyCode:'3',modifiers:['iskeypad']})
  await directInput({type:'keyDown',keyCode:'Enter',modifiers:['iskeypad']})
  await directInput({type:'keyDown',keyCode:'Shift',modifiers:['right']})
  const {keydown,keyup}=await read(()=>window.physical)
  assert.equal(keydown.length,held.length+3)
  assert.deepEqual(keyup,[])
  await composer.click()
  const end=now()+2500
  while(now()<end && await read(()=>window.physical.keyup.length)<keydown.length)await delay(20)
  assert.deepEqual(await read(()=>window.physical.keyup),keydown,'离开作品时按标点、数字键区和左右位置松键')
  await read(()=>window.listener.abort())
  assert(await composer.evaluate(el=>el===document.activeElement))
  assert.equal((await read(dimension)).text,mine.text)
  console.log('从作品点回对话，标点和数字键区逐个在原页松开，草稿保留焦点。')
  await page.mouse.click(current.x+caret.x*current.width/before.width,current.y+caret.y*current.height/before.height)
  await page.keyboard.press('End')
  await directInput({type:'keyDown',keyCode:'Right'})
  assert.deepEqual(await read(()=>window.held),['keydown'])
  await screen.getByRole('button',{name:'交给助手',exact:true}).click()
  await hand.waitFor({state:'hidden'})
  assert.deepEqual(await read(()=>window.held),['keydown','keyup'])
  // Keep the real composer focused. A misrouted edit can silently corrupt the user's draft.
  await composer.focus()
  await page.keyboard.insertText('不要改我的草稿')
  await page.evaluate(()=>{
    window.outerKeys=[]
    for(const type of ['input','keydown','keyup'])document.addEventListener(type,event=>window.outerKeys.push(event.type),true)
  })
  await send({action:'type',text:'。'})
  assert.equal((await read(dimension)).text,mine.text+'。')
  await send({action:'key',key:'Backspace'})
  assert.equal((await read(dimension)).text,mine.text)
  await send({action:'key',key:'ArrowLeft'})
  await send({action:'key',key:'Delete'})
  await send({action:'type',text:'见。'})
  assert.equal((await read(dimension)).text,mine.text+'。')
  await send({action:'key',key:'Enter'})
  await send({action:'key',key:'k'})
  assert.equal((await read(dimension)).text,mine.text+'。\nk')
  await send({action:'key',key:'Backspace'})
  await send({action:'key',key:'Backspace'})
  assert.equal((await read(dimension)).text,mine.text+'。')
  assert.deepEqual(await page.evaluate(()=>window.outerKeys),[])
  assert((await composer.innerText()).includes('不要改我的草稿'))
  assert(await composer.evaluate(el=>el === document.activeElement))
  await compare('交还后在原输入处继续')
  await screen.getByRole('button',{name:'我来操作',exact:true}).click()
  await hand.waitFor({timeout:4400})
  await read(()=>{
    window.held=[]
    for(const k of ['mousedown','mouseup','click'])window.addEventListener(k,()=>window.held.push(k),true)
  })
  await directInput({type:'mouseDown',button:'left',x:6,y:6,clickCount:1})
  assert.deepEqual(await read(()=>window.held),['mousedown'])
  await screen.getByRole('button',{name:'交给助手',exact:true}).click()
  await hand.waitFor({state:'hidden'})
  assert.deepEqual(await read(()=>window.held),['mousedown','mouseup'])
  console.log('窄窗内助手输入、本人接着写、交还后助手续写同一句，页面尺寸始终没有变化。')
  await instance.evaluate(({BrowserWindow},width)=>{
    const win=BrowserWindow.getAllWindows().find(w=>w.webContents.getType()==='window')
    win.setSize(width,win.getSize()[1])
  },width)
  await delay(390)
  const data={openMs,width:before.width,height:before.height,ratio:before.ratio,shown,hidden}
  if(process.env.NOVEN_CAPTURE_DIR)writeFileSync(join(process.env.NOVEN_CAPTURE_DIR,'follow.json'),JSON.stringify(data,null,2))
  await send({action:'close'})
}
