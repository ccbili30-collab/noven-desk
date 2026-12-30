/** Original identity across chat history, desk shortcuts and contextual paste. */
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { launchTestBrowser } from './test-browser.mjs'
import { profile } from './support.mjs'
import { spatialGrid } from '../src/ledger/spatial-grid.ts'

const data = await profile()
let browser, page
const shot = async (name) => {
  if (page && process.env.NOVEN_EVIDENCE)
    await page.screenshot({ path: join(process.env.NOVEN_EVIDENCE, name + '.png') })
}
try {
  const agent = join(data.home, 'writer.json')
  await writeFile(
    agent,
    JSON.stringify({
      id: 'writer',
      title: '写作助手',
      kind: 'noven',
      command: process.execPath,
      args: [join(import.meta.dirname, 'worker.mjs')],
    }),
  )
  data.agent('install', agent)
  const { url, projects, call, request } = await data.start()
  browser = await launchTestBrowser()
  page = await browser.newPage({ viewport: { width: 1440, height: 920 } })
  page.setDefaultTimeout(4500)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text())
  })
  const frame = page.frameLocator('.nv-sp-frame')
  const tile = (id) => frame.locator('.sticker:not(.morph-out)[data-id="' + id + '"]')
  const command = (name) => page.getByRole('menuitem', { name, exact: true })
  await page.goto(url)
  await page.locator('.sq-create').click()
  await page.locator('[data-make=create]').click()
  const field = page.locator('.nv-found-name input[name=title]')
  await field.fill('海岸')
  await field.press('Enter')
  await frame.locator('#hall-starter').waitFor()
  const { root } = (await projects()).find((p) => p.root.endsWith('/海岸'))
  const address = 'noven-workspace/files?root=' + encodeURIComponent(root)
  assert.equal((await request(address, { op: 'create_theme', path: '北岸', spokes: [] })).status, 200)
  await mkdir(join(root, '港口'))
  await writeFile(join(root, '港口/船.md'), '渡船停在港口')
  await writeFile(join(root, '北岸/序.md'), '北岸的潮汐')
  const layoutFile = join(root, '.noven/spatial-layout.json')
  await mkdir(join(root, '.noven'), { recursive: true })
  const scope = 'noven.sp3:ws:' + root
  const entries = ['潮汐表', '海洋图'].map((title, i) => ({
    id: 'web-' + i,
    title,
    url: 'https://example.org/' + i + '?test=private',
    entityKind: 'web.url',
    col: 6 * i,
    row: 0,
    w: 6,
    h: 3,
  }))
  const link = 'portal-tide'
  entries.push({
    id: link,
    title: '潮汐表',
    isPortal: true,
    portalTarget: { kind: 'sticker', id: 'web-0' },
    col: 0,
    row: 3,
    w: 6,
    h: 3,
  })
  const layout = () => readFile(layoutFile, 'utf8').then(JSON.parse)
  const cells = (store) => store[scope].layout['workspace-board']
  await writeFile(layoutFile, JSON.stringify({ [scope]: { layout: { 'workspace-board': entries } } }))
  await page.reload()
  await tile(link).waitFor()
  const button = (name) => page.getByRole('button', { name, exact: true }).first()
  await button('打开助手').click()
  const chat = page.locator('.nv-chat')
  const box = chat.locator('textarea')
  const log = chat.getByRole('log')
  const send = async (text) => {
    await box.fill(text)
    await box.press('Enter')
    await log.getByText(text + ' · 已收到', { exact: true }).waitFor()
  }
  const quote = async (tile) => {
    await tile.click({ button: 'right' })
    await command('添加到 AI 对话').click()
    await chat.locator('.nv-compose-wrap .nv-chat-ref[data-reference=reference]').waitFor()
  }
  await quote(tile(link))
  const initial = page.waitForResponse(
    (r) => r.url().endsWith('/api/assistants') && r.request().postDataJSON()?.op === 'send',
  )
  await send('看一下潮汐表')
  const { sessionId } = await (await initial).json()
  const history = (await call('read', { root, sessionId, detailOnly: true })).current
  const reference = history.entries
    .find((row) => row.text === '看一下潮汐表')
    .references.find((ref) => ref.stickerId === link)
  assert.match(reference.webKey, /^[a-f0-9]{64}$/)
  assert.equal(reference.targetId, 'web-0')
  assert.ok(!JSON.stringify(history).includes('?test=private'))
  assert.equal(reference.url, undefined)
  const chip = log.locator('.nv-chat-ref').filter({ hasText: '潮汐表' }).getByRole('button').first()
  await chip.click()
  await frame.locator('[data-id="' + link + '"].is-selected').waitFor()
  const changed = await layout()
  const target = cells(changed).find((item) => item.id === 'web-0')
  const originalUrl = target.url
  target.url = 'https://example.org/another'
  await writeFile(layoutFile, JSON.stringify(changed))
  await page.reload()
  await tile(link).waitFor()
  await chip.click()
  await page.getByText('暂时找不到原件', { exact: true }).waitFor()
  assert.equal(await tile(link).evaluate((el) => el.classList.contains('is-selected')), false)
  target.url = originalUrl
  cells(changed).find((item) => item.id === link).portalTarget.id = 'web-1'
  await writeFile(layoutFile, JSON.stringify(changed))
  await page.reload()
  await tile(link).waitFor()
  await chip.click()
  await page.getByText('暂时找不到原件', { exact: true }).waitFor()
  assert.equal(await tile(link).evaluate((el) => el.classList.contains('is-selected')), false)
  await page.waitForTimeout(320)
  await shot('网页改挂后核对旧引用')
  for (const [id, title] of [
    ['web-0', '潮汐表'],
    ['web-1', '海洋图'],
    [link, '海洋图'],
  ]) {
    const face = tile(id)
    assert.ok(await face.locator('.st-title').isVisible())
    assert.ok((await face.innerText()).includes(title))
    assert.doesNotMatch(await face.innerText(), /private|网页/)
    assert.equal(await face.locator('.portal-slot svg').count(), id === link ? 1 : 0)
  }
  await tile('dir-北岸').dblclick()
  await tile('file-北岸/序.md').waitFor()
  await quote(tile('file-北岸/序.md'))
  await send('读一读北岸')
  await rename(join(root, '北岸'), join(root, '海鸟'))
  await mkdir(join(root, '北岸'))
  await writeFile(join(root, '北岸/序.md'), '后来放进去的稿子')
  await page.reload()
  await tile('file-海鸟/序.md').waitFor()
  assert.equal(await tile('file-北岸/序.md').count(), 0, 'restore the original directory after a rename')
  await log.locator('.nv-chat-ref').filter({ hasText: '序' }).getByRole('button').first().click()
  await page.locator('.nv-sp-focus-panel').getByText('北岸的潮汐', { exact: true }).first().waitFor()
  assert.equal(await page.locator('.nv-sp-focus-panel').getByText('后来放进去的稿子').count(), 0)
  await page.keyboard.press('Escape')
  await page.locator('.nv-sp-focus-panel').waitFor({ state: 'hidden' })
  await button('收起助手').click()
  await page.locator('.nv-project-row .nv-stree-root-main').click()
  const board = frame.locator('#grid-board')
  const cellSize = async () => ((await board.boundingBox()).width + spatialGrid.gap) / spatialGrid.columns
  const pasteAt = async (source, col, row, label) => {
    await frame.locator('#folder-drawer-bg.open').waitFor({ state: 'hidden' })
    await source.scrollIntoViewIfNeeded()
    await source.focus()
    await source.press('Space')
    assert.ok(
      await source.evaluate(
        (el) => el.classList.contains('is-selected') && !el.ownerDocument.getSelection()?.toString(),
      ),
    )
    await page.keyboard.press('Meta+c')
    await page.waitForTimeout(140)
    const size = await cellSize()
    const x = (col + 0.3) * size, y = (row + 0.3) * size
    await frame.locator('#stage-wrap').evaluate((el, top) => {
      el.scrollTop = Math.max(0, top - 440)
    }, y)
    await page.waitForTimeout(340)
    await board.click({ button: 'right', position: { x, y } })
    await command(label).click()
  }
  await page.waitForTimeout(550)
  const pin = frame.locator('.sticker[data-id^="portal-"]:not([data-id="' + link + '"])')
  await pasteAt(tile('dir-港口'), 6, 10, '粘贴链接')
  await pin.waitFor()
  await page.waitForTimeout(410)
  const near = async (node, col, row) => {
    const size = await cellSize()
    const x = col * size, y = row * size
    const box = await node.boundingBox(),
      area = await board.boundingBox()
    assert.ok(
      Math.abs(box.x - area.x - x) < 1 && Math.abs(box.y - area.y - y) < 1,
      JSON.stringify({ x, y, box, area }),
    )
  }
  await near(pin, 6, 10)
  await pin.dblclick()
  await tile('file-港口/船.md').waitFor()
  await page.locator('.nv-project-row .nv-stree-root-main').click()
  await pasteAt(tile('web-1'), 0, 12, '粘贴副本')
  const copy = frame.locator('.sticker[data-id^="web-"]:not([data-id="web-0"],[data-id="web-1"])')
  await copy.waitFor()
  await page.waitForTimeout(450)
  await near(copy, 0, 12)
  await pasteAt(tile('dir-港口'), 6, 15, '粘贴副本')
  const duplicate = tile('dir-港口 副本')
  await duplicate.waitFor()
  await page.waitForTimeout(620)
  assert.equal(await page.locator('.nv-layout-notice').count(), 0)
  await near(duplicate, 6, 15)
  assert.equal(await readFile(join(root, '港口 副本/船.md'), 'utf8'), '渡船停在港口')
  await page.reload()
  await pin.waitFor()
  await page.waitForTimeout(450)
  await near(pin, 6, 10)
  await near(copy, 0, 12)
  await near(duplicate, 6, 15)
  // A parked sticker remembers its origin. Attaching it in another tab must not
  // change the receiving desk or silently turn a reference into a physical move.
  const write = await request(address, { op: 'create_theme', path: '南湾', spokes: ['小岛'] })
  assert.equal(write.status, 200)
  const fileId = await tile('dir-港口').getAttribute('data-source-id')
  assert.ok(fileId)
  const tabs = await layout()
  const origin = 'dir-南湾/小岛'
  tabs['noven.sp3:dir:南湾'] = {
    layout: {
      [origin]: [
        {
          id: 'web-local',
          title: '天气',
          entityKind: 'web.url',
          url: 'https://example.org/rain',
          col: 0,
          row: 0,
          w: 6,
          h: 3,
        },
        {
          id: 'portal-port',
          title: '港口',
          isPortal: true,
          portalTarget: { kind: 'sticker', id: 'dir-港口', fileId },
          col: 6,
          row: 0,
          w: 6,
          h: 3,
        },
      ],
    },
  }
  await writeFile(layoutFile, JSON.stringify(tabs))
  await page.reload()
  await tile('dir-南湾').dblclick()
  const tab = (id) => frame.locator('.capsule[data-cap-id="' + id + '"]')
  await tab(origin).click()
  await button('打开助手').click()
  await box.waitFor()
  const parked = page.locator('.nv-air-sticker.is-parked')
  for (const [id, title] of [
    ['web-local', '天气'],
    ['portal-port', '港口'],
  ]) {
    await tab(origin).click()
    await tile(id).waitFor()
    await page.waitForTimeout(480)
    await frame.locator('#stage-wrap').evaluate((el) => el.scrollTo({ top: 0, behavior: 'instant' }))
    await page.waitForTimeout(290)
    const head = await tile(id).locator('.st-head').boundingBox()
    await page.mouse.move(head.x + head.width / 2, head.y + head.height / 2)
    await page.mouse.down()
    await page.mouse.move(185, 72, { steps: 26 }) // Park above the file tree.
    await page.locator('.nv-air-sticker.is-airborne').waitFor()
    await page.mouse.up()
    await parked.waitFor()
    await tab('dir-南湾').click()
    await page.waitForTimeout(450)
    const start = await parked.boundingBox()
    const end = await box.boundingBox()
    await page.mouse.move(start.x + 80, start.y + 35)
    await page.mouse.down()
    await page.mouse.move(end.x + 54, end.y + 24, { steps: 30 })
    await page.locator('.nv-drop-label[data-zone=draft]').waitFor()
    await page.mouse.up()
    await chat
      .locator('.nv-compose-wrap .nv-chat-ref[data-reference=reference]')
      .filter({ hasText: title })
      .waitFor()
    await parked.waitFor({ state: 'hidden' })
  }
  await shot('跨页签附上网页与文件夹链接')
  const posted = page.waitForRequest((r) => r.url().endsWith('/api/assistants') && r.postDataJSON()?.op === 'send')
  await send('留在南湾核对两份资料')
  const refs = (await posted).postDataJSON().refs
  assert.equal(refs.find((row) => row.kind === 'selection').desk, '南湾')
  for (const id of ['web-local', 'portal-port'])
    assert.equal(refs.find((row) => row.stickerId === id).desk, '南湾/小岛')
  assert.equal(refs.find((row) => row.stickerId === 'portal-port').fileId, fileId)
  assert.deepEqual(errors, [])
  console.log('旧消息核对网页原件、改名后打开文稿、同桌链接进入文件夹画布、右键落点与重开、跨工作台引用收发通过')
} catch (error) {
  await shot('引用检查')
  throw error
} finally {
  await browser?.close()
  await data.dispose()
}
