import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { inspectTree } from './studio-navigation-smoke.mjs'
import { nextWindowPaint,saveWindow,recordWindow } from './record-window.mjs'

const film = '文案/中文/样片.mp4'

export function prepareVideo(project) {
  const target = join(project, film)
  if (process.env.NOVEN_SAMPLE_VIDEO) copyFileSync(process.env.NOVEN_SAMPLE_VIDEO, target)
  else
    execFileSync('ffmpeg', [
      '-nostdin',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=s=512x288:r=20:d=3',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      target
    ])
  execFileSync('ffmpeg', [
    '-nostdin', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono',
    '-t', '2', join(project, '..', '音频.wav')
  ])
  const animation = join(project, '..', '文稿插图.gif')
  if (process.env.NOVEN_SAMPLE_GIF) copyFileSync(process.env.NOVEN_SAMPLE_GIF, animation)
  else
    execFileSync('ffmpeg', [
      '-nostdin', '-loglevel', 'error', '-i', target, '-vf', 'fps=8,scale=480:-1', '-t', '2', animation
    ])
  execFileSync('ffmpeg', [
    '-nostdin', '-loglevel', 'error', '-i', target, '-frames:v', '1', join(project, '..', '封面.png')
  ])
}

/** 从对话里的改动记录点回项目文件，核对目录选择、当前原文和可见行。 */
export async function exerciseChangedFile({ page, studio, button, active, second, file, save }) {
  await button(page, '打开侧边对话').click()
  await page
    .locator('button[title="打开文件（当前版本）"]')
    .filter({ hasText: '词条.ts' })
    .last()
    .click()
  await active(second).waitFor()
  const archive = studio.locator('.nv-sp-focus-panel')
  await archive.locator('textarea').waitFor()
  assert.equal(await archive.locator('textarea').inputValue(), readFileSync(file, 'utf8'))
  const scroll = archive.locator('.nv-fp-code-area')
  await scroll
    .evaluate(
      (field) =>
        new Promise((resolve, reject) => {
          const until = performance.now() + 4000
          const check = () => {
            const mark = field.parentElement.querySelector('.nv-source-ink mark')
            const y = mark?.getBoundingClientRect().top - field.getBoundingClientRect().top
            if (mark?.textContent.includes('作品') && y >= 0 && y < field.clientHeight) resolve()
            else if (performance.now() >= until) reject(new Error('正文未定位到修改行'))
            else requestAnimationFrame(check)
          }
          check()
        })
    )
    .catch(async (error) => {
      await save('未抵达改动')
      console.log(
        '打开改动时的原文',
        await scroll.evaluate((field) => ({
          offset: field.scrollTop,
          height: field.clientHeight,
          scroll: field.scrollHeight,
          head: field.closest('.nv-sp-focus-panel').querySelector('.nv-writing')?.innerText,
          marks: Array.from(field.parentElement.querySelectorAll('mark'), (mark) => [
            mark.textContent,
            mark.getBoundingClientRect().top - field.getBoundingClientRect().top
          ])
        }))
      )
      throw error
    })
  assert.equal(await archive.locator('.nv-writing-lines, .nv-word-pair').count(), 0)
  const titleLine = readFileSync(file, 'utf8').split('\n').findIndex(text=>text.includes("'me.project.dialog.title':")) + 1
  assert.equal(await archive.locator('.nv-jump').innerText(), '第 '+titleLine+' 行')
  await save('15-打开改动原文')
  await scroll.evaluate((field) => {
    field.scrollTop = 0
  })
  await archive.locator('.nv-jump').click()
  assert.ok(
    await scroll.evaluate((field) => {
      const mark = field.parentElement.querySelector('.nv-source-ink mark')
      const top = mark?.getBoundingClientRect().top - field.getBoundingClientRect().top
      return field.scrollTop > 0 && top >= 0 && top < field.clientHeight
    }),
    '看过文件别处，点行号可回到原来的改动'
  )
  await button(archive, '关闭').click()
  await button(page, '收起对话').click()
  console.log('从改动列表点开文件，树与原文定位一致')
}

