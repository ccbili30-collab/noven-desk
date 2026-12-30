// All history and workspace changes stay in the temporary desktop profile. Only the provider is scripted.
import assert from 'node:assert/strict'
import { requestReload } from './local-draft-smoke.mjs'
import { join } from 'node:path'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

async function find(instance, page, word) {
  const opened = await instance.evaluate(({ Menu, BrowserWindow }) => {
    const entries = (m) =>
      m?.items.flatMap((it) => [it, ...(it.submenu ? entries(it.submenu) : [])]) ?? []
    const action = entries(Menu.getApplicationMenu()).find((it) =>
      /查找项目、对话和文件|Find Projects, Chats and Files/.test(it.label)
    )
    if (!action) return false
    action.click(action, BrowserWindow.getAllWindows()[0])
    return true
  })
  assert.ok(opened)
  const search = page.locator('[data-studio-finder]')
  const field = search.locator('input')
  await field.fill(word)
  await search.locator('mark').filter({ hasText: word }).first().waitFor()
  await field.press('Enter')
  await search.waitFor({ state: 'hidden' })
}

export async function exerciseContinuity(instance, page, studio, home, support, stage) {
  page.setDefaultTimeout(11000)
  const editor = page.locator('[data-native-chat-prompt-editor=true]:visible').last()
  const rows = studio.locator('section[data-project]')
  const current = studio.locator('section[data-project][data-here=true]').first()
  const order = () => rows.locator('.nv-shelf-place').allInnerTexts()
  async function checkCovers() {
    const covers=rows.locator('img.nv-shelf-cover')
    await covers.nth(1).waitFor()
    const files=await covers.evaluateAll(images=>Promise.all(images.map(async image=>{
      await image.decode()
      return new URL(image.src).searchParams.get('name')
    })))
    assert.equal(new Set(files).size,2)
  }
  const mode = studio.locator('.nv-work-modes:visible').first()
  const doc = studio.locator('.nv-doc-bn').first()
  const path = join(support, 'studio/projects/纸桥/带给七月的信.md')
  const pageText =
    '# 带给七月的信\n\n' +
    Array.from({ length: 105 }, (_, i) => '第' + (i + 1) + '段 把信送到昨天的信箱里。').join(
      '\n\n'
    ) +
    '\n'
  async function make(title, first = false) {
    await studio
      .locator(first ? '.sq-create:visible' : '.nv-side [data-action=addWorld]')
      .first()
      .click()
    await studio.locator('[data-make=create]').first().click()
    const name = studio.locator('.nv-found-name input[name=title]').first()
    await name.fill(title)
    await name.press('Enter')
    await current.filter({ hasText: title }).waitFor()
    await editor.waitFor()
    await delay(600)
  }
  const save = async (name) => {
    if (process.env.NOVEN_CAPTURE_DIR)
      await page.screenshot({
        path: join(process.env.NOVEN_CAPTURE_DIR, name + '.png'),
        scale: 'css'
      })
  }
  if (stage === 'fresh') {
    const executable = join(home, 'bin/codex')
    assert.equal(
      await page.evaluate(
        async (cmd) =>
          (
            await window.api.settings.set({
              agentCmdOverrides: { codex: cmd },
              telemetryEnabled: false
            })
          ).agentCmdOverrides.codex,
        executable
      ),
      executable
    )
    await page.reload()
    await make('纸桥', true)
    for (let n = 1; n <= 9; n++) {
      await editor.click()
      await page.keyboard.insertText('第' + n + '封信。')
      await page.locator('[data-studio-key]:visible').last().click()
      const reply = n === 1 ? '七月的收件人在灯塔以东。' : '第' + n + '封回信已经送到。'
      await page.getByText(reply, { exact: true }).first().waitFor()
      await delay(310)
    }
    assert.equal(await page.locator('[data-native-chat-turn-status="settled"]').filter({hasText: /工作了\s*0\s*(?:s|秒)|Worked for 0s/}).count(),0)
    await editor.click()
    await page.keyboard.insertText('明天的草稿')
    if (process.platform !== 'win32') {
      writeFileSync(join(support, 'studio/projects/纸桥/a:b'),'不影响旁边的信')
    }
    writeFileSync(path, pageText)
    await current.locator('.nv-threads-title [data-action=expand]').click()
    await studio.locator('[data-entry-path*="带给"] .nv-stree-main').first().click()
    await doc.waitFor()
    await delay(540)
    assert.ok(
      await doc.locator('h1').evaluate((el) => parseFloat(getComputedStyle(el).fontSize) <= 34)
    )
    await doc.evaluate((view) => {
      view.scrollTop = 1200
    })
    await delay(250)
    await make('夏日相册')
    await checkCovers()
    await editor.click()
    await page.keyboard.insertText('只留在相册')
    const initial = await order()
    await find(instance, page, '灯塔以东')
    await current.filter({ hasText: '纸桥' }).waitFor()
    await page.waitForFunction(() => {
      const scroll = document.querySelector('[data-native-chat-scroll]')
      return (
        scroll &&
        scroll.scrollHeight > scroll.clientHeight &&
        scroll.scrollTop < 350 &&
        scroll.innerText.includes('七月的收件人在灯塔以东。')
      )
    })
    await doc.waitFor()
    await delay(480)
    assert.equal(await editor.innerText(), '明天的草稿')
    assert.deepEqual(await order(), initial)
    await save('切回第一封信')
    const main = page.locator('[data-noven-assistant]')
    const prior = await main.boundingBox()
    // The project shell can run out of storage independently from the canvas.
    await page.evaluate(()=>{
      const set=Storage.prototype.setItem
      Storage.prototype.setItem=function(key,value){
        if(key==='noven.perspective' || key.startsWith('noven.chat.') && key.endsWith('.mode')){
          throw new DOMException('No room','QuotaExceededError')
        }
        return set.call(this,key,value)
      }
      window.resumePositions=()=>{Storage.prototype.setItem=set}
    })
    await mode.click()
    await page.locator('[data-studio-perspective="agent"]').waitFor()
    await delay(650)
    await page.getByText(/本机未能保存工作位置/).first().waitFor()
    await page.evaluate(()=>window.resumePositions())
    const switched = await main.boundingBox()
    assert.ok(switched.x < prior.x && switched.width > prior.width)
    assert.equal(await editor.innerText(), '明天的草稿')
    assert.deepEqual(await order(), initial)
    await save('同一封信助手模式')
    const shelf = studio.locator('.nv-side')
    const toggle = shelf.locator('.nv-shelf-search')
    const finder = page.locator('[data-studio-finder]')
    await toggle.click()
    await finder.locator('input').fill('纸桥')
    await toggle.click()
    await finder.waitFor({state:'hidden',timeout:1300})
    await delay(200)
    assert.equal(await toggle.getAttribute('aria-expanded'),'false')
    await toggle.click()
    await finder.locator('input').press('Escape')
    await finder.waitFor({state:'hidden'})
    await delay(120)
    assert.equal(await toggle.evaluate(node=>document.activeElement===node),true)
    const header=current.locator('.nv-threads-title')
    assert.equal((await header.boundingBox()).height,53)
    const line=current.locator('.nv-work-thread[aria-current=page]')
    assert.equal((await line.boundingBox()).height,30)
    const label=header.locator('.nv-place-text strong')
    const width=(await label.boundingBox()).width
    await header.hover()
    assert.equal((await label.boundingBox()).width,width)
    const menuToggle=header.locator('.nv-slot-menu')
    const menu=studio.locator('[role=menu]:visible').first()
    await menuToggle.click()
    await menu.waitFor()
    const bounds=await menu.boundingBox()
    const rail=await shelf.boundingBox()
    assert(bounds.x>=rail.x && bounds.x+bounds.width<=rail.x+rail.width)
    await save('菜单在侧栏内')
    await menuToggle.click({timeout:1800})
    await menu.waitFor({state:'hidden',timeout:1300})
    await delay(150)
    assert.equal(await menu.count(),0)
    // An explicit disclosure survives selecting another project. Visiting alone does not open all groups.
    const album = rows.filter({ hasText: '夏日相册' })
    const chats = album.locator('.nv-thread-rows')
    await chats.waitFor({ state: 'hidden' })
    const arrow = album.locator('.nv-threads-title [data-action=expand]')
    const draft = album.locator('.nv-work-signal').filter({hasText: '草稿'})
    await page.mouse.move(746, 36)
    await arrow.waitFor()
    await draft.waitFor()
    const shelfTargets = await Promise.all([arrow.boundingBox(), draft.boundingBox()])
    await album.locator('.nv-shelf-place').hover()
    await album.locator('.nv-slot-menu').first().waitFor()
    assert.deepEqual(await Promise.all([arrow.boundingBox(), draft.boundingBox()]),shelfTargets)
    await arrow.click()
    await chats.waitFor()
    assert.equal(await editor.innerText(), '明天的草稿')
    await album.locator('.nv-shelf-place').click()
    await editor.getByText('只留在相册').first().waitFor()
    await rows.filter({ hasText: '纸桥' }).locator('.nv-shelf-place').click()
    await editor.getByText('明天的草稿').first().waitFor()
    await chats.waitFor()
    await album.locator('.nv-threads-title [data-action=fold]').click()
    await chats.waitFor({ state: 'hidden' })
    await doc.waitFor()
    const reorder = () => rows.last().locator('.nv-threads-title')
      .dragTo(rows.first().locator('.nv-threads-title'), { targetPosition: { x: 24, y: 6 } })
    await studio.locator('.nv-shelf').evaluate(() => {
      const set = Storage.prototype.setItem
      Storage.prototype.setItem = function(key, value) {
        if (key === 'noven.shelf.order' || key === 'noven.shelf.pins')
          throw new DOMException('No room', 'QuotaExceededError')
        return set.call(this, key, value)
      }
      window.resumeOrder = () => { Storage.prototype.setItem = set }
    })
    await reorder()
    await studio.getByText('侧栏保存失败，已保留原样').first().waitFor()
    assert.deepEqual(await order(), initial)
    await rows.last().locator('.nv-threads-title').click({ button: 'right' })
    await studio.getByText('固定到前面', { exact: true }).first().click()
    assert.equal(await rows.locator('.nv-shelf-mark').count(), 0)
    assert.deepEqual(await order(), initial)
    await studio.locator('.nv-shelf').evaluate(() => window.resumeOrder())
    await reorder()
    await delay(310)
    assert.deepEqual(await order(), [...initial].toReversed())
    await rows.first().locator('.nv-threads-title').click({ button:'right' })
    await studio.getByText('加入「常用」分组', { exact:true }).first().click()
    await rows.first().locator('.nv-host-name').filter({ hasText: '常用' }).waitFor()
    await mode.click()
    await page.locator('[data-studio-perspective="hand"]').waitFor()
    await delay(700)
  }
  const source = studio.locator('textarea.nv-fp-code-area:visible').first()
  if(stage==='retained'){
    await source.waitFor()
    await checkCovers()
    await rows.first().locator('.nv-host-name').filter({ hasText: '常用' }).waitFor()
    await delay(400)
    const position=await source.evaluate(area=>[area.selectionStart,area.selectionEnd,area.scrollTop])
    assert.deepEqual(position.slice(0,2),[684,691])
    assert.ok(position[2]>900)
    await save('重启仍在原文选区')
    await studio.getByRole('button',{name:'阅读',exact:true}).first().click()
  }
  await doc.waitFor()
  await current.filter({ hasText: '纸桥' }).waitFor()
  await editor.waitFor()
  await delay(750)
  assert.match((await order())[0], /夏日相册/)
  assert.equal(await editor.innerText(), '明天的草稿')
  assert.ok(await doc.evaluate((view) => view.scrollTop > 820))
  assert.equal(readFileSync(path, 'utf8'), pageText)
  await save(stage === 'fresh' ? '换位回来' : '重启回来')
  if(stage==='fresh'){
    await studio.getByRole('button',{name:'编辑原文',exact:true}).first().click()
    await source.waitFor()
    await source.evaluate(area=>{
      area.setSelectionRange(684,691)
      area.scrollTop=1320
    })
    await delay(260)
  }
  if (stage === 'retained') {
    await find(instance, page, '只留在相册')
    await current.filter({ hasText: '夏日相册' }).waitFor()
    await editor.getByText('只留在相册').waitFor()
    assert.match((await order())[0], /夏日相册/)
    // Menu commands belong to the row that was clicked, including an inactive project.
    const runOn = async (label, action) => {
      await rows.filter({hasText:label}).locator('.nv-threads-title').click({ button:'right' })
      await studio.getByRole('menuitem',{name:action,exact:true}).click()
      await current.filter({hasText:label}).waitFor()
    }
    await runOn('纸桥','新建文稿')
    const field=current.locator('.nv-shelf-name input')
    await field.fill('换位后的邮戳')
    await field.evaluate(input=>{
      const press=options=>input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true,...options}))
      input.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}))
      input.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}))
      for(const event of [{},{repeat:true},{keyCode:229}]) {
        if(press(event)) throw new Error('选字或重复回车未被接住')
      }
    })
    await delay(80)
    assert.equal(await field.inputValue(),'换位后的邮戳')
    await field.press('Enter')
    await field.waitFor({state:'hidden'})
    await delay(320)
    const letter=(folder)=>join(support,'studio/projects',folder,'换位后的邮戳.md')
    assert.ok(existsSync(letter('纸桥')))
    assert.ok(!existsSync(letter('夏日相册')))
    const face=()=>rows.filter({hasText:'纸桥'}).locator('.nv-shelf-cover').first().getAttribute('src')
    const prior=await face()
    await runOn('纸桥','切换封面')
    await delay(100)
    const changed=await face()
    assert.notEqual(prior,changed)
    await mode.click()
    await page.locator('[data-studio-perspective="agent"]').waitFor()
    await delay(560)
    assert.equal(await face(),changed,'主动选过的图跟着项目换位')
    console.log('中文输入确认选词未提交，换封面跨模式保留')
    await runOn('夏日相册','新建对话')
    await current.locator('.nv-thread-rows .nv-thread-line').nth(1).waitFor()
    await editor.waitFor()
    await delay(420)
    assert.equal((await editor.innerText()).trim(),'')
    await current.locator('.nv-thread-rows .nv-thread-line').filter({hasText: '草稿'}).locator('.nv-work-thread').click()
    await editor.getByText('只留在相册').waitFor()
    await save('另一项目新开对话后回草稿')
    // Restore an earlier first line while the ordinary composer already holds other words.
    const bridge=rows.filter({hasText:'纸桥'}).locator('.nv-threads-title .nv-shelf-place')
    const album=rows.filter({hasText:'夏日相册'}).locator('.nv-threads-title .nv-shelf-place')
    const firstKey=await page.evaluate((folder)=>{
      const root=Object.keys(localStorage).find(key=>key.startsWith('noven.root.')&&localStorage.getItem(key)===folder)
      if(!root)throw new Error('找不到本机项目')
      const key='noven.first.text.'+root.slice('noven.root.'.length)
      localStorage.setItem(key,'一封信')
      const set=Storage.prototype.setItem
      Storage.prototype.setItem=function(k,v){
        if(k===key) throw new DOMException('No room','QuotaExceededError')
        return set.call(this,k,v)
      }
      window.restoreFirst=()=>{Storage.prototype.setItem=set}
      return key
    },join(support,'studio/projects/纸桥'))
    const first=page.locator('[data-studio-first] textarea')
    await bridge.click()
    await first.waitFor()
    assert.equal(await first.inputValue(),'一封信')
    await first.fill('没有发出的第一句话')
    await page.locator('[data-studio-first]').getByText(/仅保留在此窗口/).waitFor()
    await album.click()
    await editor.getByText('只留在相册').waitFor()
    assert.equal(await requestReload(instance),false)
    const kept=page.locator('[data-remote-draft-recovery]')
    await kept.getByText('未发送的草稿',{exact:true}).waitFor()
    assert.equal(await kept.locator('textarea').inputValue(),'没有发出的第一句话')
    assert.match(await kept.innerText(),/本机 · 纸桥/)
    await kept.evaluate(view=>Promise.all(view.getAnimations().map(animation=>animation.finished.catch(()=>{}))))
    await save('其他项目里暂未保存的第一句话')
    await page.keyboard.press('Escape')
    await kept.waitFor({state:'hidden'})
    await instance.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].close())
    await kept.getByText('先不关闭',{exact:true}).click()
    await kept.waitFor({state:'hidden'})
    await page.evaluate(()=>window.restoreFirst())
    await bridge.click()
    await first.waitFor()
    assert.equal(await first.inputValue(),'没有发出的第一句话')
    await first.fill('存好后再回来')
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),firstKey),'存好后再回来')
    await editor.getByText('明天的草稿').waitFor()
    await page.evaluate(key=>{
      const {removeItem,setItem}=Storage.prototype
      Storage.prototype.removeItem=function(k){
        if(k===key)throw new DOMException('Blocked','SecurityError')
        return removeItem.call(this,k)
      }
      Storage.prototype.setItem=function(k,v){
        if(k===key)throw new DOMException('Blocked','SecurityError')
        return setItem.call(this,k,v)
      }
      window.restoreFirst=()=>Object.assign(Storage.prototype,{removeItem,setItem})
    },firstKey)
    await first.fill('')
    await album.click()
    await editor.getByText('只留在相册').waitFor()
    await bridge.click()
    await editor.getByText('明天的草稿').waitFor()
    await first.waitFor({state:'hidden'})
    await page.evaluate(key=>{
      window.restoreFirst()
      localStorage.removeItem(key)
    },firstKey)
    assert.equal(await requestReload(instance),true)
  }
  console.log('对话与工作位置已核对', stage)
}
