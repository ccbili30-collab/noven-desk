import {entryAction} from './entry-menu.mjs'
/** The file picker and the first keystroke must agree on where to create a new document. */
import { launchTestBrowser } from './test-browser.mjs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readFile, writeFile, rename } from 'node:fs/promises'
import { profile } from './support.mjs'

const data = await profile()
let browser, page
const shot = async (name) => {
  if (page && process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, name + '.png') })
}
try {
  const tool = join(data.home, 'writer.json')
  await writeFile(
    tool,
    JSON.stringify({
      id: 'writer',
      title: '写作助手',
      kind: 'noven',
      command: process.execPath,
      args: [join(import.meta.dirname, 'worker.mjs')],
    }),
  )
  data.agent('install', tool)
  const { url, projects, request } = await data.start()
  browser = await launchTestBrowser()
  page = await browser.newPage({ viewport: { width: 1460, height: 900 } })
  page.setDefaultTimeout(6100)
  const errors = [],
    sends = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text())
  })
  page.on('request', (r) => {
    if (!r.url().endsWith('/api/assistants') || r.method() !== 'POST') return
    const body = r.postDataJSON()
    if (body.op === 'send') sends.push(body)
  })
  await page.goto(url)
  await page.locator('.sq-create').click()
  await page.locator('[data-make=create]').click()
  const name = page.locator('.nv-found-name input[name=title]')
  await name.fill('海边来信')
  await name.press('Enter')
  const frame = page.frameLocator('.nv-sp-frame')
  await frame.locator('#hall-starter').waitFor()
  const { root } = (await projects()).find((p) => p.root.endsWith('/海边来信'))
  const route = 'noven-workspace/files?root=' + encodeURIComponent(root)
  const act = async (body) => {
    const result = await request(route, body),
      receipt = await result.json()
    assert.ok(result.ok, JSON.stringify(receipt))
    return receipt
  }
  await act({ op: 'create_theme', path: '海岛', spokes: ['手记'] })
  await act({ op: 'create_dir', path: '纸袋' })
  await writeFile(join(root, '航线.md'), '往北航行')
  const child = '海岛/手记'
  await writeFile(join(root, child, '信.md'), '等潮水落下')
  await page.reload()
  const tile = (id) => frame.locator('.sticker:not(.morph-out)[data-id="' + id + '"]')
  const tab = (path) => frame.locator('.capsule[data-cap-id="dir-' + path + '"]')
  const chat = page.locator('.nv-chat')
  const button = (name) => page.getByRole('button', { name, exact: true }).first()
  const input = chat.locator('textarea')
  const pins = chat.locator('.nv-compose-wrap .nv-chat-ref')
  const attach = async (label) => {
    await button('附加内容').click()
    const search = chat.getByRole('searchbox', { name: '引用文件或文件夹' })
    await search.fill(label)
    await search.press('Enter')
    await pins.filter({ hasText: label }).waitFor()
  }
  // A locator's automatic scrolling can move the desk before the pointer reaches it.
  // Start with a scrolled project and sample the very first frame of the room.
  const stage = frame.locator('#stage-wrap')
  const touch = async (target, twice = false) => {
    await target.waitFor()
    const rect = await target.boundingBox()
    const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2
    assert.ok(y > 0 && y < page.viewportSize().height)
    await page.mouse.move(x, y, { steps: 4 })
    if (twice) await page.mouse.dblclick(x, y)
    else await page.mouse.click(x, y)
  }
  await tile('dir-海岛').waitFor()
  await page.mouse.move(1100, 750)
  await page.mouse.wheel(0, 60)
  await page.waitForTimeout(210)
  const departure = await stage.evaluate(el => {
    const watch = new MutationObserver(() => {
      if (el.classList.contains('is-project-home')) return
      watch.disconnect()
      requestAnimationFrame(() => { el.firstRoomTop = el.scrollTop })
    })
    watch.observe(el, { attributes: true, attributeFilter:['class'] })
    return el.scrollTop
  })
  assert.ok(departure>0, 'project actually scrolled')
  await touch(tile('dir-海岛'), true)
  await tab(child).waitFor()
  await page.waitForTimeout(120)
  assert.equal(await stage.evaluate(el=>el.firstRoomTop),0,'room must start without a second vertical movement')
  await touch(tab(child))
  await tile('file-海岛/手记/信.md').waitFor()
  if (!(await chat.isVisible())) await button('打开助手').click()
  await attach('航线')
  await touch(tab('海岛'))
  await tile('dir-海岛/手记').waitFor()
  await input.fill('摘要放在当前工作台')
  await page.waitForTimeout(540)
  assert.equal(await stage.evaluate(el=>el.scrollTop),0,'opening the assistant must not crop the room title')
  await shot('引用与工作台')
  await button('本轮助手').click()
  await page.getByRole('menuitem', { name: '可申请修改' }).click()
  await input.press('Enter')
  const approval = chat.locator('.nv-chat-consent')
  await approval.waitFor()
  const selected = sends.at(-1).refs.find((ref) => ref.kind === 'selection')
  assert.equal(selected?.desk, child)
  assert.ok(selected.viewId && selected.deskId && selected.roomId)
  assert.equal(sends.at(-1).refs.filter((ref) => ref.path === '航线.md').length, 1)
  await approval.getByText('允许这一次').click()
  await chat.getByRole('log').getByText('已放好摘要', { exact: true }).first().waitFor()
  assert.equal(await readFile(join(root, child, '摘要.md'), 'utf8'), '潮水渐落')
  await assert.rejects(readFile(join(root, '摘要.md'), 'utf8'), { code: 'ENOENT' })
  await tab(child).click()
  await tile('file-海岛/手记/信.md').click()
  await input.fill('核对信件')
  await attach('信.md')
  await tab('海岛').click()
  await input.press('Enter')
  await chat.getByRole('log').getByText('核对信件 · 已收到').waitFor()
  assert.equal(sends.at(-1).refs.find((ref) => ref.kind === 'selection')?.desk, child)
  assert.equal(sends.at(-1).refs.filter((ref) => ref.path === child + '/信.md').length, 1)
  // Detaching the subject should not silently re-address the draft to the project root.
  await tab(child).click()
  await tile('file-海岛/手记/信.md').click()
  await input.fill('取消信后写摘记')
  await attach('航线')
  await tab('海岛').click()
  await pins.filter({hasText:'信.md'}).locator('[data-action=detach]').click()
  await pins.filter({hasText:'手记'}).waitFor()
  await tile('dir-海岛/手记').waitFor()
  await page.waitForTimeout(540)
  await shot('移除信件后保留工作台')
  await button('本轮助手').click()
  await page.getByRole('menuitem',{name:'可申请修改'}).click()
  await input.press('Enter')
  await approval.waitFor()
  const remaining = sends.at(-1).refs
  assert.equal(remaining.some(ref=>ref.path===child+'/信.md'),false)
  assert.equal(remaining.filter(ref=>ref.path==='航线.md').length,1)
  const pinnedDesk = remaining.find(ref=>ref.kind==='selection')
  assert.equal(pinnedDesk?.desk,child)
  assert.ok(!pinnedDesk.fileId && !pinnedDesk.stickerId && !pinnedDesk.path && !pinnedDesk.url)
  await approval.getByText('允许这一次').click()
  await chat.getByRole('log').getByText('已放好摘记',{exact:true}).first().waitFor()
  assert.equal(await readFile(join(root,child,'摘记.md'),'utf8'),'今夜星光')
  await assert.rejects(readFile(join(root,'摘记.md'),'utf8'),{code:'ENOENT'})
  await tab(child).click()
  await tile('file-海岛/手记/信.md').press('Space')
  await input.fill('去掉文件和位置')
  await pins.filter({hasText:'信.md'}).locator('[data-action=detach]').click()
  await pins.filter({hasText:'手记'}).locator('[data-action=detach]').click()
  assert.equal(await pins.count(),0)
  await input.fill('')
  await tab('海岛').click()
  await attach('航线')
  await input.fill('待核对的手稿')
  await page.reload()
  await chat.getByText(/这份草稿曾有引用/).waitFor()
  assert.equal(await input.inputValue(), '待核对的手稿')
  assert.equal(await pins.count(), 0)
  assert.equal(await button('发送').isDisabled(), true)
  await input.press('Enter')
  assert.equal(sends.length, 3)
  await button('改为纯文字').click()
  assert.equal(await button('发送').isEnabled(), true)
  await input.fill('')
  // The original location belongs to the first keystroke, even when the provider
  // metadata for a reopened thread arrives after a change of desk.
  const withheld = Promise.withResolvers(),
    requested = Promise.withResolvers()
  let testing = false
  page.on('framenavigated', (f) => {
    if (f === page.mainFrame()) testing = true
  })
  const delayHistory = async (route) => {
    const req = route.request()
    const body = req.method() === 'POST' && req.postDataJSON()
    if (testing && body?.op === 'read' && body.detailOnly && body.sessionId) {
      requested.resolve()
      await withheld.promise
    }
    await route.continue()
  }
  await page.route('**/api/assistants', delayHistory)
  await page.reload()
  if (!(await chat.isVisible()) && (await button('打开助手').isVisible())) await button('打开助手').click()
  await input.waitFor()
  await Promise.race([
    requested.promise,
    page.waitForTimeout(2400).then(() => {
      throw Error('no delayed transcript')
    }),
  ])
  try {
    if (!(await tab(child).isVisible())) await tile('dir-海岛').dblclick()
    await tab(child).click()
    await tile('file-海岛/手记/信.md').click()
    await frame.locator('.sticker.is-selected[data-id="file-海岛/手记/信.md"]').waitFor()
    await input.fill('等会话载入时输入')
    await pins.filter({ hasText: '信.md' }).waitFor()
    await shot('首字时工作台')
    await tab('海岛').click()
  } finally {
    withheld.resolve()
  }
  await chat.getByRole('log').getByText('核对信件 · 已收到').waitFor()
  await page.unroute('**/api/assistants', delayHistory)
  await input.press('Enter')
  await chat.getByRole('log').getByText('等会话载入时输入 · 已收到').waitFor()
  const firstLocation = sends.at(-1).refs.find((ref) => ref.kind === 'selection')
  assert.equal(firstLocation?.desk, child)
  assert.equal(firstLocation?.path, child + '/信.md')
  await button('收起助手').click()
  // Reuse the just-created work and its room. The old and new entrance to this
  // desk must show the same contents and never create a second physical copy.
  const entry = (path) => page.locator('.nv-stree [data-entry-path="' + path + '"]')
  const home = () => page.locator('.nv-project-row .nv-stree-root-main').click()
  const wait = (ms) => page.waitForTimeout(ms)
  const file = child + '/信.md',
    note = tile('file-' + file)
  const grid = () => note.evaluate((el) => [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight])
  const drag = async (item, x, y) => {
    const from = await item.boundingBox()
    await page.mouse.move(from.x + from.width * 0.43, from.y + from.height * 0.43)
    await page.mouse.down()
    await page.mouse.move(x, y, { steps: 24 })
    await wait(175)
    await page.mouse.up()
    await wait(750)
  }
  await home()
  await tile('dir-海岛').dblclick()
  await tab(child).click()
  await note.waitFor()
  await wait(650)
  const start = await grid()
  await drag(note, 640, 620)
  const first = await grid()
  assert.notDeepEqual(first, start)
  if (!(await entry(child).isVisible())) await entry('海岛').locator('.nv-stree-fold').click()
  await entry(child).click({ button: 'right' })
  await (await entryAction(page,'摆放与工作台','提为主题页')).click()
  const dialog = page.getByRole('dialog', { name: '提为主题页' })
  await dialog.getByRole('button', { name: '提为主题页', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  await tab('海岛').waitFor({ state: 'hidden' })
  await note.waitFor()
  await wait(650)
  assert.deepEqual(await grid(), first)
  await drag(note, 1040, 554)
  const second = await grid()
  assert.notDeepEqual(second, first)
  await shot('工作台提升后')
  await home()
  const receiver = tile('dir-纸袋')
  await receiver.waitFor()
  await wait(580)
  if (!(await entry(child).isVisible())) await entry('海岛').locator('.nv-stree-fold').click()
  if (!(await entry(file).isVisible())) await entry(child).locator('.nv-stree-fold').click()
  const hit = await receiver.boundingBox()
  await drag(entry(file).locator('.nv-stree-main'), hit.x + hit.width / 2, hit.y + hit.height / 2)
  await button('撤销移动').waitFor()
  assert.equal(await readFile(join(root, '纸袋/信.md'), 'utf8'), '等潮水落下')
  await button('撤销移动').click()
  await entry(file).waitFor()
  assert.equal(await readFile(join(root, file), 'utf8'), '等潮水落下')
  await entry(child).locator('.nv-stree-main').click()
  await note.waitFor()
  await wait(540)
  assert.deepEqual(await grid(), second)
  await rename(join(root, file), join(root, '信.md'))
  await note.waitFor({ state: 'hidden' })
  await tile('file-' + child + '/摘要.md').waitFor()
  await home()
  await tile('file-信.md').waitFor()
  await page.reload()
  await tile('file-信.md').waitFor()
  assert.equal(await readFile(join(root, '信.md'), 'utf8'), '等潮水落下')
  assert.deepEqual(errors, [])
  console.log('Attachment first, desk first, same-file selection, live publication and draft recovery: PASS')
} catch (e) {
  await shot('工作台核对')
  throw e
} finally {
  await browser?.close()
  await data.dispose()
}
