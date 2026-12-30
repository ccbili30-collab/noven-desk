import { launchTestBrowser } from './test-browser.mjs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { profile } from './support.mjs'
import { engineeringWindow } from './engineering-window.mjs'

const data = await profile()
let browser
try {
  const { url } = await data.start()
  browser = await launchTestBrowser()
  const wide = { width: 1440, height: 900 }
  const page = await browser.newPage({ viewport: wide })
  page.setDefaultTimeout(6000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  page.on('response', async reply => {
    if (reply.status() >= 400) {
      const op = reply.request().postDataJSON()?.op
      console.error('Request failed', new URL(reply.url()).pathname, op, reply.status(), await reply.text().catch(() => ''))
    }
  })
  const screen = async name => {
    if (process.env.NOVEN_EVIDENCE) await page.screenshot({ path: join(process.env.NOVEN_EVIDENCE, name + '.png') })
  }
  try {
    await page.goto(url)
    await engineeringWindow(page, data, async name => {
      await screen(name)
      await page.setViewportSize({ width: 780, height: 560 })
      await page.waitForFunction(() => !document.querySelector('.nv-window').getAnimations().some(a => a.playState === 'running'))
      const panel = page.locator('.nv-engineering')
      assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight))
      await screen(name + '-narrow')
      await page.setViewportSize(wide)
    })
    assert.deepEqual(errors, [])
    console.log('Engineering window passed')
  } catch (error) {
    await screen('failure')
    if (errors.length) console.error(errors)
    throw error
  }
} finally {
  await browser?.close()
  await data.dispose()
}
