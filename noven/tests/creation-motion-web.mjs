/** Pull, reverse and commit the real controls in a new local profile. */
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { profile } from './support.mjs'
import { launchTestBrowser } from './test-browser.mjs'

const data = await profile()
let browser
try {
  const { url, projects } = await data.start()
  browser = await launchTestBrowser()
  const page = await browser.newPage({ viewport:{width:1160,height:740}, locale:'zh-CN', reducedMotion:'no-preference' })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  page.setDefaultTimeout(7000)
  const at = selector => page.locator(selector)
  const frame = page.frameLocator('.nv-sp-frame')
  const desk = selector => frame.locator(selector)
  const clear = () => page.waitForFunction(() => !document.querySelector('[data-motion-surface],.nv-split-surface[data-moving]'))
  const back = () => page.keyboard.press('Escape')
  const field = at('.nv-found-name input[name=title]')
  const make = at('[data-make=create]')
  const door = at('.sq-create')
  const launch = at('.nv-header-make .nv-launch')
  const project = at('.nv-header-make .nv-split button').first()
  const form = at('.nv-create-item')
  const input = form.locator('input')
  const panel = at('.nv-sp-focus-panel')
  const editor = panel.locator('.bn-editor[contenteditable=true]:focus')
  const add = desk('#empty-add')
  const marker = '[data-motion-surface]'
  await page.goto(url)
  await door.waitFor()
  const before = await projects()

  // The pointer owns the seam. One contour must become two without a click or a second target.
  async function pull(button, skin, vertical, commit) {
    await button.waitFor()
    await button.scrollIntoViewIfNeeded()
    const box = await button.boundingBox()
    const x = box.x + box.width / 2, y = box.y + box.height / 2
    const move = d => page.mouse.move(x + (vertical ? 0 : d), y + (vertical ? d : 0), {steps:3})
    const sticker = skin === '.nv-pull-copy'
    const halves = () => sticker ? at(skin).evaluate(node=>node.getBoundingClientRect().width)
      : at(skin).evaluate(node => (node.style.clipPath.match(/M/g) ?? []).length)
    await move(0)
    await page.mouse.down()
    await move(3)
    assert.equal(await button.evaluate(el => !!el.closest('[data-moving],[data-pulling]')),false)
    await move(26)
    const partial=await halves()
    if(sticker) assert.ok(partial>box.width && partial<224)
    else assert.equal(partial,1)
    await move(59)
    if(sticker)assert.ok(await halves()>partial)
    else assert.equal(await halves(),2)
    if (!commit) {
      await move(11)
      if(sticker)assert.ok(await halves()<partial)
      else assert.equal(await halves(),1)
    }
    await page.mouse.up()
  }
  const doorSkin = '.nv-start .nv-split-skin'
  await pull(door, doorSkin, true, false)
  await clear()
  assert.equal(await make.count(),0)
  assert.deepEqual(await projects(),before)
  await pull(door, doorSkin, true, true)
  await clear()
  const lower=at('[data-make=open]')
  const slot=await lower.boundingBox()
  await lower.evaluate(el=>{window.lower=el})
  await make.press('Enter')
  await field.waitFor()
  await clear()
  assert.equal(await lower.evaluate(el=>el===window.lower),true)
  assert.deepEqual(await lower.boundingBox(),slot)
  assert.equal(await at('.nv-entry-back').count(),0)
  await field.fill('保留草稿')
  await at('.nv-destination-toggle').click()
  const device=at('.nv-place-options button').first()
  assert.equal(await device.getAttribute('aria-pressed'),'true')
  assert.equal(await lower.evaluate(el=>el===window.lower),true)
  await device.click()
  assert.equal(await at('.nv-place-options').count(),0)
  assert.deepEqual(await lower.boundingBox(),slot)
  await at('.nv-git-option').click()
  assert.ok(await at('.nv-git-option input').isChecked())
  assert.equal(await field.inputValue(),'保留草稿')
  const heading = at('#nv-start-title')
  await heading.click()
  assert.equal(await field.inputValue(),'保留草稿')
  // A press on the background released just inside a heading clicks their common parent.
  const box = await heading.boundingBox()
  await page.mouse.move(box.x+4,box.y-2)
  await page.mouse.down()
  await page.mouse.move(box.x+4,box.y+1)
  await page.mouse.up()
  assert.equal(await field.inputValue(),'保留草稿')
  await field.fill('')
  assert.equal(await field.getAttribute('placeholder'),'My First World')
  await at('.nv-start-left').click({position:{x:6,y:8}})
  await make.waitFor()
  assert.equal(await door.evaluate(button => button.closest('.nv-split-source').inert),true)
  await back()
  await clear()
  assert.equal(await door.evaluate(button => button.closest('.nv-split-source').inert),false)
  await door.press('Enter')
  await make.press('Enter')
  assert.equal(await field.inputValue(),'')
  await field.press('Enter')
  await desk('#hall-starter').getByRole('heading',{name:'My First World'}).waitFor()
  await clear()
  const rows = await projects()
  const root = rows.find(p => p.title === 'My First World').root
  assert.equal(rows.filter(p=>!p.misc).length,1)
  assert.ok(!(await readdir(root)).includes('.git'))

  assert.equal(await desk('.eh-write').count(),0)
  await desk('[data-hs-act=blank]').click()
  await desk('.sw-board-empty button').click()
  await input.fill('夏日')
  await input.press('Enter')
  await editor.waitFor()
  await page.keyboard.insertText('白色的窗帘。')
  await panel.locator('[data-action=close]').click()
  await panel.waitFor({state:'hidden'})
  assert.ok((await readFile(join(root,'夏日.md'),'utf8')).includes('白色的窗帘。'))
  const original = desk('.sticker[data-id="file-夏日.md"]')
  await original.waitFor()
  await clear()
  const position = () => original.evaluate(node => [node.style.left,node.style.top])
  const cell = await position()
  const stickerSkin = '.nv-pull-copy'
  await pull(add, stickerSkin, true, false)
  await clear()
  assert.equal(await form.count(),0)
  await pull(add, stickerSkin, true, true)
  await form.waitFor()
  async function checkNextRow() {
    const prior = await original.boundingBox()
    const choices = await form.boundingBox()
    assert.ok(choices.y >= prior.y + prior.height, '末行的加号展开后不能遮住上一张文稿')
    assert.ok(Math.abs(choices.x - prior.x) <= 1, '名称从新一行的左边展开')
    assert.ok(choices.y + choices.height <= page.viewportSize().height, '其他操作也应留在窗口内')
  }
  await checkNextRow()
  assert.equal(await form.locator('[data-kind]').count(),0)
  await form.locator('.nv-sticker-kind').click()
  await form.locator('[data-kind=folder]').click()
  await input.fill('未新建')
  await form.locator('.nv-sticker-kind').click()
  await back()
  assert.equal(await input.inputValue(),'未新建')
  await back()
  await clear()
  assert.ok(!(await readdir(root)).includes('未新建'))
  await page.setViewportSize({width:1160,height:600})
  await add.press('Enter')
  await form.waitFor()
  await checkNextRow()
  assert.equal(await form.locator('.nv-sticker-kind').innerText(),'文稿')
  await input.fill('海风')
  // Measure the hand-off, including the frames before the final position is known.
  await page.evaluate(() => {
    const frame = document.querySelector('.nv-sp-frame')
    const board = frame.contentDocument
    window.letterFaults = new Set()
    function inspect() {
      const title = document.querySelector('.nv-sticker-caption')
      const sheet = document.querySelector('.nv-sticker-paper')
      const tile = board.querySelector('.sticker[data-id="file-海风.md"]')
      const inside = (text, box) => {
        const a = text.getBoundingClientRect()
        const b = box.getBoundingClientRect()
        if (a.left < b.left || a.left >= b.right || a.top < b.top || a.top >= b.bottom) {
          window.letterFaults.add('标题跑出了贴纸')
        }
      }
      if (title && sheet) inside(title,sheet)
      if (tile && tile.offsetWidth && Number(getComputedStyle(tile).opacity) > 0) {
        if (title && Number(getComputedStyle(title).opacity)>0) window.letterFaults.add('海风出现了两次')
        const real = tile.querySelector('.st-title')
        if (real) inside(real,tile)
        const prior = board.querySelector('.sticker[data-id="file-夏日.md"]')
        if (prior.getBoundingClientRect().bottom > tile.getBoundingClientRect().top + 1) {
          window.letterFaults.add('新贴纸与上一张重叠')
        }
      }
      window.letterWatch = requestAnimationFrame(inspect)
    }
    inspect()
  })
  await input.press('Enter')
  const letter = desk('.sticker[data-id="file-海风.md"]')
  await letter.waitFor()
  await clear()
  await letter.evaluate(async el => {
    await Promise.all(el.getAnimations({subtree:true}).filter(a=>a.effect.getTiming().iterations!==Infinity)
      .map(a=>a.finished.catch(()=>{})))
  })
  assert.deepEqual(await page.evaluate(() => {
    cancelAnimationFrame(window.letterWatch)
    return [...window.letterFaults]
  }),[])
  assert.deepEqual(await position(),cell)
  await letter.dblclick()
  await panel.locator('.bn-editor[contenteditable=true]').click()
  await editor.waitFor()
  await page.keyboard.insertText('见字如面。')
  await panel.locator('[data-action=close]').click()
  await panel.waitFor({state:'hidden'})
  await clear()
  assert.ok((await readFile(join(root,'海风.md'),'utf8')).includes('见字如面。'))

  await page.setViewportSize({width:1160,height:740})
  const railSkin = '.nv-header-make .nv-split-skin'
  await pull(launch,railSkin,false,false)
  await clear()
  assert.equal(await project.count(),0)
  await pull(launch,railSkin,false,true)
  const sections=at('.nv-shelf-head')
  await sections.evaluateAll(items=>{window.headings=items})
  await project.press('Enter')
  assert.equal(await sections.evaluateAll(items=>items.length===2&&items.every((el,i)=>el===window.headings[i])),true)
  await make.waitFor()
  await make.click()
  assert.equal(await field.getAttribute('placeholder'),'My Second world')
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const title = document.querySelector('.nv-project-title')
      if (!title) return
      observer.disconnect()
      const badge = document.querySelector('.nv-project-badge')
      window.edgeCrossedName = false
      const landing = () => {
        if (!title.isConnected) return
        const action = title.getAnimations()[0]
        if (action) window.landing = action.effect.getKeyframes().at(-1).top
        if (badge?.isConnected) {
          const edge = badge.getBoundingClientRect().right
          const name = title.getBoundingClientRect()
          const border = getComputedStyle(badge).borderRightColor
          if (edge > name.left && edge < name.right && border !== 'rgba(0, 0, 0, 0)') window.edgeCrossedName = true
        }
        requestAnimationFrame(landing)
      }
      requestAnimationFrame(landing)
    })
    observer.observe(document.body, {childList:true})
  })
  await field.press('Enter')
  await desk('#hall-starter').getByRole('heading',{name:'My Second world'}).waitFor()
  await clear()
  const reached = await at('.nv-work-threads section[data-here=true] .nv-project-row .nv-stree-root-lbl').evaluate(el =>
    Math.abs(el.getBoundingClientRect().top - parseFloat(window.landing)) < 1)
  assert.ok(reached,'命名框收起后，项目名要落在它最终停留的那一行')
  assert.equal(await page.evaluate(() => window.edgeCrossedName),false,'输入框右边线不能穿过项目名称')
  assert.equal((await projects()).filter(p => !p.misc).length,2)
  await page.emulateMedia({reducedMotion:'reduce'})
  await launch.click()
  await at('.nv-header-make .nv-split button').last().click()
  await at('[data-slot=assistants] .nv-split button').first().waitFor()
  assert.equal(await at(marker).count(),0)
  await back()
  await at('[data-action=addWorld]').click()
  await make.click()
  await field.waitFor()
  assert.equal(await field.getAttribute('placeholder'),'My 3rd World')
  assert.equal(await at(marker).count(),0)
  await back()
  await back()
  assert.equal((await projects()).filter(p => !p.misc).length,2)
  assert.deepEqual(errors,[])
  console.log('门、侧栏与贴纸均可拖开、拉回或键盘操作。两次真实建项、文稿落格、打开和保存、减少动态效果通过。')
} finally {
  await browser?.close()
  await data.dispose()
}
