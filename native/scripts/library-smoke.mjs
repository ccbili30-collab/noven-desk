import { createRequire } from 'node:module'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { engine as E } from './identity.mjs'
import { join } from 'node:path'

// All data here is invented. The isolated app must find its source through
// ordinary discovery, including a folder with no open chats.
export function prepareLibrary(home) {
  const base = join(home, 'Library/Application Support')
  const require = createRequire(join(E, '../../noven/package.json'))
  const esbuild = require('esbuild')
  const file = join(home, 'seed.cjs')
  esbuild.buildSync({
    stdin: {
      resolveDir: E,
      loader: 'ts',
      contents: [
        "export { seedJournalDb,makeRecord,acpHandle } from './src/main/ai-vault/scanners/orca-journal/session-scanner-orca-journal-seed.test-fixture'",
        "export { openProfileStateDatabase } from './src/main/persistence/profile-state/database/profile-state-database'",
        "export { writeProfileStateDomains } from './src/main/persistence/profile-state/documents/profile-state-domain-writes'"
      ].join('\n')
    },
    platform: 'node',
    target: 'node24',
    bundle: true,
    format: 'cjs',
    external: ['electron', 'better-sqlite3'],
    outfile: file,
    logLevel: 'silent'
  })
  const {
    seedJournalDb,
    makeRecord,
    acpHandle,
    openProfileStateDatabase,
    writeProfileStateDomains
  } = require(file)

  const source = join(base, 'orca'),
    local = join(home, 'Documents', '小岛'),
    folder = join(home, 'Documents', '房间')
  const profile = join(source, 'profiles', 'local-default')
  for (const dir of [profile, local, folder]) mkdirSync(dir, { recursive: true })
  writeFileSync(join(local, 'README.md'), '# 小岛\n\n这里是本机的小岛。')
  writeFileSync(join(folder, '点灯.md'), '灯亮了')
  writeFileSync(
    join(source, 'orca-profile-index.json'),
    JSON.stringify({
      activeProfileId: 'local-default',
      profiles: [{ kind: 'local', id: 'local-default' }]
    })
  )
  const db = openProfileStateDatabase(join(profile, 'profile-state.db'), 'fixture').db
  const docs = {
    repos: [
      { id: 'island', path: local, displayName: '小岛' },
      { id: 'retired', path: join(home, 'archived'), hiddenAt: 1234 }
    ],
    folderWorkspaces: [{ id: 'studio', folderPath: folder, name: '海边书房' }]
  }
  try {
    writeProfileStateDomains(db, {
      expectedRevision: 0,
      replacements: Object.entries(docs).map(([domain, value]) => ({
        domain,
        payload: JSON.stringify(value)
      }))
    })
  } finally {
    db.close()
  }
  const titles = [
    '计划一次环岛旅行',
    '给新朋友的第一封信',
    '设计一座海边灯塔',
    '小岛的第一天',
    '一份出海物品清单'
  ]
  const sessions = titles.map((title, i) => {
    const id = 'deadaacb-21d9-45a3-8eed-00000000000' + i
    const text =
      i === 0
        ? [
            '想从白沙湾出发，带上相机。',
            '我们先在东岸看日出，下午去灯塔。',
            ...Array.from({ length: 43 }, (_, j) => '行程第 ' + (j + 2) + ' 天，记录沿途风景。')
          ]
        : ['让我们一起' + title + '。', '好，我们先把第一步定下来。']
    return {
      record: makeRecord({
        sessionId: id,
        provider: 'antigravity',
        workspaceId: 'island::' + local,
        conversationName: title,
        handle: acpHandle('antigravity', id + '-native')
      }),
      lastSequence: text.length,
      lastActivityAt: Date.now() - i * 9000,
      messages: text.map((content, j) => ({
        itemId: id + '-' + j,
        ordinal: j + 1,
        role: j % 2 ? 'assistant' : 'user',
        text: content,
        createdAt: Date.now() - 1000 * (text.length - j)
      }))
    }
  })
  seedJournalDb(join(source, 'agent-session-domain.db'), sessions)
  const original = join(source, 'agent-session-domain.db')
  const bytes = readFileSync(original)
  let saved
  return async function exercise(page, studio, second) {
    const button = (view, name) => view.getByRole('button', { name, exact: true }).first()
    const lib = page.locator('[data-studio-library]')
    if (second) {
      await studio.locator('.nv-side-foot [data-action=settings]').focus()
      await page.keyboard.press('Meta+k')
      const finder = page.locator('[data-studio-finder]')
      await finder.waitFor()
      await button(finder, '查看完整记录').click()
      await finder.waitFor({ state: 'hidden' })
      await page.locator('[data-settings-sidebar]').waitFor()
      await button(page, '带入项目与对话').click({ timeout: 5000 })
    } else {
      await button(studio, '带入已有项目与对话').click()
    }
    const first = lib.getByText(titles[0], { exact: true }).first()
    await first.waitFor({ timeout: 22000 })
    const index = () => page.evaluate(() => window.api.app.studioLibrary({ kind: 'index' }))
    const data = await index()
    assert.equal(data.projects?.length, 2)
    assert.equal(data.threads.length, 5)
    assert.equal(data.partial, false)
    if (second) {
      assert.deepEqual(data, saved)
      await button(lib,'更新记录').waitFor({timeout:20000})
      assert.deepEqual(await index(),saved)
    } else saved = data
    await button(lib, '带入明细').click()
    await page
      .getByText(/含消息 5/)
      .first()
      .waitFor()
    const summary = page.locator('[data-import-summary]')
    const machine = summary.getByRole('button').filter({hasText:'本机'}).first()
    assert.match(await machine.innerText(), /仓库|文件夹|工作树/)
    await machine.click()
    assert.match(await button(lib,'带入明细').innerText(),/本机/)
    assert.equal(await lib.locator('nav button').count(),5)
    await button(lib,'项目').click()
    assert.equal(await lib.locator('nav button').count(),2)
    await lib.locator('nav button').filter({hasText:'小岛'}).first().click()
    const inside=lib.locator('[data-saved-chat]')
    assert.equal(await inside.count(),5)
    await inside.filter({hasText:titles[0]}).first().click()
    assert.equal(await button(lib,'对话').getAttribute('aria-pressed'),'true')
    if (process.env.NOVEN_CAPTURE_DIR && !second) {
      await button(lib,'带入明细').click()
      await summary.waitFor()
      await page.screenshot({path:join(process.env.NOVEN_CAPTURE_DIR,'按电脑查看带入内容.png'),scale:'css',animations:'disabled'})
      await page.keyboard.press('Escape')
    }
    await lib.locator('input').first().fill('白沙湾')
    const match = lib.locator('[data-studio-match]')
    await match.waitFor()
    assert.match(await match.innerText(), /白沙湾/)
    if (process.env.NOVEN_CAPTURE_DIR && !second) {
      await page.screenshot({
        path: join(process.env.NOVEN_CAPTURE_DIR, '从完整记录找回一句话.png'),
        scale: 'css'
      })
    }
    await button(lib, '回到最新消息').click()
    await lib.getByText('行程第 44 天，记录沿途风景。').first().waitFor()
    await lib.locator('input').first().fill('')
    const transcript = lib.locator('[data-studio-transcript]')
    await transcript.getByText('行程第 44 天，记录沿途风景。', { exact: true }).first().waitFor()
    await transcript.evaluate((el) => {
      el.scrollTop = 145
    })
    const offset = await transcript.evaluate((el) => el.scrollTop)
    assert.ok(offset > 0)
    await button(lib, '更新记录').click()
    await button(lib, '更新记录').waitFor({ timeout: 20000 })
    assert.equal(await transcript.evaluate((el) => el.scrollTop), offset)
    await button(lib, '项目').click()
    await lib.getByText('海边书房', { exact: true }).first().waitFor()
    assert.equal(await lib.locator('nav button').count(), 2)
    assert.equal(await lib.getByText('archived', { exact: true }).count(), 0)
    if (!second) {
      await button(lib, '更新记录').click()
      await button(lib, '更新记录').waitFor({ timeout: 20000 })
      assert.equal(await button(lib, '项目').getAttribute('aria-pressed'), 'true')
      assert.equal(await lib.locator('nav button').count(), 2)
      assert.deepEqual(await index(), data)
    }
    assert.ok(bytes.equals(readFileSync(original)))
    console.log(
      second
        ? 'Library retained on reopen'
        : 'Import and repeat preserve the original journal, locations and messages'
    )
  }
}

