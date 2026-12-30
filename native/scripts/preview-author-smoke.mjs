/** Open without a conversation, then let just the new conversation operate that same window. */
import {inspectTree} from './studio-navigation-smoke.mjs'
import { visualTraffic } from './preview-game-smoke.mjs'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { basename, join } from 'node:path'
import { readFile, stat, mkdir, writeFile } from 'node:fs/promises'

const button = (scope, name) => scope.getByRole('button', { name, exact: true }).first()
const trigger = (page) => page.locator('[data-preview-trigger]:visible').first()
const deck = (page) => page.locator('[data-preview-deck]:visible')
import { saveWindow } from './record-window.mjs'

async function snap(instance,page, name) {
  if (process.env.NOVEN_CAPTURE_DIR)
    return saveWindow(instance,page,join(process.env.NOVEN_CAPTURE_DIR, name + '.png'))
}

async function saveAndReload({ page, instance, studio, project, game }) {
  const content = () =>
    instance.evaluate(({ webContents }) =>
      webContents.getAllWebContents()
        .find((w) => w.getURL().startsWith('https://preview.noven.invalid/'))
        ?.executeJavaScript("document.querySelector('h1+p').textContent")
    )
  const path = join(project, '风筝邮局.html')
  const old = await stat(path)
  assert.match(await content(), /寄一封信/)
  await button(deck(page), '收起运行画面').click()
  await inspectTree(studio, basename(project))
  await studio.locator('.nv-stree-row[data-entry-path="风筝邮局.html"] .nv-stree-main').click()
  const panel = studio.locator('.nv-sp-focus-panel')
  await panel.waitFor({ timeout: 5000 })
  await snap(instance,page, '修改游戏前')
  const field = panel.locator('textarea')
  if (!(await field.isVisible())) await button(panel, '编辑原文').click({ timeout: 3500 })
  await field.waitFor({ timeout: 4000 })
  const value = await field.inputValue()
  const index = value.indexOf('寄一封信')
  assert(index > 0)
  await field.focus()
  await field.evaluate((el, start) => el.setSelectionRange(start, start + 4), index)
  await page.keyboard.insertText('捎一封信')
  assert.equal(await field.inputValue(), value.replace('寄一封信', '捎一封信'))
  await delay(600)
  await snap(instance,page, '修改游戏文案')
  await button(panel, '关闭').click()
  await panel.waitFor({ state: 'hidden', timeout: 4000 })
  for (let i = 0; i < 70 && !(await readFile(path, 'utf8')).includes('捎一封信'); i++)
    await delay(70)
  assert.match(await readFile(path, 'utf8'), /捎一封信/)
  assert.notEqual(old.ino, (await stat(path)).ino, '诺文整份保存')
  await trigger(page).click()
  assert.match(await content(), /寄一封信/)
  await button(game, '重新载入').click()
  for (let i = 0; i < 55; i++) {
    await delay(100)
    if ((await content().catch(() => ''))?.includes('捎一封信')) break
  }
  await snap(instance,page, '同一窗口重载')
  assert.match(await content(), /捎一封信/)
  console.log('原窗口已重载编辑器保存的新文案')
}
async function nameWhileStarting(instance,page, studio, composer) {
  await studio.locator('[data-action=addWorld]').click()
  const start = studio.locator('.nv-world-form [data-make=create]')
  await start.click()
  const name = studio.locator('.nv-found-name input[name=title]')
  await name.click()
  await page.keyboard.insertText('海')
  const early = !(await composer.isVisible())
  await composer.waitFor()
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  await page.keyboard.insertText('风')
  assert.equal(await name.inputValue(), '海风')
  assert.equal((await composer.innerText()).trim(), '')
  console.log('命名中接入对话，两个字留在同一处', early ? '先命名' : '先接入')
  await snap(instance,page, '命名时接通对话')
  await page.keyboard.press('Escape')
  await start.waitFor()
  await page.keyboard.press('Escape')
  await start.waitFor({ state: 'hidden' })
}

