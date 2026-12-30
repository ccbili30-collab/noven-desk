import { openTree } from './open-tree.mjs'
/** Run after a build. Real studio, temporary files, isolated external chat transport. */
import { launchTestBrowser } from './test-browser.mjs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { assertAligned } from './alignment.mjs'
import { profile } from './support.mjs'

const data = await profile({ NODE_OPTIONS: '--import=' + new URL('./original-host.mjs', import.meta.url) })
const id = 'baca5d11-49b0-40d5-8e18-5569b64df83a'
const msg = (role, text) => ({ kind: 'message', role, text })
const entries = [
  msg('user', '把昨天的场景接上，先看看这里的资料。'),
  { kind: 'tool', name: 'read_file', state: 'completed' },
  { kind: 'tool', name: 'read_file', state: 'completed' },
  { kind: 'tool', name: 'search', state: 'completed' },
  msg(
    'assistant',
    '## 灯塔旁的信\n\n海风掠过**白色木门**。夏至那天寄出的信，今天才送到。\n\n- 先让主角读信。\n- 结尾留给潮声。\n\n| 场景 | 时间 | 物件 |\n| --- | --- | --- |\n| 港口 | 日落前 | 一把钥匙 |\n| 灯塔 | 入夜 | 旧信 |',
  ),
  msg('user', '把这一段存在哪里合适？'),
  msg(
    'assistant',
    '建议和原稿放在一起。\n\n1. 在 `第一章` 里建立笔记。\n3. 保留之前的场景。\n\n```ts\nconst chapter = "灯塔"\n```\n\n可以接着写了。',
  ),
]
const source = {
  chats: [
    {
      kind: 'chat',
      orcaSessionId: id,
      title: '潮汐来信 · 第一章',
      agent: 'Codex',
      worktreeId: 'repo::/Volumes/创作/海边来信',
      workspace: '海边来信',
      state: 'idle',
    },
    {
      kind:'chat', orcaSessionId:'aa017a2a-65c1-41e4-9006-588eb025802f',
      title:'海边的便签', workspace:'码头工作室', agent:'Codex', state:'idle',
    },
  ],
  entries,
  verdict: { status: 'done', outcome: 'success' },
}
async function host() {
  await writeFile(join(data.home, 'host.tmp'), JSON.stringify(source))
  await rename(join(data.home, 'host.tmp'), join(data.home, 'host.json'))
}
let browser
try {
  await host()
  const { origin, cookie, projects } = await data.start()
  browser = await launchTestBrowser()
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text().slice(0, 120))
  })
  page.setDefaultTimeout(5000)
  await page
    .context()
    .addCookies([{ name: cookie.split('=')[0], value: cookie.slice(cookie.indexOf('=') + 1), url: origin }])
  await page.goto(origin)
  const button = (name) => page.getByRole('button', { name, exact: true }).first()
  const click = (name) => button(name).click()
  const shot = async (name) => {
    if (process.env.SHOTS) {
      await page.evaluate(() => document.fonts.ready)
      await page.waitForTimeout(440)
      await page.screenshot({ path: join(process.env.SHOTS, name + '.png'), animations: 'disabled' })
    }
  }
  await click('新建项目')
  await page.locator('[data-make=create]').click()
  await page.locator('.nv-found-name input[name=title]').fill('潮汐来信')
  await click('创建项目')
  await page.frameLocator('.nv-sp-frame').locator('#hall-starter').getByRole('heading', { name: '潮汐来信' }).waitFor()
  await click('打开助手')
  await click('接续原对话')
  await click('其他工作区')
  await page.getByRole('button',{name:/海边的便签/}).first().click()
  const confirmation=page.locator('.nv-link-card')
  assert.match(await confirmation.locator('small').innerText(),/码头工作室/)
  assert.equal(await confirmation.locator('code').innerText(),'未提供')
  assert.doesNotMatch(await confirmation.innerText(),/目录不同/)
  await shot('未提供目录')
  await confirmation.getByRole('button',{name:'取消'}).click()
  await page
    .getByRole('button', { name: /潮汐来信 · 第一章/ })
    .first()
    .click()
  const foreignPath='/Volumes/创作/海边来信'
  assert.equal(await confirmation.locator('code').innerText(),foreignPath)
  assert.match(await confirmation.innerText(),/目录不同/)

  // A newly read list is not a receipt for the failed link.
  const reject=async route=>{
    const op=route.request().postDataJSON().op
    if (op==='originalLink' || op==='originalList')
      return route.fulfill({status:409,json:{error:op==='originalLink'?'本次未能关联':'对话列表读取失败'}})
    return route.continue()
  }
  await page.route('**/api/assistants',reject)
  await click('关联并打开')
  const linkError=page.getByRole('alert').filter({hasText:'本次未能关联'})
  const listError=page.getByRole('alert').filter({hasText:'对话列表读取失败'})
  await linkError.waitFor()
  await refreshOriginal()
  await listError.waitFor()
  await page.unroute('**/api/assistants',reject)
  await refreshOriginal()
  await listError.waitFor({state:'hidden'})
  assert.ok(await linkError.isVisible())
  await shot('重读列表后保留关联失败')
  assert.deepEqual(errors,Array(2).fill('Failed to load resource: the server responded with a status of 409 (Conflict)'))
  errors.length=0
  await click('关联并打开')
  const log = page.getByRole('log')
  await log
    .getByText(/可以接着写了/)
    .first()
    .waitFor()
  assert.equal(await linkError.count(),0)
  await shot('对话')
  const rail=page.locator('.nv-turn-rail button')
  assert.equal(await rail.count(),2)
  await rail.first().click()
  await page.locator('.nv-turn-rail button:first-child[aria-current]').waitFor()
  await click('回到最新消息')
  const editor=page.getByLabel('回复原对话')
  await editor.press('ArrowUp')
  assert.equal(await editor.inputValue(),entries.at(-2).text)
  await editor.press('ArrowUp')
  assert.equal(await editor.inputValue(),entries[0].text)
  await editor.press('ArrowDown')
  assert.equal(await editor.inputValue(),entries.at(-2).text)
  await editor.press('ArrowDown')
  assert.equal(await editor.inputValue(),'')
  await editor.fill('- 读信')
  await editor.press('Shift+Enter')
  assert.equal(await editor.inputValue(),'- 读信\n- ')
  await editor.fill('```js')
  await editor.press('Enter')
  assert.match(await editor.inputValue(),/\n/)
  await editor.fill('')
  await click('查看原工作目录和权限')
  assert.equal(await page.locator('.nv-original-path code').innerText(),foreignPath)
  assert.match(await page.locator('.nv-origin').innerText(),/原目录.*海边来信/)
  await click('收起原工作目录')
  const linkedReply=log.locator('[data-reply=assistant]').first()
  await linkedReply.hover()
  await linkedReply.getByRole('button',{name:'对照这条回复'}).click()
  await page.locator('.nv-compare').getByRole('heading',{name:'灯塔旁的信'}).waitFor()
  await click('结束对照')
  assert.equal(await log.getByRole('heading', { name: '灯塔旁的信' }).count(), 1, 'response heading')
  assert.equal(await log.getByRole('table').count(), 1)
  assert.equal(await log.locator('ol li').last().getAttribute('value'), '3')
  assert.equal(await log.locator('pre code').textContent(), 'const chapter = "灯塔"')
  assert.equal(await log.locator('strong').filter({ hasText: '白色木门' }).count(), 1)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await click('复制代码')
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'const chapter = "灯塔"')
  const last = log.locator('[data-reply=assistant]').last()
  await last.hover()
  await last.getByRole('button', { name: '复制回复' }).click()
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), entries.at(-1).text)
  assert.equal(await log.locator('details').count(), 1)
  await log.locator('summary').first().click()
  assert.match(await log.locator('details').innerText(), /读取/)
  await page.setViewportSize({ width: 1180, height: 600 })
  await log.hover()

  await page.mouse.wheel(0, -1500)

  await button('回到最新消息').waitFor()
  await click('对话选项')
  assert.equal(await page.getByRole('menuitem', { name: '本对话的工程操作' }).count(), 0)
  await page.getByRole('menuitem', { name: '刷新' }).click()
  await page.waitForTimeout(150)
  assert.ok(await log.evaluate((el) => el.scrollTop < 25))
  await click('回到最新消息')
  assert.ok(await log.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight < 6))
  await click('对话选项')
  await page.getByRole('menuitem', { name: '查找对话内容' }).click()
  const find = page.getByRole('textbox', { name: '查找对话内容' })
  await find.fill('海风掠过白色木门')
  await page.getByText('1/1', { exact: true }).waitFor()
  assert.equal(await page.evaluate(() => [...CSS.highlights.get('nv-find-current')][0].toString()), '海风掠过白色木门')
  await find.fill('灯塔')
  await page.getByText('1/3', { exact: true }).waitFor()
  await find.press('Enter')
  await page.getByText('2/3', { exact: true }).waitFor()
  await find.press('Escape')
  await find.waitFor({ state: 'hidden' })
  await click('本项目的对话')
  await page
    .getByRole('button', { name: /潮汐来信 · 第一章/ })
    .first()
    .click()
  await log.getByRole('table').waitFor()
  await log.locator('[data-reply=assistant]').last().hover()
  await log.getByRole('button', { name: '引用回复' }).last().click()
  const composer = page.getByLabel('回复原对话')
  assert.match(await composer.inputValue(), /^> 建议和原稿放在一起。/)
  await composer.fill('')
  await composer.press('Control+f')
  await find.waitFor()
  await find.press('Escape')
  assert.equal(await composer.evaluate((el) => document.activeElement === el), true)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.locator('.nv-side-foot [data-action="settings"]').click()
  await page.getByText('暗色视图', { exact: true }).click()
  await page.locator('body[data-ds-dark-theme]').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.nv-window-settings').waitFor({ state: 'hidden' })
  await shot('暗色对话')
  await page.setViewportSize({ width: 780, height: 560 })
  await assertAligned(page,{
    container:'.nv-window', from:'.nv-side', to:'.nv-chat', edge:'left', tolerance:2, hidden:'.nv-room',
  })
  assert.equal(await page.locator('.nv-room').isVisible(), false)
  await shot('窄屏对话')
  await page.locator('.nv-wordmark[data-action$="Side"]').click()
  await click('收起助手')
  await page.locator('.nv-room').waitFor()
  await click('打开助手')
  await log.getByRole('table').waitFor()
  await page.locator('.nv-wordmark[data-action$="Side"]').click()
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.locator('.nv-side-foot [data-action="settings"]').click()
  await page.getByText('亮色视图', { exact: true }).click()
  await page.locator('body:not([data-ds-dark-theme])').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.nv-window-settings').waitFor({ state: 'hidden' })
  const body =
    '前文\n[脚本](javascript:alert(1)) ![图片](https://example.invalid/avatar.png)\nhttps://example.org/test。后文'
  source.entries = [msg('assistant', body)]
  await host()
  await click('对话选项')
  await page.getByRole('menuitem', { name: '刷新' }).click()
  await log.getByText(/前文/).first().waitFor()
  assert.equal(await log.locator('a').count(), 1)
  assert.equal(await log.locator('a').first().getAttribute('href'), 'https://example.org/test')
  assert.equal(await log.locator('img,iframe,script').count(), 0)
  const prior = [
    msg('user', '第二条'),
    msg('assistant', '上一轮已经答过'),
    ...Array.from({ length: 98 - entries.length }, () => ({ kind: 'tool', name: 'read', state: 'completed' })),
    ...entries,
  ]
  assert.equal(prior.length, 100)
  source.limited = true
  source.entries = prior
  source.chats[0].state = 'working'
  source.delivery = 'admitted_queued'
  source.verdict = { status: 'timed_out', stage: 'queued' }
  await host()
  await click('对话选项')
  await page.getByRole('menuitem', { name: '刷新' }).click()
  await log.getByRole('table').waitFor()
  const input = page.getByLabel('回复原对话')
  await input.fill('第一行')
  await input.press('Shift+Enter')
  await input.pressSequentially('ABC')
  await input.press('Enter')
  await page.waitForFunction(() => document.querySelector('.nv-compose textarea')?.value === '')
  await input.fill('第二条')
  await button('排队').waitFor()
  assert.equal(await button('排队').isEnabled(), true)
  await click('排队')
  await page.waitForFunction(() => document.querySelector('.nv-compose textarea')?.value === '')
  await input.fill('现在调整')
  await click('插话')
  await page.waitForFunction(() => document.querySelector('.nv-compose textarea')?.value === '')
  const sends = (await readFile(join(data.home, 'calls'), 'utf8'))
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s))
    .filter((a) => a[1] === 'send')
  assert.deepEqual(
    sends.map((a) => a[3]),
    ['--text=第一行\nABC', '--text=第二条', '--text=现在调整'],
  )
  assert.deepEqual(
    sends.map((a) => a.includes('--now')),
    [false, false, true],
  )
  await shot('排队')
  // The return receipt can beat synchronization of the remote history. An
  // unrelated assistant message must not empty the outbox.
  source.entries = [...prior.slice(1), msg('assistant', '上一轮的补充说明')]
  source.verdict = { status: 'done', outcome: 'success' }
  source.chats[0].state = 'done'
  await host()
  const syncing = page.locator('.nv-chat-outbox').getByText('正在同步回复', { exact: true })
  await syncing.nth(2).waitFor()
  const readAgain = () =>
    page.waitForResponse((r) => r.url().endsWith('/api/assistants') && r.request().postDataJSON().op === 'originalRead')
  await readAgain()
  await readAgain()
  assert.equal(await syncing.count(), 3)
  source.entries.push(
    msg('user', '第一行\nABC'),
    msg('assistant', '我先检查调用路径。'),
    { kind: 'tool', name: 'read', state: 'completed' },
    msg('assistant', 'Viewed image\n[image]'),
    msg('system', 'Kicked off subagent coast_check'),
    msg('assistant', 'Ran subagent coast_check (failed)'),
  )
  source.entries = source.entries.slice(-100)
  await host()
  await log.locator('summary').filter({ hasText: '1 次失败' }).waitFor()
  await readAgain()
  assert.equal(await syncing.count(), 3)
  assert.equal(await log.locator('article').filter({ hasText: 'subagent' }).count(), 0)
  await log.locator('summary').filter({ hasText: '1 次失败' }).click()
  await log.getByText('派出子助手 · coast_check', { exact: true }).waitFor()
  source.entries.push(msg('assistant', '第一封已保存'))
  source.entries = source.entries.slice(-100)
  await host()
  await log.getByText('第一封已保存', { exact: true }).waitFor()
  await syncing.nth(2).waitFor({ state: 'hidden' })
  assert.equal(await syncing.count(), 2)
  await page.reload()
  await syncing.nth(1).waitFor()
  source.entries.push(msg('user', '第二条'), msg('user', '现在调整'), msg('assistant', '已调整第一章'))
  source.entries = source.entries.slice(-100)
  await host()
  await log.getByText('已调整第一章', { exact: true }).waitFor()
  await page.locator('.nv-chat-outbox').waitFor({ state: 'hidden' })
  source.limited = false
  await input.fill('还没写完的一句话')
  const oldWidth = (await log.boundingBox()).width
  const divider = page.getByRole('separator', { name: '调整对话宽度' })
  const edge = await divider.boundingBox()
  await page.mouse.move(edge.x + 5, edge.y + 160)
  await page.mouse.down()
  await page.mouse.move(edge.x - 110, edge.y + 160, { steps: 6 })
  await page.mouse.up()
  assert.ok((await log.boundingBox()).width > oldWidth + 100)
  await divider.dblclick()
  await page.waitForFunction((w) => Math.abs(document.querySelector('.nv-chat-log').clientWidth - w) < 3, oldWidth)
  await click('对话选项')
  await page.getByRole('menuitem',{name:'专注对话'}).click()
  assert.ok((await log.boundingBox()).width > oldWidth + 200)
  await shot('专注')
  await click('对话选项')
  await page.getByRole('menuitem',{name:'返回并排'}).click()
  await click('本项目的对话')
  await page.getByText('正在读取本机对话…').waitFor({ state: 'hidden' })
  await shot('项目会话')
  await page
    .getByRole('button', { name: /潮汐来信 · 第一章/ })
    .first()
    .click()
  assert.equal(await input.inputValue(), '还没写完的一句话')
  await page.locator('.nv-chat').getByRole('button', { name: '关闭', exact: true }).click()
  await click('打开助手')
  await input.waitFor()
  assert.equal(await input.inputValue(), '还没写完的一句话')
  await page.reload()
  await input.waitFor()
  assert.equal(await input.inputValue(), '还没写完的一句话')
  async function refresh() {
    await host()
    await click('对话选项')
    await page.getByRole('menuitem', { name: '刷新' }).click()
  }
  source.entries = Array.from({ length: 84 }, (_, i) => msg('assistant', '上文第' + i + '段。海堤外的远行。'))
  await refresh()
  await log.getByText(/上文第83段/).waitFor()
  await log.hover()
  await page.mouse.wheel(0, -9500)
  await button('回到最新消息').waitFor()
  const firstLine = log.locator('article').first()
  const top = await firstLine.textContent()
  source.entries.push(msg('assistant', '刚来的新消息'))
  await refresh()
  await log.getByText('刚来的新消息').waitFor()
  assert.equal(await firstLine.textContent(), top, 'the first visible row must not expire on arrival')
  const reading = log.getByText('上文第48段。海堤外的远行。', { exact: true })
  const before = (await reading.boundingBox()).y
  await click('显示更早的消息')
  await log.getByText(/上文第12段/).waitFor()
  assert.ok(Math.abs((await reading.boundingBox()).y - before) < 2, 'reading position preserved after paging')
  await click('回到最新消息')
  source.reject = ['send']
  await host()
  assert.deepEqual(errors, [])
  const rejection = page.waitForResponse(
    (r) =>
      r.url().endsWith('/api/assistants') && r.status() === 400 && r.request().postDataJSON().op === 'originalSend',
  )
  await input.press('Enter')
  assert.match((await (await rejection).json()).error, /未确认送达/)
  await page.getByRole('alert').filter({ hasText: '未确认送达' }).waitFor()
  await page.reload()
  await log.getByText('刚来的新消息').waitFor()
  assert.equal(await input.inputValue(), '还没写完的一句话')
  assert.equal(await button('发送').isDisabled(), true)
  await input.press('Enter')
  await click('已核对')
  assert.equal(await button('发送').isEnabled(), true)
  assert.equal((await readFile(join(data.home, 'calls'), 'utf8')).match(/"send"/g)?.length, 4)
  assert.deepEqual(errors, ['Failed to load resource: the server responded with a status of 400 (Bad Request)'])
  errors.length = 0
  source.reject = []
  source.verdict = { status: 'timed_out', stage: 'queued' }
  await host()
  const long = '还需要补充的说明。'.repeat(80)
  await input.fill(long)
  await input.press('Enter')
  await chatOutbox().waitFor()
  function chatOutbox() {
    return page.locator('.nv-chat-outbox')
  }
  await input.fill('另一个没写完的想法')
  await page.reload()
  await chatOutbox().waitFor()
  await chatOutbox()
    .getByText(/还需要补充/)
    .waitFor()
  source.verdict = { status: 'refused', reason: 'no longer queued' }
  await host()
  await button('取回原文').waitFor()
  await page.reload()
  assert.equal(await input.inputValue(), '另一个没写完的想法')
  await click('取回原文')
  assert.equal(await input.inputValue(), '另一个没写完的想法\n\n' + long)
  assert.equal((await readFile(join(data.home, 'calls'), 'utf8')).match(/"send"/g)?.length, 5)
  assert.deepEqual(errors, [])
  const project = (await projects()).find((r) => r.title === '潮汐来信')
  const file = '港口笔记.md'
  await writeFile(join(project.root, file), '港口的记号。')
  await writeFile(join(project.root, '海图.html'),'<label>下一站<input></label>')
  await input.fill('请看这份资料')
  await click('收起助手')
  await page.reload()
  await openTree(page)
  const target = page.locator('[data-entry-path="' + file + '"]')
  await target.waitFor()
  await click('打开助手')
  await input.waitFor()
  await input.fill('请看@港口')
  await page.getByRole('option',{name:file}).waitFor()
  await shot('直接引用')
  await input.press('Enter')
  assert.equal(await input.inputValue(),'请看')
  const added = page.locator('.nv-compose-above .nv-chat-ref')
  await added.getByRole('button',{name:file}).waitFor()
  await added.getByRole('button',{name:'取消引用'}).click()
  const sourceTile=page.frameLocator('.nv-sp-frame').locator('[data-id="file-'+file+'"] .st-head').first()
  await sourceTile.waitFor()
  const from=await sourceTile.boundingBox(), to=await input.boundingBox()
  await page.mouse.move(from.x+22,from.y+16)
  await page.mouse.down()
  await page.mouse.move(to.x+32,to.y+18,{steps:18})
  await page.mouse.up()
  await added.getByRole('button',{name:file}).waitFor()
  await added.getByRole('button',{name:'取消引用'}).click()
  await input.fill('请看这份资料')
  await click('收起助手')
  // One key press belongs to its active surface. Never unmount a running program behind chat.
  await page.locator('[data-entry-path="海图.html"] .nv-stree-main').click()
  const panel=page.locator('.nv-sp-focus-panel')
  const scene=panel.frameLocator('iframe').getByLabel('下一站')
  await panel.getByRole('button',{name:'运行 海图.html'}).click()
  await scene.fill('北岸灯塔')
  const programHandle=await panel.locator('iframe').elementHandle()
  await click('打开助手')
  const stillRunning=async()=>{
    assert.equal(await programHandle.evaluate(el=>el.isConnected),true)
    assert.equal(await scene.inputValue(),'北岸灯塔')
    assert.equal(await input.inputValue(),'请看这份资料')
  }
  await input.press('Escape')
  await page.waitForTimeout(110)
  await stillRunning()
  await click('对话选项')
  await page.getByRole('menuitem',{name:'专注对话'}).click()
  await page.locator('.nv-window[data-chat-focus]').waitFor()
  await input.press('Escape')
  await page.locator('.nv-window:not([data-chat-focus])').waitFor()
  await stillRunning()
  await shot('退出专注保留网页')
  await page.setViewportSize({width:780,height:560})
  await input.press('Escape')
  await page.locator('.nv-mini-chat').waitFor()
  await panel.waitFor()
  await stillRunning()
  await page.setViewportSize({width:1440,height:900})
  await input.waitFor()
  await stillRunning()
  await click('收起助手')
  await panel.locator('[data-action=full]').focus()
  await page.keyboard.press('Escape')
  await panel.waitFor({state:'hidden'})
  await target.click({ button: 'right' })
  await page.getByText('添加到 AI 对话', { exact: true }).click()
  await input.waitFor()
  const chip = page.locator('.nv-compose-above .nv-chat-ref')
  await chip.getByRole('button', { name: file }).waitFor()
  assert.equal(await input.inputValue(), '请看这份资料')
  await chip.getByRole('button', { name: '取消引用' }).click()
  assert.equal(await chip.count(), 0)
  await target.click({ button: 'right' })
  await page.getByText('添加到 AI 对话', { exact: true }).click()
  await chip.getByRole('button', { name: file }).click()
  await page.locator('.nv-room [contenteditable]').getByText('港口的记号。', { exact: true }).waitFor()
  await shot('引用文件')
  assert.equal((await readFile(join(data.home, 'calls'), 'utf8')).match(/"send"/g)?.length, 5)
  source.verdict = { status: 'done', outcome: 'success' }
  await host()
  await input.press('Enter')
  await chip.waitFor({ state: 'hidden' })
  const fileDelivery = (await readFile(join(data.home, 'calls'), 'utf8'))
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s))
    .filter((a) => a[1] === 'send')
    .at(-1)
  assert.equal(fileDelivery[3], '--text=请看这份资料\n' + join(project.root, file))
  source.entries.push(msg('user', fileDelivery[3].slice(7)), msg('assistant', '已核对港口笔记'))
  await host()
  await log.getByText('已核对港口笔记', { exact: true }).waitFor()
  assert.deepEqual(errors, [])
  await chatOutbox().waitFor({ state: 'hidden' })
  await input.fill('断线时也别丢这句话')
  async function refreshOriginal() {
    await click('对话选项')
    await page.getByRole('menuitem', { name: '刷新' }).click()
  }
  source.offline = true
  await host()
  await refreshOriginal()
  await page.getByRole('alert').filter({ hasText: '无法连接原对话' }).waitFor()
  await log.getByText('刚来的新消息').waitFor()
  assert.equal(await button('发送').isEnabled(), false)
  await input.press('Enter')
  await shot('离线续写')
  await click('对话选项')
  await page.getByRole('menuitem',{name:'浮在画布上'}).click()
  await click('收成贴纸')
  const offline=page.locator('.nv-mini-chat[data-alert]')
  await offline.waitFor()
  assert.match(await offline.innerText(),/连接中断/)
  assert.equal(await offline.getAttribute('data-working'),null)
  await shot('断线的贴纸')
  await offline.click()
  await click('对话选项')
  await page.getByRole('menuitem',{name:'左右并排'}).click()
  assert.equal(await input.inputValue(),'断线时也别丢这句话')
  source.offline = false
  const originalFolder = source.chats[0].worktreeId
  source.chats[0].worktreeId = 'repo::/Volumes/独立项目'
  await host()
  await click('重新连接')
  await page.getByRole('alert').filter({ hasText: '原工作区或助手已变化' }).waitFor()
  assert.equal(await button('发送').isEnabled(), false)
  assert.equal(await input.inputValue(), '断线时也别丢这句话')
  source.chats[0].worktreeId = originalFolder
  source.entries = [
    { kind: 'tool', name: 'shell', state: 'completed', shortened: true },
    { ...msg('assistant', '只显示了开头'), shortened: true },
  ]
  await host()
  await click('重新连接')
  await log.getByText(/只显示了开头/).waitFor()
  assert.equal(await log.locator('summary').getByText('运行命令', { exact: true }).count(), 1)
  assert.equal(await log.getByText(/这条消息不完整/).count(), 1)
  assert.equal(await log.getByRole('button',{name:'对照这条回复'}).count(),0)
  assert.equal(await input.inputValue(), '断线时也别丢这句话')
  assert.equal(await button('发送').isEnabled(), true)
  assert.deepEqual(
    errors,
    Array(2).fill('Failed to load resource: the server responded with a status of 400 (Bad Request)'),
  )
  errors.length = 0
  await click('本项目的对话')
  await click('取消关联')
  await page.locator('.nv-link-card').getByRole('button', { name: '取消关联' }).click()
  await page.locator('.nv-link-card').waitFor({ state: 'hidden' })
  await page.reload()
  await button('接续原对话').waitFor()
  await click('接续原对话')
  await click('其他工作区')
  await page
    .getByRole('button', { name: /潮汐来信 · 第一章/ })
    .first()
    .click()
  await click('关联并打开')
  await log.getByText(/只显示了开头/).waitFor()
  assert.equal(await input.inputValue(), '断线时也别丢这句话')
  const url = pathToFileURL(join(project.root, file)).href
  source.entries = [msg('assistant', '[校对原稿](' + url + '#L1) [远程地址](file://host/share/file.md)')]
  await host()
  await refreshOriginal()
  await log.getByText('校对原稿').first().waitFor()
  assert.equal(await log.getByRole('button', { name: '远程地址' }).count(), 0)
  assert.equal(await log.getByRole('link').count(), 0)
  await log.getByRole('button', { name: '校对原稿' }).click()
  await page.locator('.nv-room [contenteditable]').getByText('港口的记号。', { exact: true }).waitFor()
  assert.equal((await readFile(join(data.home, 'calls'), 'utf8')).match(/"send"/g)?.length, 6)
  assert.deepEqual(errors, [])
  // A refused message and its file are two separate things, even if the
  // linked application accepted a plain-text address on the wire.
  source.verdict={status:'refused',reason:'no longer queued'}
  await host()
  const again='核对这份资料，保留原来的语气。'
  await input.fill(again)
  await openTree(page)
  await target.click({button:'right'})
  await page.getByText('添加到 AI 对话',{exact:true}).click()
  await chip.getByRole('button',{name:file}).waitFor()
  await input.press('Enter')
  await button('取回原文').waitFor()
  await chip.waitFor({state:'hidden'})
  await click('取回原文')
  assert.equal(await input.inputValue(),again)
  await chip.getByRole('button',{name:file}).waitFor()
  await input.press('Enter')
  await button('取回原文').waitFor()
  await writeFile(join(project.root,'渡口.md'),'渡口笔记')
  await page.reload()
  await openTree(page)
  await button('取回原文').waitFor()
  await page.locator('[data-entry-path="渡口.md"]').click({button:'right'})
  await page.getByText('添加到 AI 对话',{exact:true}).click()
  await chip.getByRole('button',{name:'渡口.md'}).waitFor()
  assert.equal(await button('取回原文').isDisabled(),true,'do not mix another file with the refused instruction')
  await input.fill('留给下一次的消息')
  await page.reload()
  await input.waitFor()
  assert.equal(await input.inputValue(),'留给下一次的消息')
  await page.getByRole('alert').filter({hasText:'曾有引用'}).waitFor()
  assert.equal(await button('取回原文').isDisabled(),true)
  assert.equal(await button('发送').isDisabled(),true)
  await input.fill('')
  await click('取回原文')
  assert.equal(await input.inputValue(),again)
  await page.getByRole('alert').filter({hasText:'曾有引用'}).waitFor()
  assert.equal(await chip.count(),0)
  assert.equal(await button('发送').isDisabled(),true)
  await page.reload()
  await openTree(page)
  await input.waitFor()
  assert.equal(await input.inputValue(),again)
  assert.equal(await button('发送').isDisabled(),true)
  await input.press('Enter')
  await shot('原对话重新选择引用')
  await click('改为纯文字')
  assert.equal(await button('发送').isEnabled(),true)
  assert.equal((await readFile(join(data.home,'calls'),'utf8')).match(/"send"/g)?.length,8)
  await target.click({button:'right'})
  await page.getByText('添加到 AI 对话',{exact:true}).click()
  await input.press('Enter')
  await button('取回原文').waitFor()
  await rename(join(project.root,file),join(project.root,'原稿.md'))
  await writeFile(join(project.root,file),'另一本书')
  await page.locator('[data-entry-path="原稿.md"]').waitFor()
  await click('取回原文')
  assert.equal(await input.inputValue(),again)
  await chip.filter({hasText:'原件已变化'}).waitFor()
  assert.equal(await button('发送').isDisabled(),true)
  await input.press('Enter')
  assert.equal((await readFile(join(data.home,'calls'),'utf8')).match(/"send"/g)?.length,9)
  assert.deepEqual(errors,[])
  console.log('Conversation window passed')
} finally {
  await browser?.close()
  await data.dispose()
}
