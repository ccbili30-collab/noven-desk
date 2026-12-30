import { openTree } from './open-tree.mjs'
/** A real folder has the same meaning from the tree, the board and a drawer. */
import { launchTestBrowser } from './test-browser.mjs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises'
import { profile } from './support.mjs'

const data = await profile()
let browser, page
const shot = async (name) => {
  if (process.env.NOVEN_EVIDENCE && page)
    await page.screenshot({ path: join(process.env.NOVEN_EVIDENCE, name + '.png') })
}
try {
  const { url, request } = await data.start()
  browser = await launchTestBrowser()
  page = await browser.newPage({ viewport: { width: 1460, height: 886 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text())
  })
  page.setDefaultTimeout(4100)
  await page.clock.install()
  await page.goto(url)
  await page.locator('.sq-create').click()
  await page.locator('[data-make=create]').click()
  const input = page.locator('.nv-found-name input[name=title]')
  await input.fill('海风')
  await input.press('Enter')
  const frame = page.frameLocator('.nv-sp-frame')
  await frame.locator('#hall-starter').waitFor()
  const root = join(data.home, 'projects', '海风')
  const file = '一封信.md'
  const fromDrawer = '港口/另一封信.md'
  await mkdir(join(root, '章节/笔记'), { recursive: true })
  await mkdir(join(root, '港口'))
  for (const name of [file, fromDrawer, '章节/引言.md'])
    await writeFile(join(root, name), '# ' + name + '\n\n海上的日子。')
  const r = await request('noven-workspace/files?root=' + encodeURIComponent(root), {
    op: 'promote_theme',
    path: '章节',
  })
  assert.equal(r.status, 200)
  const tile = (id) => frame.locator('.sticker[data-id="' + id + '"]:not(.morph-out)')
  const room = tile('dir-章节')
  const wait = (ms) => page.waitForTimeout(ms)
  const undo = page.getByRole('button', { name: '撤销移动' })
  for (const origin of ['文件树', '桌面', '抽屉']) {
    await page.reload()
    await openTree(page)
    await room.waitFor()
    const drawer = origin === '抽屉'
    const name = drawer ? fromDrawer : file
    const path = join(root, name)
    const target = join(root, '章节', name.split('/').at(-1))
    const inode = (await stat(path)).ino
    await wait(460)
    const loc = await room.boundingBox()
    const dest = { x: loc.x + loc.width / 2, y: loc.y + loc.height / 2 }
    if (drawer) {
      await tile('dir-港口').locator('.st-body').dblclick({modifiers:['Alt']})
      await frame.locator('#folder-drawer-bg.open').waitFor()
      await wait(360)
    }
    const item = drawer
      ? frame.locator('.fd-item').filter({ hasText: '另一封信' })
      : origin === '文件树'
        ? page.locator('[data-entry-path="' + file + '"] .nv-stree-main')
        : tile('file-' + file)
    const box = await item.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    if (drawer) await page.mouse.move(1400, 690, { steps: 22 })
    await page.mouse.move(dest.x, dest.y, { steps: 25 })
    await wait(220)
    const label = (origin === '文件树' ? page : frame).locator('.nv-drop-label')
    assert.equal(await label.count(), 1, origin)
    assert.equal(await label.innerText(), '移到 章节')
    assert.equal(await room.evaluate((el) => el.classList.contains('folder-drop-hot')), true)
    assert.ok(await room.evaluate((el) => {
      const doc = el.ownerDocument
      const border = (node) => doc.defaultView.getComputedStyle(node).borderColor
      return [...doc.querySelectorAll('.sticker.is-selected')].every((node) => node === el || border(node) !== border(el))
    }), origin + '只标记接收方')
    assert.ok(existsSync(path) && !existsSync(target))
    await shot(origin + '移入主题前')
    await page.mouse.up()
    await undo.waitFor()
    assert.equal(await label.count(), 0)
    assert.equal(existsSync(path), false)
    assert.equal((await stat(target)).ino, inode)
    assert.equal(await readFile(target, 'utf8'), '# ' + name + '\n\n海上的日子。')
    await undo.click()
    await undo.waitFor({ state: 'hidden' })
    assert.equal(existsSync(target), false)
    assert.equal((await stat(path)).ino, inode)
    console.log(origin, '→ 章节 → undo: same original')
  }
  // One move can cross the embedded desk in one frame. No intermediate events,
  // hover delay, or pause before release should be needed.
  const fileRow = path => page.locator('[data-entry-path="' + path + '"] .nv-stree-main')
  const centre = async (el) => {
    const box = await el.boundingBox()
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  const pick = async (el, point, steps = 1) => {
    const start = await centre(el)
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(point.x, point.y, { steps })
  }
  const original = tile('file-' + file)
  const path = join(root, file)
  const inode = (await stat(path)).ino
  const target = join(root, '港口', file)
  await page.reload()
  await openTree(page)
  await original.waitFor()
  await wait(500)
  const treeFolder = fileRow('港口')
  const centreOfFolder = await centre(treeFolder)
  await pick(original, centreOfFolder, 21)
  await page.locator('.nv-drop-label[data-zone=tree]').waitFor()
  assert.equal(await page.locator('.nv-drop-label').innerText(), '移到 港口')
  assert.equal(await treeFolder.evaluate(el=>el.closest('.nv-stree-row').classList.contains('folder-drop-hot')), true)
  assert.ok(existsSync(path) && !existsSync(target))
  await shot('移到文件树目录前')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await page.locator('.nv-drop-label').waitFor({state:'hidden'})
  assert.ok(existsSync(path) && !existsSync(target))
  await wait(480)
  await pick(original, centreOfFolder)
  await page.mouse.up()
  await undo.waitFor()
  assert.equal(existsSync(path), false)
  assert.equal((await stat(target)).ino, inode)
  await undo.click()
  await undo.waitFor({ state: 'hidden' })
  await original.waitFor()
  await wait(490)
  assert.equal((await stat(path)).ino, inode)
  await pick(original, await centre(fileRow(file)))
  await page.mouse.up()
  await page.locator('.nv-stree-aux-item[data-entry-path="' + file + '"]').waitFor()
  await original.waitFor({state:'hidden'})
  assert.ok(await fileRow(file).isVisible())
  assert.equal((await stat(path)).ino, inode)
  const point = {x:923, y:630}
  await pick(fileRow(file), point)
  await page.mouse.up()
  await original.waitFor()
  const checkLanding = async () => {
    await wait(480)
    const rect = await original.boundingBox()
    assert.ok(rect.x <= point.x && point.x <= rect.x + rect.width &&
      rect.y <= point.y && point.y <= rect.y + rect.height, JSON.stringify({rect,point}))
    assert.equal((await stat(path)).ino, inode)
    assert.equal(await frame.locator('.sticker[data-id^=portal-]').count(), 0)
  }
  await checkLanding()
  await pick(fileRow(file), point)
  await page.mouse.up()
  await checkLanding()
  await page.reload()
  await openTree(page)
  await original.waitFor()
  await checkLanding()
  console.log('画布 → 树内文件夹 → 撤销，画布 → 树 → 原件落点')

  // Drop before the next animation frame. The last pointer location,
  // not the last rendered preview, owns the operation.
  const fastDrop = async (source, destination) => {
    const hit = await centre(destination)
    const now = await page.evaluate(()=>Date.now())
    await page.clock.pauseAt(new Date(now + 400))
    await pick(source, hit)
    await page.mouse.up()
    await page.clock.resume()
  }
  await room.dblclick()
  const tab = frame.locator('.capsule[data-cap-id="dir-章节/笔记"]')
  const note = tile('file-章节/引言.md')
  await tab.waitFor()
  await note.waitFor()
  await wait(490)
  await fastDrop(note, tab)
  await wait(490)
  await tab.click()
  await frame.locator('.sticker:not(.morph-out)[data-id^="portal-"]').filter({hasText:'引言'}).waitFor()
  assert.ok(existsSync(join(root,'章节/引言.md')) && !existsSync(join(root,'章节/笔记/引言.md')))
  await page.locator('.nv-project-row .nv-stree-root-main').click()
  await original.waitFor()
  await wait(490)
  await fastDrop(original, frame.locator('#trash-btn'))
  const trash=page.locator('.nv-stree-trash-zone')
  await trash.getByText('废纸篓 (1)',{exact:true}).waitFor()
  assert.equal(existsSync(path),false)
  await trash.locator('.nv-stree-root-main').click()
  await trash.getByRole('button',{name:'恢复 一封信.md'}).click()
  await original.waitFor()
  assert.equal((await stat(path)).ino, inode)
  console.log('快拖到工作台与废纸篓，原件和还原位置无误')

  // An inactive conversation history must not pass a drop through to the
  // directory underneath, even if the pointer never leaves the desktop.
  await page.getByRole('button',{name:'打开助手',exact:true}).click()
  await page.getByRole('button',{name:'对话选项',exact:true}).click()
  await page.getByRole('menuitem',{name:'浮在画布上',exact:true}).click()
  const chat = page.locator('.nv-chat')
  await chat.locator('.nv-thread-title').click()
  await chat.locator('.nv-chat-list').waitFor()
  const head = chat.locator(':scope > header')
  const start = await centre(head)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(370,40,{steps:16})
  await page.mouse.up()
  await wait(380)
  const blocked = await centre(room)
  const from = await centre(original)
  assert.ok(await page.evaluate(({x,y})=>!!document.elementFromPoint(x,y)?.closest('.nv-chat'),blocked), 'the list covers a real directory')
  assert.ok(await page.evaluate(({x,y})=>!!document.elementFromPoint(x,y)?.matches('.nv-sp-frame'),from), 'the original is exposed')
  await pick(original,blocked,12)
  await page.mouse.up()
  await wait(570)
  assert.equal((await stat(path)).ino, inode)
  assert.equal(existsSync(join(root,'章节',file)),false)
  assert.equal(await page.locator('.nv-air-sticker').count(),0)
  assert.deepEqual(await centre(original),from)
  console.log('对话列表不会把原件移进后面的文件夹')
  assert.deepEqual(errors, [])
} catch (error) {
  await shot('落点检查')
  throw error
} finally {
  await browser?.close()
  await data.dispose()
}