async function play(player) {
  await player.waitFor()
  await player.evaluate((el) => el.play())
  await delay(840)
  assert(
    await player.evaluate((el) => {
      el.pause()
      return !el.error && el.videoWidth > 0 && el.currentTime > 0
    })
  )
}

export async function exerciseLinks({
  instance,
  page,
  studio,
  editor,
  first,
  project,
  save,
  active,
  openFolder,
  home
}) {
  const wordFile = '文案/中文/词条.ts'
  const contents = readFileSync(join(project, first), 'utf8')
  const original = readdirSync(project, { recursive: true }).sort()
  const typed = '我先看看录像。'
  await editor.click()
  await page.keyboard.insertText('把这次的完整窗口实录和项目文件发给我。')
  await page.locator('[data-studio-key]:visible').last().click()
  const link = (name) => page.getByText(name, { exact: true }).first()
  if(process.argv.includes('--link-page')){
    const path='开发工作/原型/诺文23-项目与对话.html'
    const target=join(project,path)
    const button=link('打开交互原型')
    const panel=studio.locator('.nv-sp-focus-panel')
    await button.waitFor()
    await button.click()
    const missing=studio.locator('.nv-undo')
    await missing.waitFor({timeout:4000})
    assert.match(await missing.innerText(),/找不到/)
    const box=await missing.boundingBox(), space=await studio.locator('.nv-workspace').boundingBox()
    assert(box.x>=space.x && box.x+box.width<=space.x+space.width,'错误和重试在画布内')
    await save('链接失效时可重试')
    mkdirSync(join(project,'开发工作/原型'),{recursive:true})
    if(process.env.NOVEN_TEST_PROTOTYPE) copyFileSync(process.env.NOVEN_TEST_PROTOTYPE,target)
    else writeFileSync(target,'<!doctype html><html lang="zh"><meta charset=utf-8><button onclick="this.textContent=123">试试</button></html>')
    const start=Date.now()
    await missing.getByText('重试',{exact:true}).click()
    await panel.waitFor({timeout:5800})
    const run=panel.getByRole('button',{name:/^运行 .*项目与对话/}).first()
    await run.waitFor({timeout:2700})
    console.log('点击到看到原件',Date.now()-start,'毫秒')
    assert.equal(await panel.locator('iframe.nv-fp-frame').count(),0,'未同意运行前没有启动程序')
    await run.click()
    const input=page.locator('.nv-live-page[data-preview-input] webview')
    await input.waitFor({timeout:5200})
    const inspect = (code) => instance.evaluate(({ webContents }, expression) => {
      const pages = webContents.getAllWebContents().filter(view=>view.getURL().startsWith('https://preview.noven.invalid/'))
      if (pages.length!==1) throw new Error('当前作品没有唯一的运行窗口')
      return pages[0].executeJavaScript(expression)
    },code)
    const click=async(selector)=>{
      const {x,y,width}=await input.boundingBox()
      const pos=await inspect('(()=>{const target=document.querySelector('+JSON.stringify(selector)+');target.scrollIntoView({block:"center"}); const r=target.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2,w:innerWidth}})()')
      assert(Math.abs(pos.w-width)<2)
      await page.mouse.click(x+pos.x,y+pos.y)
    }
    const sample=!!process.env.NOVEN_TEST_PROTOTYPE
    await delay(280)
    if(sample){
      await click('button[data-do=view][data-v=B]')
      await delay(330)
      await click('textarea')
      await page.keyboard.press(process.platform==='darwin'?'Meta+a':'Control+a')
      await page.keyboard.insertText(typed)
      await delay(80)
    }else await click('button')
    const result=sample?"document.querySelector('textarea').value":"document.querySelector('button').textContent"
    assert.equal(await inspect(result),sample?typed:'123')
    await save('从对话打开新生成的网页并操作')
    let width
    for(let turn=0;turn<(sample?3:1);turn++){
      await button.click()
      await input.waitFor({state:'hidden',timeout:3500})
      await active(path).waitFor({timeout:3800})
      await run.click()
      await input.waitFor({timeout:3800})
      assert.equal(await inspect(result),sample?typed:'123','重看同一作品，保留已经填写的字')
      // The DOM can own the guest before the compositor is routing input to it.
      // Use its first painted frame, then press immediately, without retrying a missed drag.
      await nextWindowPaint(page)
      const view=await input.boundingBox()
      const size=await inspect("[innerWidth,innerHeight]")
      assert(Math.abs(view.width-size[0])<1 && Math.abs(view.height-size[1])<1,'画布和作品的操作范围一致')
      if(sample){
        const prior=await inspect("document.querySelector('#size').value")
        const before=await inspect("document.querySelector('aside').getBoundingClientRect().width")
        const knob=await inspect("document.querySelector('#size').getBoundingClientRect().toJSON()")
        assert(knob.width>0 && knob.y>=0 && knob.bottom<=view.height,'单看时可直接拖动栏宽')
        const x=view.x+knob.x, y=view.y+knob.y+knob.height/2
        await inspect("(()=>{window.moves23=[];for(const t of ['mousedown','mouseup'])window.addEventListener(t,e=>window.moves23.push([t,e.target.id]),{once:true,capture:true});return true})()")
        await page.mouse.move(x+knob.width*.5,y)
        await page.mouse.down()
        await page.mouse.move(x+knob.width*(turn%2?.32:.65),y,{steps:8})
        await page.mouse.up()
        width=await inspect("document.querySelector('#size').value")
        assert.deepEqual(await inspect("window.moves23"),[['mousedown','size'],['mouseup','size']])
        assert.notEqual(width,prior)
        const drawn=await inspect("document.querySelector('aside').getBoundingClientRect().width")
        assert((turn%2?drawn<before-20:drawn>before+20) && Math.abs(Number(width)-drawn)<1.1,'栏宽随拖动更新，原先 '+before+' 请求 '+width+' 实际 '+drawn)
        if(turn===2)await save('在画布中拖宽原型的对话栏')
      }
    }
    await editor.click()
    await page.keyboard.insertText('试过原型，接下来想改间距')
    const other=join(home,'手帐')
    mkdirSync(other)
    writeFileSync(join(other,'本周.md'),'星期一')
    await openFolder(other)
    await inspectTree(studio,'手帐')
    await studio.locator('.nv-stree-row[data-entry-path="本周.md"]').waitFor({timeout:4300})
    await input.waitFor({state:'hidden'})
    await editor.waitFor()
    await delay(350)
    assert(!((await editor.innerText()).includes('试过原型')))
    await editor.click()
    await page.keyboard.insertText('只写在手帐')
    await studio.locator('button.nv-shelf-place').filter({hasText:'诺文开发'}).click()
    await input.waitFor({timeout:4700})
    await button.waitFor()
    await delay(500)
    assert.equal(await inspect(result),sample?typed:'123','回到原型时，网页里填写的内容仍在')
    if(sample)assert.equal(await inspect("document.querySelector('#size').value"),width)
    assert.equal(await editor.innerText(),'试过原型，接下来想改间距')
    await save('从手帐回来-原型栏宽和两份输入')
    console.log('从对话重试深层网页，操作后换项目，回来仍是原内容')
    return
  }
  const video = page.locator('.studio-media video')
  const row = studio.locator('.nv-conversation-media .nv-stree-row.is-active')
  const selection = (row) =>
    row.evaluate((entry) => {
      const style = getComputedStyle(entry)
      return [style.color, style.backgroundColor, style.fontWeight]
    })
  const panel = studio.locator('.nv-sp-focus-panel')
  const stop = process.env.NOVEN_RECORD_WINDOW
    ? await recordWindow(page, process.env.NOVEN_RECORD_WINDOW)
    : null
  try {
    // The window recording excludes the system pointer. Mark only real presses in this test.
    if (stop) {
      await page.evaluate(() => {
        window.addEventListener('pointerdown', (event) => {
          const marker = document.createElement('span')
          marker.setAttribute('aria-hidden', 'true')
          Object.assign(marker.style, {
            position: 'fixed', pointerEvents: 'none', zIndex: '2147483647',
            left: event.clientX - 14 + 'px', top: event.clientY - 14 + 'px',
            width: '28px', height: '28px', borderRadius: '50%',
            border: '3px solid var(--primary)', outline: '2px solid var(--background)'
          })
          document.body.append(marker)
          const pulse = marker.animate([
            { transform: 'scale(0.45)', opacity: 1 },
            { transform: 'scale(1.7)', opacity: 0 }
          ], 620)
          pulse.onfinish = () => marker.remove()
        }, true)
      })
    }
    await link('完整窗口实录').waitFor({ timeout: 16000 })
    await editor.click()
    await page.keyboard.insertText(typed)
    const notices = page.locator('[data-sonner-toast][data-visible="true"]:visible')
    if (await notices.count()) {
      await save('09-通知和输入框')
      const input = await editor.boundingBox()
      const status = await page.locator('[data-studio-status]:visible').boundingBox()
      assert(input && status)
      for (const notice of await notices.all()) {
        const box = await notice.boundingBox()
        if (box) {
          assert(box.y + box.height <= Math.min(input.y, status.y), '通知不得遮住输入和工作条')
        }
      }
      console.log('显示提醒时可直接输入，工作条也没有被遮挡')
    }
    await delay(400)
    await link('查看入口').click()
    await active(first).waitFor()
    const text = panel.locator('textarea')
    await text.waitFor()
    assert.equal(await text.inputValue(), contents)
    await save('10-点入口')
    console.log('点项目链接，展开两层目录并打开入口原文')
    await delay(650)
    const chosen = await selection(active(first))
    await link('完整窗口实录').click()
    await row.waitFor()
    assert.equal(await row.locator('button').getAttribute('title'), '完整窗口实录.mp4')
    assert.equal(await active(first).count(), 0)
    await play(video)
    assert.deepEqual(await selection(row), chosen, '录像与原件使用同一套目录选中样式')
    await save('11-临时录像')
    const time=await video.evaluate(node=>{node.pause();return node.currentTime})
    assert(time>0)
    await page.getByRole('button',{name:'放大对话',exact:true}).click()
    await video.waitFor({state:'hidden',timeout:1900})
    await page.getByRole('button',{name:'恢复分栏',exact:true}).click()
    await video.waitFor({timeout:2100})
    assert.equal(await video.evaluate(node=>node.currentTime),time)
    console.log('放大对话后恢复临时录像，播放位置保留')
    assert.equal(await editor.innerText(), typed)
    assert.equal(await page.locator('[data-studio-space=dock]').count(), 1)
    console.log('点会话临时录像，树上已选中，原位播放，草稿保留')
    await page.keyboard.press('Escape')
    await video.waitFor({ state: 'detached' })
    assert.equal(await row.count(), 0)
    await active(first).waitFor()
    assert.equal(await text.inputValue(), contents)
    const width = (await editor.boundingBox()).width
    const image = page.locator('.studio-media img')
    await link('查看操作动图').click()
    await image.waitFor({ timeout: 6000 })
    await page.waitForFunction(() => document.querySelector('.studio-media img')?.naturalWidth > 0)
    assert.equal(await row.locator('button').getAttribute('title'), '诺文实录-收窄正文只调第二张图.gif')
    assert.equal((await editor.boundingBox()).width, width)
    assert.equal(await editor.innerText(), typed)
    const bounds = await image.boundingBox()
    assert.ok(bounds.x + bounds.width <= (await editor.boundingBox()).x)
    const firstFrame = await image.screenshot()
    await delay(stop ? 2550 : 710)
    assert.ok(!firstFrame.equals(await image.screenshot()), '动图显示的画面应随播放变化')
    await save('13-动图留在画布')
    console.log('单击动图直接在左侧画布查看，聊天宽度与输入草稿未变')
    await link('封面图片').click({ button: 'right' })
    await page.getByText('打开文件', { exact: true }).first().waitFor({ timeout: 3500 })
    assert.equal(await page.getByText('在画布中定位', { exact: true }).count(), 0)
    if (stop) await delay(1150)
    await page.getByText('打开文件', { exact: true }).first().click()
    const cover = page.locator('.studio-media img[alt="封面.png"]')
    await cover.waitFor({ timeout: 4500 })
    assert.equal(await image.count(), 1)
    assert.equal((await editor.boundingBox()).width, width)
    assert.equal(await editor.innerText(), typed)
    if (stop) await delay(1200)
    await save('15-菜单打开封面')
    console.log('菜单中的打开文件也在画布显示封面，仅一份预览')
    await page.keyboard.press('Escape')
    await image.waitFor({ state: 'detached' })
    await active(first).waitFor()
    assert.equal(await text.inputValue(), contents)
    await delay(540)
    await link('项目样片').click()
    await active(film).waitFor()
    await play(panel.locator('video'))
    await save('12-项目样片')
    assert.equal(await editor.innerText(), typed)
    console.log('点项目内录像，原文件定位、播放与对话保留')
    await panel.locator('video').evaluate((el) => el.play())
    await link('完整窗口实录').click()
    await row.waitFor()
    await video.waitFor()
    assert.equal(await panel.locator('video').evaluate((el) => el.paused), true)
    await studio.locator('.nv-stree-row[data-entry-path="' + first + '"] .nv-stree-main').click()
    await video.waitFor({ state: 'detached' })
    await active(first).waitFor()
    await text.waitFor()
    assert.equal(await text.inputValue(), contents)
    assert.equal(await editor.innerText(), typed)
    assert.deepEqual(readdirSync(project, { recursive: true }).sort(), original)
    console.log('直接点另一份文件可离开录像，临时文件没有进入项目')
    await link('项目样片').click({ button: 'right' })
    const locate = page.getByText('在画布中定位', { exact: true }).first()
    await locate.waitFor({ timeout: 3600 })
    await delay(stop ? 1400 : 280)
    await save('17-项目文件菜单')
    await locate.click()
    const matched = studio.locator('[data-canvas-match="item"][data-entry-path="' + film + '"]')
    await matched.waitFor({ timeout: 4700 })
    await panel.waitFor({ state: 'hidden', timeout: 4000 })
    const card = studio.frameLocator('.nv-sp-frame').locator('article.is-selected[data-id="file-' + film + '"]')
    await card.waitFor({ timeout: 5700 })
    await delay(stop ? 1600 : 550)
    await save('18-只定位项目文件')
    console.log('只定位时树和画布一起到项目样片，不打开播放器')
    await page.locator('[data-native-chat-gallery-item]').first().click({ timeout: 4500 })
    await image.waitFor({ timeout: 4000 })
    assert.equal(await image.getAttribute('alt'), '诺文实录-收窄正文只调第二张图.gif')
    assert.equal((await editor.boundingBox()).width, width)
    assert.equal(await editor.innerText(), typed)
    if (stop) await delay(1800)
    await page.getByRole('button', { name: '关闭预览', exact: true }).click()
    await image.waitFor({ state: 'detached' })
    await matched.waitFor({ timeout: 4700 })
    console.log('直接点动图缩略图也在画布打开，关闭回到刚才的贴纸')
    if (stop) await delay(1200)
    if (!process.argv.includes('--extended')) return
    await link('试听').click()
    const audio = page.locator('.studio-media audio')
    await audio.waitFor({ timeout: 4000 })
    await audio.evaluate((el) => el.play())
    await page.waitForFunction(() => document.querySelector('.studio-media audio')?.currentTime > 0)
    assert.equal(await row.locator('button').getAttribute('title'), '音频.wav')
    await link('查看操作动图').click({ button: 'right' })
    await page.getByText('打开文件', { exact: true }).first().click()
    await image.waitFor({ timeout: 5000 })
    await audio.waitFor({ state: 'detached' })
    assert.equal((await editor.boundingBox()).width, width)
    await link('第 315 行').click()
    await image.waitFor({ state: 'detached' })
    console.log('音频、右键打开动图、行号链接在同一画布依次切换')
    await active(wordFile).waitFor()
    await panel.locator('.nv-source-ink mark').waitFor()
    assert.equal(
      await panel.locator('.nv-source-ink mark').textContent(),
      readFileSync(join(project, wordFile), 'utf8').split('\n')[314].slice(2)
    )
    assert.ok(await panel.locator('textarea').evaluate((field) => field.scrollTop > 0))
    await save('16-直达行号')
    console.log('正文链接直接到指定文件第 315 行第 3 列')
    const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
    await click('放大对话')
    await link('完整窗口实录').click()
    await page.locator('[data-studio-space=dock]').waitFor()
    await row.waitFor()
    await play(video)
    await click('关闭录像')
    await video.waitFor({ state: 'detached' })
    await click('放大对话')
    await link('项目样片').click()
    await page.locator('[data-studio-space=dock]').waitFor()
    await active(film).waitFor()
    await play(panel.locator('video'))
    assert.equal(await editor.innerText(), typed)
    console.log('放大对话时点链接可回分栏')
    const size = (width) =>
      instance.evaluate(({ BrowserWindow }, width) => {
        const win = BrowserWindow.getAllWindows()[0]
        win.setMinimumSize(760, 600)
        win.setSize(width, 760)
      }, width)
    await size(882)
    await page.locator('[data-noven-layout=closed]').waitFor()
    await click('打开侧边对话')
    await link('完整窗口实录').click()
    await page.locator('[data-noven-layout=closed]').waitFor()
    await row.waitFor()
    await play(video)
    await save('14-窄窗看录像')
    await size(1390)
    await page.locator('[data-studio-space=dock]').waitFor()
    await row.waitFor()
    assert.equal(await editor.innerText(), typed)
    console.log('收窄时对话让位，拉宽恢复分栏和草稿')
    const game = join(home, '游戏')
    mkdirSync(join(game, '界面/按钮'), { recursive: true })
    writeFileSync(join(game, first), '游戏用的入口')
    await openFolder(game)
    await studio.locator('.nv-stree-row[data-entry-path="文案"]').waitFor({ state: 'detached' })
    await video.waitFor({ state: 'detached' })
    assert.equal(await row.count(), 0)
    assert.equal(readFileSync(join(game, first), 'utf8'), '游戏用的入口')
    console.log('切到游戏，上一项目的录像、临时树行已退出')
  } catch (error) {
    await save('13-点开现场')
    console.log((await page.locator('body').innerText()).slice(-440))
    console.log((await studio.locator('body').innerText()).slice(-340))
    throw error
  } finally {
    if (stop) await stop()
  }
}

/** Open the same deep deliverable after a complete process restart, without creating a new chat. */
export async function revisitPageLink(instance,page,studio){
  page.setDefaultTimeout(14500)
  const link=page.getByText('打开交互原型',{exact:true}).first()
  await link.waitFor()
  const editor=page.locator('[data-native-chat-prompt-editor=true]:visible').last()
  await editor.waitFor()
  assert.equal(await editor.innerText(),'试过原型，接下来想改间距')
  await link.click()
  const panel=studio.locator('.nv-sp-focus-panel')
  await panel.getByRole('button',{name:/^运行 .*项目与对话/}).click()
  const input=page.locator('.nv-live-page[data-preview-input] webview')
  await input.waitFor()
  await delay(400)
  if(process.env.NOVEN_CAPTURE_DIR)await saveWindow(instance,page,join(process.env.NOVEN_CAPTURE_DIR,'重启后从旧对话打开原件.png'))
  console.log('重启后从原对话打开相同路径的原件，保留草稿')
}
