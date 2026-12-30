/** Explicit opt-in only. A temporary profile reads the selected chat and never sends to it. */
import { _electron } from 'playwright-core'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { profile } from './support.mjs'

const id = process.env.NOVEN_READ_CHAT
const directory = process.env.NOVEN_EXPECT_FOLDER
const continuation = process.env.NOVEN_EXPECT_CONTINUATION
if (continuation && (!process.env.NOVEN_CHECK_LIBRARY || !/^[a-f\d-]{36}$/i.test(continuation)))
  throw Error('Use a full continuation ID and a temporary copy of a linked project.')
if (!id || !directory || !/^[a-f\d-]{36}$/i.test(id))
  throw Error('Set NOVEN_READ_CHAT and NOVEN_EXPECT_FOLDER to run this read-only desktop test.')
const base = resolve(import.meta.dirname, '..')
const packed = process.argv.includes('--packaged')
const executablePath = packed
  ? join(base, 'release/Noven.app/Contents/MacOS/Noven')
  : createRequire(import.meta.url)('electron')
const data = await profile()
const draft = '仅保存在临时窗口，未发送。'
let project = '对话复验'
const library = process.env.NOVEN_CHECK_LIBRARY
let title
try {
  if (library) {
    // Copy only the chosen project row and its link registry. Leave the real
    // application database, drafts, preferences, history and port untouched.
    const index = JSON.parse(await readFile(join(library, 'projects.json'), 'utf8'))
    const row = index.projects.find((item) => item.root === process.env.NOVEN_CHECK_PROJECT)
    assert.ok(row?.id && row.directoryId)
    const key =
      createHash('sha256')
        .update(JSON.stringify([row.id, row.directoryId]))
        .digest('hex') + '.json'
    const links = await readFile(join(library, 'links', key), 'utf8')
    const selected = JSON.parse(links).find((link) => link.id === id)
    assert.ok(selected && selected.directory === directory)
    title = selected.title
    project = row.title
    const temporary = join(data.home, 'library')
    await mkdir(join(temporary, 'links'), { recursive: true, mode: 0o700 })
    await writeFile(
      join(temporary, 'projects.json'),
      JSON.stringify({ version: index.version, projects: [row], excluded: [], detached: [], independent: [] }),
    )
    await writeFile(join(temporary, 'links', key), links)
  }
  for (const opening of [true, false]) {
    const app = await _electron.launch({ executablePath, args: packed ? [] : [base], env: data.env, cwd: data.home })
    try {
      const page = await app.firstWindow()
      const errors = []
      page.setDefaultTimeout(12000)
      page.on('pageerror', (e) => errors.push(e.message))
      const button = (name) => page.getByRole('button', { name, exact: true }).first()
      const click = (name) => button(name).click()
      await page.route('**/api/assistants', (route) => {
        const { op } = route.request().postDataJSON()
        if (
          [
            'state',
            'inbox',
            'originalList',
            'originalFind',
            'originalLink',
            'originalLinks',
            'originalRead',
            'read',
          ].includes(op)
        )
          return route.continue()
        errors.push('unexpected ' + op)
        return route.abort()
      })
      assert.equal(await app.evaluate(({ app }) => app.isPackaged), packed)
      const chat = page.locator('.nv-chat')
      const log = chat.getByRole('log')
      if (opening && library) {
        await page.locator('.nv-side-foot [data-action=projects]').click()
        await page.locator('.nv-me-libbox-hit').getByText(project,{exact:true}).click()
        await page.locator('.nv-project-row').getByText(project, { exact: true }).waitFor()
        await click('打开助手')
      } else if (opening) {
        await click('新建项目')
        await page.locator('[data-make=create]').click()
        await page.locator('.nv-found-name input[name=title]').fill(project)
        await click('创建项目')
        await page
          .frameLocator('.nv-sp-frame')
          .locator('#hall-starter')
          .getByRole('heading', { name: project })
          .waitFor()
        await click('打开助手')
        await click('接续原对话')
        await click('其他工作区')
        await chat.locator('input[type=search]').fill(id)
        await chat.getByText('正在读取本机对话…').waitFor({ state: 'hidden' })
        const row = chat.locator('.nv-conversation')
        if ((await row.count()) === 1) await row.click()
        else await click('按编号查找')
        const location = await chat.locator('.nv-link-card code').textContent()
        assert.ok(location === directory, 'the selected host directory changed')
        title = await chat.locator('.nv-link-card h3').textContent()
        await click('关联并打开')
      }
      await log.locator('article,details').first().waitFor()
      if (opening && continuation) {
        const candidate = chat.locator('.nv-reconnect > button').filter({hasText:continuation.slice(0,6)})
        const action = page.waitForRequest(r=>r.url().endsWith('/api/assistants') && r.postDataJSON().op==='originalLink')
        await candidate.click()
        assert.equal((await action).postDataJSON().id, continuation)
        await chat.locator('.nv-reconnect').waitFor({state:'detached'})
        await log.locator('article,details').first().waitFor()
      }
      assert.equal(await chat.locator('.nv-thread-title').textContent(), title)
      await page.locator('.nv-project-row').getByText(project, { exact: true }).waitFor()
      const input = chat.getByLabel('回复原对话')
      await click('查看原工作目录和权限')
      assert.ok((await chat.locator('.nv-original-path code').textContent()) === directory)
      await click('收起原工作目录')
      if (opening) {
        await input.fill(draft)
        await click('对话选项')
        await page.getByRole('menuitem',{name:'专注对话'}).click()
      }
      await click('对话选项')
      await page.getByRole('menuitem',{name:'返回并排'}).waitFor()
      await page.keyboard.press('Escape')
      assert.equal(await input.inputValue(), draft)
      await page.waitForTimeout(450)
      const metrics = await chat.evaluate((el) => {
        const log = el.querySelector('.nv-chat-log')
        const input = el.querySelector('textarea')
        return {
          replies: log.querySelectorAll('article').length,
          tools: log.querySelectorAll('details').length,
          overflow: log.scrollWidth - log.clientWidth,
          bottom: log.scrollHeight - log.scrollTop - log.clientHeight,
          canSend: !el.querySelector('.nv-submit')?.disabled,
          draftVisible: input.getBoundingClientRect().bottom < window.innerHeight,
        }
      })
      console.log(opening ? 'First association' : 'Reopened', metrics)
      assert.ok(metrics.overflow <= 1 && metrics.draftVisible && metrics.canSend && metrics.bottom < 5)
      if (!opening && process.env.SHOTS) {
        await mkdir(process.env.SHOTS, { recursive: true, mode: 0o700 })
        await page.screenshot({
          scale: 'css',
          path: join(process.env.SHOTS, packed ? '成品只读重开.png' : '桌面只读重开.png'),
        })
      }
      if(!opening && process.env.NOVEN_CHECK_THEME){
        await click('对话选项')
        await page.getByRole('menuitem',{name:'返回并排'}).click()
        const folder=process.env.NOVEN_CHECK_THEME
        const tree=page.locator('[data-entry-path="'+folder+'"] .nv-stree-main')
        await tree.click()
        const frame=page.frameLocator('.nv-sp-frame')
        await frame.locator('.room-overview').click()
        await page.waitForTimeout(600)
        const labels=await frame.locator('.capsule').allTextContents()
        assert.ok(labels.length>1)
        console.log('Direct workbenches plus overview:',labels.length)
        if(process.env.SHOTS){
          await page.screenshot({scale:'css',path:join(process.env.SHOTS,'当前工程与原会话.png')})
          const tile=frame.locator('.sticker[data-id^="dir-"] .st-head').first()
          await tile.click({button:'right'})
          await page.getByRole('menuitem',{name:'贴纸外观'}).waitFor()
          await page.waitForTimeout(220)
          await page.screenshot({scale:'css',path:join(process.env.SHOTS,'当前工程贴纸菜单.png')})
        }
      }
      assert.deepEqual(errors, [])
    } finally {
      await app.close()
    }
  }
} finally {
  await data.dispose()
}
