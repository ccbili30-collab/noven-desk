/** Physical reference. Sample real pointer motion, including intermediate frames, in one disposable project. */
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { launchTestBrowser } from './test-browser.mjs'
import { profile } from './support.mjs'

const output = process.env.NOVEN_EVIDENCE
const trace = {}
const data = await profile()
let browser
try {
  const { url } = await data.start()
  if (output) await mkdir(output, { recursive: true })
  browser = await launchTestBrowser()
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(6500)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  const item = (selector) => page.locator(selector)
  const frame = page.frameLocator('.nv-sp-frame')
  const wait = (ms) => page.waitForTimeout(ms)
  const photo = async (name) => {
    if (output) await page.screenshot({ path: join(output, name + '.png') })
  }
  async function follow(element, mode, action, duration = 900) {
    await element.evaluate(
      (el, { mode, duration }) => {
        const samples = []
        const rect = (node) => {
          const { x, y, width, height } = node.getBoundingClientRect()
          return [x, y, width, height].map((n) => Math.round(n * 100) / 100)
        }
        el.motionSamples = samples
        const start = performance.now()
        function record() {
          const elapsed = Math.round(performance.now() - start)
          const sample = { elapsed, box: rect(el) }
          if (mode === 'door') {
            sample.angle = parseFloat(el.style.getPropertyValue('--angle'))
            sample.room = rect(el.querySelector('.door-room-svg'))
          } else if (mode === 'lamp') {
            sample.y = Number(el.querySelector('[data-tip]').getAttribute('cy'))
            sample.light = Number(getComputedStyle(el.querySelector('.lamp-light')).opacity)
          } else if (mode === 'deal') {
            sample.card = rect(el.querySelector('.hs-card'))
            sample.above = el.dataset.onTop
          }
          samples.push(sample)
          if (elapsed < duration) requestAnimationFrame(record)
        }
        record()
      },
      { mode, duration },
    )
    await action()
    await wait(duration + 55)
    const positions = await element.evaluate((el) => el.motionSamples)
    trace[mode] = positions
    return positions
  }
  await page.goto(url)
  await item('.sq-create').waitFor()
  await page.evaluate(() => document.fonts.ready)
  await wait(400)
  await photo('入口')
  const door = item('.sq-create'),
    lamp = item('.sq-agent')
  const hinge = await follow(door, 'door', () => door.hover(), 1100)
  assert.equal(hinge[0].angle, 12)
  assert.equal(hinge.at(-1).angle, 74)
  assert.ok(hinge.some((x) => x.angle > 19 && x.angle < 70))
  for (const [i, row] of hinge.entries()) {
    assert.deepEqual(row.room, hinge[0].room)
    assert.ok(row.angle >= hinge[Math.max(0, i - 1)].angle)
  }
  await photo('推门')
  const cord = await follow(lamp, 'lamp', () => lamp.hover(), 500)
  assert.equal(cord[0].y, 65)
  assert.ok(cord.some((x) => x.y > 65 && x.y < 73))
  assert.equal(cord.at(-1).y, 73)
  assert.equal(cord.at(-1).light, 1)
  for (const [i, row] of cord.entries()) {
    assert.deepEqual(row.box, cord[0].box)
    assert.ok(row.y >= cord[Math.max(0, i - 1)].y && row.light >= cord[Math.max(0, i - 1)].light)
  }
  await photo('点灯')
  await door.click()
  await item('[data-make=create]').click()
  const input = item('.nv-found-name input[name=title]')
  const project = '潮汐来信'
  await input.fill(project)
  await input.press('Enter')
  const cards = frame.locator('.hs-fan button')
  await cards.first().waitFor()
  await page.mouse.move(10, 10)
  for (const width of [1440, 1090, 934, 780]) {
    await page.setViewportSize({ width, height: width === 780 ? 560 : 900 })
    await wait(970)
    trace[width] = await cards.evaluateAll((els) =>
      els.map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect()
        return { x, y, width, height, blank: el.dataset.hsAct === "blank" }
      }),
    )
    await photo('大厅' + width)
  }
  for (const width of [1440,1090,934,780]) {
    const [blank,...choices]=trace[width]
    assert.equal(blank.blank,true)
    assert.equal(choices.length,6)
    assert.ok(choices.every(x=>x.width*x.height < blank.width*blank.height))
    for(const item of trace[width]){
      assert.ok(item.x>=0 && item.x+item.width<=width)
      assert.ok(item.width>56 && item.height>56)
    }
  }
  const card = cards.nth(1)
  const label = await card.locator('strong').boundingBox()
  const deal = await follow(
    card,
    'deal',
    () => page.mouse.move(label.x + label.width / 2, label.y + label.height / 2),
    705,
  )
  assert.ok(deal.every((r) => Math.abs(r.box[0] - deal[0].box[0]) < 1 && Math.abs(r.box[1] - deal[0].box[1]) < 1))
  assert.ok(Math.min(...deal.map((r) => r.card[1])) < deal[0].card[1] - 3)
  await card.locator('.hs-preview span').first().waitFor()
  await photo('预览')
  await page.mouse.move(30, 30)
  await card.locator('.hs-preview').waitFor({ state:'detached' })
  await card.hover()
  await wait(90)
  await page.mouse.move(30, 30)
  await wait(470)
  assert.equal(await card.locator('.hs-preview').count(),0)
  assert.equal(await card.getAttribute('data-on-top'),null)
  await page.setViewportSize({ width: 1440, height: 900 })
  const root = join(data.home, 'projects', project)
  for (const [name, text] of Object.entries({
    '世界观/灯塔.md': '# 灯塔\n\n离海很近，入夜后亮起薄荷色的光。',
    '世界观/港口.md': '# 港口\n\n今日潮高 2.1 米。',
    '人物/李遥.md': '# 李遥\n\n一个灯塔看守人。',
    '人物/白露.md': '# 白露\n\n她知道信是谁写的。',
    '章节/第一章.md': '# 第一章\n\n海风掠过白色木门。',
    '章节/第二章.md': '# 第二章\n\n返航。',
    '序章.md': '# 序章\n\n雾从海面散开，港口的灯塔还亮着。天还没亮，一封没有署名的信被送到了码头。',
    '节奏.md': '# 节奏\n\n潮湿的早晨\n\n拆信\n\n入灯塔',
  })) {
    await mkdir(join(root, name, '..'), { recursive: true })
    await writeFile(join(root, name), text)
  }
  await page.reload()
  const tile = frame.locator('[data-id="file-序章.md"]')
  await tile.waitFor()
  await wait(720)
  await photo('项目')
  const box = await tile.boundingBox()
  const [x, y] = [box.x + box.width * 0.45, box.y + box.height * 0.46]
  const dest = Math.min(860, y + 2 * box.height + 50)
  const slide = await follow(
    tile,
    'slide',
    async () => {
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x, dest, { steps: 16 })
      await page.mouse.up()
    },
    1250,
  )
  await photo('贴纸落下')
  assert.ok(slide.at(-1).box[1] > slide[0].box[1] + 50)
  await page.reload()
  await tile.waitFor()
  await wait(600)
  const restored = await tile.boundingBox()
  assert.ok(Math.abs(restored.y - box.y - slide.at(-1).box[1] + slide[0].box[1]) < 2)
  assert.deepEqual(errors, [])
  console.log(
    'Physical routes',
    Object.fromEntries([1440, 1090, 934, 780].map((w) => [w, trace[w].map((x) => x.blank ? 'B' : 'P').join('')])),
  )
} finally {
  await browser?.close()
  await data.dispose()
  if (output) await writeFile(join(output, 'motion.json'), JSON.stringify(trace))
}
