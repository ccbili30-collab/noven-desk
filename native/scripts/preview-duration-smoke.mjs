/** Measure identical work in one guest across the full two-minute recording horizon. */
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

/**
 * Keep both works alive while the viewer switches modes. The clock includes the
 * fixture's request polling, so also measure what happens inside the page.
 * @param {object} tools Host, guest and assistant controls for this isolated run.
 */
export async function compareViews({page,call,send,save,read,dimension,point,metrics,stats,now}){
  const started=now()
  const file='对话原型.html'
  const deck=page.locator('[data-preview-deck]:visible')
  const work=page.locator('[data-preview-pane=page]').filter({has: page.getByTitle(file,{exact:true})})
  const button=(host,name)=>host.getByRole('button',{name,exact:true}).first()
  const before=await read(dimension)
  const report=[]
  const interval=Number(process.env.NOVEN_BENCH_INTERVAL_MS ?? 3000)
  assert(Number.isFinite(interval) && interval>=200 && interval<=5000)
  const saveResult=()=>{
    if(!process.env.NOVEN_CAPTURE_DIR)return
    writeFileSync(join(process.env.NOVEN_CAPTURE_DIR,'duration.json'),JSON.stringify({
      seconds:Math.round((now()-started)/1000),interval,clicksPerView:8,report
    },null,2)+'\n')
  }
  async function sample(mode,visible){
    await delay(600)
    assert.equal(await deck.isVisible(),visible,mode)
    await page.evaluate(()=>{
      const data={frames:0,bytes:0}
      const stop=window.api.app.onStudioPreview(({update})=>{
        if(update.type!=='frame'||!update.watch||update.frame.sight||!update.frame.jpeg)return
        data.frames++
        data.bytes+=update.frame.jpeg.length
      })
      window.finishSample=()=>{stop();return data}
    })
    const wall=[],paint=[],cpu=[],memory=[]
    await metrics()
    const at=now()
    for(let i=0;i<8;i++){
      const target=point(before.bar,i%2===0?.86:.16)
      const request=now()
      const result=await send({action:'click',...target})
      wall.push(now()-request)
      assert(result.image)
      const change=await read(()=>window.measurements.at(-1))
      assert(change?.at>=request-1 && Math.abs(change.size-change.width)<2 && (change.size>290)===(i%2===0),mode)
      paint.push(change.paint-change.at)
      await delay(Math.max(0,at+interval*(i+1)-now()))
      const usage=await metrics()
      cpu.push(usage.cpu)
      memory.push(usage.memory)
    }
    const record=await page.evaluate(()=>window.finishSample())
    const resizes=await read(()=>window.resizes)
    assert.deepEqual(resizes,[],mode)
    assert.equal(await deck.isVisible(),visible,mode)
    if(!visible)assert.equal(record.frames,0,mode)
    const data={mode,roundtripMs:stats(wall),paintMs:stats(paint),cpuPercent:stats(cpu),residentMiB:stats(memory),record}
    report.push(data)
    saveResult()
    console.log('持续使用',JSON.stringify(data))
  }

  await sample('只开原型',true)
  const other=await call({action:'open',file:'风筝邮局.html'})
  await button(work,'放大这个窗口').waitFor({timeout:3500})
  await sample('并排',true)
  await save('并排操作原型')
  await button(work,'放大这个窗口').click()
  await button(work,'返回并排').waitFor({timeout:3500})
  await sample('放大原型',true)
  await button(work,'上一步').click()
  const review=work.locator('[data-mode="review"]')
  await review.waitFor({timeout:3500})
  const still=work.locator('.nv-run-pixels img')
  const selected=await still.getAttribute('src')
  assert(selected)
  await sample('停在回看',true)
  assert.equal(await still.getAttribute('src'),selected,'新输入不能改动正在回看的画面')
  await button(work,'回到实时').click()
  await button(work,'返回并排').click()
  await sample('回到并排',true)
  await button(deck,'收起运行画面').click()
  await deck.waitFor({state:'hidden',timeout:3200})
  await sample('收起画面',false)
  await button(page.locator('.studio-follow'),'退出跟随').click({timeout:3200})
  await sample('退出跟随',false)
  await page.locator('[data-preview-trigger]:visible').first().click()
  await work.waitFor({timeout:3200})
  await save('持续操作后回到原型')
  const after=await read(dimension)
  assert.deepEqual([after.width,after.height,after.text],[before.width,before.height,before.text])
  assert.deepEqual(await read(()=>window.resizes),[])
  assert.equal(await read(()=>window.measurements.length),report.length*8)
  await call({id:other.id,action:'close'})
  saveResult()
}
