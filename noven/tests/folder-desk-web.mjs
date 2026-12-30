import { openTree } from './open-tree.mjs'
/** Follow one real folder through both entry points. Only pointer gestures author the layout. */
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { launchTestBrowser } from './test-browser.mjs'
import { profile } from './support.mjs'

const data = await profile()
const browser = await launchTestBrowser()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(6000)
const errors = []
page.on('pageerror', error => errors.push(error.message))
page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
const frame = page.frameLocator('.nv-sp-frame')
const tile = id => frame.locator('.sticker[data-id="' + id + '"]')
const tree = path => page.locator('[data-entry-path="' + path + '"] .nv-stree-main')
const up = frame.locator('#hall-id [data-action=back]')
const directory = tile('dir-assets')
const original = tile('file-assets/朝霞.md')
const child = tile('dir-assets/海岛')
const wait = () => page.waitForTimeout(460)
// On a busy desktop the first frame can arrive after the fixed pause. Read the final
// border box, including after a resize or return, without allowing any pixel drift.
const geometry = el => el.evaluate(async node => {
  const axes = ['top', 'left', 'width', 'height']
  const frame = () => new Promise(done => requestAnimationFrame(done))
  const deadline = performance.now() + 4500
  while (performance.now() < deadline) {
    await frame()
    const moving = node.getAnimations().some(a =>
      axes.includes(a.transitionProperty) && (a.pending || a.playState === 'running'))
    if (!moving && node.isConnected) {
      return [node.offsetLeft, node.offsetTop, node.offsetWidth, node.offsetHeight]
    }
  }
  throw new Error('Sticker geometry did not settle: ' + node.dataset.id)
})
async function pull(el, dx, dy) {
  await el.hover()
  const box = await el.boundingBox()
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 18 })
  await page.mouse.up()
  await wait()
}
try {
  const { url, request } = await data.start()
  await page.goto(url)
  const name = '海岸拾光'
  await page.locator('.nv-start').getByRole('button', { name: '新建项目' }).click()
  await page.locator('[data-make=create]').click()
  const input = page.locator('.nv-found-name input[name=title]')
  await input.fill(name)
  await input.press('Enter')
  await frame.locator('#hall-starter').getByRole('heading', { name }).waitFor()
  const root = join(data.home, 'projects', name)
  const folder = join(root, 'assets')
  await mkdir(join(folder, '海岛'), { recursive: true })
  await writeFile(join(folder, '海岛/朝霞.md'), '远处')
  await writeFile(join(folder, '朝霞.md'), '近处')
  await page.reload()
  await directory.waitFor()
  await wait()
  const home = await geometry(directory)
  await directory.dblclick()
  await original.waitFor()
  await wait()
  assert.equal(await frame.locator('#folder-path .crumb-cur').innerText(), '素材')
  assert.equal(await frame.locator('#folder-drawer-bg.open').count(), 0)
  await original.click()
  await page.locator('[data-entry-path="assets/朝霞.md"][data-canvas-match=item]').waitFor()
  await page.keyboard.press('F2')
  const title = original.locator('.st-in')
  await title.fill('日出前')
  await title.press('Enter')
  await wait()
  assert.equal(await original.locator('.st-title').textContent(), '日出前')
  assert.equal((await tree('assets/朝霞.md').textContent()).trim(), '朝霞.md')
  const start = await geometry(original)
  await pull(original.locator('.st-head'), start[0] ? -180 : 180, 377)
  const moved = await geometry(original)
  assert.ok(moved[0] !== start[0] && moved[1] > start[1] + 300, JSON.stringify({start, moved}))
  await original.hover()
  await pull(original.locator('[data-dir=se]'), 174, 93)
  const end = await geometry(original)
  assert.ok(end[2] > moved[2] && end[3] > moved[3], JSON.stringify({moved, end}))
  await child.dblclick()
  const nested = tile('file-assets/海岛/朝霞.md')
  await nested.waitFor()
  assert.equal(await nested.locator('.st-title').textContent(), '朝霞')
  await up.click()
  await original.waitFor()
  await wait()
  assert.deepEqual(await geometry(original), end)
  await up.click()
  await directory.waitFor()
  await wait()
  assert.deepEqual(await geometry(directory), home)
  await writeFile(join(folder, '风.md'), '后来放进的文件')
  await page.reload()
  await openTree(page)
  await tree('assets').click()
  await original.waitFor()
  await wait()
  assert.deepEqual(await geometry(original), end)
  assert.equal(await original.locator('.st-title').textContent(), '日出前')
  assert.ok((await geometry(tile('file-assets/风.md')))[1] >= end[1] + end[3])
  assert.equal(await readFile(join(folder, '朝霞.md'), 'utf8'), '近处')
  assert.equal(await readFile(join(folder, '海岛/朝霞.md'), 'utf8'), '远处')
  // New files belong to this directory, including an initially empty child.
  await frame.locator('#empty-add').click()
  await page.locator('.nv-create-item .nv-sticker-kind').click()
  await page.locator('.nv-create-item [data-kind=folder]').click()
  const create = page.locator('.nv-desk-name input')
  await create.fill('备选')
  await create.press('Enter')
  const empty = tile('dir-assets/备选')
  await empty.waitFor()
  await wait()
  await empty.dblclick()
  await frame.locator('#folder-path .crumb-cur').filter({hasText:'备选'}).waitFor()
  await wait()
  assert.equal(await frame.locator('#grid-board .sticker').count(), 0)
  await up.click()
  await original.waitFor()
  await wait()
  assert.deepEqual(await geometry(original), end)

  // Reach beyond the first screen without releasing. Returning from a child
  // keeps the same folder in sight and never substitutes a namesake.
  await Promise.all(Array.from({length:24}, (_,i) => writeFile(join(folder,'海浪'+i+'.md'), '海浪')))
  await page.reload()
  await frame.locator('#folder-path .crumb-cur').filter({hasText:'素材'}).waitFor()
  await child.waitFor()
  await wait()
  assert.equal(await page.locator('.nv-project-row .nv-stree-fold').getAttribute('aria-expanded'),'false',
    '恢复工作位置时保持项目默认折叠')
  await openTree(page)
  await tree('assets').click()
  await child.waitFor()
  await wait()
  const scroller = frame.locator('#stage-wrap')
  const head = await child.locator('.st-head').boundingBox()
  const viewport = await scroller.boundingBox()
  await page.mouse.move(head.x + 80, head.y + 20)
  await page.mouse.down()
  await page.mouse.move(head.x + 80, viewport.y + viewport.height - 5, {steps:16})
  await page.waitForTimeout(720)
  await page.mouse.move(head.x + 80, viewport.y + viewport.height - 175, {steps:9})
  await page.mouse.up()
  await wait()
  const scroll = () => scroller.evaluate(el => el.scrollTop)
  const lower = await scroll()
  assert.ok(lower > 212, 'drag should reach beyond viewport: ' + lower)
  assert.ok((await geometry(child))[1] > viewport.height)
  await child.dblclick()
  await nested.waitFor()
  await wait()
  assert.equal(await scroll(), 0)
  await up.click()
  await child.waitFor()
  await wait()
  assert.ok(Math.abs(await scroll() - lower) < 3, JSON.stringify({lower, returned:await scroll()}))
  assert.ok(await child.evaluate(node => node.classList.contains('is-selected')))
  // Removing the presentation from a nested folder leads to the immediate
  // parent, unless the author has already navigated away during the write.
  const theme = 'assets/备选'
  const promote = async () => {
    const res = await request('noven-workspace/files?root=' + encodeURIComponent(root), { op:'promote_theme', path:theme })
    assert.equal(res.status, 200, await res.text())
    await page.reload()
    await frame.locator('#folder-path .crumb-cur').filter({hasText:'素材'}).waitFor()
    await empty.waitFor()
    await openTree(page)
    await wait()
    await empty.dblclick()
    await frame.locator('#mh-title').filter({hasText:'备选'}).waitFor()
    await frame.locator('#skyline').click({button:'right',position:{x:30,y:56}})
    await page.getByRole('menuitem',{name:'取消主题页',exact:true}).click()
  }
  await promote()
  await original.waitFor()
  assert.equal(await frame.locator('#folder-path .crumb-cur').innerText(), '素材')
  let accept, signal
  const gate = new Promise(resolve => { accept = resolve })
  const started = new Promise(resolve => { signal = resolve })
  await page.route('**/api/noven-workspace/files?*', async route => {
    if (route.request().postDataJSON()?.op === 'demote_theme') {
      signal()
      await gate
    }
    await route.continue()
  })
  await promote()
  await Promise.race([started, page.waitForTimeout(3000).then(() => assert.fail('demotion did not reach the server'))])
  await tree('assets/海岛').click()
  await nested.waitFor()
  const done = page.waitForResponse(res => res.url().includes('/noven-workspace/files?') && res.request().postDataJSON()?.op === 'demote_theme')
  accept()
  assert.equal((await done).status(), 200)
  await wait()
  assert.ok(await nested.isVisible())
  assert.equal(await page.locator('.nv-layout-notice').count(), 0)
  assert.deepEqual(errors, [])
  console.log('文件夹画布的拖动、缩放、名字、跨层返回、原件身份、重开后留白与新增文件通过', {start,end})
} finally {
  await browser.close()
  await data.dispose()
}
