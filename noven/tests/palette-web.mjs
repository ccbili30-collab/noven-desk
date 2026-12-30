/** Exercise theme propagation into the actual child document, including a live preference change. */
import { launchTestBrowser } from './test-browser.mjs'
import { profile } from './support.mjs'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const data = await profile()
const evidence = process.env.NOVEN_EVIDENCE
let page, browser
const shot = async (name) => {
  if (!evidence || !page) return
  await page.waitForTimeout(330)
  await page.screenshot({ path: join(evidence, name + '.png') })
}
const files = await readdir('assets')
const sources = await Promise.all(
  files.filter((n) => /^spatial-.*\.(html|js|css)$/.test(n)).map((n) => readFile('assets/' + n, 'utf8')),
)
const used = [
  ...new Set(sources.flatMap((s) => [...s.matchAll(/var\((--nv-[\w-]+)/g)].map((hit) => hit[1]))),
].filter((name) => !['--nv-attn-deg', '--nv-beam-angle'].includes(name))

try {
  const { url } = await data.start()
  browser = await launchTestBrowser()
  page = await browser.newPage({ viewport: { width: 1280, height: 786 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (item) => {
    if (item.type() === 'error') errors.push(item.text())
  })
  page.setDefaultTimeout(4700)
  await page.goto(url)
  await page.locator('.sq-create').click()
  await page.locator('[data-make=create]').click()
  const input = page.locator('.nv-found-name input[name=title]')
  await input.fill('山海纪')
  await input.press('Enter')
  const frame = page.frameLocator('.nv-sp-frame')
  await frame.locator('#hall-starter').waitFor()
  const root = join(data.home, 'projects', '山海纪')
  await mkdir(join(root, '航行日志'))
  await writeFile(join(root, '航行日志', '第七天.md'), '# 第七天')
  await writeFile(join(root, '序章.md'), '云层在海上展开，光从下面照亮岛屿。')
  await writeFile(join(root, '启动观星台.command'), '#!/bin/sh\necho sky\n')
  await page.reload()
  const tile = frame.locator('.sticker[data-id="file-序章.md"]')
  const play = frame.locator('[data-action=runFile]')
  await play.waitFor()
  await tile.waitFor()
  const reference = await tile.elementHandle()
  const palette = async () => {
    await page.waitForFunction(() => {
      const css = getComputedStyle(document.body)
      const root = document.querySelector('.nv-sp-frame').contentDocument.documentElement
      return ['--nv-accent', '--nv-primary-text', '--nv-dur-scene'].every(
        (k) => css.getPropertyValue(k).trim() === getComputedStyle(root).getPropertyValue(k).trim(),
      )
    })
    return tile.evaluate((el, used) => {
      const win = el.ownerDocument.defaultView
      const css = win.getComputedStyle(el)
      const grab = (k) => css.getPropertyValue(k).trim()
      const header = el.querySelector('.st-title')
      return {
        ink: win.getComputedStyle(header).color,
        theme: el.ownerDocument.documentElement.dataset.theme,
        accent: grab('--nv-accent'),
        empty: used.filter((k) => !grab(k)),
        duration: css.transitionDuration,
        fill: css.backgroundColor,
        visible: el.checkVisibility(),
      }
    }, used)
  }
  await page.waitForTimeout(520)
  const box = await tile.boundingBox()
  const launch = page.locator('.nv-side .nv-launch')
  const daylight = () => launch.evaluate(el => {
    const style = getComputedStyle(el)
    return ['--nv-side-paper','--nv-create-fill','--nv-folder-ink'].map(name => !!style.getPropertyValue(name).trim())
  })
  const initial = await palette()
  assert.deepEqual(await daylight(), [true,true,true])
  assert.notEqual(await launch.evaluate(el => getComputedStyle(el.closest('.nv-split-surface').querySelector('.nv-split-skin')).backgroundColor), 'rgba(0, 0, 0, 0)')
  assert.equal(initial.visible, true)
  assert.equal(initial.theme, 'light')
  assert.deepEqual(initial.empty, [])
  await shot('画布亮色')
  const settings = page.locator('.nv-side-foot [data-action=settings]')
  const modal = page.locator('.nv-window-settings')
  const color = page.locator('.nv-color-input')
  const doorContrast = async (name) => {
    await launch.click()
    const label = page.locator('.nv-header-make .nv-split button').first()
    await label.waitFor()
    const ratio = await label.evaluate(node=>{
      // Canvas decodes both rgb and color(srgb ...), including the actual mixed dark background.
      const canvas = document.createElement('canvas')
      canvas.width=canvas.height=1
      const ctx=canvas.getContext('2d',{willReadFrequently:true})
      const luminance = css=>{
        ctx.fillStyle=css
        ctx.fillRect(0,0,1,1)
        const [r,g,b]=Array.from(ctx.getImageData(0,0,1,1).data,byte=>{
          const value=byte/255
          return value<=0.04045?value/12.92:((value+0.055)/1.055)**2.4
        })
        return r*0.2126+g*0.7152+b*0.0722
      }
      const fg=luminance(getComputedStyle(node).color)
      const bg=luminance(getComputedStyle(node.closest('.nv-split-surface').querySelector('.nv-split-skin')).backgroundColor)
      return (Math.max(fg,bg)+0.05)/(Math.min(fg,bg)+0.05)
    })
    assert.ok(ratio>=4.5, name+' · '+ratio)
    await shot(name)
    await page.keyboard.press('Escape')
    await launch.waitFor()
    await tile.waitFor()
  }
  await settings.click()
  assert.equal(await color.inputValue(),initial.accent.toLowerCase())
  await color.fill('#172f2d')
  await page.locator('html[data-noven-accent=custom]').waitFor()
  await page.keyboard.press('Escape')
  await modal.waitFor({state:'hidden'})
  await doorContrast('自选深绿门卡')
  await settings.click()
  await page.getByText('还原薄荷',{exact:true}).click()
  await page.getByText('暗色视图', { exact: true }).click()
  await page.locator('body[data-ds-dark-theme]').waitFor()
  await page.keyboard.press('Escape')
  await modal.waitFor({ state: 'hidden' })
  const dark = await palette()
  assert.deepEqual(await daylight(), [false,false,false])
  assert.equal(dark.theme, 'dark')
  assert.notEqual(dark.ink, initial.ink)
  assert.notEqual(dark.fill, initial.fill)
  assert.deepEqual(dark.empty, [])
  await shot('画布暗色')
  await doorContrast('暗色门卡')
  await settings.click()
  await color.fill('#9058db')
  await page.locator('html[data-noven-accent=custom]').waitFor()
  await shot('外观-暗色')
  const custom = await palette()
  assert.notEqual(custom.accent, dark.accent)
  await page.keyboard.press('Escape')
  await modal.waitFor({ state: 'hidden' })
  await shot('自定强调色')
  await settings.click()
  await page.getByText('还原薄荷', { exact: true }).click()
  await page.getByText('亮色视图', { exact: true }).click()
  await page.keyboard.press('Escape')
  await modal.waitFor({ state: 'hidden' })
  const restored = await palette()
  assert.deepEqual(await daylight(), [true,true,true])
  assert.equal(restored.accent, initial.accent)
  assert.equal(restored.theme, initial.theme)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const quiet = await palette()
  assert.ok(
    quiet.duration.split(',').every((time) => parseFloat(time) < 0.001),
    quiet.duration,
  )
  assert.equal(await reference.evaluate((el) => el.isConnected), true)
  assert.deepEqual(await tile.boundingBox(), box)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  assert.equal((await palette()).duration, initial.duration)
  await page.reload()
  await tile.waitFor()
  assert.equal((await palette()).accent, initial.accent)
  assert.deepEqual(errors, [])
  console.log(
    'Light, dark, custom, reset, reduced motion, reload and stable tile passed.',
    used.length,
    'properties.',
  )
} catch (error) {
  await shot('配色-检查')
  throw error
} finally {
  await browser?.close()
  await data.dispose()
}
