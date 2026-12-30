/** A day with enough projects to lose the current row when an earlier one folds. */
import assert from 'node:assert/strict'
import { linkSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { recordWindow } from './record-window.mjs'
import { inspectTree, openFolderFromDesk } from './studio-navigation-smoke.mjs'

const titles=['书店来信','旅行备忘','童话电台','节气插画','海报设计','旧城地图','声音采集','字体练习','轨道实验室','插画手记','山间邮局','诺文开发','夏日短片与分镜','雨中漫步','小满来信','六月日记','纸飞机','森林散步']
const messages=new Map([
  ['看下上周的修改','上周先做了项目入口，又改了从对话打开文稿的方式。'],
  ['处理图片和链接','把原图留在项目里，正文引用它现在的位置。'],
  ['从旧项目带入对话','在设置里打开「对话与记录」，选择「带入项目与对话」。'],
  ['修一下启动按钮旁的空白','这里能再留出一点位置给标题。'],
  ['查看远程电脑上的来信','打开原对话，就能看到那台电脑收到的回信。'],
  ['对话里的文件能直接打开吗','点文件名，原件会在旁边的画布里打开。'],
  ['试一下视频预览','可以从项目页打开视频，回到同一段录像继续播放。'],
  ['切换项目时保留输入','回到原项目，还能接着写没发出去的那句话。'],
  ['检查新用户第一屏','从「新建项目」开始，或者直接打开已有的文件夹。'],
  ['整理侧栏和对话的间距','十条对话一共省出两行，字号保持不变。\n\n[看看排版说明](./项目说明.md)']
])
const tasks=[...messages.keys()]
const active='诺文开发'

export async function exerciseDay({instance,page,studio,home,stage}) {
  page.setDefaultTimeout(12000)
  const editor=page.locator('[data-native-chat-prompt-editor=true]:visible').last()
  const mode=studio.locator('.nv-work-modes:visible').first()
  const rows=studio.locator('section[data-project]')
  const row=name=>rows.filter({has:studio.locator('button.nv-shelf-place').filter({hasText:name})})
  const live=rows.locator('.nv-threads-title[data-active=true] .nv-shelf-place')
  const work=row(active)
  const chats=work.locator('.nv-work-thread')
  const order=()=>rows.evaluateAll(all=>all.map(r=>r.getAttribute('data-project')))
  const pick=title=>row(title).locator('button.nv-shelf-place').first()
  const save=async name=>{
    if(process.env.NOVEN_CAPTURE_DIR)await page.screenshot({path:join(process.env.NOVEN_CAPTURE_DIR,name+'.png'),scale:'css'})
  }
  // Measure in the studio clock, without counting the test driver's automatic waits.
  const watchTile=async path=>{
    const container=studio.locator('body')
    await container.evaluate((body,path)=>{
      const watch=(e)=>{
        if(!e.target.closest('.nv-quick-open,[data-make=open],button.nv-shelf-place,.nv-stree-main'))return
        document.removeEventListener('click',watch,true)
        const begin=performance.now()
        const probe=()=>{
          const frame=document.querySelector('.nv-sp-frame[aria-disabled=false]')
          const tile=frame?.contentDocument?.querySelector('article.sticker[data-source-path="'+CSS.escape(path)+'"]')
          const box=tile?.getBoundingClientRect()
          if(box?.width && box.height && frame.checkVisibility({opacityProperty:true,visibilityProperty:true}) &&
            tile.contains(frame.contentDocument.elementFromPoint(box.x+box.width/2,box.y+box.height/2))){
            requestAnimationFrame(()=>{body.paintLatency= Math.round(performance.now()-begin)})
          }else if(performance.now()-begin<10000)requestAnimationFrame(probe)
          else body.paintLatency=-1
        }
        requestAnimationFrame(probe)
      }
      body.paintLatency=null
      document.addEventListener('click',watch,true)
    },path)
    return async ()=>{
      const result=await container.evaluate(body=>new Promise(resolve=>{
        const expires=performance.now()+11000
        const read=()=>{
          if(body.paintLatency!=null || performance.now()>expires)resolve(body.paintLatency)
          else requestAnimationFrame(read)
        }
        read()
      }))
      assert(result>0,'看到文件且可操作 '+path)
      return result
    }
  }
  const show=async name=>{
    const target=pick(name)
    await target.evaluate(button=>button.scrollIntoView({block:'center'}))
    await delay(140)
    const before=await target.boundingBox()
    const prior=await order()
    const time=await watchTile(name+'.md')
    await target.click()
    console.log('返回项目到文稿可操作',name,await time(),'毫秒')
    await live.filter({hasText:name}).waitFor()
    await delay(420)
    assert.deepEqual(await order(),prior)
    const after=await target.boundingBox()
    console.log('从列表中间选中',name,'原位',before.y,'选中后',after.y)
    assert(Math.abs(before.y-after.y)<2,'选中的项目不跳开')
  }
  const selectedBox=()=>work.locator('.nv-work-thread[aria-current]').boundingBox()
  if(stage==='retained'){
    await live.filter({hasText:active}).waitFor()
    await chats.nth(tasks.length-1).waitFor()
    assert.equal(await rows.count(),titles.length)
    assert.equal(await editor.innerText(),'这里保留草稿')
    await delay(650)
    const rect=await selectedBox()
    assert(rect.y+rect.height<=(await studio.locator('.nv-work-threads').boundingBox()).y+(await studio.locator('.nv-work-threads').boundingBox()).height,'重开时选中的对话仍在眼前')
    await save('再次打开后项目和对话仍在')
    const title = titles.at(-1)
    const folder = join(home, title)
    const file = join(folder, title + '.md')
    const bytes = readFileSync(file)
    await pick(title).hover()
    await row(title).locator('.nv-slot-menu').click()
    await studio.getByText('将整个项目移到系统废纸篓…', { exact: true }).click()
    const confirmation = studio.getByRole('dialog')
    await confirmation.waitFor()
    assert((await confirmation.innerText()).includes(folder))
    await confirmation.getByRole('button', { name: '取消', exact: true }).click()
    await confirmation.waitFor({ state: 'hidden' })
    assert.deepEqual(readFileSync(file), bytes)
    await pick(title).click({ button: 'right' })
    await studio.getByText('从侧栏移出', { exact: true }).click()
    await row(title).waitFor({ state: 'detached' })
    assert.deepEqual(readFileSync(file), bytes)
    assert.equal(await editor.innerText(), '这里保留草稿')
    console.log('项目菜单取消删除、右键移出，原件和当前草稿均保留')
    return
  }
  writeFileSync(join(home,'shelf-messages.json'),JSON.stringify([...messages]))
  await page.evaluate(cmd=>window.api.settings.set({agentCmdOverrides:{codex:cmd},telemetryEnabled:false}),join(home,'bin/codex'))
  await page.reload()
  await studio.getByRole('button',{name:'新建项目',exact:true}).first().waitFor()
  const times=[]
  for(const title of titles){
    const dir=join(home,title)
    mkdirSync(dir)
    const file=title+'.md'
    writeFileSync(join(dir,file),'# '+title+'\n\n试着打开这份文稿。')
    if(title===active){
      const text=join(dir,'项目说明.md')
      writeFileSync(text,'# 项目说明\n\n项目名留在原位，草稿跟着对话走。\n\n## 侧栏\n\n十条对话排紧一点，刚好能多放两条。\n\n## 切换模式\n\n想接着写，就让文稿来到中间。想讨论，就把对话换回来。')
      for(const name of ['画布与编辑器','桌面版与打包','项目封面','项目记录'])mkdirSync(join(dir,name))
      writeFileSync(join(dir,'项目封面','草稿.md'),'# 书店的封面')
      for(let n=0;n<96;n++){
        const folder=join(dir,'项目记录','稿件'+n)
        mkdirSync(folder)
        for(let j=0;j<128;j++)linkSync(text,join(folder,'片段'+j+'.md'))
      }
    }
    await instance.evaluate(({dialog},path)=>{dialog.showOpenDialog=async()=>({filePaths:[path],canceled:false})},dir)
    const time=await watchTile(file)
    await openFolderFromDesk(studio)
    times.push({title,ms:await time()})
    if(title===active){
      await inspectTree(studio,title)
      const folder=studio.locator('.nv-stree-row[data-entry-path="项目封面"] .nv-stree-main').first()
      const folderLatency=await watchTile('项目封面/草稿.md')
      await folder.click()
      console.log('切到子目录后能点开文稿',await folderLatency(),'毫秒')
      await pick(title).click()
      await studio.frameLocator('iframe.nv-sp-frame').locator('article.sticker[data-source-path="'+file+'"]').first().waitFor()
    }
  }
  console.log('点击打开本地到文稿可操作，选择框立即返回',JSON.stringify(times))
  if((await mode.innerText()).includes('手作'))await mode.click()
  await page.locator('[data-studio-perspective="agent"]').waitFor()
  await delay(480)
  await show(active)
  await editor.waitFor()
  for(const [i,title] of tasks.entries()){
    if(i){
      await work.locator('[data-action=newConversation]').click()
      await chats.nth(i).waitFor()
      await delay(280)
      assert.equal((await editor.innerText()).trim(),'')
    }
    await editor.click()
    await page.keyboard.insertText(title)
    await page.locator('[data-studio-key]:visible').last().click()
    await page.getByText(messages.get(title).split('\n')[0],{exact:true}).first().waitFor()
    await chats.filter({hasText:title}).first().waitFor()
    await delay(200)
  }
  await pick(active).evaluate(el=>el.scrollIntoView({block:'start'}))
  await delay(400)
  const dims=await chats.evaluateAll(list=>list.map(el=>{
    const box=el.getBoundingClientRect()
    const style=getComputedStyle(el.querySelector('span')||el)
    return [box.y,box.height,style.fontSize,style.lineHeight]
  }))
  assert.equal(dims.length,tasks.length)
  console.log('对话行位置、点击高度、字号与行高',dims)
  for(const [index,bounds] of dims.entries()){
    assert.equal(bounds[1],30)
    if(index)assert.equal(bounds[0]-dims[index-1][0],30)
  }
  await editor.click()
  await page.keyboard.insertText('这里保留草稿')
  await page.mouse.move(735,422)
  await delay(400)
  await save('项目分组和十条对话')
  const names=await studio.frameLocator('iframe.nv-sp-frame').locator('.sticker .st-title').evaluateAll(nodes=>nodes.map(el=>[el.textContent,el.clientWidth,el.scrollWidth,el.clientHeight,el.scrollHeight]))
  console.log('窄画布的实际标题',JSON.stringify(names))
  assert(names.filter(n=>n[0].includes('项目')).every(n=>n[1]===n[2] && n[3]>=n[4]-1))
  const name=pick('夏日短片与分镜').locator('strong')
  assert(await name.evaluate(el=>el.scrollWidth<=el.clientWidth),'七字项目名应该显示完整')
  await show('山间邮局')
  await show(active)
  await chats.filter({hasText:tasks.at(-1)}).click()
  await delay(440)
  assert.equal(await editor.innerText(),'这里保留草稿')
  const mark=work.locator('.nv-thread-dot')
  const selected=chats.filter({hasText:tasks.at(-1)})
  const [dot,line]=await Promise.all([mark.boundingBox(),selected.boundingBox()])
  assert(Math.abs(dot.y+dot.height/2-(line.y+line.height/2))<1,'选中点与对话行同高')
  await save('从相邻项目回到草稿')
  const clip=process.env.NOVEN_RECORD_WINDOW
  const finish=clip && await recordWindow(page,clip)
  try {
    const draft='这里保留草稿'
    const pause=()=>delay(clip?1150:260)
    const link=page.getByText('看看排版说明',{exact:true}).first()
    const source=studio.locator('.nv-doc-bn:visible').first()
    const prior=await order()
    await pause()
    await chats.filter({hasText:tasks[7]}).click()
    await page.getByText(messages.get(tasks[7]),{exact:true}).first().waitFor()
    assert.equal((await editor.innerText()).trim(),'')
    await pause()
    await selected.click()
    await link.waitFor()
    assert.equal(await editor.innerText(),draft)
    await pause()
    await link.click()
    const sentence='项目名留在原位，草稿跟着对话走。'
    await source.filter({hasText:sentence}).waitFor()
    await pause()
    for(const layout of ['hand','agent']){
      await mode.click()
      await page.locator('[data-studio-perspective="'+layout+'"]').waitFor()
      await delay(540)
      assert(await source.filter({hasText:sentence}).isVisible())
      assert.equal(await editor.innerText(),draft)
      assert.deepEqual(await order(),prior)
      await pause()
    }
    await save('同一份说明与草稿')
  } finally {
    if(finish)await finish()
  }
}
