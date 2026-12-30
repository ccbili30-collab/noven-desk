import { openTree } from './open-tree.mjs'
/** A single real project, one local reply. Changing the view must never re-send. */
import assert from 'node:assert/strict'
import { writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { launchTestBrowser } from './test-browser.mjs'
import { profile } from './support.mjs'

const data = await profile()
let page,browser
const shot = async name => {
  if (page && process.env.SHOTS) await page.screenshot({path:join(process.env.SHOTS, name+'.png')})
}

try {
  const config=join(data.home,'reader.json')
  await writeFile(config, JSON.stringify({
    id:'reader', title:'试读', kind:'noven', command:process.execPath, args:[join(import.meta.dirname,'worker.mjs')],
  }))
  data.agent('install',config)
  const {url,projects,call}=await data.start()
  browser=await launchTestBrowser()
  const wide={width:1440,height:900}
  page=await browser.newPage({viewport:wide})
  page.setDefaultTimeout(7000)
  const errors=[],sends=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  page.on('request',r=>{
    if(r.url().endsWith('/api/assistants') && r.method()==='POST' && r.postDataJSON().op==='send')
      sends.push(r.postDataJSON())
  })
  const at=s=>page.locator(s)
  const click=name=>page.getByRole('button',{name,exact:true}).first().click()
  const chat=at('.nv-chat'), field=chat.locator('textarea'), note=chat.locator('.nv-compare')
  const tab=chat.locator('.nv-mini-chat'), doc=at('.nv-sp-focus-panel')
  const resize=async size=>{
    await page.setViewportSize(size)
    await page.waitForFunction(()=>!document.querySelector('.nv-window').getAnimations().some(a=>a.playState==='running'))
  }
  const place=async name=>{
    await click('对话选项')
    await page.getByRole('menuitem',{name,exact:true}).click()
  }
  const box=async subject=>{
    const r=await subject.boundingBox()
    assert.ok(r)
    return [r.x,r.y,r.width,r.height].map(Math.round)
  }
  const contained=async()=>assert.equal(await chat.evaluate(el=>{
    const r=el.getBoundingClientRect(), area=el.parentElement.getBoundingClientRect()
    return r.left>=area.left-.5 && r.right<=area.right+.5 && r.top>=area.top-.5 && r.bottom<=area.bottom+.5
  }),true)
  const drag=async(target,dx,dy,cancel=false)=>{
    const [x,y,w,h]=await box(target)
    await page.mouse.move(x+w/2,y+h/2)
    await page.mouse.down()
    await page.mouse.move(x+w/2+dx,y+h/2+dy,{steps:12})
    if(cancel)await page.keyboard.press('Escape')
    await page.mouse.up()
  }

  await page.goto(url)
  await click('新建项目')
  await page.locator('[data-make=create]').click()
  await at('.nv-found-name input[name=title]').fill('北岸')
  await click('创建项目')
  await page.frameLocator('.nv-sp-frame').locator('#hall-starter').waitFor()
  const {root}=(await projects()).find(p=>p.root.endsWith('/北岸'))
  const path=join(root,'航线.md'), original='去看灯塔。'
  await writeFile(path,original)
  await page.reload()
  await openTree(page)
  const tree=at('[data-entry-path="航线.md"] .nv-stree-main')
  await tree.waitFor()
  await click('打开助手')
  await click('查看工作目录')
  assert.equal(await chat.locator('.nv-original-path code').innerText(),root)
  await click('收起工作目录')
  await field.fill('写一段文字')
  await field.press('Enter')
  const answer=chat.locator('[data-reply=assistant]').first()
  await answer.filter({hasText:'林舟'}).waitFor()
  await click('附加内容')
  const search=chat.getByRole('searchbox')
  await search.fill('航线.md')
  await search.press('Enter')
  const pin=chat.locator('.nv-compose-wrap .nv-chat-ref').filter({hasText:'航线.md'})
  await pin.waitFor()
  const draft='这里先不改，等我读完。'
  await field.fill(draft)
  await field.evaluate(el=>el.setSelectionRange(1,5))
  const same=await field.elementHandle()
  await place('专注对话')
  await answer.hover()
  await click('对照这条回复')
  await note.waitFor()
  assert.ok((await box(note))[0]<(await box(chat.getByRole('log')))[0])
  await shot('同一场对话·对照')
  await place('返回并排')
  assert.ok((await box(note))[1]<(await box(chat.getByRole('log')))[1])
  await place('浮在画布上')
  const head=chat.locator(':scope > header')
  const before=await box(chat)
  await drag(head,-280,-160,true)
  assert.deepEqual(await box(chat),before)
  await drag(head,-280,-160)
  assert.deepEqual(await box(chat),[before[0]-280,before[1]-160,before[2],before[3]])
  const moved=await box(chat)
  const corner=chat.locator('.nv-card-resize')
  await drag(corner,-42,-42)
  const resized=await box(chat)
  assert.ok(Math.abs(resized[2]-moved[2])>=40 && Math.abs(resized[3]-moved[3])>=40)
  await contained()
  await head.press('ArrowLeft')
  assert.equal((await box(chat))[0],resized[0]-16)
  await click('收成贴纸')
  await tab.waitFor()
  await drag(tab,-83,-57)
  assert.ok(await tab.isVisible(),'dragging the sticker should not also open it')
  await contained()
  await click('打开助手')
  await field.waitFor()
  await pin.waitFor()
  await note.waitFor()
  assert.equal(await same.evaluate(el=>el===document.querySelector('.nv-compose textarea')),true)
  assert.deepEqual(await field.evaluate(el=>[el.value,el.selectionStart,el.selectionEnd]),[draft,1,5])
  await shot('同一场对话·浮动')


  // The folded conversation and floating chat occupy the same screen area
  // as the desk. A direct drag must never move the file behind them.
  const tile=page.frameLocator('.nv-sp-frame').locator('.sticker:not(.morph-out)[data-id="file-航线.md"]')
  const dragToChat=async (target, cancel=false) => {
    await tile.waitFor()
    await page.waitForTimeout(410)
    const from=await box(tile)
    const [x,y,w,h]=await box(target)
    await page.mouse.move(from[0]+48,from[1]+20)
    await page.mouse.down()
    await page.mouse.move(x+w/2,y+h/2,{steps:8})
    await at('.nv-drop-label[data-zone=draft]').waitFor()
    if (cancel) {
      await shot('对话贴纸接收引用')
      await page.keyboard.press('Escape')
    }
    await page.mouse.up()
    await tile.waitFor()
    await page.waitForTimeout(420)
    assert.deepEqual(await box(tile),from)
    assert.equal(await readFile(path,'utf8'),original)
  }
  await pin.locator('[data-action=detach]').click()
  await pin.waitFor({state:'detached'})
  await click('收成贴纸')
  await tab.waitFor()
  await dragToChat(tab,true)
  assert.ok(await tab.isVisible())
  assert.equal(await pin.count(),0)
  await dragToChat(tab)
  await field.waitFor()
  await pin.waitFor()
  await dragToChat(field)
  assert.equal(await pin.count(),1)
  assert.equal(await field.inputValue(),draft)
  assert.equal(sends.length,1)

  // Opening a reference passes the keyboard to the original, not the sticker.
  await pin.locator('button').first().click()
  await doc.waitFor()
  await tab.waitFor()
  await page.waitForFunction(()=>document.querySelector('.nv-sp-focus-panel')?.contains(document.activeElement))
  const clearTools=async()=>{
    await doc.locator('.nv-doc-readout').waitFor()
    const head=await box(doc.locator('.nv-sp-focus-head'))
    const foot=await box(doc.locator('.nv-doc-readout'))
    await drag(tab,1500,1500)
    const low=await box(tab)
    assert.ok(low[1]+low[3]<=foot[1],'word count and outline must remain available')
    await drag(tab,0,-1500)
    assert.ok((await box(tab))[1]>=head[1]+head[3],'document actions must remain available')
    await drag(tab,0,1500)
  }
  await page.keyboard.press('Escape')
  await doc.waitFor({state:'hidden'})
  await tab.click()
  await note.waitFor()
  await place('左右并排')
  await resize({width:780,height:560})
  await click('对话选项')
  await page.getByRole('menuitem',{name:'加宽窗口后并排'}).click()
  await tree.click()
  await doc.waitFor()
  await tab.waitFor()
  await contained()
  await clearTools()
  await doc.locator('[contenteditable=true]').first().focus()
  await resize({width:1728,height:1117})
  await tab.waitFor({state:'hidden'})
  await field.waitFor()
  await note.waitFor()
  assert.ok(await doc.evaluate(el=>el.contains(document.activeElement)),'restoring a column must not steal the original caret')
  await place('浮在画布上')
  await click('收成贴纸')
  await tab.waitFor()
  await clearTools()
  await resize({width:780,height:560})
  await resize(wide)
  await tab.waitFor()
  await tab.click()
  await place('左右并排')
  await resize({width:780,height:560})
  await note.waitFor()
  assert.equal(await field.inputValue(),draft)
  await field.press('Escape')
  await tab.waitFor()
  await doc.waitFor()
  await resize(wide)
  await field.waitFor()
  assert.equal(await tab.count(),0)
  await shot('同一场对话·回到并排')
  // Leaving focus for the manuscript has the same destination at either width.
  await place('专注对话')
  await resize({width:780,height:560})
  await field.press('Escape')
  await tab.waitFor()
  await doc.waitFor()
  await resize(wide)
  await field.waitFor({timeout:2000})
  assert.equal(await chat.getAttribute('data-placement'),'split')
  assert.equal(await field.inputValue(),draft)
  // Narrow, release the desk and widen in a single frame. The observer can
  // legitimately see the same width on both sides of the keypress.
  await field.focus()
  const interrupted = await field.evaluate(async input => {
    const desk = input.closest('.nv-workspace')
    const before = desk.style.width
    desk.style.width = '550px'
    try {
      const key = new KeyboardEvent('keydown', { key:'Escape', bubbles:true, cancelable:true })
      input.dispatchEvent(key)
      await Promise.resolve()
      return [key.defaultPrevented, !!desk.querySelector('.nv-mini-chat')]
    } finally {
      desk.style.width = before
    }
  })
  assert.deepEqual(interrupted, [true,true])
  await field.waitFor({timeout:2000})
  assert.equal(await tab.count(),0)
  assert.equal(await field.inputValue(), draft)
  assert.ok(await same.evaluate(el=>el===document.querySelector('.nv-compose textarea')))
  console.log('同一帧内收窄、退出、拉宽后已回到并排。手动收成贴纸再缩放仍保留。')
  await note.locator('.nv-reply-body p').first().evaluate(p=>{
    const range=document.createRange(), span=p.firstChild
    range.setStart(span,0); range.setEnd(span,8)
    document.getSelection().removeAllRanges()
    document.getSelection().addRange(range)
  })
  await note.getByRole('button',{name:'引用回复'}).click()
  assert.equal(await field.inputValue(),draft+'\n\n> 风从海面吹过来。\n\n')
  await field.fill(draft)
  await note.getByRole('button',{name:'结束对照'}).click()
  await pin.waitFor()
  await place('专注对话')
  await at('.nv-side-foot [data-action=projects]').click()
  await at('.nv-window-page').waitFor()
  await tree.click()
  await doc.waitFor()
  await pin.waitFor()
  assert.equal(await field.inputValue(),draft)
  await at('.nv-engine-toggle').click()
  await click('展开工程面板')
  await resize({width:780,height:560})
  const full=at('.nv-engineering[data-expanded]')
  await full.waitFor()
  await click('打开助手')
  await field.waitFor()
  assert.equal(await field.inputValue(),draft)
  await resize(wide)
  await click('展开工程面板')
  await tree.click()
  await doc.waitFor()
  assert.equal(await full.count(),0)
  await at('.nv-engine-toggle').click()
  await place('浮在画布上')
  await at('.nv-engine-toggle').click()
  await tab.waitFor()
  await drag(at('.nv-engine-resize'),0,-900)
  await tab.click()
  await field.waitFor()
  await contained()
  const physical=await box(chat)
  const edit=await box(field)
  assert.ok(physical[3]>=440 && edit[1]>=physical[1] && edit[1]+edit[3]<=physical[1]+physical[3])
  await shot('工程面板最高时的输入框')
  await at('.nv-engine-toggle').click()
  await page.emulateMedia({reducedMotion:'reduce'})
  await click('收成贴纸')
  await tab.click()
  await contained()
  await field.waitFor()
  assert.equal(await field.inputValue(),draft)
  assert.equal(await readFile(path,'utf8'),original)
  assert.equal(sends.length,1)
  const {rows}=await call('read',{root})
  assert.equal(rows.length,1)
  assert.deepEqual(errors,[])

  // Re-reading a thread must never dismiss a separate unsuccessful action.
  const sessionId=rows[0].id
  await call('archive',{root,sessionId,archived:true})
  await place('刷新')
  const restore=chat.getByRole('button',{name:'恢复',exact:true})
  await restore.waitFor()
  let rejectRead=false
  const intercept=async route=>{
    const req=route.request().postDataJSON()
    if(req.sessionId===sessionId && (req.op==='archive' || (rejectRead && req.op==='read' && req.detailOnly))){
      const error=req.op==='read'?'读取中断':'未能恢复归档'
      return route.fulfill({status:409,json:{error}})
    }
    return route.continue()
  }
  await page.route('**/api/assistants',intercept)
  const readError=chat.getByRole('alert').filter({hasText:'读取中断'})
  const failedAction=chat.getByRole('alert').filter({hasText:'未能恢复归档'})
  await restore.click()
  await failedAction.waitFor()
  rejectRead=true
  await place('刷新')
  await readError.waitFor()
  assert.ok(await failedAction.isVisible())
  await shot('同时存在读取与操作错误')
  rejectRead=false
  await place('刷新')
  await readError.waitFor({state:'hidden'})
  assert.ok(await failedAction.isVisible())
  await shot('只撤读取错误')
  await page.unroute('**/api/assistants',intercept)
  await restore.click()
  await field.waitFor()
  assert.equal(await failedAction.count(),0)
  assert.equal(await field.inputValue(),draft)
  assert.deepEqual(errors,Array(2).fill('Failed to load resource: the server responded with a status of 409 (Conflict)'))
  console.log('One conversation, one submission. Layout, compare, resize, draft, fold, references and foreground passed.')
} catch(error) {
  await shot('对话摆放失败')
  throw error
} finally {
  await browser?.close()
  await data.dispose()
}
