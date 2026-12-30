/** Verify the actual write and the screen independently, without a fixed delay. */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const path = '.noven/spatial-layout.json'
const layoutRequest = req => {
  const url = new URL(req.url())
  return url.pathname.endsWith('/api/noven-doc') && url.searchParams.get('path') === path
}
const layoutWrite = (req, text) => req.method() === 'POST' && layoutRequest(req) && req.postDataJSON().content.includes(text)

export async function acknowledgedLayout(page, text, submit) {
  const [reply] = await Promise.all([
    page.waitForResponse(res => layoutWrite(res.request(), text)),
    submit(),
  ])
  assert.ok(reply.ok())
  assert.equal((await reply.json()).ok, true)
}

export async function controlLayoutWrites(page, root, shot) {
  const file = join(root, path)
  const readLayout = () => readFile(file, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  const notice = page.locator('.nv-layout-notice')
  const retry = notice.getByRole('button', { name: '重试保存排版' })
  const backup = notice.getByRole('button', { name: '下载排版副本' })
  const create = page.frameLocator('.nv-sp-frame').locator('#empty-add')
  const label = notice.locator('.nv-layout-status')
  let fail = true, badRead = false, held, writes = 0, rejected = 0
  await page.route('**/api/noven-doc?*', route => {
    const req = route.request()
    if (!layoutRequest(req)) return route.continue()
    if (req.method() === 'GET' && badRead) return route.fulfill({ status: 200, json: {} })
    if (req.method() !== 'POST') return route.continue()
    writes++
    if (held && layoutWrite(req, held.text)) {
      const { resolve } = held
      held = undefined
      return resolve(route)
    }
    if (fail) {
      rejected++
      return route.fulfill({ status: 200, contentType: 'application/json', body: 'incomplete' })
    }
    return route.continue()
  })
  async function stillPending() {
    assert.ok(await label.isVisible(), 'a read is not a write receipt')
    assert.equal(await label.innerText(), '排版未保存')
    assert.equal(await retry.isDisabled(), true)
    assert.equal(await retry.getAttribute('aria-busy'), 'true')
    assert.ok(await backup.isEnabled())
    assert.ok(await page.locator('.nv-sp-frame').evaluate(frame => frame.inert))
  }
  async function incompleteRead() {
    const count = writes
    badRead = true
    try {
      await Promise.all([
        page.waitForResponse(res => layoutRequest(res.request()) && res.request().method() === 'GET'),
        retry.click(),
      ])
      await notice.locator('[data-action=retryLayout]:enabled').waitFor()
      assert.equal(writes, count, 'a missing read payload is not an empty baseline')
      assert.ok(await backup.isEnabled())
      assert.ok(await create.isDisabled())
    } finally {
      badRead = false
    }
  }
  async function retryLayout(text, { reject = false, revisit } = {}) {
    fail = false
    const before = await readLayout()
    const detail = await label.getAttribute('aria-label')
    const count = writes
    const pause = Promise.withResolvers()
    held = { text, resolve: pause.resolve }
    const [request] = await Promise.all([page.waitForRequest(req => layoutWrite(req, text)), retry.click()])
    const route = await pause.promise
    try {
      await stillPending()
      assert.equal(await label.getAttribute('aria-label'), detail)
      assert.ok(await create.isDisabled())
      await shot(text.endsWith('.md') ? '笔记排版写入中' : '网页排版写入中')
      const [copy] = await Promise.all([page.waitForEvent('download'), backup.click()])
      assert.ok(JSON.stringify(JSON.parse(await readFile(await copy.path(), 'utf8'))).includes(text))
      assert.ok(await notice.getByRole('button', { name: '改用磁盘排版' }).isDisabled())
      assert.equal(await readLayout(), before)
      if (revisit) {
        await revisit()
        await retry.waitFor()
        await stillPending()
      }
      assert.equal(writes, count + 1)
      if (reject) {
        rejected++
        await route.fulfill({ status: 200, json: { ok: false } })
        await notice.locator('[data-action=retryLayout]:enabled').waitFor()
        assert.equal(await label.getAttribute('aria-label'), detail)
        assert.ok(await backup.isEnabled())
        assert.ok(await create.isDisabled())
        assert.equal(await readLayout(), before)
        await shot('重试失败仍可保存')
        return
      }
      // Let the real host save and notify other views. Delay only the acknowledgement.
      const response = await route.fetch()
      assert.ok(response.ok())
      assert.equal((await response.json()).ok, true)
      assert.ok((await readLayout()).includes(text))
      await stillPending()
      await route.fulfill({ response })
    } catch (error) {
      await route.abort().catch(() => {})
      throw error
    }
    assert.equal((await (await request.response()).json()).ok, true)
    await retry.waitFor({ state: 'hidden' })
    await page.frameLocator('.nv-sp-frame').locator('#empty-add:enabled').waitFor({state:'attached'})
    assert.equal(await page.locator('.nv-sp-frame').evaluate(frame => frame.inert), false)
    assert.equal(writes, count + 1)
  }
  return {
    file, retryLayout, incompleteRead, interrupt: () => { fail = true },
    get rejected() { return rejected },
    get writes() { return writes },
  }
}
