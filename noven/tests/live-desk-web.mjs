/** The running list must always return to the same player, even after its desk was disconnected. */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { launchTestBrowser } from './test-browser.mjs'
import { entryAction } from './entry-menu.mjs'
import { profile } from './support.mjs'

const data = await profile()
const server = createServer((_, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html;charset=utf-8' })
  res.end('<label>潮位<input></label>')
})
let page, browser
const shot = async (name) => {
  if (!page || !process.env.NOVEN_EVIDENCE) return
  await page.waitForTimeout(320)
  await page.screenshot({ path: join(process.env.NOVEN_EVIDENCE, name + '.png') })
}
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { url, request, projects } = await data.start()
  browser = await launchTestBrowser()
  page = await browser.newPage({ viewport: { width: 1440, height: 920 } })
  page.setDefaultTimeout(5400)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text())
  })
  const frame = page.frameLocator('.nv-sp-frame')
  const tile = (id) => frame.locator('.sticker[data-id="' + id + '"]:not(.morph-out)')
  const menu = (name) => page.getByRole('menuitem', { name, exact: true })
  const desk = frame.locator('.capsule[data-cap-id="dir-北岸/手记"]')
  const list = page.locator('.nv-live-list')
  const more = frame.locator('#spoke [data-action=more]')
  await page.goto(url)
  await page.locator('.sq-create').click()
  await page.locator('[data-make=create]').click()
  const name = page.locator('.nv-found-name input[name=title]')
  await name.fill('潮汐')
  await name.press('Enter')
  await frame.locator('#hall-starter').waitFor()
  const { root } = (await projects()).find((p) => p.root.endsWith('/潮汐'))
  const op = async (action) => {
    const res = await request('noven-workspace/files?root=' + encodeURIComponent(root), action)
    assert.equal(res.status, 200, await res.text())
  }
  await op({ op: 'create_theme', path: '北岸', spokes: ['手记'] })
  await writeFile(join(root, '灯塔.html'), '<label>灯色<input></label>')
  await page.reload()
  const file = tile('file-灯塔.html')
  await file.waitFor()
  const fileId = await file.getAttribute('data-source-id')
  assert.ok(fileId)
  const location = join(root, '.noven', 'spatial-layout.json')
  const scope = 'noven.sp3:dir:北岸',
    cap = 'dir-北岸/手记'
  const entries = [
    {
      id: 'web-tide',
      title: '潮位',
      entityKind: 'web.url',
      url: 'http://127.0.0.1:' + server.address().port + '/tide',
      col: 0,
      row: 0,
      w: 6,
      h: 4,
    },
    {
      id: 'portal-light',
      title: '灯塔',
      isPortal: true,
      portalTarget: { kind: 'sticker', id: 'file-灯塔.html', fileId },
      col: 6,
      row: 0,
      w: 6,
      h: 4,
    },
  ]
  await mkdir(join(root, '.noven'), { recursive: true })
  await writeFile(location, JSON.stringify({ [scope]: { layout: { [cap]: entries } } }))
  await page.reload()
  await tile('dir-北岸').dblclick()
  await desk.click()
  const active = async () => {
    await more.click()
    await menu('运行中的贴纸 (2)').click()
    await list.waitFor()
  }
  const players = []
  for (const [id, label, value] of [
    ['web-tide', '潮位', '两米'],
    ['portal-light', '灯塔', '薄荷绿'],
  ]) {
    const target = tile(id)
    await target.hover()
    await target.getByRole('button', { name: '运行 ' + label, exact: true }).click()
    await target.frameLocator('.html-thumb-frame').locator('input').fill(value)
    const run = await target.getAttribute('data-run-id')
    assert.ok(run)
    players.push({ id, label, value, run })
  }
  await shot('两张贴纸运行中')
  const connect = async (connected) => {
    await op({ op: 'set_spoke', path: '北岸/手记', connected })
    await desk.waitFor({ state: connected ? 'visible' : 'hidden' })
  }
  await connect(false)
  for (const { label, id, run, value } of players) {
    await tile(id).waitFor({ state: 'hidden' })
    await active()
    const reveal = list.getByRole('button', { name: label, exact: true })
    await reveal.waitFor()
    await shot('页签收起后找回运行贴纸')
    await reveal.click()
    // Removing a tab now leaves an accessible directory desk. Its live player
    // must still be the same one, including while temporarily lifted.
    await frame.locator('#folder-path .crumb-cur').filter({hasText:'手记'}).waitFor()
    await tile(id).waitFor()
    assert.equal(await tile(id).getAttribute('data-run-id'), run)
    await tile(id).locator('.st-head').click({button:'right'})
    await (await entryAction(page,'摆放与工作台','浮在玻璃层对照')).click()
    const win = frame.locator('.free-layer[data-run-id="' + run + '"]')
    await win.waitFor()
    assert.equal(await win.frameLocator('.html-thumb-frame').locator('input').inputValue(), value)
    await win.locator('[data-action=close]').click()
    await win.waitFor({ state: 'hidden' })
    await frame.locator('#hall-id [data-action=back]').click()
    await frame.locator('.capsule[data-cap-id="dir-北岸"]').waitFor()
  }
  const layout = JSON.parse(await readFile(location, 'utf8'))
  // Changing the tab and lifting a player must not rewrite the saved layout.
  assert.ok(!layout[scope + '/手记']?.layout?.[cap]?.length)
  const rows = layout[scope].layout[cap]
  assert.deepEqual(rows.map((item) => item.id).sort(), entries.map((item) => item.id).sort())
  await connect(true)
  await active()
  await list.getByRole('button', { name: '灯塔', exact: true }).click()
  for (const { id, run, value } of players) {
    await tile(id).waitFor()
    assert.equal(await tile(id).getAttribute('data-run-id'), run)
    assert.equal(await tile(id).frameLocator('.html-thumb-frame').locator('input').inputValue(), value)
  }
  assert.deepEqual(errors, [])
  console.log('收起、悬浮、重连工作台后，网页原件和链接的两个运行编号与已填内容都保留。')
} catch (error) {
  await shot('运行贴纸核对')
  throw error
} finally {
  await browser?.close()
  await data.dispose()
  server.closeAllConnections()
  server.close()
}
