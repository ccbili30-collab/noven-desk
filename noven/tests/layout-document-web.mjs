import { openTree } from './open-tree.mjs'
import {entryAction} from './entry-menu.mjs'
/** Opening the original while a drop is being saved must not hide or duplicate recovery. */
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { launchTestBrowser } from './test-browser.mjs'
import { liftSticker, assertOnPoint } from './lift-sticker.mjs'
import { profile } from './support.mjs'

const data = await profile()
const first = Promise.withResolvers(), retry = Promise.withResolvers()
const desktop = { width: 1440, height: 900 }
const filename = '原稿.md', reply = '回信.txt', layoutPath = '.noven/spatial-layout.json'
let browser
try {
  const { url, projects, request: hostRequest } = await data.start()
  browser = await launchTestBrowser()
  const page = await browser.newPage({ viewport: desktop })
  page.setDefaultTimeout(6500)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', item => { if (item.type() === 'error') errors.push(item.text()) })
  const shot = async name => {
    if (process.env.NOVEN_EVIDENCE) await page.screenshot({ path: join(process.env.NOVEN_EVIDENCE, name + '.png') })
  }
  await page.goto(url)
  await page.locator('.sq-create').click()
  await page.locator('[data-make=create]').click()
  const input = page.locator('.nv-found-name input[name=title]')
  await input.fill('潮汐')
  await input.press('Enter')
  const frame = page.frameLocator('.nv-sp-frame')
  await frame.locator('#hall-starter').getByRole('heading', { name: '潮汐' }).waitFor()
  const { root } = (await projects()).find(project => project.root.endsWith('/潮汐'))
  const original = join(root, filename)
  const initial = '夏日的第一封信。'
  const second = join(root, reply), oldReply = '收到了你的信。'
  await writeFile(original, initial)
  for (const dir of ['旧信', '新信']) await mkdir(join(root, '信箱', dir), { recursive: true })
  await writeFile(join(root, '信箱/存稿.txt'), '留在树上。')
  const setup = async (op, path, fields = {}) => {
    const response = await hostRequest('noven-workspace/files?root=' + encodeURIComponent(root), { op, path, ...fields })
    assert.ok(response.ok, await response.text())
  }
  await setup('promote_theme', '信箱')
  await setup('set_spoke', '信箱/旧信', { connected: true })
  await setup('set_spoke', '信箱/新信', { connected: false })
  await setup('present', '信箱/存稿.txt', { view: 'tree' })
  await page.reload()
  await openTree(page)
  const tile = frame.locator('.sticker:not(.morph-out)[data-id="file-原稿.md"]')
  await tile.waitFor()
  await page.waitForTimeout(480)

  const isLayout = request => request.method() === 'POST' && new URL(request.url()).searchParams.get('path') === layoutPath
  let rejectText = true, positions = 0, texts = 0
  await page.route('**/api/noven-doc?*', async route => {
    const request = route.request()
    const fail = () => route.fulfill({ status: 200, json: { ok: false } })
    if (isLayout(request)) {
      if (++positions === 1) {
        await first.promise
        return fail()
      }
      await retry.promise
    } else if (request.method() === 'POST' && [filename, reply].includes(request.postDataJSON().path)) {
      texts++
      if (rejectText) return fail()
    }
    return route.continue()
  })
  // The automatic grid centers short projects. Drop below both cards, not on the folder.
  const envelope = await frame.locator('[data-id="dir-信箱"]').boundingBox()
  const point = { x: Math.round(envelope.x + envelope.width / 2), y: Math.round(envelope.y + envelope.height + 97) }
  assert.ok(point.y < desktop.height - 64)
  assert.equal(await page.evaluate(({x,y})=>{
    const frame=document.querySelector('.nv-sp-frame'), r=frame.getBoundingClientRect()
    return !!frame.contentDocument.elementFromPoint(x-r.x,y-r.y)?.closest('.sticker')
  },point),false)
  await Promise.all([page.waitForRequest(isLayout), liftSticker(page, tile, point)])
  const treeRow = path => page.locator('.nv-stree [data-entry-path="' + path + '"] .nv-stree-main')
  const open = path => treeRow(path).click()
  async function checkPlacementMenu(path, actions, locked = true) {
    await treeRow(path).click({ button: 'right' })
    const menu = page.getByRole('menu')
    await menu.waitFor()
    if (path === filename) assert.ok(await menu.getByRole('menuitem', { name: '打开', exact: true }).isEnabled())
    for (const name of actions) {
      const command = await entryAction(page, name.includes('链接') ? '复制与链接' : '摆放与工作台', name)
      assert.equal(await command.isDisabled(), locked, name)
      const back = menu.getByRole('menuitem',{name:'返回',exact:true})
      if(await back.count()) await back.click()
    }
    await page.keyboard.press('Escape')
    await menu.waitFor({ state: 'hidden' })
  }
  await open(filename)
  const panel = page.locator('.nv-sp-focus-panel')
  const head = panel.locator('.nv-sp-focus-head')
  const notice = panel.locator('.nv-layout-notice[role=alert]')
  const saveLayout = notice.getByRole('button', { name: '重试保存排版' })
  const copy = notice.getByRole('button', { name: '下载排版副本' })
  const saveText = panel.locator('[data-action=save]')
  const warning = panel.locator('.nv-fp-bar [role=alert]')
  const code = panel.locator('textarea.nv-fp-code-area')
  const board = page.locator('.nv-sp-frame')
  async function singleNotice() {
    assert.ok(await board.evaluate(el => el.inert && getComputedStyle(el).pointerEvents === 'none'))
    assert.equal(await page.locator('.nv-layout-notice').count(), 1)
    assert.equal(await notice.locator('.nv-layout-status').innerText(), '排版未保存')
    assert.equal(await page.locator('.nv-undo').count(), 0)
    const body = await panel.locator('.nv-sp-focus-body').boundingBox()
    const bar = await notice.boundingBox()
    assert.ok(body.y + body.height <= bar.y + 0.5)
    assert.ok(bar.y + bar.height <= page.viewportSize().height + 0.5)
    await copy.click({ trial: true })
  }
  await panel.locator('.bn-editor').first().waitFor()
  first.resolve()
  await saveLayout.click({ trial: true })
  await singleNotice()
  assert.equal(await panel.getByRole('alert').count(), 1)
  await shot('文稿里排版待存')
  await head.locator('[data-action=close]').click()
  await panel.waitFor({ state: 'hidden' })
  const canvasNotice = page.locator('.nv-sp-host > .nv-layout-notice')
  await canvasNotice.locator('[data-action=retryLayout]').click({ trial: true })
  assert.equal(await page.locator('.nv-layout-notice').count(), 1)
  // Wait for the landing animation to settle before measuring a second drag.
  await tile.locator('.st-head').scrollIntoViewIfNeeded()
  const start = await tile.locator('.st-head').boundingBox()
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(190, 355, { steps: 16 })
  assert.equal(await page.locator('.nv-air-sticker.is-airborne').count(), 0)
  await page.mouse.up()
  assert.deepEqual(await tile.locator('.st-head').boundingBox(), start)
  const placements = ['从原桌面收起', '在当前桌面创建链接贴纸']
  await checkPlacementMenu(filename, placements)
  await open(filename)
  await panel.locator('.bn-editor').first().getByText(initial, { exact: true }).waitFor()
  await singleNotice()
  await head.getByRole('button', { name: '编辑原文', exact: true }).click()
  await page.setViewportSize({ width: 780, height: 560 })
  async function failText(text) {
    rejectText = true
    await code.fill(text)
    await saveText.click()
    await warning.waitFor()
    assert.match(await warning.innerText(), /保存失败，草稿仍在/)
    assert.equal(await code.inputValue(), text)
    await singleNotice()
  }
  async function saveOriginal(path, text) {
    rejectText = false
    await saveText.click()
    await warning.waitFor({ state: 'hidden' })
    await saveText.waitFor({ state: 'hidden' })
    assert.equal(await readFile(path, 'utf8'), text)
  }
  const revised = initial + '潮水刚刚退去。'
  await failText(revised)
  assert.equal(await readFile(original, 'utf8'), initial)
  await shot('文稿与排版分别未存')
  await saveOriginal(original, revised)
  assert.equal(positions, 1)
  await singleNotice()
  const [request] = await Promise.all([page.waitForRequest(isLayout), saveLayout.click()])
  assert.ok(await saveLayout.isDisabled())
  await singleNotice()
  // A current directory may be newer than the frozen desk. Neither saving a
  // manuscript nor opening a newly arrived original may await a layout reply.
  const sent = revised + '等你回信。'
  await code.fill(sent)
  await saveOriginal(original, sent)
  await writeFile(second, oldReply)
  await open(reply)
  await head.getByText(reply, { exact: true }).waitFor()
  await code.waitFor()
  assert.equal(await code.inputValue(), oldReply)
  await open('信箱')
  await checkPlacementMenu('信箱/旧信', ['取消单列'])
  await checkPlacementMenu('信箱/新信', ['单列为工作台'])
  await checkPlacementMenu('信箱/存稿.txt', ['放回原桌面'])
  assert.ok(await head.getByText(reply, { exact: true }).isVisible())
  await shot('排版未存仍能读新稿')
  const final = oldReply + '沙滩上有一枚贝壳。'
  await failText(final)
  const attempts = texts
  assert.ok(await saveLayout.isDisabled())
  await shot('等待排版时切到回信')
  const [download] = await Promise.all([page.waitForEvent('download'), copy.click()])
  const exported = JSON.parse(await readFile(await download.path(), 'utf8'))
  assert.ok(JSON.stringify(exported).includes('file-' + filename))
  for (const text of [sent, final]) assert.ok(!JSON.stringify(exported).includes(text))
  const submission = JSON.parse(request.postDataJSON().content)
  for (const [key, value] of Object.entries(exported)) assert.deepEqual(value, submission[key])
  assert.ok(await warning.isVisible())
  await singleNotice()
  await code.focus()
  retry.resolve()
  await notice.waitFor({ state: 'hidden' })
  assert.equal(positions, 2)
  assert.equal(texts, attempts)
  assert.equal(await readFile(original, 'utf8'), sent)
  assert.equal(await readFile(second, 'utf8'), oldReply)
  assert.ok(await code.evaluate(el => document.activeElement === el))
  assert.ok(await head.getByText(reply, { exact: true }).isVisible())
  assert.equal(await code.inputValue(), final)
  assert.ok(await warning.isVisible())
  assert.equal(await page.locator('.nv-undo,.nv-layout-notice').count(), 0)
  await saveOriginal(second, final)
  assert.equal(await board.evaluate(el => el.inert), false)
  await checkPlacementMenu(filename, placements, false)
  assert.ok(await head.getByText(reply, { exact: true }).isVisible())
  await head.locator('[data-action=close]').click()
  await panel.waitFor({ state: 'hidden' })
  await page.setViewportSize(desktop)
  await page.reload()
  await openTree(page)
  await assertOnPoint(page, tile, point)
  await open(filename)
  await panel.locator('.bn-editor').first().getByText(sent, { exact: true }).waitFor()
  assert.equal(await readFile(original, 'utf8'), sent)
  await open(reply)
  assert.equal(await code.inputValue(), final)
  assert.equal(await readFile(second, 'utf8'), final)
  assert.equal(await page.locator('.nv-undo,.nv-layout-notice').count(), 0)
  assert.deepEqual(errors, [])
  console.log('文稿内单条提醒、锁定摆放、从树重开、窄窗切换文稿、保留焦点、分别写入、下载排版和重开位置均通过')
} finally {
  first.resolve()
  retry.resolve()
  await browser?.close()
  await data.dispose()
}
