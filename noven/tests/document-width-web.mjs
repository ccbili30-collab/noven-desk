import { openTree } from './open-tree.mjs'
/** Save a real manuscript after changes to its window and to an individual image. */
import assert from 'node:assert/strict'
import { copyFile, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { launchTestBrowser } from './test-browser.mjs'
import { profile } from './support.mjs'

const data = await profile()
const errors = []
let browser, page
const shot = async name => {
  if (process.env.NOVEN_EVIDENCE && page) await page.screenshot({ path: join(process.env.NOVEN_EVIDENCE, name + '.png') })
}
try {
  const { url, projects } = await data.start()
  browser = await launchTestBrowser()
  const size = width => ({ width, height: 920 })
  page = await browser.newPage({ viewport: size(1440) })
  page.setDefaultTimeout(6000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  await page.goto(url)
  await page.locator('.sq-create').click()
  await page.locator('[data-make=create]').click()
  const input = page.locator('.nv-found-name input[name=title]')
  const name = '插图手记'
  await input.fill(name)
  await input.press('Enter')
  await page.frameLocator('.nv-sp-frame').locator('#hall-starter').getByRole('heading', { name }).waitFor()
  const { root } = (await projects()).find(project => project.root.endsWith('/' + name))
  const file = join(root, '插图.md')
  const original = '# 湖畔\n\n风吹过湖面。\n\n![湖畔](lake(1).jpg "w=45%")\n\n![航标](lake(1).jpg "w=23%")\n\n![岸边](lake(1).jpg)\n'
  await copyFile(join(import.meta.dirname, '../assets/lake-at-dawn.jpg'), join(root, 'lake(1).jpg'))
  await writeFile(file, original)
  const examples = join(root, '图示.md')
  const sample = '# 插图示例\n\n`![示例](example.png)`\n\n![原图](lake(1).jpg)\n'
  await writeFile(examples, sample)
  await page.reload()
  await openTree(page)
  const panel = page.locator('.nv-sp-focus-panel')
  const editor = panel.locator('.bn-editor').first()
  const images = editor.locator('img.bn-visual-media')
  const open = async (name = '插图.md', count = 3) => {
    await page.locator(`[data-entry-path="${name}"] .nv-stree-main`).click()
    await images.nth(count - 1).waitFor({ state: 'attached' })
    await images.evaluateAll(nodes => Promise.all(nodes.map(node => node.decode())))
    assert.equal(await editor.getAttribute('contenteditable'), 'true')
  }
  const close = async () => {
    await panel.locator('[data-action=close]').click()
    await panel.waitFor({ state: 'hidden' })
  }
  async function append(text, type = 'heading') {
    await editor.locator(`[data-content-type=${type}]`).first().click()
    await page.keyboard.press('End')
    await page.keyboard.insertText(text)
  }
  const resize = async width => {
    await page.setViewportSize(size(width))
    if (await panel.isVisible()) await panel.evaluate(el => Promise.allSettled(el.getAnimations().map(animation => animation.finished)))
  }
  const column = () => editor.evaluate(element => element.firstElementChild.clientWidth)
  const preview = index => images.nth(index).evaluate(img => img.width)
  const matches = async (index, percent) => {
    const { actual, expected } = await images.nth(index).evaluate((img, ratio) => ({
      actual: img.width,
      expected: img.closest('.bn-editor').firstElementChild.clientWidth * ratio / 100,
    }), percent)
    assert.ok(Math.abs(actual - expected) <= 1, `第 ${index + 1} 张的宽度是 ${actual}，应约为 ${expected}`)
  }
  const dragTo = async (index, pixels) => {
    const image = images.nth(index)
    await image.hover()
    const handle = image.locator('..').locator('.bn-resize-handle').last()
    await handle.hover()
    const rect = await handle.boundingBox()
    const distance = pixels - await preview(index)
    await page.mouse.down()
    await page.mouse.move(rect.x + rect.width / 2 + distance, rect.y + rect.height / 2, { steps: 8 })
    const percent = Math.round(pixels * 100 / await column())
    await page.mouse.up()
    await matches(index, percent)
    return percent
  }
  await open()
  await matches(0, 45)
  await matches(1, 23)
  await shot('打开')
  await resize(930)
  await append('笔记')
  await matches(0, 45)
  await matches(1, 23)
  await shot('收窄后改标题')
  const titled = original.replace('# 湖畔', '# 湖畔笔记')
  const deadline = Date.now() + 5000
  while (Date.now() < deadline && await readFile(file, 'utf8') === original) await wait(50)
  assert.equal(await readFile(file, 'utf8'), titled)
  await close()
  assert.equal(await readFile(file, 'utf8'), titled)

  await resize(1440)
  await open()
  await images.first().click()
  await page.getByRole('button', { name: /切换预览|Toggle preview/i }).click()
  await images.nth(2).waitFor({ state: 'detached' })
  await append('（一）')
  await close()
  const hidden = titled.replace('湖畔笔记', '湖畔笔记（一）')
  assert.equal(await readFile(file, 'utf8'), hidden)

  await open()
  await matches(0, 45)
  const percent = await dragTo(1, 225)
  await matches(0, 45)
  await shot('只拖第二张')
  await resize(930)
  await matches(0, 45)
  await matches(1, percent)
  const narrow = await column()
  await page.locator('.nv-wordmark[data-action=foldSide]').click()
  await page.waitForFunction(width => document.querySelector('.bn-editor').firstElementChild.clientWidth > width, narrow)
  await append('远处有一面帆。', 'paragraph')
  await matches(0, 45)
  await matches(1, percent)
  await page.locator('.nv-wordmark[data-action=expandSide]').click()
  await close()
  const resized = hidden.replace('w=23%', 'w=' + percent + '%').replace('湖面。', '湖面。远处有一面帆。')
  assert.equal(await readFile(file, 'utf8'), resized)
  await open()
  await images.first().hover({ trial: true })
  await shot('重开核对')
  await matches(0, 45)
  await matches(1, percent)
  await resize(1440)
  const normal = await column()
  await panel.locator('.nv-doc-bn').dispatchEvent('wheel', { ctrlKey: true, deltaY: -100 })
  await page.waitForFunction(width => document.querySelector('.bn-editor').firstElementChild.clientWidth > width, normal)
  await matches(0, 45)
  await matches(1, percent)
  await append('续')
  await close()
  const zoomed = resized.replace('（一）', '（一）续')
  assert.equal(await readFile(file, 'utf8'), zoomed)

  await open()
  const wide = await dragTo(1, 280)
  await dragTo(1, 180)
  await resize(930)
  const latest = await dragTo(1, 280)
  assert.notEqual(latest, wide)
  await matches(0, 45)
  await close()
  const dragged = zoomed.replace('w=' + percent + '%', 'w=' + latest + '%')
  assert.equal(await readFile(file, 'utf8'), dragged)

  await resize(1440)
  await open()
  const same = await dragTo(0, 310)
  assert.equal(same, 45)
  await resize(930)
  await images.first().hover()
  await matches(0, 45)
  await images.first().locator('..').locator('.bn-resize-handle').last().click()
  await matches(0, 45)
  await close()
  assert.equal(await readFile(file, 'utf8'), dragged)

  await open()
  const newSize = await dragTo(2, 215)
  await resize(1440)
  await editor.press('ControlOrMeta+z')
  await editor.press('ControlOrMeta+z')
  assert.equal(await images.count(), 3)
  await matches(0, 45)
  await matches(1, latest)
  assert.equal(await preview(2), await column())
  await editor.press('ControlOrMeta+Shift+z')
  await matches(2, newSize)
  await panel.locator('[data-action=source]').click()
  const code = panel.locator('textarea.nv-fp-code-area')
  await page.keyboard.press('ControlOrMeta+z')
  assert.equal(await code.inputValue(), dragged)
  await panel.getByRole('button', { name: '阅读', exact: true }).click()
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await matches(2, newSize)
  await close()
  assert.equal(await readFile(file, 'utf8'), dragged.replace('![岸边](lake(1).jpg)', `![岸边](lake(1).jpg "w=${newSize}%")`))

  await open('图示.md', 1)
  const ratio = await dragTo(0, 320)
  await close()
  assert.equal(await readFile(examples, 'utf8'), sample.replace('lake(1).jpg)', `lake(1).jpg "w=${ratio}%")`))
  await open('图示.md', 1)
  await matches(0, ratio)
  await close()
  assert.deepEqual(errors, [])
  console.log(`只改标题保留 45%、23% 和未设宽度。只拖第二张保存为 ${percent}%。同拖到 280 像素，宽窗为 ${wide}%，窄窗为 ${latest}%。`)
  console.log('开合侧栏、改正文、缩放、切换预览、只点拖柄、自动保存、撤销拖动和重开均通过。代码示例和带括号的图片地址原样保留。')
} catch (error) {
  await shot('失败现场')
  console.error(errors)
  throw error
} finally {
  await browser?.close()
  await data.dispose()
}
