import { observeNovenRun } from '../scripts/observe-run.mjs'
import { openTree } from './open-tree.mjs'
/** These scenarios run in blank temporary profiles against a real application window. */
import { _electron } from 'playwright-core'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { existsSync } from 'node:fs'
import { copyFile, readFile, writeFile, mkdir, realpath, rename } from 'node:fs/promises'
import assert from 'node:assert/strict'
import test from 'node:test'
import { profile } from './support.mjs'

const base = resolve(import.meta.dirname, '..')
const packed = process.argv.includes('--packaged')
const mac = process.platform === 'darwin'
const release = join(base, 'release', mac ? 'Noven.app/Contents' : 'Noven')
const executablePath = packed
  ? join(release, mac ? 'MacOS/Noven' : process.platform === 'win32' ? 'Noven.exe' : 'Noven')
  : createRequire(import.meta.url)('electron')
const resources = packed ? join(release, mac ? 'Resources' : 'resources', 'app') : base

async function run(data, check) {
  const app = await _electron.launch({ executablePath, args: packed ? [] : [base,'--noven-background','--use-mock-keychain'], env: data.env, cwd: data.home })
  const errors = []
  try {
    if (!packed) observeNovenRun(app)
    const page = await app.firstWindow()
    page.setDefaultTimeout(12000)
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', event => { if (event.type() === 'error') errors.push(event.text()) })
    await page.locator('.nv-start, .nv-sp-frame').first().waitFor()
    assert.equal(await app.evaluate(({ app }) => app.isPackaged), packed)
    const frame = page.frameLocator('.nv-sp-frame')
    if (!await page.locator('.nv-start').isVisible()) await frame.locator('body').waitFor()
    await check(page, frame)
    assert.deepEqual(errors, [])
  } finally {
    await app.close()
  }
}

test('create and edit in a blank offline studio, then reopen the original from disk', async t => {
  const data = await profile()
  t.after(() => data.dispose())
  const title = frame => frame.locator('#mh-title').filter({ hasText: '海风' })
  const card = frame => frame.locator('.sticker').filter({ hasText: '角色档案' }).first()
  const saved = frame => card(frame).locator('.html-static-frame').contentFrame().getByText('林舟', { exact: true }).waitFor()
  const file = join(data.home, 'projects', '潮汐来信', '海风', '角色总览', '角色档案.html')
  let origin
  await run(data, async (page, frame) => {
    origin = new URL(page.url()).origin
    await page.locator('.nv-start').getByText('新建项目').click()
    await page.locator('[data-make=create]').click()
    await page.locator('.nv-found-name input[name=title]').fill('潮汐来信')
    await page.getByRole('button', { name: '创建项目' }).click()
    await page.locator('.nv-side-foot [data-action="settings"]').click()
    await page.locator('.nv-window-tabs').getByRole('button', { name: '助手' }).click()
    await page.locator('.nv-window-settings').getByText('导入助手说明').waitFor()
    await page.keyboard.press('Escape')
    await frame.locator('#hall-starter [data-hs-preset="char"]').click()
    await page.locator('#pr-name').fill('海风')
    await page.locator('#pr-confirm').click()
    await title(frame).waitFor()
    await card(frame).locator('.st-body').dblclick()
    await page.frameLocator('.nv-card-author iframe').locator('[data-field="name"]').fill('林舟')
    await page.locator('.nv-sp-focus-actions button').last().click()
    await saved(frame)
    assert.match(await readFile(file, 'utf8'), /林舟/)
  })
  await run(data, async (page, frame) => {
    assert.equal(new URL(page.url()).origin, origin)
    await page.locator('.nv-side-foot [data-action=projects]').click()
    await page.locator('.nv-me-libbox-hit').getByText('潮汐来信', {exact:true}).click()
    await openTree(page)
    await page.locator('.nv-stree-row').filter({ hasText: '海风' }).first().locator('.nv-stree-main').click()
    await title(frame).waitFor()
    await saved(frame)
  })
  for (const path of ['harness', 'library/agents.json', 'library/runtime', 'library/conversations']) {
    assert.equal(existsSync(join(data.home, path)), false)
  }
})

