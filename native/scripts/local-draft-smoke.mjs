// Exercise the host reload request and loss of this test's own child process with storage exhausted.
import assert from 'node:assert/strict'
import { writeFileSync, readFileSync, readdirSync, renameSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { studioPid } from './product-smoke.mjs'

export function requestReload(instance) {
  return instance.evaluate(
      ({ ipcMain, BrowserWindow }) =>
        new Promise((res, rej) => {
          const wc = BrowserWindow.getAllWindows()[0].webContents
          const stop = setTimeout(() => {
            ipcMain.off('app:native-unload-prepared', read)
            rej(new Error('wait for restart'))
          }, 10000)
          const read = (event, reply) => {
            if (event.sender !== wc) return
            clearTimeout(stop)
            ipcMain.off('app:native-unload-prepared', read)
            res(reply.ok)
          }
          ipcMain.on('app:native-unload-prepared', read)
          wc.emit('devtools-reload-page')
        })
    )
}

export async function exerciseDrafts(instance, page, studio, interrupt) {
  page.setDefaultTimeout(11000)
  const B = (p, name) => p.getByRole('button', { name, exact: true })
  const snap = async (name, ms = 160) => {
    await delay(ms)
    if (process.env.NOVEN_CAPTURE_DIR)
      await page.screenshot({
        path: join(process.env.NOVEN_CAPTURE_DIR, name + '.png'),
        scale: 'css'
      })
  }
  await studio.locator('.nv-side-foot [data-action=settings]').click()
  const auto = page.locator('[data-studio-preferences]').getByRole('switch').first()
  await auto.waitFor()
  if (await auto.isChecked()) await auto.click()
  await delay(350)
  assert.equal(await auto.isChecked(), false)
  await B(page.locator('[data-settings-sidebar]'), '回到画布').click()
  await studio.locator('.sq-create:visible').first().click()
  await studio.locator('[data-make=create]').first().click()
  const name = studio.locator('.nv-found-name input[name=title]').first()
  await name.fill('季风')
  await name.press('Enter')
  await page.locator('[data-native-chat-prompt-editor=true]:visible').last().waitFor()
  const current = studio.locator('section[data-project][data-here=true]').first()
  const filename = join(await current.getAttribute('data-project'), '未寄出的信.md')
  const original = '# 留在这里\n\n原文。\n'
  writeFileSync(filename, original)
  await current.locator('.nv-threads-title [data-action=expand]').click()
  await studio.locator('[data-entry-path*="未寄出"] .nv-stree-main').first().click()
  const doc = studio.locator('.bn-editor[contenteditable=true]').first()
  await doc.waitFor()
  await delay(450)
  const insert = async (word) => {
    await doc.locator('h1').first().click()
    await page.keyboard.press('End')
    await page.keyboard.insertText(word)
    await delay(620)
  }
  const fillStorage = () =>
    doc.evaluate(() => {
      const put = IDBObjectStore.prototype.put,
        store = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, v) {
        if (key.includes('document-draft')) throw new DOMException('No room', 'QuotaExceededError')
        return store.call(this, key, v)
      }
      IDBObjectStore.prototype.put = function (...args) {
        if (JSON.stringify(args).includes('document-draft'))
          throw new DOMException('No room', 'QuotaExceededError')
        return put.apply(this, args)
      }
      window.enableDraftWrites = () => {
        Storage.prototype.setItem = store
        IDBObjectStore.prototype.put = put
      }
    })
  const restoreStorage = () => doc.evaluate(() => window.enableDraftWrites?.())
  try {
    await fillStorage()
    const word = '窗边最后一行'
    await insert(word)

    await snap('空间不足时的草稿')
    assert.equal(await requestReload(instance), false)
    await snap('重载已取消')
    assert((await doc.innerText()).includes(word))
    assert.equal(readFileSync(filename, 'utf8'), original)

    const origin = await doc.evaluate(() => location.origin)
    const interrupted = await studioPid(instance)
    interrupt(origin)
    process.kill(interrupted, 'SIGTERM')
    await page.locator('[data-canvas-interrupted]').waitFor({ timeout: 8500 })
    await snap('服务中断仍能复制')
    assert((await doc.innerText()).includes(word))
    const selection = await doc.evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      const sel = getSelection()
      sel.removeAllRanges()
      sel.addRange(range)
      return sel.toString()
    })
    assert(selection.includes(word))
    assert.equal(readFileSync(filename, 'utf8'), original)

    const disconnect = page.locator('[data-canvas-interrupted]')
    await disconnect.locator('button').click()
    await page.locator('[data-local-draft-recovery]').getByText('保留画布').click()
    assert((await doc.innerText()).includes(word))
    await restoreStorage()
    await disconnect.locator('button').click()
    await disconnect.waitFor({ state: 'hidden' })
    await doc.waitFor({ timeout: 18000 })
    await snap('恢复空间后重连', 740)

    assert((await doc.innerText()).includes(word))
    assert.equal(readFileSync(filename, 'utf8'), original)
    assert.notEqual(await studioPid(instance), interrupted)
    interrupt(null)
    await fillStorage()
    const more = '也留住这一句'
    await insert(more)
    assert.equal(await requestReload(instance), false)
    await restoreStorage()
    const went = page.waitForEvent('domcontentloaded', { timeout: 10000 })
    assert.equal(await requestReload(instance), true)
    await went
    await doc.waitFor({ timeout: 20000 })
    await doc.filter({ hasText: more }).waitFor()
    assert((await doc.innerText()).includes(word))
    assert.equal(readFileSync(filename, 'utf8'), original)
    await snap('重新载入时未保存的修改')

    // Replace the path while its editor is closed. The project must retain a route to the old draft.
    const pane = studio.locator('.nv-sp-focus-panel')
    await pane.locator('[data-action=close]').click()
    await pane.waitFor({ state: 'hidden' })
    const replacement = '# 寄给秋天\n\n同名的新信。\n'
    writeFileSync(filename + '.new', replacement)
    renameSync(filename + '.new', filename)
    const directory = dirname(filename)
    const existing = new Set(readdirSync(directory))
    const reloaded = page.waitForEvent('domcontentloaded', { timeout: 10000 })
    assert.equal(await requestReload(instance), true)
    await reloaded
    await studio.frameLocator('iframe.nv-sp-frame').locator('#spoke [data-action=more]').click()
    await studio.getByRole('menuitem', { name: /找回草稿.*未寄出的信/ }).click()
    await pane.getByRole('alert').filter({ hasText: '不会覆盖同名新文件' }).waitFor()
    assert.equal(await pane.locator('[data-action=save]').count(), 0)
    await snap('同名新信与原稿')
    await pane.getByRole('button', { name: '另存副本' }).click()
    await pane.getByText(/副本已保存/).waitFor()
    const copies = readdirSync(directory).filter(file => file.endsWith('.md') && !existing.has(file))
    assert.equal(copies.length, 1)
    const copy = readFileSync(join(directory, copies[0]), 'utf8')
    assert(copy.includes(word) && copy.includes(more) && copy.includes('原文。'))
    assert.equal(readFileSync(filename, 'utf8'), replacement)
    await snap('文稿另存副本后')
  } finally {
    interrupt(null)
    if (await doc.count()) await restoreStorage()
  }
}
