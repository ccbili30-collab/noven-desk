/** One-way, optional display of this run's own disposable pages. Test actions never await the viewer. */
import {createHash, randomUUID} from 'node:crypto'
import {lstat} from 'node:fs/promises'
import {connect} from 'node:net'
import {basename} from 'node:path'

function route() {
  const uid=process.getuid?.()
  const {ORCA_CHAT_SCRATCH_DIR:folder,ORCA_AGENT_SESSION_ID:session,CODEX_TOOL_CALL_ID:call}=process.env
  if(process.platform!=='darwin'||uid===undefined||!session||!folder||!call||call.length>512)return
  const digest=value=>createHash('sha256').update(value).digest('hex')
  if(basename(folder)!==digest(session).slice(0,32))return
  const dir='/tmp/noven-seats-'+uid
  return {uid,dir,path:dir+'/'+digest(JSON.stringify([folder,call])).slice(0,40)+'.sock'}
}

function connectWindow(page,source,open) {
  const target=route()
  if(!target||page.isClosed())return
  const window=randomUUID()
  let socket, timer, frame, finished=false, stop, attempts=0
  const cancel=()=>{
    clearTimeout(timer)
    clearTimeout(frame)
    frame=undefined
    stop?.()
    stop=undefined
    const old=socket
    socket=undefined
    old?.destroy()
  }
  const finish=()=>{
    finished=true
    page.off('close',finish)
    page.off('crash',finish)
    cancel()
  }
  page.once('close',finish)
  page.once('crash',finish)
  const retry=()=>{
    cancel()
    if(!finished)timer=setTimeout(contact,++attempts<4?300:1600).unref()
  }
  const start=async(channel)=>{
    let sampled=0,sent=0
    const still=()=>socket===channel && !channel.destroyed && !finished && !page.isClosed()
    if(!still())return
    const feed=await open(still,()=>{if(still())retry()})
    if(!still()){feed?.close();return}
    if(!feed){retry();return}
    const pointer=trackContacts(page,source)
    stop=()=>{pointer.close();feed.close()}
    let previous,unchanged=0,heartbeat=0,last=0
    const wake=()=>{
      if(!frame||!still()||(unchanged<2&&sent>=4))return
      clearTimeout(frame)
      frame=setTimeout(next,Math.max(0,last+(sent<4?80:110)-Date.now())).unref()
    }
    feed.onChange?.(wake)
    const next=async()=>{
      if(!still())return
      frame=undefined
      last=Date.now()
      try {
        if(!channel.writableNeedDrain) {
          const recordedAt=Date.now()
          const [image,point]=await Promise.all([feed.get(),pointer.sample()])
          if(!still())return
          if(feed.allowed&&!feed.allowed())return retry()
          const picture=feed.resolve?feed.resolve(image,point,previous):image
          if(!feed.resolve&&picture&&point)picture.pointer=point
          if(picture?.jpeg && picture.jpeg.length<=1200000) {
            if(!picture.pointer && previous===picture.jpeg){
              unchanged++
              if(recordedAt-heartbeat>=1600){channel.write('\n');heartbeat=recordedAt}
            }else {
              heartbeat=recordedAt
              attempts=0
              unchanged=0
              const hit=picture.pointer
              const before=hit && !feed.resolve && (hit.action==='click'||hit.action==='scroll')
              const verified=hit && sampled && sampled<=(hit.at ?? recordedAt) && recordedAt-sampled<1200
              const contact=hit && (!before || verified) ? {action:hit.action,x:hit.x,y:hit.y,others:hit.others,omitted:hit.omitted} : undefined
              const anchor=(before || picture.reuse) && contact ? sent : undefined
              previous=picture.jpeg
              const {width,height,jpeg}=picture
              channel.write(JSON.stringify({width,height,jpeg,pointer:contact,anchor,seq:++sent,source,window})+'\n')
            }
            sampled=recordedAt
          }else if(sent){
            // The last allowed document cannot stand in for a page we no longer see.
            return retry()
          }
        }
        if(still())frame=setTimeout(next,unchanged>6?480:unchanged>2?240:126).unref()
      } catch {
        if(still())retry()
      }
    }
    void next()
  }
  async function contact(){
    if(finished)return
    try {
      const stat=await lstat(target.path)
      const dir=await lstat(target.dir)
      if(!stat.isSocket()||stat.uid!==target.uid||!dir.isDirectory()||dir.uid!==target.uid||(dir.mode&0o077)!==0)return retry()
      if(finished)return
      const channel=connect(target.path)
      socket=channel
      channel.unref()
      channel.on('error',()=>channel.destroy())
      channel.once('close',()=>{if(socket===channel)retry()})
      channel.once('connect',()=>void start(channel).catch(()=>{if(socket===channel)retry()}))
    }catch{retry()}
  }
  void contact()
}