test('first turn sees this window’s image through a live grant and a second window stops the same task', async t => {
  const data = await profile()
  t.after(() => data.dispose())
  const manifest = join(data.home, 'viewer.json')
  await writeFile(manifest, JSON.stringify({
    id: 'viewer', title: '查看工作台', kind: 'noven', command: process.execPath,
    args: [join(import.meta.dirname, 'worker.mjs'), join(resources, 'assets/novex-card-mcp/src/server.mjs')],
  }))
  data.agent('install', manifest)
  const directory = join(data.home, 'projects', 'project')
  await mkdir(directory, { recursive: true })
  await copyFile(join(base, 'assets/noven-icon.png'), join(directory, '测试图片.png'))
  await run(data, async (page, frame) => {
    await frame.locator('.sticker').filter({ hasText: '测试图片' }).locator('img').first().evaluate(img => img.decode())
    await page.locator('.nv-mode').click()
    const box = page.locator('.nv-compose textarea')
    await box.fill('capture-image')
    await box.press('Enter')
    await page.getByText('现场 workspace-board 贴纸 1 含图片', { exact: true }).waitFor()
    await box.fill('hang')
    await box.press('Enter')
    await page.locator('.nv-chat').getByRole('button',{name:'停止',exact:true}).waitFor()

    const { stdout } = await promisify(execFile)(process.execPath, [join(base, 'dist/main.mjs'), '--no-open'], {
      cwd: data.home, env: data.env, timeout: 6000,
    })
    const url = new URL(stdout.trim().split(' ').at(-1))
    const origin = url.origin
    assert.equal(origin, new URL(page.url()).origin)
    const auth = await fetch(origin + '/api/open', { method: 'POST', headers: { origin, 'X-Noven-Access': url.hash.slice(6) } })
    assert.equal(auth.status, 204)
    const cookie = auth.headers.get('set-cookie').split(';')[0]
    const { projects } = await (await fetch(origin + '/api/noven-projects', { headers: { origin, cookie } })).json()
    const root = projects.find(project => project.misc).root
    const listing = await fetch(origin + '/api/assistants', {
      method:'POST', headers:{origin,cookie,'content-type':'application/json'}, body:JSON.stringify({op:'read',root}),
    })
    const sessionId = (await listing.json()).rows[0].id
    const call = async op => (await fetch(origin + '/api/assistants', {
      method: 'POST', headers: { origin, cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ op, root, sessionId }),
    })).json()
    assert.ok((await call('read')).running)
    await call('stop')
    await page.getByText('已停止。').waitFor()
    assert.ok(!(await call('read')).running)
  })
})

test('visible attachments remain readable after the previous runtime directory is moved away', async t => {
  const data = await profile()
  t.after(() => data.dispose())
  const old = join(data.home, 'harness')
  const storage = join(old, 'storages')
  const prior = join(old, 'sessions/group/visible')
  const misc = join(data.home, 'projects/杂项')
  await Promise.all([storage, prior, misc].map(dir => mkdir(dir, { recursive: true })))
  const cwd = await realpath(misc)
  const file = await readFile(join(base, 'assets/noven-icon.png'))
  const hash = createHash('sha256').update(file).digest('hex')
  const folder = join(old, 'attachments/v1/objects', hash.slice(0, 2))
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, hash), file)
  await writeFile(join(storage, 'workspace.json'), JSON.stringify({
    global: { initialized: true, workspaceIds: ['misc'] },
    tables: { workspaces: { misc: { path: cwd, title: '杂项', sessionIds: ['visible'], createdAt: new Date().toISOString() } } },
  }))
  const events = [
    { type: 'session', id: 'visible', cwd, createdAt: 1 },
    { seq: 1, time: 2, type: 'user/message', data: {
      role: 'user', source: { kind: 'user' }, content: [
        { type: 'text', text: '我的草图' },
        { type: 'image', attachment: { attachmentId: 'sha256:' + hash, mediaType: 'image/png' } },
      ],
    } },
  ]
  await writeFile(join(prior, 'session.v4.jsonl'), events.map(value => JSON.stringify(value)).join('\n'))
  await run(data, async page => {
    await page.locator('.nv-side-foot [data-action=projects]').click()
    await page.locator('.nv-me-libbox-hit').getByText('杂项', {exact:true}).click()
    await page.locator('.nv-mode').click()
    await page.locator('.nv-chat [aria-label="本项目的对话"]').click()
    await page.locator('.nv-conversation').filter({ hasText: '我的草图' }).waitFor()
  })
  await rename(old, old + '-offline')
  await run(data, async page => {
    await page.locator('.nv-side-foot [data-action=projects]').click()
    await page.locator('.nv-me-libbox-hit').getByText('杂项', {exact:true}).click()
    // A window closed while the pane was open reopens the same project with its pane visible.
    await page.locator('.nv-chat').waitFor()
    await page.locator('.nv-chat [aria-label="本项目的对话"]').click()
    await page.locator('.nv-conversation').filter({ hasText: '我的草图' }).click()
    await page.locator('.nv-chat-attachment button').click()
    const preview = page.locator('.nv-chat-attachment img')
    const width = await preview.evaluate(async img => { await img.decode(); return img.naturalWidth })
    assert.equal(width, 1024)
    assert.equal(existsSync(old), false)
    assert.equal(existsSync(join(data.home, 'library/runtime')), false)
  })
})

