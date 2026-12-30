import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
export async function checkMode({page,studio,editor,save},agent,name) {
  const draft=await editor.innerText()
  const mode=studio.locator('.nv-work-modes')
  const before=await mode.innerText()
  assert.equal(before,agent?'手作':'助手')
  await mode.click()
  await page.locator('[data-studio-perspective="'+(agent?'agent':'hand')+'"]').waitFor({timeout:4200})
  await delay(620)
  assert.equal(await mode.innerText(),agent?'助手':'手作')
  assert.equal(await editor.innerText(),draft)
  const conversation=await page.locator('[data-noven-assistant]').boundingBox()
  const board=await studio.locator('.nv-workspace').boundingBox()
  const side=await studio.locator('.nv-side').boundingBox()
  const badge=await page.locator('[data-studio-status] .watch-controls:visible').boundingBox()
  await save(name)
  console.log(name,JSON.stringify({board,conversation,side,badge}))
  assert.ok(Math.abs((agent?conversation:board).x-side.width-side.x)<2)
  assert.ok(Math.abs((agent?board:conversation).x-side.width-(agent?conversation:board).width-side.x)<2)
  assert.equal(conversation.width>board.width,agent)
  assert.ok(Math.abs(badge.x+badge.width/2-board.x-board.width/2)<3)
  if (agent && name.startsWith('00')) {
    const side=studio.locator('.nv-side')
    await side.getByRole('button',{name:'新建',exact:true}).click()
    await side.locator('.nv-split').getByRole('button',{name:'项目',exact:true}).click()
    await side.locator('[data-make=create]').click()
    const field=side.locator('input[name=title]')
    await field.fill('取消后不创建')
    assert.equal(await studio.locator('[aria-modal=true]:visible').count(),0)
    assert.equal(await editor.innerText(),draft)
    assert.equal(await mode.innerText(),'助手')
    assert.deepEqual(await studio.locator('.nv-workspace').boundingBox(),board)
    await save('00b-新建项目')
    await field.press('Escape')
    await side.locator('[data-make=create]').waitFor()
    await page.keyboard.press('Escape')
    await side.locator('.nv-world-form').waitFor({state:'hidden',timeout:2000})
    assert.equal(await side.getByText('取消后不创建').count(),0)
    await editor.waitFor()
    assert.equal(await editor.innerText(),draft)
  }
  if(agent){
    await studio.locator('.nv-work-threads .nv-work-thread[aria-current=page]').waitFor({timeout:3000})
    assert.equal(await studio.locator('.nv-branch:visible').count(),0)
  }else{
    assert.equal(await studio.locator('.nv-work-thread:visible').count(),0)
    await studio.locator('.nv-branch').waitFor()
  }
}

export async function checkThreadMenu({page,studio,editor,save}){
  const menu=page.locator('[data-studio-bar]').getByRole('button',{name:'切换对话',exact:true})
  const tools=page.locator('[data-studio-bar]').getByRole('button',{name:'工具',exact:true})
  const item=name=>page.getByRole('menuitem',{name,exact:true}).first()
  const draft=async text=>{
    await editor.click()
    await page.keyboard.insertText(text)
    assert.equal((await editor.innerText()).trim(),text)
  }
  const currentDraft=async text=>{
    for(let i=0;i<45;i++){
      if(await editor.isVisible() && (await editor.innerText()).trim()===text)return
      await delay(85)
    }
    assert.equal((await editor.innerText()).trim(),text)
  }
  try {
    await menu.waitFor({timeout:3500})
    assert.equal(await page.locator('[data-noven-assistant] [data-tab-group-strip-id]:visible').count(),0)
    await menu.click()
    const rows=page.locator('[data-studio-switcher] [role=menuitem][title]')
    await rows.first().waitFor({timeout:3000})
    const initial=await rows.count()
    await item('新对话').click()
    await currentDraft('')
    await menu.click()
    await rows.first().waitFor({timeout:3000})
    assert.equal(await rows.count(),initial,'未使用的空白对话应当复用')
    await page.keyboard.press('Escape')
    await draft('第一次，留在手作')
    await menu.click()
    await item('查找本项目的对话').waitFor()
    assert.equal(await page.locator('[data-noven-assistant] .pane-title-actions:visible').count(),0)
    await save('01-一个标题')
    assert.equal(await item('对话显示').count(),0)
    await page.keyboard.press('Escape')
    await tools.click()
    for(const label of ['对话显示','固定对话','归档对话','关闭当前对话']) await item(label).waitFor({timeout:2500})
    await item('对话显示').press('ArrowRight')
    const appearance=page.locator('[data-slot=dropdown-menu-sub-content]:visible')
    await appearance.waitFor({timeout:2100})
    assert.match(await appearance.innerText(),/增大字体大小/)
    await save('01a-对话显示')
    await page.keyboard.press('ArrowLeft')
    await appearance.waitFor({state:'hidden',timeout:1200})
    await page.keyboard.press('Escape')
    await menu.click()
    await item('新对话').click()
    await currentDraft('')
    await draft('第二次，留在智能体')
    await menu.click({timeout:2300})
    await page.locator('[role=menuitem][aria-current=page]').waitFor({timeout:2500})
    await item('查找本项目的对话').waitFor({timeout:2500})
    assert.equal(await rows.count(),initial+1)
    assert.notEqual(await rows.nth(0).innerText(),await rows.nth(1).innerText())
    await save('02-两个会话')
    await rows.nth(await rows.first().getAttribute('aria-current')==='page'?1:0).click()
    await currentDraft('第一次，留在手作')
    await checkMode({page,studio,editor,save},true,'03-带着草稿换位')
    await studio.locator('.nv-work-thread:not([aria-current])').click({timeout:3400})
    await currentDraft('第二次，留在智能体')
    await checkMode({page,studio,editor,save},false,'04-带着另一份草稿回来')
    await tools.click()
    await item('关闭当前对话').click()
    await currentDraft('第一次，留在手作')
    await save('05-合回一行')
    console.log('单行标题可创建和切换，两个草稿跟着原会话。左侧列表切换后仍能在手作里关闭当前对话。')
  } catch(error) {
    await save('待查')
    if(await studio.locator('.nv-work-modes').innerText()==='手作'){
      await studio.locator('.nv-work-modes').click({timeout:900})
      await delay(400)
      await save('待查-对话列表')
    }
    throw error
  }
}

