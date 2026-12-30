/** Exercise the actual, self-contained artifact. No HTTP origin or external assets. */
import { outlines } from '../src/controls/icons/outlines.ts'
import { launchTestBrowser } from './test-browser.mjs'
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { writeFile } from 'node:fs/promises'
const browser = await launchTestBrowser()
const shots = process.env.NOVEN_EVIDENCE
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('requestfailed', (req) => errors.push(req.url().slice(-190)))
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push('Remote asset ' + r.resourceType())
  })
  page.setDefaultTimeout(3800)
  const shot = async (name) => {
    if (!shots) return
    await page.waitForTimeout(280)
    await page.screenshot({ path: join(shots, '实物馆-' + name + '.png') })
  }
  const role = (name, kind = 'button') => page.getByRole(kind, { name, exact: true })
  const click = (name, kind = 'button') => role(name, kind).click()
  await page.goto(process.env.SHOWROOM_URL || pathToFileURL(resolve('.development/showroom/index.html')).href)
  await page
    .locator('.room-squares')
    .waitFor()
    .catch((e) => {
      console.error(errors)
      throw e
    })
  const hasWater = node => node.evaluate(el => {
    const backing = el.closest('.nv-split-surface').querySelector('.nv-split-skin')
    return backing.getClientRects().length > 0 && getComputedStyle(backing,'::after').backgroundImage.includes('data:image/png')
  })
  assert.equal(await hasWater(page.locator('.sq-create')),true)
  await shot('实物')
  const action = (name) => page.locator('[data-action="' + name + '"]')
  await page.locator('.sq-create').hover()
  await page.waitForTimeout(550)
  await shot('开门')
  await page.locator('.sq-create').click()
  await page.getByRole('dialog').waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await action('arrange').click()
  await page.locator('.museum-bars [data-action=undo]').click()
  await action('foldSky').click()
  await action('expandSky').click()
  await action('more').first().click()
  await page.getByRole('menuitem', { name: '刷新' }).waitFor()
  await page.keyboard.press('Escape')
  const field = page.locator('.nv-compose textarea')
  await field.fill('帮我核对这段文字')
  await click('发送')
  await role('停止').waitFor()
  await field.fill('继续检查时间')
  await click('排队')
  await click('停止')
  await click('复位')
  await click('本轮助手')
  await click('可申请修改', 'menuitem')
  await page
    .locator('.nv-agent-choice')
    .getByText(/可申请修改/)
    .waitFor()
  const pending = page.locator('.nv-layout-notice')
  const receipt = page.locator('.nv-undo')
  assert.equal(await pending.innerText(), '排版未保存')
  assert.equal(await receipt.locator('[data-icon=arrow]').count(), 1)
  const retry = role('重试保存排版')
  const copy = role('下载排版副本')
  const undo = role('撤销移动')
  await pending.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  for (const tool of [retry, copy, undo]) {
    const { x, y, width, height } = await tool.boundingBox()
    const symbol = await tool.locator('svg').boundingBox()
    assert.equal(width, 28)
    assert.equal(height, 28)
    assert.equal(x + 14, symbol.x + 8)
    assert.equal(y + 14, symbol.y + 8)
  }
  await shot('结果反馈')
  await page.keyboard.press('Tab')
  await copy.focus()
  await page.getByRole('tooltip').filter({ hasText: '下载排版副本' }).waitFor()
  await page.keyboard.press('Escape')
  const download = page.waitForEvent('download')
  await copy.click()
  assert.equal((await download).suggestedFilename(), '海岸手记-排版示例.json')
  await retry.click()
  await pending.waitFor({ state: 'hidden' })
  await undo.click()
  await receipt.waitFor({ state: 'hidden' })
  await click('重演保存失败')
  await click('重演移动')
  await retry.waitFor()
  await undo.waitFor()
  await click('图标册', 'tab')
  const tiles = page.locator('.museum-tile')
  assert.equal(await tiles.count(), Object.keys(outlines).length)
  const bounds = await tiles.evaluateAll((items) =>
    items.map((item) => {
      const svg = item.querySelector('svg')
      const { x, y, width, height } = svg.getBBox()
      const frame = svg.getBoundingClientRect()
      return {
        name: svg.dataset.icon,
        label: item.innerText,
        x,
        y,
        width,
        height,
        w: frame.width,
        h: frame.height,
      }
    }),
  )
  assert.equal(new Set(bounds.map((item) => item.name)).size, bounds.length)
  for (const entry of bounds) {
    assert.ok(
      entry.x >= 0 &&
        entry.y >= 0 &&
        entry.width >= 0 &&
        entry.height >= 0 &&
        entry.width + entry.height > 0 &&
        entry.x + entry.width <= 16.001 &&
        entry.y + entry.height <= 16.001,
      JSON.stringify(entry),
    )
    assert.equal(entry.w, 16)
    assert.equal(entry.h, 16)
  }
  if (shots) await writeFile(join(shots, '图框.json'), JSON.stringify(bounds, null, 2))
  await shot('图标')
  const filter = role('查找图标', 'searchbox')
  await filter.fill('文件夹')
  await page.locator('.museum-spec').getByText('真实文件夹').waitFor()
  await filter.fill('')
  await click('暗色', 'switch')
  await click('显示点击范围', 'switch')
  await shot('暗色')
  await page.reload()
  await page.locator('.museum-tile').first().waitFor()
  assert.ok(await page.locator('body').evaluate((el) => el.hasAttribute('data-ds-dark-theme')))
  assert.ok(await page.locator('.museum').evaluate((el) => el.hasAttribute('data-guides')))
  await click('尺度与颜色', 'tab')
  await page.waitForFunction(() => document.querySelector('.museum-swatch code')?.innerText?.startsWith('#'))
  await shot('尺度')
  const navigation = page.locator('.museum-nav')
  const launch = navigation.locator('.nv-launch')
  const book = navigation.locator('.nv-stree-root-main')
  const fold = navigation.locator('.nv-project-row .nv-stree-fold')
  const file = navigation.getByRole('button',{name:'灯塔开放时间（修改稿）.md'})
  assert.equal(await hasWater(launch),false)
  await click('暗色','switch')
  await click('显示点击范围','switch')
  assert.equal(await hasWater(launch),true)
  assert.equal(await book.getAttribute('aria-current'),'page')
  const baseline = await launch.boundingBox()
  await shot('导航')
  for (const mode of ['纯色','去色','原色']) {
    await click(mode,'tab')
    assert.equal(await hasWater(launch),mode==='原色')
    assert.deepEqual(await launch.boundingBox(),baseline)
  }
  await fold.click()
  await file.waitFor({state:'hidden'})
  await fold.click()
  await file.click()
  assert.equal(await file.getAttribute('aria-current'),'page')
  await navigation.getByRole('heading',{name:'灯塔开放时间（修改稿）.md'}).waitFor()
  await launch.click()
  await navigation.locator('.nv-split button').first().click()
  await navigation.locator('.nv-split-surface[data-forwarded]:not([data-moving])').waitFor()
  assert.equal(await hasWater(launch),false)
  assert.equal(await hasWater(navigation.locator('.sq-create')),true)
  await navigation.locator('.sq-agent').click()
  assert.equal(await navigation.getByRole('status').innerText(),'配置智能体')
  await book.click()
  assert.equal(await hasWater(launch),true)
  assert.deepEqual(await launch.boundingBox(),baseline)
  for (const width of [780, 1100, 1440]) {
    await page.setViewportSize({ width, height: 640 })
    for (const tab of ['操作实物', '图标册', '尺度与颜色']) {
      await click(tab, 'tab')
      assert.ok(
        await page.evaluate(() => document.body.scrollWidth <= innerWidth),
        'content clips at ' + width + tab,
      )
      if (tab === '操作实物')
        assert.ok(await page.locator('.room-squares').evaluate((el) => el.scrollWidth <= el.clientWidth))
    }
  }
  assert.deepEqual(errors, [])
  console.log(bounds.length, 'icons, real controls, composition, geometry and offline checks passed.')
} finally {
  await browser.close()
}
