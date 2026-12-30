/** Exercise the real draft database with both the original and a replacement on disk. */
import assert from 'node:assert/strict'
import { writeFile, readFile, readdir, rename, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { profile } from './support.mjs'
import { launchTestBrowser } from './test-browser.mjs'
import { openTree } from './open-tree.mjs'

const data = await profile()
const errors = []
let browser, page
async function shot(name) {
  if (page && process.env.NOVEN_EVIDENCE)
    await page.screenshot({path:join(process.env.NOVEN_EVIDENCE, name+'.png')})
}
try {
  const {url, projects} = await data.start()
  browser = await launchTestBrowser()
  page = await browser.newPage({viewport:{width:1280,height:792}})
  page.setDefaultTimeout(8500)
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(url)
  await page.locator('.sq-create').click()
  await page.locator('[data-make=create]').click()
  const name = '夏日信箱'
  const input = page.locator('.nv-found-name input[name=title]')
  await input.fill(name)
  await input.press('Enter')
  const frame = page.frameLocator('.nv-sp-frame')
  await frame.locator('#hall-starter').getByRole('heading',{name}).waitFor()
  const {root} = (await projects()).find(p=>p.root.endsWith('/'+name))
  const original = join(root,'七月来信.txt')
  const other = join(root,'另一封信.txt')
  await writeFile(original,'七月原文')
  await writeFile(other,'另一份原文')
  await page.reload()
  await openTree(page)
  const win = page.locator('.nv-window-settings')
  await page.locator('.nv-side-foot [data-action=settings]').click()
  await win.getByRole('button',{name:'工作台',exact:true}).click()
  const auto = win.getByRole('switch',{name:'自动保存文件'})
  if (await auto.getAttribute('aria-checked')==='true') await auto.click()
  assert.equal(await auto.getAttribute('aria-checked'),'false')
  await page.keyboard.press('Escape')
  await win.waitFor({state:'hidden'})

  const pane = page.locator('.nv-sp-focus-panel')
  const code = pane.locator('textarea.nv-fp-code-area')
  const open = path => page.locator('[data-entry-path="'+path+'"] .nv-stree-main').click()
  async function close() {
    await pane.locator('[data-action=close]').click()
    await pane.waitFor({state:'hidden'})
  }
  const draft = '这些字只属于原来的信。\n'
  await open('七月来信.txt')
  await code.fill(draft)
  await close()
  const long = '风筝飞过白色的塔。'.repeat(12000)
  await open('另一封信.txt')
  await code.fill(long)
  await close()
  assert.equal(await readFile(original,'utf8'),'七月原文')
  assert.equal(await readFile(other,'utf8'),'另一份原文')
  const replacement = '同名新信，请勿覆盖。'
  await writeFile(join(root,'刚收到.txt'),replacement)
  await rename(join(root,'刚收到.txt'),original)
  await unlink(other)
  await page.reload()
  await openTree(page)
  await open('七月来信.txt')
  assert.equal(await code.inputValue(),replacement)
  await close()
  const menu = frame.locator('#spoke [data-action=more]')
  await menu.click()
  await page.getByRole('menuitem',{name:'找回草稿',exact:true}).hover()
  await page.getByRole('menuitem',{name:'七月来信.txt',exact:true}).click()
  assert.equal(await code.inputValue(),draft)
  await pane.getByRole('alert').filter({hasText:'不会覆盖同名新文件'}).waitFor()
  assert.equal(await pane.locator('[data-action=save]').count(),0)
  await code.press('ControlOrMeta+s')
  assert.equal(await readFile(original,'utf8'),replacement)
  await shot('原件已换仍能取回草稿')
  await pane.getByRole('button',{name:'另存副本'}).click()
  await pane.getByText(/副本已保存/).waitFor()
  const copies = (await readdir(root)).filter(path=>path.endsWith('.txt') && path!=='七月来信.txt')
  assert.equal(copies.length,1)
  assert.equal(await readFile(join(root,copies[0]),'utf8'),draft)
  assert.equal(await readFile(original,'utf8'),replacement)
  await close()

  await menu.click()
  await page.getByRole('menuitem',{name:/找回草稿.*另一封信/}).click()
  assert.ok(await code.inputValue()===long)
  await pane.getByRole('alert').filter({hasText:'原件不在这里了'}).waitFor()
  assert.equal(await pane.locator('[data-action=save]').count(),0)
  await assert.rejects(readFile(other),{code:'ENOENT'})
  assert.deepEqual(errors,[])
  console.log('外部同名替换和删除后，重开能从画布找回原稿，另存副本不碰同名新文件。')
} catch (error) {
  await shot('文稿草稿异常').catch(()=>{})
  console.error(errors.slice(-4))
  throw error
} finally {
  await browser?.close()
  await data.dispose()
}