// Observe only owned, isolated test documents. Do not mutate the page or handle the event.
function trackContacts(page,source){
  let ended=false
  const seen=new Map()
  const release=(handle)=>{
    if(!handle)return
    void handle.evaluate(driver=>driver.close()).catch(()=>{}).finally(()=>handle.dispose().catch(()=>{}))
  }
  const drop=frame=>{
    release(seen.get(frame))
    seen.delete(frame)
  }
  const attach=frame=>{
    drop(frame)
    const allowed=local(frame.url()) || (source==='app' && frame===page.mainFrame() && frame.url().startsWith('file:'))
    if(ended||!allowed||seen.size>=10)return
    const value=frame.url()
    void frame.evaluateHandle(()=>{
      let move,missed=0
      const pending=[]
      const types=['pointerdown','pointermove','wheel','beforeinput']
      const observe=(e)=>{
        if(!e.isTrusted||!innerWidth||!innerHeight)return
        const at=performance.timeOrigin+performance.now()
        if(e.type==='pointermove') {
          move={x:e.clientX,y:e.clientY,action:'move',at}
          return
        }
        if(pending.length>=16){missed++;return}
        pending.push(e.type==='beforeinput'
          ? {action:'type',at,element:document.activeElement}
          : {x:e.clientX,y:e.clientY,action:e.type==='wheel'?'scroll':'click',at,zoom:window===top?visualViewport?.scale:undefined})
      }
      for(const type of types)addEventListener(type,observe,{capture:true,passive:true})
      return {
        take(){
          if(!pending.length&&!move)return
          const points=pending.length?pending.splice(0):[move]
          const omitted=missed
          move=undefined
          missed=0
          return {omitted,points:points.flatMap(p=>{
            if(!p.element)return [p]
            const box=p.element.isConnected&&p.element.getBoundingClientRect()
            return box?.width&&box?.height?
              [{x:box.left+box.width/2,y:box.top+box.height/2,action:p.action,at:p.at}]:[]
          })}
        },
        close(){for(const type of types)removeEventListener(type,observe,true)}
      }
    }).then(handle=>{
      if(ended||value!==frame.url()||seen.has(frame))release(handle)
      else seen.set(frame,handle)
    }).catch(()=>{})
  }
  page.on('framenavigated',attach)
  page.on('framedetached',drop)
  for(const frame of page.frames())attach(frame)
  return {
    async sample(){
      const groups=await Promise.all([...seen].map(async([frame,handle])=>{
        try {
          const group=await handle.evaluate(info=>info.take())
          if(!group||ended)return
          const viewport=page.viewportSize() ?? await page.evaluate(()=>({width:innerWidth,height:innerHeight}))
          const box=frame===page.mainFrame()?{x:0,y:0}:await (async()=>{
            const element=await frame.frameElement()
            return element.boundingBox().finally(()=>element.dispose())
          })()
          if(!box)return
          const points=group.points.map(p=>({...p,x:(box.x+p.x)/viewport.width,y:(box.y+p.y)/viewport.height}))
          return {omitted:group.omitted,points}
        }catch{return undefined}
      }))
      const points=groups.flatMap(g=>g?.points??[]).filter(p=>p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1).sort((a,b)=>a.at-b.at)
      const active=points.filter(p=>p.action!=='move')
      if(!active.length)return points.at(-1)
      const others=active.slice(1,16).map(({x,y,action})=>({x,y,action}))
      const omitted=Math.max(0,active.length-16)+groups.reduce((n,g)=>n+(g?.omitted??0),0)
      return {...active[0],...(others.length&&{others}),...(omitted&&{omitted})}
    },
    close(){
      ended=true
      page.off('framenavigated',attach)
      page.off('framedetached',drop)
      for(const handle of seen.values())release(handle)
      seen.clear()
    }
  }
}