export async function startAlone(page, instance, studio, project, openFolder) {
  const composer = page.locator('[data-native-chat-prompt-editor=true]:visible').last()
  if (process.argv.includes('--preview-naming')) await nameWhileStarting(instance,page, studio, composer)
  await delay(300)
  if (process.argv.includes('--preview-still')) {
    await trigger(page).click()
    const cancel=process.argv.includes('--preview-cancel')
    if(cancel) await page.evaluate(()=>{
      const attach=Element.prototype.appendChild
      Element.prototype.appendChild=function(node){
        if(node.localName!=='webview')return attach.call(this,node)
        Element.prototype.appendChild=attach
        return node
      }
    })
    await button(page.locator('[data-preview-picker]'), '信号灯.html').click()
    const game = page.locator('[data-preview-pane="page"]:visible')
    const input = game.locator('[data-preview-input]')
    await input.waitFor({timeout:4600})
    await delay(800)
    const {x,y,width,height} = await input.boundingBox()
    let px=x+30,py=y+27
    if(cancel){
      assert.equal(await game.locator('webview').count(),0)
      const read=source=>instance.evaluate(({webContents},command)=>
        webContents.getAllWebContents().find(w=>w.getURL().startsWith('https://preview.noven.invalid/')).executeJavaScript(command),source)
      const at=await read(`(()=>{
        window.presses=[]
        for (const event of ['mousedown','mouseup','click']) document.addEventListener(event,e=>window.presses.push(event+':'+e.target.tagName),true)
        const r=document.querySelector('button').getBoundingClientRect()
        return [(r.left+r.width/2)/innerWidth,(r.top+r.height/2)/innerHeight]
      })()`)
      px=x+width*at[0]
      py=y+height*at[1]
      await page.mouse.move(px,py)
      await page.mouse.down()
      for(let i=0;i<20&&!(await read('window.presses.length'));i++)await delay(60)
      assert.deepEqual(await read('window.presses'),['mousedown:BUTTON'])
      await input.evaluate(node=>node.blur())
      await page.mouse.up()
      await delay(540)
      const seen=await read('window.presses')
      console.log('备用画面按住后转移焦点',seen)
      assert.equal(await read('document.title'),'停')
      assert(!seen.some(name=>name.startsWith('click:')))
    }
    await page.mouse.click(px,py)
    await delay(1100)
    const title = await instance.evaluate(({ webContents }) =>
      webContents.getAllWebContents().find(w=>w.getURL().startsWith('https://preview.noven.invalid/'))?.getTitle())
    assert.equal(title,'通','作品已经从红变蓝')
    await button(game, '查看操作记录').click()
    await game.locator('.nv-run-recent').getByRole('button',{ name: /松开/ }).first().click({timeout:3300})
    await game.locator('footer[data-mode=review]').waitFor({timeout:3200})
    const image = game.locator('.nv-run-current .nv-run-pixels > img').first()
    await image.waitFor({timeout:3400})
    const [r,g,b] = await image.evaluate(async el=>{
      await el.decode()
      const ctx = document.createElement('canvas').getContext('2d')
      ctx.drawImage(el,0,0,20,20)
      return Array.from(ctx.getImageData(10,10,1,1).data)
    })
    console.log('本人松开后等 380 毫秒变蓝，回看该动作的颜色', r,g,b)
    assert(b>190 && r<70,'应回看蓝色结果')
    await snap(instance,page, '回看松开后的画面')
    await game.locator('footer button').first().click()
    await game.locator('footer[data-mode=live]').waitFor()
    return
  }
  if(process.argv.includes('--preview-detail')){
    await instance.evaluate(({BrowserWindow})=>{
      const win=BrowserWindow.getAllWindows().find(w=>w.webContents.getType()==='window')
      win.setSize(3380,1740)
    })
    await delay(270)
    await trigger(page).click()
    await button(page.locator('[data-preview-picker]'),'颗粒画.html').click()
    const input=page.locator('[data-preview-pane="page"]:visible [data-preview-input]')
    await input.waitFor({timeout:4800})
    const view=await input.boundingBox()
    console.log('本人打开高细节网页',view.width,view.height)
    assert(view.width*view.height>3250000)
    return
  }
  await snap(instance,page, '未开对话')
  await trigger(page).click()
  const list = page.locator('[data-preview-picker]')
  await list.waitFor()
  await snap(instance,page, '本人选择作品')
  if (process.argv.includes('--self-run')) {
    await button(list, '编译并试用诺文').click()
    await page.locator('[data-preview-allow]').click()
    await deck(page).locator('[data-phase="building"]').waitFor()
    await snap(instance,page, '对话前正在编译')
    await button(deck(page), '收起运行画面').click()
    await deck(page).waitFor({ state: 'hidden' })
    return
  }
  if (process.argv.includes('--preview-tree')) {
    if (process.argv.includes('--preview-wait-picker')) {
      await composer.waitFor()
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
      assert(await list.evaluate(el => el.contains(document.activeElement)), '选择作品时保留键盘操作')
    }
    await page.keyboard.press('Escape')
    await list.waitFor({ state: 'hidden', timeout: 3000 })
    if (await deck(page).isVisible()) await button(deck(page), '收起运行画面').click()
    await inspectTree(studio, basename(project))
    const row = studio.locator('.nv-stree-row[data-entry-path="风筝邮局.html"] .nv-stree-main')
    await row.click({ button: 'right' })
    const run = studio.getByRole('menuitem', { name: '在运行画面中打开' })
    await run.waitFor({ timeout: 4500 })
    await snap(instance,page, '在文件树上运行')
    await run.click()
  } else await button(list, '风筝邮局.html').click()
  const game = page.locator('[data-preview-pane="page"]:visible')
  const input = game.locator('[data-preview-input]')
  await input.waitFor()
  assert.equal(await game.getAttribute('data-owner'), 'person')
  if (process.argv.includes('--preview-save'))
    await saveAndReload({ page, instance, studio, project, game })
  const title = () =>
    instance.evaluate(({ webContents }) => {
      const guest = webContents.getAllWebContents().find((w) =>
        w.getURL().startsWith('https://preview.noven.invalid/')
      )
      return guest?.executeJavaScript("document.querySelector('input').value")
    })
  const typeAt = async () => {
    const {x,y,width} = await input.boundingBox()
    const field=await instance.evaluate(({webContents})=>webContents.getAllWebContents().find(w=>w.getURL().startsWith('https://preview.noven.invalid/'))?.executeJavaScript(
      "(()=>{const box=document.querySelector('input').getBoundingClientRect();return {x:box.x+box.width/2,y:box.y+box.height/2,width:innerWidth}})()"))
    assert(Math.abs(width-field.width)<2,'本人打开的网页按当前画布宽度排版')
    await page.mouse.click(x + field.x, y + field.y)
    await delay(180)
  }
  const linked = await composer.isVisible()
  await typeAt()
  if (process.argv.includes('--preview-tree')) {
    await composer.waitFor()
    assert(await input.isVisible(), '对话就绪后作品仍在原处')
    assert(await input.evaluate((node) => node.contains(document.activeElement)), '首句要写进作品')
    console.log('对话与作品同时就绪，输入留在作品', linked ? '先打开对话' : '先打开作品')
  }
  await page.keyboard.insertText('秋风，')
  await delay(150)
  assert.equal(await title(), '秋风，')
  await page.keyboard.press('Backspace')
  await page.keyboard.insertText('寄语')
  await delay(240)
  assert.equal(await title(), '秋风寄语')
  await snap(instance,page, '亲手输入')
  assert.equal(await input.locator('webview').count(),1)
  const before = await input.boundingBox()
  await instance.evaluate(({ BrowserWindow }) => {
    const w=BrowserWindow.getAllWindows()[0]
    const [width,height]=w.getSize()
    w.setSize(width-146,height)
  })
  await delay(520)
  const after = await input.boundingBox()
  assert(after.width < before.width, '调整画布宽度后重新排版')
  assert.equal(await title(), '秋风寄语')
  await typeAt()
  await page.keyboard.press('Meta+a')
  await page.keyboard.insertText('小满，收信啦。')
  await delay(250)
  assert.equal(await title(), '小满，收信啦。')
  await snap(instance,page, '收窄后输入')
  // Dispatch through Electron's guest, since a debugging connection sends keys past before-input-event.
  await instance.evaluate(({webContents})=>{
    const guest=webContents.getAllWebContents().find(w=>w.getURL().startsWith('https://preview.noven.invalid/'))
    for (const type of ['keyDown','keyUp']) guest.sendInputEvent({ type,keyCode:'Escape',modifiers:['shift'] })
  })
  await game.locator('header button:focus').first().waitFor({timeout:2700})
  assert(
    await game.evaluate((el) => el.querySelector('header').contains(document.activeElement)),
    '可从操作区返回工具栏'
  )

  await button(deck(page), '收起运行画面').click()
  await deck(page).waitFor({ state: 'hidden' })
  if (process.argv.includes('--preview-switch')) {
    const other = join(project, '..', '海岛')
    await mkdir(other)
    await writeFile(join(other, '潮汐.md'), '退潮了。')
    await openFolder(other)
    await inspectTree(studio,other.split('/').at(-1))
    await studio.locator('.nv-stree-row[data-entry-path="潮汐.md"]').waitFor({ timeout: 4500 })
    await delay(410)
    await trigger(page).click()
    await list.waitFor({ timeout: 4000 })
    assert.equal(await page.locator('[data-preview-pane]').count(), 0)
    assert.equal(await title(), '小满，收信啦。')
    await snap(instance,page, '另一项目不显示原窗口')
    await page.keyboard.press('Escape')
    await studio.locator('button.nv-shelf-place').filter({hasText:'诺文开发'}).click()
    await inspectTree(studio,'诺文开发')
    await studio.locator('.nv-stree-row[data-entry-path="文案"]').waitFor({ timeout: 4500 })
    await delay(410)
    await trigger(page).click()
    await input.waitFor({ timeout: 4000 })
    assert.equal(await title(), '小满，收信啦。')
    await snap(instance,page, '回到原项目仍是同一封信')
    await button(deck(page), '收起运行画面').click()
    console.log('切换项目不串画面，返回保留未放飞的信')
  }
}
export async function offer({ call, page, save, instance }) {
  const initial = await call({ action: 'list' })
  assert.equal(initial.windows.length, 0, '本人开的窗口没有交还给任何对话')
  await save('询问有哪些窗口')
  console.log('我打开的作品', await trigger(page).getAttribute('aria-label'))
  if (!(await deck(page).isVisible())) await trigger(page).click()
  if (process.argv.includes('--self-run')) {
    const compiling = deck(page).locator('[data-preview-pane="noven"]')
    await compiling.waitFor()
    await save('已打开对话')
    await compiling.locator('[data-preview-input]').waitFor({ timeout: 55000 })
    await save('对话中编译结束')
    assert.equal((await call({ action: 'list' })).windows.length, 0)
    await button(compiling, '交给助手').click()
    await compiling.locator('[data-preview-input]').waitFor({ state: 'hidden' })
    const { windows } = await call({ action: 'list' })
    assert.equal(windows.length, 1)
    const { id } = windows[0]
    const seen = await call({ action: 'look', id })
    assert(seen.targets.some((t) => t.label === '新建项目'))
    await save('交给助手检查')
    await call({ action: 'close', id })
    await button(compiling, '移除回看').click()
    return
  }
  const game = page.locator('[data-preview-pane="page"]:visible')
  await game.locator('[data-preview-input]').waitFor()
  await save('打开对话后保留')
  if (process.argv.includes('--preview-private')) {
    await button(deck(page), '打开作品').click()
    await button(page.locator('[data-preview-picker]'), '飞往湖心岛.mp4').click()
    const personal = page.locator('[data-preview-pane="video"]:visible')
    await button(personal, '在画布中打开视频').waitFor()
    assert.equal(await personal.getAttribute('data-owner'), 'person')
    await save('在对话期间打开私人窗口')
    const unknown = await call({ action: 'list' })
    assert.equal(unknown.windows.length, 0, '对话期间本人打开的窗口只有交给助手后才归属对话')
    await button(personal, '关闭这个窗口').click()
    await personal.waitFor({ state: 'hidden' })
  }
  await button(game, '交给助手').click()
  await game.locator('[data-preview-input]').waitFor({ state: 'hidden' })
  const transfer = await call({ action: 'list' })
  assert.equal(transfer.windows.length, 1)
  const id = transfer.windows[0].id
  const view = await call({ action: 'look', id })
  if (process.argv.includes('--preview-still')) {
    assert.equal(view.title, '通')
    if (process.argv.includes('--preview-budget')) {
      const guest = game.locator('.nv-live-page[data-visible] webview')
      await guest.waitFor({ timeout: 3400 })
      await delay(800)
      const idle = await visualTraffic(page, id, 6000)
      assert(await guest.isVisible())
      console.log('静止的信号灯仍可见，六秒内回看传图', idle)
      assert.equal(idle.frames, 0)
    }
    await call({ action: 'close', id })
    return
  }
  if(process.argv.includes('--preview-detail')){
    assert(view.image.length<=3000000)
    const size=await instance.evaluate(({nativeImage},data)=>nativeImage.createFromBuffer(Buffer.from(data,'base64')).getSize(),view.image)
    assert.deepEqual(size,{width:view.width,height:view.height})
    const hit=view.targets.find(t=>t.label==='看这里')
    assert(hit && hit.x>view.width*.8 && hit.y>view.height*.8)
    const after=await call({action:'click',id,x:Math.floor(hit.x+hit.width/2),y:Math.floor(hit.y+hit.height/2)})
    assert.equal(after.title,'已定位')
    console.log('交还时保持页面与取图尺寸，点中右下角',size,view.image.length)
    await call({action:'close',id})
    return
  }
  const send = view.targets.find((t) => t.label === '放飞')
  assert(send)
  await call({
    action: 'click',
    id,
    x: Math.floor(send.x + send.width / 2),
    y: Math.floor(send.y + send.height / 2)
  })
  await delay(580)
  assert.equal((await call({ action: 'look', id })).title, '风筝邮局 · 0 / 3')
  await save('本人交给助手')
  await call({ action: 'close', id })
  await button(game, '移除回看').click()
  await game.waitFor({ state: 'hidden' })
}