/** The default result stays the target even if opening its project inserts a newer row. */
export async function exerciseReturn(page,studio,retained) {
  const button = (view,name)=>view.getByRole('button',{name,exact:true}).first()
  const library = page.locator('[data-studio-library]')
  const editor = page.locator('[data-native-chat-prompt-editor=true]:visible').last()
  const title = library.getByText('计划一次环岛旅行',{exact:true}).first()
  const bookmark = () => page.evaluate(() => Object.entries(localStorage).find(([k])=>k.startsWith('noven.history.branch.'))?.[1])
  const sentence = '第二天不要去北岸，改去南港。'
  const close = async () => {
    await button(page.locator('[data-studio-bar]'),'工具').click()
    await page.getByRole('menuitem',{name:'关闭当前对话'}).click()
    await editor.waitFor({state:'hidden'})
  }
  if (!retained) {
    await button(studio,'带入已有项目与对话').click()
    await title.waitFor({timeout:20000})
    await button(library,'引用记录新建对话').click()
    await library.waitFor({state:'hidden'})
    await editor.getByText('对话摘录.txt',{exact:false}).first().waitFor()
    assert.ok(await bookmark())
    await editor.click()
    await page.keyboard.insertText(sentence)
    await editor.getByText(sentence,{exact:false}).first().waitFor()
    await close()
  }
  const id = await bookmark()
  assert.ok(id)
  await studio.locator('.nv-side-foot [data-action=settings]').focus()
      await page.keyboard.press('Meta+k')
  const finder = page.locator('[data-studio-finder]')
  await finder.waitFor()
  await button(finder, '查看完整记录').click()
  await finder.waitFor({ state: 'hidden' })
  await page.locator('[data-settings-sidebar]').waitFor()
  await button(page, '带入项目与对话').click({ timeout: 5000 })
  await library.waitFor()
  await button(library,'全部').click()
  await title.click()
  await button(library,'回到续聊').click()
  await library.waitFor({state:'hidden'})
  await editor.getByText(sentence,{exact:false}).first().waitFor({timeout:10000})
  assert.equal(await bookmark(),id)
  assert.match(await editor.innerText(),/对话摘录\.txt/)
  if (!retained) await close()
  console.log(retained?'重启后续聊保留原编号、未发送文字和引用':'默认选中、创建续聊和立即关闭后重开均保留目标')
}
