import { openTree } from './open-tree.mjs'
/** Real folder tree changes, drawer acknowledgement, and all-or-nothing selection at the bin. */
import assert from 'node:assert/strict'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { launchTestBrowser } from './test-browser.mjs'
import { profile } from './support.mjs'

const data = await profile()
let browser, page
const shot = async (name) => {
  if (!page || !process.env.NOVEN_EVIDENCE) return
  await page.waitForTimeout(280)
  await page.screenshot({ path: join(process.env.NOVEN_EVIDENCE, name + '.png') })
}
try {
  const { url, projects } = await data.start()
  browser = await launchTestBrowser()
  page = await browser.newPage({ viewport: { width: 1320, height: 846 } })
  page.setDefaultTimeout(4700)
  const errors = [],
    posts = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error' && !e.text().includes('409')) errors.push(e.text())
  })
  page.on('request', (r) => {
    if (r.url().includes('/api/noven-spatial/trash') && r.method() === 'POST' && r.postDataJSON()?.op === 'trash')
      posts.push(r.postDataJSON())
  })
  const frame = page.frameLocator('.nv-sp-frame')
  const tree = (path) => page.locator('[data-entry-path="' + path + '"]')
  const select = (path) =>
    tree(path)
      .locator('.nv-stree-main')
      .click({ modifiers: ['Meta'] })
  const fold = (path) => tree(path).locator('.nv-stree-fold').click()
  const selected = page.locator('.nv-stree-row.is-selected')
  const bin = page.locator('.nv-stree-trash-zone')
  const hoverBin = async (path) => {
    const row = tree(path).locator('.nv-stree-main')
    await row.scrollIntoViewIfNeeded()
    const first = await row.boundingBox(),
      end = await bin.boundingBox()
    await page.mouse.move(first.x + 32, first.y + 13)
    await page.mouse.down()
    await page.mouse.move(end.x + 52, end.y + 15, { steps: 16 })
    return page.locator('.nv-drop-label[data-zone=tree-trash]')
  }
  await page.goto(url)
  await page.locator('.sq-create').click()
  await page.locator('[data-make=create]').click()
  const field = page.locator('.nv-found-name input[name=title]')
  await field.fill('晨雾')
  await field.press('Enter')
  await frame.locator('#hall-starter').waitFor()
  const { root } = (await projects()).find((p) => p.root.endsWith('/晨雾'))
  await mkdir(join(root, '港口/灯塔'), { recursive: true })
  await mkdir(join(root, '相簿'))
  await mkdir(join(root, '样本'))
  const samples = new Map([
    ['航线.csv', 'table'],
    ['航线.txt', 'file'],
    ['控制.py', 'code'],
    ['工具.html', 'code'],
  ])
  for (const path of samples.keys()) await writeFile(join(root, '样本', path), '14')
  const doc = '港口/灯塔/日记.md'
  await writeFile(join(root, doc), '晴，风小。')
  await page.reload()
  await openTree(page)
  const entry = frame.locator('.sticker[data-id="dir-港口"]')
  await entry.waitFor()

  // Just expanding a tree branch must subscribe, even without entering a canvas or editor.
  await fold('港口')
  await fold('港口/灯塔')
  await tree(doc).waitFor()
  const added = '港口/灯塔/夜班.md'
  await writeFile(join(root, added), '夜晚。')
  await tree(added).waitFor()
  await rm(join(root, added))
  await tree(added).waitFor({ state: 'hidden' })
  await shot('展开目录实时更新')

  await entry.dblclick({ modifiers: ['Alt'] })
  const title = frame.locator('#fd-title')
  await title.waitFor()
  const rename = async (name) => {
    await title.dblclick()
    await title.fill(name)
    const response = page.waitForResponse(
      (r) =>
        r.url().includes('/api/noven-workspace/files') &&
        r.request().method() === 'POST' &&
        r.request().postDataJSON().op === 'rename',
    )
    await title.press('Enter')
    return (await response).status()
  }
  assert.equal(await rename('相簿'), 409)
  await shot('抽屉重名')
  assert.equal(await title.textContent(), '港口')
  assert.ok(existsSync(join(root, doc)))
  assert.equal(await rename('渡口'), 200)
  await tree('渡口').waitFor()
  await frame.locator('#folder-drawer-bg.open #fd-title').filter({ hasText: '渡口' }).waitFor()
  await page.keyboard.press('Escape')
  await page.reload()
  await openTree(page)
  const file = '渡口/灯塔/日记.md'
  await fold('渡口')
  await fold('渡口/灯塔')
  await select(file)
  await select('渡口/灯塔')
  assert.equal(await selected.count(), 2)
  // One held folder, no second submission for its child. Nothing is deselected on a rejected request.
  const preview = await hoverBin(file)
  await preview.waitFor()
  assert.equal(await preview.locator('.nv-air-batch').count(), 0)
  assert.match(await preview.innerText(), /灯塔/)
  const deny = async (route) => {
    if (route.request().method() === 'POST' && route.request().postDataJSON().op === 'trash')
      return route.fulfill({ status: 409, json: { error: 'selectionChanged' } })
    return route.continue()
  }
  await page.route('**/api/noven-spatial/trash*', deny)
  await page.mouse.up()
  await page.waitForFunction(() => !!document.querySelector('.nv-undo'))
  assert.equal(await selected.count(), 2)
  assert.equal(await readFile(join(root, file), 'utf8'), '晴，风小。')
  await page.unroute('**/api/noven-spatial/trash*', deny)
  await (await hoverBin('渡口/灯塔')).waitFor()
  await shot('文件夹和内页同时选中')
  await page.mouse.up()
  await bin.getByText('废纸篓 (1)', { exact: true }).waitFor()
  assert.equal(posts.length, 2)
  for (const post of posts) assert.deepEqual(post.paths, ['渡口/灯塔'])
  assert.equal(existsSync(join(root, file)), false)
  // The bin receipt arrives before the directory refresh clears its departed rows.
  await tree('渡口/灯塔').waitFor({ state: 'detached' })
  assert.equal(await selected.count(), 0)
  await bin.locator('.nv-stree-root-main').click()
  await bin.getByRole('button', { name: '恢复 灯塔' }).click()
  await bin.getByText('废纸篓', { exact: true }).waitFor()
  assert.equal(await readFile(join(root, file), 'utf8'), '晴，风小。')

  await mkdir(join(root, '稿件'))
  await Promise.all(
    Array.from({ length: 101 }, (_, i) =>
      writeFile(join(root, '稿件/' + String(i).padStart(3, '0') + '.md'), '草稿'),
    ),
  )
  await page.reload()
  await openTree(page)
  await fold('稿件')
  await select('稿件/000.md')
  await tree('稿件/100.md')
    .locator('.nv-stree-main')
    .click({ modifiers: ['Shift'] })
  assert.equal(await selected.count(), 101)
  const warning = await hoverBin('稿件/100.md')
  await warning.getByText(/100/).waitFor()
  await page.mouse.up()
  await page.waitForTimeout(420)
  assert.equal(posts.length, 2)
  assert.equal(await selected.count(), 101)
  await fold('稿件')
  await fold('样本')
  const samplesTile = frame.locator('.sticker[data-id="dir-样本"]')
  const emptyTile = frame.locator('.sticker[data-id="dir-相簿"]')
  assert.equal(await emptyTile.locator('.fc-empty svg[data-icon=folder]').count(), 1)
  assert.equal(await emptyTile.locator('.fc-empty').innerText(), '')
  assert.equal(await samplesTile.locator('.fc-tray svg[data-icon=folder]').count(), 1)
  assert.equal(await samplesTile.locator('.fc-cell').count(), 0)
  await samplesTile.dblclick({ modifiers: ['Alt'] })
  const drawer = frame.locator('#folder-drawer-bg.open')
  await drawer.waitFor()
  for (const [path, icon] of samples) {
    const display = path === '工具.html' ? '工具' : path
    assert.equal(await drawer.locator('.fd-item[title="样本/' + path + '"] .fd-label').innerText(), display)
    for (const item of [
      tree('样本/' + path).locator('.nv-stree-ic'),
      drawer.locator('.fd-item[title="样本/' + path + '"]'),
    ]) {
      assert.equal(await item.locator('svg').first().getAttribute('data-icon'), icon, path)
    }
  }
  await shot('同一份文件图标')

  // Search understands both names. The tree keeps the original and the desk keeps the caption.
  const path = '样本/assets'
  const other = '相簿/assets'
  const leaf = path + '/星空.md'
  await mkdir(join(root, path))
  await mkdir(join(root, other))
  await writeFile(join(root, leaf), '未改动的原稿')
  await page.reload()
  await openTree(page)
  await samplesTile.waitFor()
  await page.locator('.nv-project-row').hover()
  await page.locator('.nv-project-row [data-action=more]').click()
  await page.getByRole('menuitem',{name:/搜索文件名或路径/}).click()
  const search = page.locator('.nv-stree-search-in')
  const hit = tree(path).locator('.nv-stree-main')
  for (const query of ['素材', 'assets']) {
    await search.fill(query)
    await hit.waitFor()
    assert.equal(await hit.textContent(), 'assets · 样本')
    assert.equal(await hit.getAttribute('title'), path)
  }
  const box = await hit.boundingBox()
  await page.mouse.move(box.x + 36, box.y + 12)
  await page.mouse.down()
  await page.mouse.move(985, 735, { steps: 14 })
  await page.locator('.nv-drop-label').waitFor()
  await page.mouse.up()
  const alias = frame.locator('.sticker[data-id^="portal-"] .st-title').filter({ hasText: /^素材$/u })
  await alias.waitFor()
  await shot('中文查找与树中原名')
  await page.waitForTimeout(450)
  await page.reload()
  await openTree(page)
  await alias.waitFor()
  const match = (name, kind = 'item') => page.locator('[data-entry-path="' + name + '"][data-canvas-match="' + kind + '"]')
  const connected = (name) => tree(name).evaluate(el => el.closest('[data-connected]').dataset.connected)
  await fold('相簿')
  await select(other)
  await alias.click()
  await match('样本', 'inside').waitFor()
  assert.equal(await tree(path).count(), 0)
  await fold('样本')
  await match(path).waitFor()
  assert.equal(await tree(path).locator('.nv-tree-caption').textContent(), 'assets')
  assert.equal(await selected.getAttribute('data-entry-path'), other)
  assert.equal(await match(other).count(), 0)
  assert.equal(await connected(path), 'true')
  assert.equal(await connected(other), 'false')
  await shot('画布高亮原件与树多选独立')

  const board = frame.locator('#grid-board')
  const blank = await board.evaluate(el => {
    const rect = el.getBoundingClientRect()
    for (let y = 8; y < rect.height; y += 20) {
      for (let x = 8; x < rect.width; x += 20) {
        if (el.ownerDocument.elementFromPoint(rect.left + x, rect.top + y) === el) return { x, y }
      }
    }
    throw new Error('没有找到画布空隙')
  })
  await board.click({ position: blank })
  await page.locator('[data-canvas-match]').waitFor({ state: 'detached' })
  assert.equal(await selected.getAttribute('data-entry-path'), other)
  assert.equal(await connected(path), 'true')

  // A nested folder is a desk of its own. Its direct stickers, not the open folder, own the lines.
  await tree(path).locator('.nv-stree-main').click()
  const manuscript = frame.locator('.sticker[data-id="file-' + leaf + '"]')
  await manuscript.locator('.st-head').click()
  await match(leaf).waitFor()
  assert.equal(await tree(path).locator('.nv-stree-main').getAttribute('aria-current'), 'page')
  assert.equal(await connected(path), 'false')
  assert.equal(await connected(leaf), 'true')
  assert.equal(await connected('样本'), 'false')
  await shot('深层画布只连在场贴纸')
  assert.equal(await readFile(join(root, leaf), 'utf8'), '未改动的原稿')
  assert.equal(existsSync(join(root, 'assets')), false)
  assert.deepEqual(errors, [])
  console.log('深层目录同步、抽屉改名回执、嵌套选择、回收失败保留选区、上限与还原通过。')
} catch (e) {
  await shot('文件树核对')
  throw e
} finally {
  await browser?.close()
  await data.dispose()
}