test('New waits for confirmation, empty names are numbered and restart restores the last available project', async t => {
  const data = await profile()
  t.after(() => data.dispose())
  const current = (page, name) => page.locator('.nv-project-row').getByText(name, { exact: true })
  await run(data, async page => {
    await page.locator('.nv-start').getByText('开始创作').waitFor()
    await page.keyboard.press('Escape')
    await page.reload()
    await page.locator('.nv-start').waitFor()
    assert.equal(await page.locator('.nv-sp-frame').count(), 0)
  })
  await run(data, async page => {
    for (const name of ['My First World', 'My Second world']) {
      if (name === 'My Second world') {
        const launch = page.locator('.nv-launch')
        assert.equal((await launch.textContent()).trim(), '新建')
        await launch.click()
        await page.locator('.nv-header-make .nv-split button').first().click()
      } else {
        await page.locator('.nv-start').getByText('新建项目').click()
      }
      await page.locator('[data-make=create]').click()
      const field = page.locator('.nv-found-name input[name=title]')
      await field.waitFor()
      assert.equal(await field.getAttribute('placeholder'), name)
      assert.equal(await field.inputValue(), '')
      assert.equal(existsSync(join(data.home, 'projects', name)), false)
      await page.getByRole('button', { name: '创建项目' }).click()
      await current(page, name).waitFor()
      assert.ok(existsSync(join(data.home, 'projects', name, '.noven', 'project.json')))
    }
  })
  await run(data, page => current(page, 'My Second world').waitFor())
  // A missing last project must still fall back to the default. Leave its contents intact.
  await rename(join(data.home, 'projects', 'My Second world'), join(data.home, 'unavailable'))
  await run(data, page => current(page, 'project').waitFor())
})

test('disabling the default assistant keeps an unsent message unassigned until an explicit choice', async t => {
  const data = await profile()
  t.after(() => data.dispose())
  for (const [id, title] of [['one', '第一位助手'], ['two', '第二位助手']]) {
    const file = join(data.home, id + '.json')
    await writeFile(file, JSON.stringify({ id, title, kind: 'noven', command: process.execPath, args: [join(import.meta.dirname, 'worker.mjs')] }))
    data.agent('install', file)
  }
  await run(data, async (page, frame) => {
    await page.locator('.nv-start').getByText('新建项目').click()
    await page.locator('[data-make=create]').click()
    await page.locator('.nv-found-name input[name=title]').press('Enter')
    await frame.locator('#hall-starter').waitFor()
    await page.getByRole('button',{name:'打开助手'}).click()
    const chat = page.locator('.nv-chat')
    const draft = chat.locator('textarea')
    await draft.fill('一段尚未决定交给谁的文字')
    const chooser = chat.getByRole('button', { name: '本轮助手' })
    await chooser.click()
    await page.getByRole('menuitem', { name: '可申请修改' }).click()
    assert.equal(await chooser.textContent(), '第一位助手 · 可申请修改')
    await chat.getByRole('button', { name: '对话选项' }).click()
    await page.getByRole('menuitem', { name: '管理助手' }).click()
    const row = page.locator('.nv-agent-row').filter({ hasText: '第一位助手' })
    await row.getByText('停用', { exact: true }).click()
    await row.getByText('启用', { exact: true }).waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.nv-window-settings').waitFor({ state: 'hidden' })
    assert.equal(await draft.inputValue(), '一段尚未决定交给谁的文字')
    assert.ok(await chat.getByRole('button', { name: '发送' }).isDisabled())
    assert.equal(await chooser.textContent(), '选择助手')
    await chooser.click()
    await page.getByText('第二位助手', { exact: true }).click()
    assert.equal(await chooser.textContent(), '第二位助手 · 只读')
    assert.ok(await chat.getByRole('button', { name: '发送' }).isEnabled())
    assert.equal(existsSync(join(data.home, 'library', 'conversations')), false)
  })
})

test('switching projects right after editing a card saves it in the original room', async t => {
  const data = await profile()
  t.after(() => data.dispose())
  await run(data, async (page, frame) => {
    await page.locator('.nv-start').getByText('新建项目').click()
    await page.locator('[data-make=create]').click()
    await page.locator('.nv-found-name input[name=title]').press('Enter')
    await frame.locator('#hall-starter [data-hs-preset="char"]').click()
    await page.locator('#pr-name').fill('纸船')
    await page.locator('#pr-confirm').click()
    const card = frame.locator('.sticker').filter({ hasText: '角色档案' }).first()
    await card.locator('.st-body').dblclick()
    const editor = page.frameLocator('.nv-card-author iframe').locator('[data-field="name"]')
    await editor.fill('松影')
    await page.locator('.nv-side-foot [data-action=projects]').click()
    await page.locator('.nv-me-libbox-hit').getByText('project', {exact:true}).click()
    await page.locator('.nv-project-row').getByText('project', { exact: true }).waitFor()
    const path = join(data.home, 'projects', 'My First World', '纸船', '角色总览', '角色档案.html')
    assert.match(await readFile(path, 'utf8'), /松影/)
  })
})

test('native engineering checkout, terminal, exit and cleanup', async t => {
  const { engineeringWindow } = await import('./engineering-window.mjs')
  const data = await profile()
  t.after(() => data.dispose())
  await run(data, page => engineeringWindow(page, data))
})