/** Noven test instances only. Never attach to another app, change its focus, or collect typed content. */
export function observeNovenRun(instance) {
  if(!route())return
  const seen=new WeakSet()
  const add=(page)=>{
    if(seen.has(page))return
    seen.add(page)
    connectWindow(page,'app',async(still)=>{
      const win=await instance.browserWindow(page)
      if(!still()){void win.dispose().catch(()=>{});return}
      const id='noven-run-'+randomUUID()
      const close=()=>{
        void win.evaluate((win,key)=>win[Symbol.for(key)]?.close(),id)
          .catch(()=>{}).finally(()=>win.dispose().catch(()=>{}))
      }
      try {
        const active=await win.evaluate((win,key)=>{
          const localStudio=process.argv.includes('--noven-background') && !!process.env.NOVEN_DATA_ROOT
          if(!process.argv.includes('--use-mock-keychain')||
              (!localStudio && process.env.ORCA_BACKGROUND_LAUNCH!=='1')||win.isDestroyed())return false
          const wc=win.webContents
          const privateWindow=()=>!win.isDestroyed()&&!wc.isDestroyed()&&!win.isVisible()&&!win.isFocused()
          if(!privateWindow())return false
          const allowed=url=>localStudio ? /^http:\/\/127\.0\.0\.1:\d+\//.test(url) : url.startsWith('file:')
          const owner=Symbol.for(key)
          // A key press has no mouse position. Only a trusted edit in trackContacts
          // can place an input marker on the element which actually received it.
          let point
          const observe=(_event,data)=>{
            if(!Number.isFinite(data.x)||!Number.isFinite(data.y))return
            if(point?.action==='click'&& data.type==='mouseMove')return
            if(!['mouseWheel','mouseDown','mouseMove'].includes(data.type))return
            point={x:data.x,y:data.y,action:data.type==='mouseDown'?'click':data.type==='mouseWheel'?'scroll':'move'}
          }
          wc.on('before-mouse-event',observe)
          win[owner]={
            async frame(){
              if(!privateWindow())return
              const page=wc.getURL()
              if(!allowed(page))return
              const size=win.getContentBounds()
              const scale=Math.min(1,1024/size.width,720/size.height)
              const image=await wc.capturePage(undefined,{stayHidden:true,stayAwake:false})
              if(!win[owner]||image.isEmpty()||!privateWindow()||wc.getURL()!==page)return
              const p=point
              point=undefined
              const pointer=p&&{x:p.x/size.width,y:p.y/size.height,action:p.action}
              const frame=image.resize({width:Math.max(1,Math.round(size.width*scale)),height:Math.max(1,Math.round(size.height*scale)),quality:'good'})
              return {width:size.width,height:size.height,pointer,jpeg:frame.toJPEG(73).toString('base64')}
            },
            close(){
              delete win[owner]
              wc.off('before-mouse-event',observe)
            }
          }
          return true
        },id)
        if(!active){close();return}
        return {close,get:()=>win.evaluate((win,key)=>win[Symbol.for(key)]?.frame(),id)}
      } catch {close()}
    })
  }
  instance.on('window',add)
  for(const page of instance.windows())add(page)
}

function local(url) {
  try {
    const page=new URL(url)
    return page.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(page.hostname)
  }catch{return false}
}

