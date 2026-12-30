import assert from 'node:assert/strict'
import { copyFileSync,existsSync,readFileSync,writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'

/** Independent paint samples in the conversation and workspace share a wall clock. */
export async function traceHands(page,studio) {
  function listen(node,host){
    const doc=node.ownerDocument
    const rows=[]
    node.samples=rows
    const sample=()=>{
      if(!node.samples)return
      const query=host?'[data-studio-flight] canvas,[data-work-stage] .nv-assistant-cursor > :is(canvas,.nv-tip-tool),.watch-output .nv-assistant-cursor > :is(canvas,.nv-tip-tool)':'.nv-assistant-cursor > :is(canvas,.nv-tip-tool)'
      const cursors=[...doc.querySelectorAll(query)].filter(el=>el.checkVisibility({opacityProperty:true,visibilityProperty:true}) && el.getBoundingClientRect().width>0)
      const status=host?doc.querySelector('[data-studio-status] .watch-controls')?.checkVisibility({visibilityProperty:true}):doc.querySelector('[data-walk-file]')?.dataset.phase
      rows.push([Date.now(),cursors.length,status])
      requestAnimationFrame(sample)
    }
    sample()
  }
  const host=page.locator('[data-noven-layout]')
  const desk=studio.locator('body')
  await host.evaluate(listen,true)
  await desk.evaluate(listen,false)
  return async()=>{
    const read=node=>{
      const result=node.samples
      node.samples=null
      return result
    }
    const outer=await host.evaluate(read)
    const inner=await desk.evaluate(read)
    const dir=process.env.NOVEN_CAPTURE_DIR
    if(dir)writeFileSync(join(dir,'frames.json'),JSON.stringify({outer,inner}))
    const start=outer.find(([time,n])=>n)?.[0]??inner.find(([time,n])=>n)?.[0]
    assert(start,'没有看见发出指针')
    let gap=0,present=start
    let overlap=0
    for(const [time,n] of inner){
      if(time<start)continue
      const entry=outer.findLast(row=>row[0]<=time)
      if(n || entry?.[1])present=time
      else gap=Math.max(gap,time-present)
      if(n>1)overlap++
    }
    const hidden=outer.filter(row=>!row[2])
    console.log({frames:inner.length,host:outer.length,hidden:hidden.length,gap,overlap})
    assert.equal(hidden.length,0,'工作条一直可见')
    assert(gap<90,'指针有可感知的空档')
  }
}

export function prepareCrew(home) {
  for(const name of ['crew-agent.mjs','window-agent.mjs'])copyFileSync(new URL('./fixtures/'+name,import.meta.url),join(home,name))
  writeFileSync(join(home,'crew-check'),'go')
}
export async function seeCrew(page,home,save,canvas,switchMode) {
  const pointer=page.locator('[data-studio-cursor=agent]')
  const failure=join(home,'check-failure')
  for(let i=0;i<70 && await pointer.count()<2;i++){
    if(existsSync(failure))throw Error(readFileSync(failure,'utf8'))
    await delay(100)
  }
  await delay(510)
  await save('01b-两位助手')
  const crew=await pointer.evaluateAll(nodes=>nodes.map(node=>({label:node.textContent,color:getComputedStyle(node).color,ink:node.dataset.ink})))
  console.log('从对话框出发',crew)
  assert.equal(crew.length,2)
  assert.notEqual(crew[0].color,crew[1].color)
  assert.match(crew[0].label,/青岚/)
  assert.match(crew[1].label,/云杉/)
  const record=page.locator('[data-noven-assistant]').getByText(/青岚、云杉|云杉、青岚/).first()
  const assignments=page.locator('[data-worker-dock-pill]:visible')
  assert.equal(await assignments.innerText(),'查看分工')
  await record.waitFor({timeout:2600})
  assert.equal(await page.getByText(/^(2 个运行中|.*2 个处理中.*)$/).count(),0)
  assert.match(await page.locator('[data-studio-status]').innerText(),/2 位助手正在工作/)
  if(process.argv.includes('--assignments')){
    await assignments.click()
    const roster=page.locator('[data-worker-dock-card]:visible')
    await roster.waitFor({timeout:2000})
    const text=await roster.innerText()
    assert.match(text,/青岚/)
    assert.match(text,/云杉/)
    await roster.evaluate(el=>Promise.allSettled(el.getAnimations().map(animation=>animation.finished)))
    await save('01b-查看分工')
    await page.keyboard.press('Escape')
    await roster.waitFor({state:'hidden',timeout:1500})
  }
  writeFileSync(join(home,'both-helpers'),'ok')
  if(process.argv.includes('--crew-targets')){
    const assigned=[['青岚','潮汐.md'],['云杉','航线.md']]
    await page.locator('[data-studio-status]').getByText('2 位助手正在读文件',{exact:true}).waitFor({timeout:4200})
    await canvas.locator('article[data-id="file-潮汐.md"][data-work=read]').waitFor({timeout:2500})
    const checkTargets = async label => {
      await delay(580)
      await save(label)
      assert.equal(await pointer.count(),2)
      for(const [name,path] of assigned){
        const arrow=pointer.filter({hasText:name})
        const paper=canvas.locator('article[data-id="file-'+path+'"][data-work=read]').first()
        const target=await paper.boundingBox()
        const head=await paper.locator('.st-title').first().evaluate(el=>({
          width:el.clientWidth,required:el.scrollWidth,text:el.innerText
        }))
        console.log('各自阅读',name,path,head)
        assert.equal(await arrow.innerText(),name)
        const original = crew.find(person=>person.label.includes(name))
        assert.equal(await arrow.getAttribute('data-ink'),original.ink)
        assert.equal(await arrow.evaluate(el=>getComputedStyle(el).color),original.color)
        assert.ok(head.width>0 && head.width>=head.required,JSON.stringify(head))
        const tag=await arrow.locator('span').boundingBox()
        const title=await paper.locator('.st-title').first().boundingBox()
        assert.ok(tag && title && (tag.y>=title.y+title.height || tag.x>=title.x+title.width || tag.x+tag.width<=title.x), JSON.stringify({tag,title}))
        const tip=await arrow.boundingBox()
        assert.ok(tip && target && tip.x>=target.x-24 && tip.x<=target.x+target.width+24 &&
          tip.y>=target.y-24 && tip.y<=target.y+target.height+24,JSON.stringify({name,path,tip,target}))
      }
      assert.equal(await page.locator('[data-studio-cursor=split]').count(),0)
    }
    const windows=page.locator('[data-work-windows="rail"]')
    await windows.waitFor()
    for (const [name,path] of assigned) {
      const pane=windows.locator('[data-peer-agent]').filter({hasText:name})
      if(!await pane.count()) await windows.getByRole('button',{name:'下一组窗口'}).click()
      await pane.waitFor()
      assert((await pane.innerText()).includes(path))
      await delay(540)
      const card=await pane.boundingBox()
      const arrow=pointer.filter({hasText:name})
      const tip=await arrow.boundingBox()
      const tag=await arrow.locator('span').boundingBox()
      assert(tip && card && tag && tip.x>=card.x && tip.y>=card.y && tip.x+tip.width<=card.x+card.width &&
        tip.y+tip.height<=card.y+card.height && tag.x>=card.x && tag.x+tag.width<=card.x+card.width,
        JSON.stringify({name,path,tip,tag,card}))
      await save('01c-工作视窗-'+name)
    }
    await windows.getByRole('button',{name:'收起小窗'}).click()
    await windows.waitFor({state:'hidden'})
    await checkTargets('01c-协同阅读')
    if(switchMode){
      await switchMode(false,'01d-两位切到手作')
      await checkTargets('01d-两位手作落点')
      await switchMode(true,'01e-两位切回智能体')
      await checkTargets('01e-两位智能体落点')
    }
    writeFileSync(join(home,'targets-reached'),'ok')
  }
  await page.locator('[data-studio-cursor=agent][data-motion=in] span').first().waitFor({timeout:7000})
  await delay(550)
  assert.equal(await pointer.count(),1)
  assert.match(await pointer.innerText(),/云杉/)
  await save('01c-分别回去')
  await pointer.first().waitFor({state:'detached',timeout:6000})
  console.log('两个子助手先后回到对话框')
}
export async function receiveFilm(home) {
  for(let i=0;i<120&&!existsSync(join(home,'crew-ok'));i++){
    if(existsSync(join(home,'check-failure')))throw Error(readFileSync(join(home,'check-failure'),'utf8'))
    await delay(100)
  }
  const dir=process.env.NOVEN_CAPTURE_DIR
  if(dir)copyFileSync(join(home,'crew.webm'),join(dir,'crew.webm'))
}
