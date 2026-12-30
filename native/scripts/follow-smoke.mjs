/** Drive the hidden development build through the same project chooser, tree, conversation and editor. */
import {openFolderFromDesk,inspectTree} from './studio-navigation-smoke.mjs'
import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { checkEdit } from './follow-edit-smoke.mjs'
import { prepareVideo, exerciseLinks, exerciseChangedFile } from './file-links-smoke.mjs'
import { checkMode } from './mode-smoke.mjs'
import { traceHands,prepareCrew,seeCrew,receiveFilm } from './crew-smoke.mjs'
import { recordWindow, saveWindow } from './record-window.mjs'

const button = (scope, name) => scope.getByRole('button', { name, exact: true }).first()

export async function exerciseFollow(instance, page, studio, home, provider) {
  page.setDefaultTimeout(10000)
  const cmd = join(home, 'bin/codex')
  const override = await page.evaluate(async (cmd) => {
    const saved = await window.api.settings.set({
      agentCmdOverrides: { codex: cmd },
      telemetryEnabled: false
    })
    return saved.agentCmdOverrides.codex
  }, cmd)
  assert.equal(override, cmd)
  await page.reload()
  await button(studio, '新建项目').waitFor()
  const reading = process.argv.includes('--reading')
  const story = reading || process.argv.includes('--document')
  const rapid = story && process.argv.includes('--rapid')
  const authorFirst = story && process.argv.includes('--author')
  const direct = authorFirst || (story && process.argv.includes('--direct'))
  const compact = process.argv.includes('--compact')
  const swap=process.argv.includes('--mode-swap')
  const sequence = story && process.argv.includes('--sequence')
  const project = join(home, story ? '潮汐镇' : '诺文开发')
  mkdirSync(project)
  if (process.argv.includes('--local-image')) {
    copyFileSync(new URL('../../noven/assets/first-afternoon.png', import.meta.url), join(project, '海风.png'))
  }
  if (process.argv.includes('--local-pages')) {
    const {prepareBrowser} = await import('./observer-smoke.mjs')
    prepareBrowser(project)
  }
  const parallel=process.argv.includes('--parallel')
  if(parallel || process.argv.includes('--crew-targets') || process.argv.includes('--local-crew')){
    writeFileSync(join(home,parallel?'parallel':'crew-targets'),'ok')
    writeFileSync(join(project,'潮汐.md'),'# 潮汐\n\n傍晚涨潮。')
    writeFileSync(join(project,'航线.md'),'# 航线\n\n向东绕过灯塔。')
  }
  if(process.argv.includes('--trial')){
    writeFileSync(join(home,'trial-check'),'ok')
    writeFileSync(join(project,'灯塔.md'),'潮汐')
  }
  if(process.argv.includes('--background')){
    writeFileSync(join(home,'background-check'),'ok')
    writeFileSync(join(project,'灯塔.md'),'潮汐')
  }

  const first = reading ? '设定/渡口/README.md' : story ? '设定/地点/渡口.txt' : '界面/按钮/入口.ts'
  const second = reading ? '正文/上卷/末班船.md' : story ? '正文/上卷/末班船.txt' : '文案/中文/词条.ts'
  for (const path of [first, second]) mkdirSync(join(project, path, '..'), { recursive: true })
  const file = join(project, second)
  if (story) {
    writeFileSync(join(home, 'story'), 'ok')
    if (reading) {
      writeFileSync(join(home, 'reading'), 'ok')
      writeFileSync(join(project, '正文/上卷/倒数第二班船.md'), '# 第六章　倒数第二班船\n\n远处的群山刚刚隐入夜色。')
    }
    if (rapid) writeFileSync(join(home, 'rapid'), 'ok')
    if (direct) writeFileSync(join(home, 'direct'), 'ok')
    if (sequence) writeFileSync(join(home, 'sequence'), 'ok')
    if (authorFirst) {
      writeFileSync(join(home, 'author'), 'ok')
      writeFileSync(join(project, '手记.txt'), '我自己在看的那一份。')
    }
    writeFileSync(join(project, first), `${reading ? '# ' : ''}渡口

石桥下游，河道在这里转了个弯。
镇上最后一班渡船在日落后出发。
桥头挂着一盏橘红色的煤油灯。

那盏灯只在末班船靠岸时亮。\n`)
    writeFileSync(file, `${reading ? '# ' : ''}第七章　末班船

雨在傍晚停了。

阿梨收起伞，踩着湿漉漉的青石板往河边走。${reading ? '沿路的店铺都落了闩，只剩一家卖热馄饨的小摊还支着棚子。白雾从锅里冒出来，在她眼前停了一瞬，又被河风吹散了。' : ''}
石桥下传来两声短促的汽笛。
她停在柳树下，朝对岸望去。

桥头挂着一盏雪白的电灯。
灯影在水面上晃了一下，碎成一片。

“还有一趟吗？”
船夫没说话，伸手把缆绳扔上了岸。\n${sequence ? Array.from({ length: 31 }, (_, i) => `第 ${i + 1} 声钟响。`).join('\n') + '\n渡船向东驶去。\n' : ''}`)
  } else {
    copyFileSync(
      new URL('../../noven/src/frontend/ui/action-locales.ts', import.meta.url),
      join(project, first)
    )
    copyFileSync(new URL('../../noven/src/frontend/locales.ts', import.meta.url), file)
  }
  const observation = ['edit', 'replace', 'display', 'web', 'images'].find((kind) => process.argv.includes('--observe-' + kind))
  const observer = observation && await import('./observer-smoke.mjs')
  if (observer) observer.prepareObservation({home, project, observation})
  const benchmark=process.argv.includes('--preview-bench') && process.env.NOVEN_TEST_PROTOTYPE
  if(benchmark)copyFileSync(benchmark,join(project,'对话原型.html'))
  const previews=process.argv.includes('--preview-check')?await import('./preview-smoke.mjs'):null
  previews?.preparePreview(project)
  const files = process.argv.includes('--files')
  if (files) prepareVideo(project)
  const openFolder = async (target) => {
    await instance.evaluate(({ dialog }, root) => {
      dialog.showOpenDialog = async (...args) =>
        args.at(-1)?.properties?.includes('openDirectory')
          ? { canceled: false, filePaths: [root] }
          : { canceled: true, filePaths: [] }
    }, target)
    await openFolderFromDesk(studio)
  }
  await openFolder(project)
  const canvas = studio.frameLocator('iframe.nv-sp-frame')
  const stickers = canvas.locator('article.sticker:not(.morph-out)')
  try {
    await stickers.first().waitFor()
  } catch (error) {
    if (process.env.NOVEN_CAPTURE_DIR)
      await page.screenshot({path:join(process.env.NOVEN_CAPTURE_DIR, '首次打开画布.png'),scale:'css'})
    throw error
  }
  if(benchmark) return (await import('./preview-response-smoke.mjs')).measurePrototype(instance,page,project)
  const manual = previews && process.argv.includes('--preview-author')
  const earlyRecording = manual && process.env.NOVEN_RECORD_WINDOW
    ? await recordWindow(page, process.env.NOVEN_RECORD_WINDOW) : null
  const editor = page.locator('[data-native-chat-prompt-editor=true]:visible').last()
  try {
    if(manual){
      const {startAlone}=await import('./preview-author-smoke.mjs')
      await startAlone(page,instance,studio,project,openFolder)
    }
    await editor.waitFor()
  } catch(error) {
    await earlyRecording?.()
    if(process.env.NOVEN_CAPTURE_DIR) await page.screenshot({path:join(process.env.NOVEN_CAPTURE_DIR,'手工中断.png'),scale:'css'})
    throw error
  }

  const start = (key) => writeFileSync(join(home, key), 'ok')
  const active = (path) => studio.locator('.nv-stree-row.is-active[data-entry-path="' + path + '"]')
  const expanded = (path) =>
    studio.locator(
      '.nv-stree-row[data-entry-path="' + path + '"] .nv-stree-fold[aria-expanded=true]'
    )
  const body = studio.locator('[data-walk-file]')
  const current = (path) => studio.locator('[data-walk-file="' + path + '"]')
  const indicator = page.locator('.studio-follow')
  const hand = studio.locator('.nv-walk-hand .nv-assistant-cursor')
  const save = async (name) => {
    const header=page.locator('[data-studio-bar]:visible')
    if(await header.isVisible() && name!=='未通过') {
      const inside=await header.evaluate(bar=>{
        const last=bar.querySelector('button:last-child')?.getBoundingClientRect()
        return !(last && last.right>innerWidth+1) && document.querySelector('[data-noven-layout]').scrollLeft===0
      })
      assert(inside,'标题过长时操作仍在当前窗口内')
    }
    if (process.env.NOVEN_CAPTURE_DIR) {
      const path=join(process.env.NOVEN_CAPTURE_DIR,name+'.png')
      if(await page.locator('.nv-live-page webview').count())await saveWindow(instance,page,path)
      else await page.screenshot({path,scale:'css'})
    }
  }
  if (observer) {
    const finish = process.env.NOVEN_RECORD_WINDOW && await recordWindow(page, process.env.NOVEN_RECORD_WINDOW)
    try {
      return await observer.exerciseObservation({page, studio, canvas, instance, home, project, observation, editor, save})
    } catch (error) {
      await save('未通过')
      throw error
    } finally {
      if (finish) await finish()
    }
  }
  if(previews)return previews.checkPreview({home,page,studio,instance,editor,save,project,provider,earlyRecording})
  if(process.argv.includes('--narrow-mode')){
    const {checkNarrow}=await import('./mode-smoke.mjs')
    return checkNarrow({page,studio,editor,save,instance})
  }
  if(process.argv.includes('--options')){
    const {checkOptions}=await import('./mode-smoke.mjs')
    return checkOptions({page,studio,editor,save})
  }
  if(process.argv.includes('--threads')){
    const {checkThreadMenu}=await import('./mode-smoke.mjs')
    return checkThreadMenu({page,studio,editor,save})
  }
  if(process.argv.includes('--trial')){
    const {checkCoverChoice}=await import('./trial-smoke.mjs')
    return checkCoverChoice({page,studio,editor,canvas,project,save})
  }
  if(process.argv.includes('--background')){
    const {checkBackground}=await import('./background-smoke.mjs')
    return checkBackground({home,page,studio,editor,canvas,project,openFolder,save})
  }
  if(swap) {
    await editor.click()
    await page.keyboard.insertText('先留在这里，还不发送')
    await checkMode({page,studio,editor,save},true,'00a-智能体草稿')
    await checkMode({page,studio,editor,save},false,'00c-手作草稿')
    await editor.click()
    await page.keyboard.press('Meta+a')
    await page.keyboard.press('Backspace')
  }
  if(provider) return provider.check({instance,page,studio,save,editor,file,first,second})
  if(process.argv.includes('--actions')){
    assert(reading)
    const {exerciseActions}=await import('./action-smoke.mjs')
    return exerciseActions({home,page,studio,editor,save,instance,project,first,second,file})
  }
  if(process.argv.includes('--window')){
    const {checkWindowTool}=await import('./window-smoke.mjs')
    return checkWindowTool({home,page,editor,instance})
  }
  if (files) {
    if(process.argv.includes('--link-page'))writeFileSync(join(home,'link-page'),'')
    start('files')
    await exerciseLinks({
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
    })
    return
  }
  const multiline = process.argv.includes('--multiline')
  const blank = multiline && process.argv.includes('--extended')
  if (compact) {
    await button(page, '收起对话').click()
    await button(page, '继续输入').click()
    await editor.waitFor()
  }
  if (multiline) start('multiline')
  if (blank) start('blank-line')
  await editor.click()
  await page.keyboard.insertText(
    sequence ? '改掉末班船开头的灯光和结尾的方向，再把橘红色改成暖黄色。' :
    direct ? '把《末班船》里的雪白的电灯改成橘红色的煤油灯。' :
    story ? '先看渡口的设定，再把《末班船》里桥头那盏灯改对。只改灯，其他文字保留。' :
    multiline
      ? '把新建项目和项目名称改为新建作品和作品名称，再加一行填写提示。' +
          (blank ? '在创建方式下面空一行。' : '')
      : '找到「新建项目」的按钮文案，在副本里改成「新建作品」。'
  )
  // Sample the title in the same DOM update as the folder unfolding. Polling the two
  // separately can observe a later file on a busy machine.
  const documentAt = (selector) =>
    studio.locator('body').evaluate(
      (root, selector) =>
        new Promise((resolve, reject) => {
          const inspect = () => {
            if (!root.querySelector(selector)) return
            observer.disconnect()
            clearTimeout(timer)
            resolve(root.querySelector('[data-walk-file]')?.dataset.walkFile)
          }
          const observer = new MutationObserver(inspect)
          const timer = setTimeout(() => {
            observer.disconnect()
            reject(new Error(selector))
          }, 10000)
          observer.observe(root, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ['data-phase', 'aria-expanded']
          })
          inspect()
        }),
      selector
    )
  const waitPhase = (phase) =>
    documentAt('[data-walk-file][data-phase="' + phase + '"] ' + (reading ? '.nv-editing-document' : '.nv-source-ink mark'))
  const initial = readFileSync(file, 'utf8')
  const titleLine = initial.split('\n').findIndex(text=>text.includes("'me.project.dialog.title':")) + 1
  const review = page.locator('[data-studio-status] > .watch-controls button').filter({hasText:'回看'})
  const stop = process.env.NOVEN_RECORD_WINDOW
    ? await recordWindow(page, process.env.NOVEN_RECORD_WINDOW)
    : null
  try {
    await delay(400)
    if(swap)await checkMode({page,studio,editor,save},true,'01a-智能体')
    const crew=process.argv.includes('--crew')
    if(crew)prepareCrew(home)
    const trace=process.argv.includes('--trace-hands')?await traceHands(page,studio):null
    await save('01-入口')
    await page.locator('[data-studio-key]:visible').last().click()
    if(crew)await seeCrew(page,home,save,canvas,
      swap ? (agent,label)=>checkMode({page,studio,editor,save},agent,label) : undefined)
    if(parallel) {
      const split=page.locator('[data-studio-cursor=split]')
      try {
        await split.first().waitFor({timeout:7000})
        const main=page.locator('[data-work-stage][data-action=read] .nv-assistant-cursor:visible')
        await main.waitFor({timeout:3000})
        await canvas.locator('article[data-id="file-航线.md"][data-work=read]').waitFor({timeout:2300})
        await delay(650)
        await save('01b-并行')
        assert.equal(await split.count(),1)
        assert.equal(await split.getAttribute('data-ink'),'0')
        assert.equal(await split.innerText(),'')
        assert.equal(await page.locator('[data-studio-cursor=agent]').count(),0)
        const windows = page.locator('[data-work-windows="rail"]')
        const pane = windows.locator('[data-peer-step]').filter({ hasText: '航线.md' })
        await pane.getByText('向东绕过灯塔。').waitFor({timeout: 3500})
        const box = await pane.boundingBox()
        const point = await split.boundingBox()
        assert(point && box && point.x >= box.x && point.x + point.width <= box.x + box.width &&
          point.y >= box.y && point.y + point.height <= box.y + box.height, JSON.stringify({point,box}))
        assert.equal((await pane.innerText()).split('航线.md').length, 2)
        await windows.getByRole('button',{name:'收起小窗'}).click()
        await delay(630)
        await save('01b-贴纸')
        for(const [finger,name] of [[main,'潮汐.md'],[split,'航线.md']]){
          const target=await canvas.locator('article[data-id="file-'+name+'"]').boundingBox()
          const tip=await finger.boundingBox()
          console.log('分开阅读',name,JSON.stringify({tip,target}))
          assert(tip && target && tip.x>=target.x-6 && tip.x<=target.x+target.width+6 &&
            tip.y>=target.y-6 && tip.y<=target.y+target.height+6,name+' 指针应当指在正在读的贴纸内')
        }
        start('together')
        await split.first().waitFor({state:'detached',timeout:6000})
        await save('01c-合流')
        start('merged')
        console.log('同一助手同时读两份原件，出现一枚无名同色副指针，结束收回')
      } catch(error){
        await save('01d-并行待查')
        throw error
      }
    }
    if (authorFirst) {
      await studio.locator('.nv-stree-row[data-entry-path="手记.txt"] .nv-stree-main').click()
      const manuscript = studio.locator('.nv-sp-focus-panel:not([data-walk-file]) textarea.nv-fp-code-area')
      await manuscript.waitFor()
      await manuscript.fill('我自己正在改的段落。')
      start('author-ready')
      await review.waitFor({ timeout: 20000 })
      await delay(600)
      assert.equal(await body.count(), 0)
      assert.equal(await indicator.count(), 0)
      assert.equal(await manuscript.inputValue(), '我自己正在改的段落。')
      assert.equal(readFileSync(file, 'utf8'), initial.replace('雪白的电灯', '橘红色的煤油灯'))
      console.log('首个操作到达前用户打开手记并输入，助手照常写完，窗口保留手记和输入')
      await save('作者先动手')
      return
    }
    await indicator.waitFor({ timeout: 20000 })
    if (!direct) {
      await expanded(first.split('/')[0]).waitFor()
      await hand.waitFor()
      await expanded(first.slice(0, first.lastIndexOf('/'))).waitFor()
      await active(first).waitFor(swap?{state:'attached'}:undefined)
      await current(first).waitFor()
      if (reading) {
        await body.locator('.nv-editing-document [data-content-type=heading]').filter({hasText:'渡口'}).waitFor()
        await body.locator('[data-passage]').filter({hasText:'橘红色的煤油灯'}).waitFor()
      } else {
        await waitPhase('read')
        assert.match(await body.locator('.nv-source-ink mark').innerText(), story ? /橘红色的煤油灯/ : /createProject/)
      }
      await stickers.and(canvas.locator('[data-id="file-' + first + '"]')).waitFor()
      if (!rapid) {
        await indicator.getByText(/正在思考/).waitFor()
        await studio.locator('.nv-walk-hand[data-resting] .nv-assistant-cursor').waitFor()
        console.log('发送后自动进入，阅读与思考有明确区别')
      }
      await save('02-入口正文')
      if(swap){
        await checkMode({page,studio,editor,save},false,'02b-切回手作')
        await checkMode({page,studio,editor,save},true,'02c-切回智能体')
        await current(first).waitFor()
      }
      console.log('已沿两层目录打开第一个原件')
      const crossing = documentAt(
        '.nv-stree-row[data-entry-path="' + second.split('/')[0] + '"] .nv-stree-fold[aria-expanded=true]'
      )
      start('read-now')
      assert.equal(await crossing, undefined, '新目录打开时旧文件已收起')
      await save('03-跨目录')
    }
    await expanded(second.slice(0, second.lastIndexOf('/'))).waitFor()
    await active(second).waitFor(swap?{state:'attached'}:undefined)
    if (story) {
      const field = body.locator(reading?'.nv-editing-document .bn-editor':'textarea')
      const mark=body.locator(reading?'.nv-editing-document [data-passage]':'.nv-source-ink mark')
      const expectedText=value=>reading?value.slice(2).replace(/\s/g,''):value
      const actual=async()=>reading?(await field.innerText()).replace(/\s/g,''):field.inputValue()
      assert.equal(await waitPhase('open'), second)
      assert.equal(await actual(),expectedText(initial))
      await save('04-打开故事')
      await waitPhase('select')
      assert.equal(await mark.innerText(), '雪白的电')
      await delay(650)
      await save('05-选字')
      if (process.argv.includes('--take')) {
        await button(body, '接手编辑').click()
        const author = studio.locator('.nv-sp-focus-panel[data-work-file] textarea.nv-fp-code-area:focus')
        await author.waitFor()
        const expected = initial.replace('雪白的电灯', '橘红色的煤油灯')
        assert.equal(await author.inputValue(), expected)
        assert.equal(readFileSync(file, 'utf8'), expected)
        assert.equal(await author.evaluate(el => el.selectionStart), expected.indexOf('橘红色'))
        await active(second).waitFor()
        if (stop) await delay(590)
        await page.keyboard.insertText('旧式')
        assert.equal(await author.inputValue(), expected.replace('橘红色', '旧式橘红色'))
        await save('06-直接接手')
        if (stop) await delay(1550)
        console.log('选中旧字时接手，原文和插入点对应已落盘的新句，直接键入文字')
        return
      }
      await waitPhase('erase')
      assert.notEqual(await actual(),expectedText(initial))
      await save('06-删字')
      await waitPhase('type')
      await delay(270)
      await save('07-填入')
      await waitPhase('changed')
      let expected = initial.replace('雪白的电灯', '橘红色的煤油灯')
      assert.equal(await actual(),expectedText(expected))
      if (sequence) {
        for (const [from, to] of [['东', '西'], ['橘红', '暖黄']]) {
          await waitPhase('select')
          assert.equal(await mark.innerText(), from)
          assert.equal(await actual(),expectedText(expected))
          const marker = await mark.boundingBox()
          const area = await field.boundingBox()
          assert(marker.y >= area.y && marker.y + marker.height <= area.y + area.height)
          await waitPhase('changed')
          expected = expected.replace(from, to)
          assert.equal(await actual(),expectedText(expected))
          await save('接续-' + to)
        }
        console.log('一次写入的两段相隔三十多行，随后再次改第一段，逐段定位且内容接得上')
      }
      if(crew){start('crew-landed');await receiveFilm(home)}
      if(trace)await trace()
      await button(indicator, '从头看').waitFor()
      assert.equal(await actual(),expectedText(readFileSync(file, 'utf8')))
      await delay(780)
      if(compact){
        const answer=page.locator('[data-studio-reply]')
        await answer.waitFor()
        assert.match(await answer.innerText(),story?/末班船/:/作品/)
        assert.ok((await answer.boundingBox()).width>42)
      }
      await save('08-落定')
      await delay(1750)
      assert.equal(await current(second).count(), 1)
      assert.equal(await active(second).count(), 1)
      assert.equal(await indicator.locator('.watch-output').count(), 0)
      if (reading) {
        if(swap)await checkMode({page,studio,editor,save},false,'08b-手作')
        assert.equal(await body.getAttribute('data-walk-view'),'editing')
        assert.equal(await body.locator('textarea').count(),0)
        await button(body,'跟随编辑').click()
        await studio.getByRole('menuitem',{name:'阅读',exact:true}).click()
        await body.locator('h1').filter({hasText:'末班船'}).waitFor()
        await body.locator('[data-passage]').filter({hasText:sequence?'暖黄':'橘红色的煤油'}).waitFor()
        assert((await body.innerText()).includes(sequence?'暖黄色的煤油灯':'橘红色的煤油灯'))
        if(sequence) {
          const article=body.locator('.nv-walk-article')
          await article.hover()
          await page.mouse.wheel(0,342)
          await delay(420)
          const top=await article.evaluate(node=>node.scrollTop)
          assert(top>100)
          await button(page,'放大对话').click()
          await page.locator('[data-noven-layout=full]').waitFor({timeout:1800})
          await button(page,'恢复分栏').click()
          await page.locator('[data-noven-layout=dock]').waitFor({timeout:1800})
          await delay(480)
          assert.equal(await article.evaluate(node=>node.scrollTop),top,'自己的阅读位置必须保留')
          console.log('主动阅读停在',top,'放大和还原后位置不变')
        }
        await save('09-阅读改后文稿')
        await delay(1100)
        await button(body, '收起正文，查看所在画布').click()
        await body.waitFor({ state:'hidden' })
        await canvas.locator('article.is-selected[data-id="file-' + second + '"]').waitFor()
        await canvas.locator('article[data-id="file-正文/上卷/倒数第二班船.md"]').waitFor()
        await delay(1200)
        await save('10-所在画布')
        if(process.argv.includes('--assignments')){
          await page.getByText(/已把《末班船》里那盏雪白/).first().click({button:'right',timeout:2400})
          const menu=page.locator('[role=menu]:visible').first()
          await menu.waitFor({timeout:1800})
          await save('11-对话右键')
          assert.match(await menu.innerText(),/交接给智能体/)
          assert.match(await menu.innerText(),/向右拆分/)
          await page.keyboard.press('Escape')
          console.log('交接和分屏可以从对话的右键菜单找到')
        }
        assert.equal(readFileSync(file, 'utf8'),expected)
        console.log('始终用编辑器看设定、选字、删字、填字和落定。主动阅读后收起正文，选中所在目录里的文件')
      }
      console.log('无预先读取记录的直接修改，打开全文、选字、删除、填字，结束时原文和磁盘一致')
      return
    }
    await current(second).waitFor()
    await waitPhase('read')
    await delay(530)
    await save('04-找到')
    assert.match(await body.locator('.nv-source-ink mark').innerText(), /me.project.dialog.title/)
    await checkEdit({ body, file, initial, multiline, blank, waitPhase, save })
    assert.doesNotMatch(
      await page.locator('body').innerText(),
      /Running a command|Editing files|正在读取 2 个文件/
    )
    assert.doesNotMatch(await indicator.innerText(), /已修改[^\n]*正在准备修改/)
    start('test-now')
    const command=page.locator('[data-work-stage][data-action="search"][data-outcome="completed"][data-act="result"]')
    await command.waitFor()
    assert.equal(await command.locator('[data-stage-entry]').innerText(), 'me.project.dialog.title')
    assert.match(await command.locator('.stage-return').innerText(), /新建作品/)
    assert.equal(await current(second).count(), 1)
    await delay(350)
    await save('07-检查')
    start('done-now')
    await button(indicator, '从头看').waitFor()
    await delay(600)
    console.log('检查结果收在下方，完成后改过的正文留在眼前')
    assert.equal(await current(second).locator('textarea').inputValue(), readFileSync(file, 'utf8'))
    await save('08-结束')
    if (process.argv.includes('--live')) return
    await button(indicator, '查看这次操作的各个步骤').click()
    await page.getByRole('button', {name:/查看这一步的记录 查找 .*me.project.dialog.title/}).last().click()
    await page.locator('.record-content pre').filter({hasText:/grep -n .+ \| head -1/}).first().waitFor()
    await save('08-原始命令')
    await page.keyboard.press('Escape')
    await button(indicator, '退出跟随').click()
    await review.waitFor()
    assert.equal(await body.count(), 0)
    assert.equal(await active(second).count(), 0)
    await button(page, '收起对话').click()
    if (stop) await delay(650)
    await review.click()
    await page.locator('[data-work-stage][data-action=search] [data-stage-entry]').filter({hasText:'createProject'}).waitFor()
    await save('08-查找')
    await current(first).waitFor()
    if (stop) await delay(480)
    await body.locator('textarea').hover()
    await page.mouse.wheel(0, 139)
    await button(indicator, '继续看').waitFor()
    await delay(1750)
    assert.equal(await current(first).count(), 1)
    await save('09-停留')
    await button(indicator, '继续看').click()
    await current(second).waitFor()
    await waitPhase('select')
    await waitPhase('changed')
    await command.waitFor({timeout:15000})
    assert.match(await command.locator('.stage-return').innerText(), /新建作品/)
    console.log('暂停后继续，保留中间的改字过程')
    if (stop) await delay(880)
    await button(indicator, '退出跟随').click()
    await indicator.waitFor({ state: 'detached' })
    if (stop) await delay(450)
    assert.match(readFileSync(file, 'utf8'), /me.project.dialog.title.: .新建作品./)
    console.log('退出恢复，收边对话、查找、回看、停留、恢复通过')
  } catch (error) {
    await save('未通过')
    console.log('测试窗口', (await page.locator('body').innerText()).slice(-540))
    console.log(
      '目录',
      await studio
        .locator('.nv-stree-scroll .nv-stree-row')
        .evaluateAll((rows) =>
          rows.map((x) => [x.dataset.entryPath, x.dataset.entryId, x.className])
        )
    )
    throw error
  } finally {
    await stop?.()
  }
  if (!process.argv.includes('--extended')) return
  await exerciseChangedFile({ page, studio, button, active, second, file, save })
  const visit = async (name) => {
    await button(indicator, '查看这次操作的各个步骤').click()
    await page.getByRole('menuitem').filter({ hasText: name }).first().click()
  }
  await review.click()
  await visit('读取 入口')
  await current(first).waitFor()
  const author = studio.locator('.nv-sp-focus-panel:not([data-walk-file]) textarea.nv-fp-code-area')
  const entry = active(first).locator('.nv-stree-main')
  await entry.hover()
  await page.mouse.down()
  await delay(420)
  assert.equal(await entry.count(), 1, '按住时目录应保留')
  await page.mouse.up()
  await indicator.waitFor({ state: 'detached' })
  await author.waitFor()
  const value = await author.inputValue()
  console.log('手动按住树上文件再松手，接手打开原稿')
  await save('10-接手')
  await review.click()
  await visit('读取 词条')
  await current(second).waitFor()
  await current(second).locator('textarea').click()
  await page.keyboard.press('Escape')
  await indicator.waitFor({ state: 'detached' })
  assert.equal(await author.inputValue(), value)
  console.log('退出跟随后作者原稿仍然打开')
  await save('11-退出')
  await review.click()
  await visit('编辑 词条')
  await waitPhase('select')
  await body.locator('textarea').click()
  await delay(14800)
  assert.equal(await indicator.locator('.watch-output').count(), 0)
  assert.equal(await body.getAttribute('data-phase'), 'select')
  console.log('中途停留超过旧计时器，未跳页或继续修改')
  await visit('编辑 词条')
  await waitPhase(multiline ? 'fade-out' : 'erase')
  await body.locator('textarea').click()
  await button(indicator, '查看这次操作的各个步骤').click()
  await page.getByRole('menuitem').last().click()
  await page
    .locator('[data-work-stage][data-action="search"] .stage-return')
    .getByText(new RegExp(titleLine+':.*新建作品'))
    .first()
    .waitFor()
  assert.equal(await body.count(), 0)
  assert.equal(readFileSync(file, 'utf8').split('\n')[titleLine-1].includes('新建作品'), true)
  console.log('改字中途直接跳到检查，半截文字不会停留在页面')
  await button(indicator, '退出跟随').click()
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' })
  await instance.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(1010, 720)
  )
  await review.click()
  await visit('编辑 词条')
  await waitPhase('changed')
  await hand.waitFor()
  await save('12-窄屏')
  await button(indicator, '退出跟随').click()
  assert.equal(await author.inputValue(), value)
  console.log('窄窗口减少动态，直接落到修改后状态')
  writeFileSync(file, readFileSync(file, 'utf8') + '\n// 后来的作者文本')
  await review.click()
  await visit('读取 入口')
  await current(first).waitFor()
  await visit('编辑 词条')
  await indicator.locator('.watch-output').waitFor()
  assert.equal(await body.count(), 0)
  assert.doesNotMatch(await indicator.innerText(), /后来的作者文本/)
  await visit('读取 入口')
  await current(first).waitFor()
  assert.equal(await active(first).count(), 1)
  assert.equal(await active(second).count(), 0)
  console.log('从无法打开全文的一页切回原文，树和正文在同一文件')
  await button(indicator, '退出跟随').click()
  console.log('后来改过的文件只展示记录片段')

  await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'light' })
  await instance.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(1390, 864)
  )
  const game = join(home, '游戏')
  mkdirSync(join(game, '界面/按钮'), { recursive: true })
  const other = join(game, first)
  writeFileSync(other, '游戏里的同名文件')
  writeFileSync(join(game, '地图.md'), '海湾')
  await review.click()
  await visit('读取 入口')
  await current(first).waitFor()
  await openFolder(game)
  await inspectTree(studio,'游戏')
  await studio.locator('.nv-stree-row[data-entry-path="地图.md"]').waitFor()
  const outside = async () => {
    await indicator.waitFor({ state: 'detached' })
    assert.equal(await body.count(), 0)
    assert.equal(await hand.count(), 0)
    assert.equal(readFileSync(other, 'utf8'), '游戏里的同名文件')
    assert.equal(readFileSync(join(project, first), 'utf8'), value)
  }
  await outside()
  await save('13-另一项目')
  await studio.locator('button.nv-shelf-place').filter({hasText:'诺文开发'}).click()
  await inspectTree(studio,'诺文开发')
  await studio.locator('.nv-stree-row[data-entry-path="文案"]').waitFor()
  await delay(1600)
  await outside()
  await save('14-切回')
  console.log('跟随时换项目，同路径的两份文件各自保留，切回不自动补演')
}
