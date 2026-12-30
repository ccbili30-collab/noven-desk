import {entryAction} from './entry-menu.mjs'
/** Exercise the real desktop projection. Only disposable files are run or edited. */
import { launchTestBrowser } from './test-browser.mjs'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { profile } from './support.mjs'

const data = await profile()
let browser, page
const evidence = process.env.NOVEN_EVIDENCE
const wide = { width: 1440, height: 900 }
async function eventually(test) {
  for (let i = 0; i < 80; i++) {
    if (await test()) return
    await page.waitForTimeout(100)
  }
  assert.fail('expected a file change')
}
// Wait for stable geometry even when no evidence directory was requested.
async function settle(page, tile) {
  await page.evaluate(() =>
    Promise.allSettled(
      document
        .getAnimations()
        .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime))
        .map((a) => a.finished),
    ),
  )
  await tile.evaluate(async (el) => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
    for (let i = 0; i < 8; i++) {
      await frame()
      const pending = document
        .getAnimations()
        .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime))
      if (!pending.length && i) break
      await Promise.allSettled(pending.map((a) => a.finished))
    }
    if (!el.isConnected) throw new Error('sticker detached during layout')
  })
}
async function shot(name) {
  if (!evidence) return
  await page.waitForTimeout(420)
  await page.screenshot({ path: join(evidence, name + '.png') })
}
try {
  const { url, request } = await data.start()
  browser = await launchTestBrowser()
  page = await browser.newPage({ viewport: wide })
  page.setDefaultTimeout(7500)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  await page.goto(url)
  const name = '星图实验室'
  const room = '观星手册'
  const frame = page.frameLocator('.nv-sp-frame')
  await page.locator('.nv-start').getByRole('button', { name: '新建项目' }).click()
  await page.locator('[data-make=create]').click()
  const input = page.locator('.nv-found-name input[name=title]')
  await input.fill(name)
  await input.press('Enter')
  await frame.locator('#hall-starter').getByRole('heading', { name }).waitFor()
  const root = join(data.home, 'projects', name)
  const response = await request('noven-workspace/files?root=' + encodeURIComponent(root), {
    op: 'create_theme',
    path: room,
    title: room,
    spokes: ['手记', '插图', '笔记'],
    exclusive: true,
  })
  assert.equal(response.status, 200, await response.text())
  const script = '启动观星台.command'
  const source = '#!/bin/sh\nprintf "ready\\n" > running.txt\nnode src/sky.mjs\n'
  const files = {
    [script]: source,
    'package.json': JSON.stringify(
      { name: 'starmap', scripts: { dev: 'node src/sky.mjs', test: 'node --check src/sky.mjs' } },
      null,
      2,
    ),
    'README.md':
      '# 星图实验室\n\n一份可以在浏览器里打开的星空地图。沿着月份找星座，记录一次夜晚的观察。\n\n## 使用\n\n启动观星台，打开本地预览。',
    'src/sky.mjs':
      'import {writeFileSync} from "node:fs"\nimport {createServer} from "node:http"\nconst server = createServer((req,res)=>res.end("Starmap"))\n' +
      'server.listen(0,"127.0.0.1",()=>{writeFileSync("started.txt",String(process.pid));console.log("http://127.0.0.1:"+server.address().port+"/sky")})\n',
    '素材/画稿.webp': await readFile(join(import.meta.dirname, '../assets/cat-on-goose.webp')),
    '素材/星等表.csv': '名称,视星等\n织女星,0.03\n',
    '观测计划.md': '# 冬夜观测\n\n猎户座 · 天狼星 · 冬季大三角\n\n- 天气和月相\n- 观测地点\n- 望远镜校准',
    '设计/色彩.md': '# 色彩\n\n依据恒星的光谱类型确定颜色。',
    [room + '/手记/整理目录.sh']: '#!/bin/sh\nprintf "ok" > receipt.txt\n',
    [room + '/手记/说明.md']: '# 观星手册\n\n每个月一张星图。按照日期整理草稿，最后导出目录。',
    [room + '/手记/第一章.md']: '# 找到北极星\n\n从北斗七星的斗口开始，向外延伸约五倍。',
    [room + '/手记/第二章.md']: '# 夏季大三角\n\n织女星、牛郎星和天津四。',
    [room + '/手记/观测记录/日期.txt']: '十二月十七日',
  }
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true })
    await writeFile(join(root, path), content)
  }
  await page.reload()
  const file = (path) => frame.locator('[data-id="file-' + path + '"]')
  const launch = file(script)
  await launch.waitFor()

  assert.ok(!existsSync(join(root, 'running.txt')))
  const start = launch.getByRole('button', { name: '启动', exact: true })
  await start.waitFor()
  await page.mouse.move(35, 30)
  await frame.getByRole('button', { name: '整理桌面', exact: true }).waitFor()
  await settle(page, launch)
  const inspectActions = async (tile) => {
    const controls = await tile.locator('.nv-launch button, .nv-launch-edit').evaluateAll((nodes) =>
      nodes.map((node) => {
        const r = node.getBoundingClientRect()
        const reach = node.ownerDocument.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
        return [node.dataset.action, r.width, r.height, node.contains(reach), node.getAttribute('aria-label')]
      }),
    )
    assert.ok(controls.length >= 2)
    for (const [name, w, h, hit, text] of controls) {
      assert.ok(name && w >= 24 && h >= 24 && hit && text, JSON.stringify(controls))
    }
  }
  await inspectActions(launch)
  assert.equal((await launch.locator('.nv-launch').innerText()).trim(), '')
  const artwork = frame.locator('[data-id="dir-素材"]')
  const cover = artwork.locator('.fc-cover img')
  await cover.evaluate(img => img.decode())
  assert.equal(await cover.evaluate(img => getComputedStyle(img).objectFit), 'contain')
  assert.equal(await artwork.locator('.fc-glyph svg[data-icon=folder]').isVisible(), true)
  assert.ok(await artwork.evaluate(el => el.querySelector('.st-head').getBoundingClientRect().top >= el.querySelector('.fc-cover').getBoundingClientRect().bottom))
  await shot('home')
  await start.hover()
  const hint = page.getByRole('tooltip').getByText('启动', { exact: true })
  await hint.waitFor()
  const a = await start.boundingBox()
  const b = await hint.boundingBox()
  assert.ok(Math.abs(a.x + a.width / 2 - b.x - b.width / 2) < 3)
  await page.mouse.move(35, 30)
  await hint.waitFor({ state: 'hidden' })
  const drawer = frame.locator('#folder-drawer-bg.open')
  await frame.locator('[data-id="dir-设计"] .st-body').dblclick({modifiers:['Alt']})
  await drawer.locator('.fd-item').filter({ hasText: '色彩' }).waitFor()
  assert.equal(await drawer.locator('.fd-drawer').getAttribute('data-folder-path'), '设计')
  await shot('folder-drawer')
  await drawer.click({ position: { x: 10, y: 110 } })
  await drawer.waitFor({ state: 'hidden' })
  const first = await launch.boundingBox()
  assert.ok(first.y < 130)
  await page.setViewportSize({ width: 850, height: 650 })
  await settle(page, launch)
  await inspectActions(launch)
  const corner = async (tile) => {
    const shape = await tile.boundingBox()
    const left = await tile.locator('[data-action=runFile],[data-action=stopFile]').boundingBox()
    assert.ok(left && left.x - shape.x <= 24 && left.x - shape.x >= 6, JSON.stringify({ left, shape }))
    return left
  }
  await corner(launch)
  const manifestTile = file('package.json')
  await corner(manifestTile)
  assert.equal(await manifestTile.locator('select').evaluate((el) => el.selectedOptions[0].label), 'dev')
  await page.mouse.move(30, 30)
  await page.waitForTimeout(200)
  await shot('narrow-home')
  const caption = frame.locator('[data-id="dir-src"] .st-title')
  assert.equal(await caption.innerText(), '源代码')
  assert.equal(await caption.getAttribute('title'), 'src')
  assert.ok(await caption.evaluate((node) => node.clientWidth >= node.scrollWidth), 'the folder purpose fits')
  await page.setViewportSize(wide)
  await settle(page, launch)
  await eventually(async () => Math.abs((await launch.boundingBox()).width - first.width) < 2)
  const arrange = frame.getByRole('button', { name: '整理桌面', exact: true })
  const undo = frame.getByRole('button', { name: '撤销整理', exact: true })
  // Drag the first entry down into an empty row, never into a real folder.
  await page.mouse.move(first.x + 155, first.y + 55)
  await page.mouse.down()
  await page.mouse.move(first.x + 155, first.y + first.height * 4 + 10, { steps: 18 })
  await page.mouse.up()
  await eventually(async () => (await launch.boundingBox()).y > 670)
  await page.waitForTimeout(480)
  await arrange.click({ button: 'right' })
  const undoMove = page.getByRole('menuitem', { name: '撤销移动', exact: true })
  await undoMove.waitFor()
  assert.equal(await page.getByRole('menuitem', { name: '撤销整理', exact: true }).count(), 0)
  await page.keyboard.press('Escape')
  await page.reload()
  await start.waitFor()
  await eventually(async () => (await launch.boundingBox()).y > 670)
  await arrange.click()
  await undo.waitFor()
  await eventually(async () => Math.abs((await launch.boundingBox()).y - first.y) < 3)
  await undo.click()
  await eventually(async () => (await launch.boundingBox()).y > 670)
  await arrange.click()
  await eventually(async () => Math.abs((await launch.boundingBox()).y - first.y) < 3)
  await settle(page,launch)
  const resting = await corner(launch)
  await start.click()
  const confirm = page.getByRole('button', { name: '确认运行' })
  await confirm.waitFor()
  await shot('run')
  assert.ok(!existsSync(join(root, 'running.txt')))
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await confirm.waitFor({ state: 'hidden' })
  assert.ok(!existsSync(join(root, 'running.txt')))
  await start.click()
  await confirm.click()
  const stop = launch.getByRole('button', { name: '停止' })
  await stop.waitFor()
  await launch.locator('.nv-launch[data-state=running]').waitFor()
  const preview = launch.getByRole('button', { name: '打开预览' })
  await preview.waitFor()
  await page.mouse.move(30, 30)
  await inspectActions(launch)
  await settle(page,launch)
  const active = await corner(launch)
  assert.ok(Math.abs(active.x - resting.x) < 1 && Math.abs(active.y - resting.y) < 1,JSON.stringify({resting,active}))
  await shot('running')
  await page.setViewportSize({ width: 850, height: 650 })
  await settle(page, launch)
  await inspectActions(launch)
  await corner(launch)
  await shot('窄屏启动贴纸')
  await page.setViewportSize(wide)
  await settle(page, launch)
  const [web] = await Promise.all([page.context().waitForEvent('page'), preview.click()])
  assert.equal(await web.locator('body').textContent(), 'Starmap')
  assert.equal(new URL(web.url()).pathname, '/sky')
  await web.close()
  assert.equal(await readFile(join(root, 'running.txt'), 'utf8'), 'ready\n')
  await launch.getByRole('button', { name: '查看运行记录' }).click()
  await page.locator('.nv-engineering').waitFor()
  await shot('output')
  await page.locator('.nv-engine-toggle').click()
  await stop.click()
  await launch.locator('.nv-launch[data-state=stopped]').waitFor()
  await launch.getByRole('button', { name: '编辑原件' }).click()
  await shot('editing')
  const editor = page.locator('textarea:visible').last()
  assert.equal(await editor.inputValue(), source)
  const edited = source.replace('ready', 'steady')
  await editor.fill(edited)
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await eventually(async () => (await readFile(join(root, script), 'utf8')) === edited)
  await page.keyboard.press('Escape')
  await editor.waitFor({ state: 'hidden' })
  await start.click()
  await confirm.click()
  await eventually(async () => (await readFile(join(root, 'running.txt'), 'utf8')) === 'steady\n')
  await stop.click()
  await launch.locator('.nv-launch[data-state=stopped]').waitFor()
  const previous = await readFile(join(root, 'started.txt'), 'utf8')
  const pkg = file('package.json')
  await pkg.getByRole('button', { name: '启动' }).click()
  await confirm.click()
  await pkg.locator('.nv-launch[data-state=running]').waitFor()
  // npm is already running when its child hasn't yet read the script definition.
  // Do not remove the command until the new server has bound its own port.
  await eventually(
    async () =>
      Number(await readFile(join(root, 'started.txt'), 'utf8')) > 0 &&
      (await readFile(join(root, 'started.txt'), 'utf8')) !== previous,
  )
  await pkg.getByRole('button', { name: '打开预览' }).waitFor()
  await pkg.getByRole('button', { name: '编辑原件' }).click()
  const manifest = JSON.parse(await editor.inputValue())
  delete manifest.scripts.dev
  await editor.fill(JSON.stringify(manifest, null, 2))
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await eventually(async () => !JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).scripts.dev)
  await page.keyboard.press('Escape')
  await editor.waitFor({ state: 'hidden' })
  await page.reload()
  await pkg
    .getByRole('button', { name: '停止' })
    .waitFor()
    .catch(async (error) => {
      console.error('After reopening the running manifest', errors, await pkg.allTextContents())
      await shot('manifest-status')
      throw error
    })
  assert.equal(await pkg.locator('.nv-launch-info').innerText(), 'dev')
  await pkg.getByRole('button', { name: '停止' }).click()
  await pkg.getByRole('combobox').selectOption({ label: '运行测试 · test' })
  await pkg.getByRole('button', { name: '运行测试' }).click()
  await confirm.click()
  await pkg
    .getByRole('button', { name: /查看运行记录.*已完成/ })
    .locator('[data-icon=completedRun]')
    .waitFor()
  await frame.locator('[data-id="dir-' + room + '"]').dblclick()
  const action = file(room + '/手记/整理目录.sh').getByRole('button', { name: '启动' })
  await action.waitFor()
  await page.mouse.move(25, 26)
  await shot('theme')
  await page.setViewportSize({ width: 850, height: 650 })
  await shot('narrow-theme')
  await page.setViewportSize(wide)
  await action.click()
  await confirm.click()
  await file(room + '/手记/整理目录.sh')
    .getByRole('button', { name: /查看运行记录.*已完成/ })
    .locator('[data-icon=completedRun]')
    .waitFor()
  assert.equal(await readFile(join(root, room, '手记', 'receipt.txt'), 'utf8'), 'ok')
  await file(room + '/手记/整理目录.sh')
    .getByRole('button', { name: '查看运行记录' })
    .click()
  const retry = page.getByRole('button', { name: '重新运行' })
  await retry.waitFor()
  const sent = page.waitForRequest(
    (r) => r.url().endsWith('/api/engineering') && ['launch', 'start'].includes(r.postDataJSON()?.op),
  )
  await retry.click()
  const retryBody = (await sent).postDataJSON()
  assert.equal(retryBody.op, 'launch')
  assert.equal(retryBody.path, room + '/手记/整理目录.sh')
  assert.ok(retryBody.stamp)
  await page.locator('.nv-engine-runs [data-state=succeeded]').waitFor()
  assert.equal(await readFile(join(root, room, '手记', 'receipt.txt'), 'utf8'), 'ok')
  await page.locator('.nv-engine-toggle').click()
  await page.locator('[data-entry-path="' + script + '"]').click({ button: 'right' })
  await (await entryAction(page,'复制与链接','在当前桌面创建链接贴纸')).click()
  const linked = frame.locator('.sticker[data-source-path="' + script + '"]:not(.morph-out)')
  await linked.getByRole('button', { name: '启动', exact: true }).waitFor()
  const linkId = await linked.getAttribute('data-id')
  assert.ok(linkId)
  assert.notEqual(linkId, 'file-' + script)
  await linked.getByRole('button', { name: '编辑原件' }).click()
  assert.equal(await editor.inputValue(), edited)
  await page.keyboard.press('Escape')
  await editor.waitFor({ state: 'hidden' })
  await linked.getByRole('button', { name: '启动', exact: true }).waitFor()
  assert.equal(await linked.getAttribute('data-id'), linkId, 'closing a shortcut editor must stay in the room')
  assert.ok(await action.isVisible())
  await linked.getByRole('button', { name: '启动', exact: true }).click()
  await confirm.click()
  await linked.getByRole('button', { name: '打开预览' }).waitFor()
  await page.mouse.move(30, 28)
  await shot('theme-link')
  assert.ok(await action.isVisible())
  assert.equal(await linked.getAttribute('data-id'), linkId)
  await linked.getByRole('button', { name: '停止' }).click()
  await linked.locator('.nv-launch[data-state=stopped]').waitFor()
  assert.equal(await readFile(join(root, script), 'utf8'), edited)
  assert.equal(existsSync(join(root, room, '手记', script)), false)
  // A real folder outside this room must travel intact, without changing the current room.
  const design = page.locator('.nv-stree [data-entry-path="设计"]')
  const trash = page.locator('.nv-stree-trash-zone')
  const bin = join(root, '.noven', 'trash')
  const content = files['设计/色彩.md']
  async function discardDesign() {
    await design.hover()
    await design.getByRole('button', { name: '更多' }).click()
    await page.getByRole('menuitem', { name: '丢弃到废纸篓' }).click()
    await trash.getByText('废纸篓 (1)', { exact: true }).waitFor()
    assert.ok(!existsSync(join(root, '设计')))
    const { items } = JSON.parse(await readFile(join(bin, 'index.json'), 'utf8'))
    assert.equal(items.length, 1)
    assert.equal(items[0].originPath, '设计')
    const held = join(bin, items[0].id, '设计', '色彩.md')
    assert.equal(await readFile(held, 'utf8'), content)
    return held
  }
  const held = await discardDesign()
  await trash.locator('.nv-stree-root-main').click()
  await trash.locator('.nv-stree-leaf').hover()
  await trash.getByRole('button', { name: '更多', exact: true }).click()
  await page.getByRole('menuitem', { name: '恢复' }).waitFor()
  const purge = page.getByRole('menuitem', { name: /彻底删除/ })
  await purge.waitFor()
  await page.waitForTimeout(210)
  await shot('folder-in-trash')
  await purge.click()
  const caution = page.getByRole('dialog', { name: '彻底删除' })
  await caution.getByText(/设计/).waitFor()
  assert.equal(await caution.evaluate((el) => el.ownerDocument.activeElement.textContent.trim()), '取消')
  await page.keyboard.press('Enter')
  await caution.waitFor({ state: 'hidden' })
  assert.ok(existsSync(held))
  await frame.locator('#spoke [data-action=more]').click()
  await page.getByRole('menuitem', { name: '废纸篓', exact: true }).click()
  const tray = frame.locator('#trash-board')
  const tile = tray.locator('.tb-tile')
  const startRestore = async () => {
    const row = await tile.boundingBox(),
      rect = await tray.boundingBox()
    const point = { x: row.x + 20, y: row.y + row.height / 2 }
    await page.mouse.move(point.x, point.y)
    await page.mouse.down()
    await page.mouse.move(rect.x - 88, point.y + 50, { steps: 11 })
    await page.waitForTimeout(280)
    assert.ok(existsSync(held), 'restoring before release moves real files')
    await frame.locator('.tb-return').waitFor()
    return point
  }
  const pos = await startRestore()
  await shot('松开前可取消恢复')
  await page.mouse.move(pos.x, pos.y, { steps: 9 })
  await page.mouse.up()
  await frame.locator('.tb-return').waitFor({ state: 'hidden' })
  assert.ok(existsSync(held))
  await startRestore()
  await page.keyboard.press('Escape')
  await frame.locator('.tb-return').waitFor({ state: 'hidden' })
  await page.mouse.up()
  assert.ok(existsSync(held))
  await tile.getByRole('button', { name: '更多' }).click()
  await purge.waitFor()
  await page.waitForTimeout(220)
  await shot('桌面废纸篓')
  await page.getByRole('menuitem', { name: '恢复' }).press('Escape')
  await startRestore()
  await page.mouse.up()
  await tile.waitFor({ state: 'hidden' })
  await tray.locator('#trash-head [data-action=close]').click()
  await design.waitFor()
  assert.equal(await readFile(join(root, '设计', '色彩.md'), 'utf8'), content)
  assert.ok(!existsSync(held))
  const sidebarHeld = await discardDesign()
  await trash.getByText('设计', { exact: true }).click()
  await page.waitForTimeout(270)
  assert.ok(existsSync(sidebarHeld), 'a single press on a name must not edit the filesystem')
  await trash.getByRole('button', { name: '恢复 设计' }).click()
  await design.waitFor()
  assert.ok(!existsSync(sidebarHeld))
  const discarded = await discardDesign()
  await trash.locator('.nv-stree-root-row').hover()
  await trash.getByRole('button', { name: '清空', exact: true }).click()
  const warning = page.getByRole('dialog', { name: '清空废纸篓' })
  await warning.getByText(/设计/).waitFor()
  assert.ok(existsSync(discarded))
  await warning.getByRole('button', { name: '取消' }).press('Enter')
  await warning.waitFor({ state: 'hidden' })
  assert.ok(existsSync(discarded))
  await trash.locator('.nv-stree-root-row').hover()
  await trash.getByRole('button', { name: '清空', exact: true }).click()
  await warning.getByRole('button', { name: '彻底删除' }).click()
  await trash.getByText('废纸篓', { exact: true }).waitFor()
  assert.ok(!existsSync(discarded))
  assert.ok(!existsSync(join(root, '设计')))
  assert.ok(await action.isVisible())
  assert.equal(await readFile(join(root, script), 'utf8'), edited)
  console.log('Folder drawer, physical move to project trash, exact restore and empty passed.')
  assert.deepEqual(errors, [])
  console.log(
    'Project and room launchers, editor, linked script, rearrange, reload, undo, review, preview and rerun passed. No console errors.',
  )
} catch (error) {
  if (page) await shot('desk-failure').catch(() => {})
  throw error
} finally {
  await browser?.close()
  await data.dispose()
}