export async function checkOptions({page,editor,save}){
  await editor.click()
  await page.keyboard.insertText('检查聊天区的菜单')
  await delay(600)
  const menu=page.locator('[data-compact]:visible button:visible:has(.lucide-ellipsis)').first()
  await menu.click({timeout:3000})
  await delay(360)
  await save('01-展开更多')
  const panel=page.locator('[data-radix-popper-content-wrapper]:visible').last()
  const labels=await panel.evaluate(el=>Array.from(el.querySelectorAll('[data-composer-option] button')).map(button=>({
    name:button.getAttribute('aria-label'),label:getComputedStyle(button,'::after').content,visible:button.innerText,
    fits:button.scrollWidth<=button.clientWidth+1,hits:button.getBoundingClientRect().width>160
  })))
  assert(labels.length>=2)
  for(const item of labels){
    assert(item.visible || item.label.includes(item.name))
    assert(item.hits&&item.fits)
  }
  console.log('窄对话的菜单显示功能名，可整行点击',labels.map(item=>item.name))
  await page.keyboard.press('Escape')
  assert.equal((await editor.innerText()).trim(),'检查聊天区的菜单')
}

export async function checkNarrow({page,studio,editor,save,instance}){
  const button=name=>page.getByRole('button',{name,exact:true}).first()
  const size=width=>instance.evaluate(({BrowserWindow},width)=>{
    const target=BrowserWindow.getAllWindows()[0]
    target.setMinimumSize(600,600)
    target.setSize(width,760)
  },width)
  const mode=studio.locator('.nv-work-modes')
  const display=value=>page.locator('[data-noven-layout='+value+']').waitFor({timeout:2900})
  const controls=page.locator('[data-studio-status] .watch-controls:visible')
  const checkWidth=async()=>{
    await delay(420)
    const bar=await controls.evaluate(strip=>{
      // The collapsed conversation shares the work strip with its input buttons.
      const shell=strip.closest('[data-studio-status]')
      const edge=shell.querySelector('[data-studio-rest=edge]')
      const target=edge ? shell : strip
      const {left,right,width,bottom}=target.getBoundingClientRect()
      const buttons=[...target.querySelectorAll('button')].filter(btn=>btn.getClientRects().length)
      const hits=buttons.map(btn=>{
        const {x,y,width,height}=btn.getBoundingClientRect()
        return btn.contains(document.elementFromPoint(x+width/2,y+height/2))
      })
      return {left,right,width,bottom,viewport:innerWidth,height:innerHeight,hits,
        edge:!!edge,hasDraft:edge?.hasAttribute('data-has-draft')}
    })
    console.log('工作条范围与按钮落点',JSON.stringify(bar))
    assert(bar.width>76 && bar.left>=0 && bar.right<=bar.viewport && bar.bottom<=bar.height)
    assert(bar.hits.length>=2 && bar.hits.every(Boolean))
    if(bar.edge) assert(bar.hasDraft)
  }
  try{
    await editor.click()
    const draft='窄窗里保留的输入。'
    await page.keyboard.insertText(draft)
    await size(600)
    await display('closed')
    await checkWidth()
    await save('窄窗手作')
    await mode.click()
    await display('full')
    await checkWidth()
    assert.equal((await editor.innerText()).trim(),draft)
    const chat=await page.locator('[data-noven-assistant]').boundingBox()
    assert(chat.width>=350)
    await save('窄窗智能体')
    await button('回到画布').click({timeout:2500})
    await display('closed')
    await checkWidth()
    const board=await studio.locator('.nv-workspace').boundingBox()
    assert(board.width>=350)
    await save('窄窗回画布')
    await size(1390)
    await display('dock')
    await checkWidth()
    assert.equal((await editor.innerText()).trim(),draft)
    await save('恢复并排')
    console.log('600 宽下单独查看对话或作品，标题和工作条可用，拉宽恢复分栏和草稿',chat,board)
  }catch(error){await save('未通过');throw error}
}