// [设计意图] ① 旁观应保留程序选定的窗口、页面尺寸和交互结果。
// ② 单独订阅浏览器已绘制的画面，落点使用当时的实际显示尺寸。
// ③ 带裁切范围的截图会改写模拟手机尺寸。宁可漏掉过渡帧，也不改页面或占用测试的截图队列。
// ④ 换画面来源要同时核实手机、桌面、录制和独立截图，不能只看预览里有没有图。
// CDP can briefly forward an element screenshot with the full surface's dimensions.
// Inspect its small JPEG header only. A crop cannot locate a point on the original page.
const startOfFrame=Buffer.from([0xff,0xc0])
function fullSurface(jpeg,width,height) {
  const header=Buffer.from(jpeg.slice(0,1024),'base64')
  const index=header.indexOf(startOfFrame)
  if(index<0||index+9>header.length)return false
  const w=header.readUInt16BE(index+7)
  const h=header.readUInt16BE(index+5)
  return w>0&&h>0&&Math.abs(w*height-h*width)<=width+height
}

// Match input against an actual frame before the click. The browser may be showing
// a different aspect or page scale while the first mobile document is being painted.
function placeOnFrame(recent,image,point,previous){
  if(!image||!point)return image
  const before=point.action==='click'||point.action==='scroll'
  const view=before?recent.findLast(frame=>frame.at<=point.at):image
  if(!view||(point.zoom&&Math.abs(view.scale-point.zoom)>0.001))return image
  const project=p=>{
    const x=p.x*view.size.width*view.scale/view.width
    const y=(p.y*view.size.height*view.scale+view.top)/view.height
    return x>=0&&x<=1&&y>=0&&y<=1?{action:p.action,x,y}:undefined
  }
  const pointer=project(point)
  if(!pointer)return image
  const reuse=before&&previous===view.jpeg
  const others=point.others?.map(project).filter(Boolean)
  return {...(reuse?image:view),reuse,pointer:{...pointer,others,omitted:point.omitted}}
}

async function browserFeed(page,still,generation,lost) {
  let closed=false,latest,pending,wake
  const initial=generation()
  const allowed=()=>!closed&&still()&&generation()===initial&&local(page.url())
  if(!allowed()||!page.viewportSize())return
  const session=await page.context().newCDPSession(page)
  const recent=[]
  const receive=({data,metadata,sessionId})=>{
    if(closed||!allowed())return
    void session.send('Page.screencastFrameAck',{sessionId}).catch(()=>{})
    const size=page.viewportSize()
    const {deviceWidth:width,deviceHeight:height,pageScaleFactor:scale,offsetTop:top}=metadata
    if(!size||width<size.width||height>size.height||data.length>1200000)return
    if(!fullSurface(data,width,height))return
    latest={width,height,jpeg:data,scale,top,size,at:metadata.timestamp*1000||Date.now()}
    if(recent.length===4)recent.shift()
    recent.push(latest)
    pending?.()
    wake?.()
  }
  // Never keep a dead page live with the last image and an idle heartbeat.
  const detached=()=>{
    if(closed)return
    close()
    lost()
  }
  const close=()=>{
    if(closed)return
    closed=true
    latest=undefined
    recent.length=0
    pending?.()
    session.off('close',detached)
    session.off('Page.screencastFrame',receive)
    void session.detach().catch(()=>{})
  }
  session.once('close',detached)
  if(!allowed()){close();return}
  session.on('Page.screencastFrame',receive)
  try {
    await session.send('Page.startScreencast',{format:'jpeg',quality:73,maxWidth:1024,maxHeight:720})
  }catch{close();return}
  return {
    close,
    async get(){
      if(!latest&&allowed()&&!closed){
        await new Promise(resolve=>{
          const timer=setTimeout(resolve,200).unref()
          pending=()=>{clearTimeout(timer);resolve()}
        })
        pending=undefined
      }
      if(!allowed()||closed||!latest)return
      return latest
    },
    onChange:notify=>{wake=notify},
    resolve:(image,point,previous)=>placeOnFrame(recent,image,point,previous),
    allowed
  }
}

const attached=new WeakSet()

/** A private browser launched for the local web suite. Observe only its own loopback pages. */
export function observeWebPage(page){
  if(!route()||page.isClosed()||attached.has(page))return
  attached.add(page)
  let visited=0,started=false
  function listen(){
    if(started||!local(page.url()))return
    started=true
    connectWindow(page,'page',(still,lost)=>browserFeed(page,still,()=>visited,lost))
  }
  page.on('framenavigated',frame=>{
    if(frame!==page.mainFrame())return
    visited++
    listen()
  })
  listen()
}
