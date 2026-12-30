import { openTree } from './open-tree.mjs'
/** Only a successful read can say that the bin is empty. Confirm exactly the named original. */
import { launchTestBrowser } from './test-browser.mjs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { profile } from './support.mjs'

const data = await profile()
let browser, page
const shot = async (name) => {
  if (page && process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, name + '.png') })
}
try {
  const { url, request, projects } = await data.start()
  browser = await launchTestBrowser()
  page = await browser.newPage({ viewport: { width: 1240, height: 820 } })
  page.setDefaultTimeout(4500)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text())
  })
  await page.goto(url)
  await page.locator('.sq-create').click()
  await page.locator('[data-make=create]').click()
  const name = page.locator('.nv-found-name input[name=title]')
  await name.fill('潮汐')
  await name.press('Enter')
  const frame = page.frameLocator('.nv-sp-frame')
  await frame.locator('#hall-starter').waitFor()
  const { root } = (await projects()).find((p) => p.root.endsWith('/潮汐'))
  await mkdir(join(root, '.noven'), { recursive: true })
  const file = join(root, '.noven/spatial-layout.json')
  const entries = ['风向', '海浪'].map((title, i) => ({
    id: 'web-' + i,
    entityKind: 'web.url',
    url: 'https://example.org/' + i,
    title,
    col: i * 6,
    row: 0,
    w: 6,
    h: 4,
  }))
  await writeFile(
    file,
    JSON.stringify({
      ['noven.sp3:ws:' + root]: { layout: { 'workspace-board': entries } },
      'noven.sp3.faces': { 'web-0': { label: '海图' }, 'web-1': { label: '浪高' } },
    }),
  )
  const trash = async (body) => {
    const response = await request('noven-spatial/trash', { ...body, projectDir: root })
    const data = await response.json()
    assert.equal(response.ok, true, JSON.stringify(data))
    return data
  }
  for (const site of entries) await trash({ op: 'trashWeb', id: site.id })
  await writeFile(join(root, '信.md'), '原件')
  const list = await (await request('noven-workspace/files?root=' + encodeURIComponent(root))).json()
  const id = list.entries.find((row) => row.path === '信.md').fileId
  await trash({ op: 'trash', paths: ['信.md'], fileIds: [id] })
  await writeFile(join(root, '信.md'), '新稿')
  await page.reload()
  await openTree(page)
  const bin = page.locator('.nv-stree-trash-zone')
  const head = bin.locator('.nv-stree-root-main')
  await bin.getByText('废纸篓 (3)', { exact: true }).waitFor()
  await head.click()
  const restore = bin.getByRole('button', { name: '恢复 信.md' })
  await restore.click()
  await bin.getByText('废纸篓 (2)', { exact: true }).waitFor()
  assert.equal(await readFile(join(root, '信 (2).md'), 'utf8'), '原件')
  assert.equal(await readFile(join(root, '信.md'), 'utf8'), '新稿')
  await page.locator('.nv-undo-text').getByText('信 (2).md', { exact: true }).waitFor()
  await frame.locator('.sticker[data-id="file-信 (2).md"]').waitFor()
  await page.mouse.move(450,360)
  await page.waitForTimeout(420)
  await shot('同名还原')
  const open = async () => {
    await frame.locator('#spoke [data-action=more]').click()
    await page.getByRole('menuitem', { name: '废纸篓', exact: true }).click()
  }
  await open()
  const tray = frame.locator('#trash-board.open')
  await tray.waitFor()
  const site = tray.locator('.tb-tile').filter({ hasText: '海图' })
  await site.getByRole('button', { name: '更多' }).click()
  await page.getByRole('menuitem', { name: /彻底删除/ }).click()
  const confirm = page.getByRole('dialog', { name: '彻底删除' })
  await confirm.getByText(/海图/).waitFor()
  assert.doesNotMatch(await confirm.innerText(), /workspace-board|dir-|浪高/)
  await page.waitForTimeout(300)
  assert.equal(await page.locator('.nv-undo').isVisible(),false)
  await shot('网页贴纸删除前')
  await confirm.getByRole('button', { name: '彻底删除', exact: true }).click()
  await site.waitFor({ state: 'hidden' })
  await bin.getByText('废纸篓 (1)', { exact: true }).waitFor()
  const book = JSON.parse(await readFile(file, 'utf8'))['noven.sp3.faces']
  assert.deepEqual(book, { 'web-1': { label: '浪高' } })
  // A malformed server response is not a valid empty list. The following retry
  // must read the actual disk, including the item just checked above.
  let failed = true
  await page.route('**/api/noven-spatial/trash?*', (route) =>
    failed ? route.fulfill({ json: { ok: false } }) : route.continue(),
  )
  await page.reload()
  await openTree(page)
  const retry = bin.getByRole('button', { name: /重试/ })
  await retry.waitFor()
  assert.equal(await bin.getByRole('button', { name: '清空' }).count(), 0)
  await open()
  await tray.waitFor()
  const check = tray.getByRole('button', { name: /重试/ })
  await check.waitFor()
  assert.equal(await tray.locator('#trash-empty').isVisible(), false)
  await page.waitForTimeout(340)
  const align=async()=>tray.evaluate(el=>{
    const close=el.querySelector('#trash-close').getBoundingClientRect()
    return Math.round(el.getBoundingClientRect().right-close.right)
  })
  const end=await align()
  assert.ok(end<22)
  await shot('废纸篓读取失败')
  failed = false
  await check.click()
  await bin.getByText('废纸篓 (1)', { exact: true }).waitFor()
  await tray.locator('.tb-tile').filter({ hasText: '浪高' }).waitFor()
  assert.equal(await retry.count(), 0)
  assert.equal(await align(),end)
  assert.deepEqual(errors, [])
  console.log('Trash receipts, original web labels, targeted purge, unavailable list and live retry: PASS')
} catch (error) {
  await shot('还原核对')
  throw error
} finally {
  await browser?.close()
  await data.dispose()
}
