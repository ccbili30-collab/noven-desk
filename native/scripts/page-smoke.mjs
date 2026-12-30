// The packaged studio must handle the default read, a one-page edit and a single manual undo.
// Substitute only the local agent and directory picker. The script stays outside the release.
import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { recordWindow } from './record-window.mjs'

const button = (scope, name) => scope.getByRole('button', { name, exact: true }).first()
const quote = (s) => "'" + s.replaceAll("'", "'\\''") + "'"

export function preparePageAgent(home, env, pageCase) {
  const bin = join(home, 'bin')
  mkdirSync(bin)
  const script = join(home, 'page-agent.mjs')
  copyFileSync(new URL('./fixtures/page-agent.mjs', import.meta.url), script)
  if(pageCase==='--follow')copyFileSync(new URL('./fixtures/follow-agent.mjs',import.meta.url),join(home,'follow-agent.mjs'))
  writeFileSync(
    join(bin, 'codex'),
    '#!/bin/sh\nexec ' + [quote(process.execPath), quote(script), quote(pageCase), '"$@"'].join(' ') + '\n',
    { mode: 0o700 }
  )
  env.PATH = bin + ':' + env.PATH
  env.CODEX_HOME = join(home, '.codex')
  mkdirSync(env.CODEX_HOME, { recursive: true })
  // Keep tool locations discovered by the studio when this fixture also compiles a project.
  const path = process.argv.includes('--self-run') ? quote(bin) + ':"$PATH"' : quote(env.PATH)
  writeFileSync(join(home, '.zshenv'), 'export PATH=' + path + '\n')
}

async function verifyRefusal(page, long) {
  const guidance = /当前页.*整个主题/
  const codes = /"revision":|deskScope|原因待核对|找不到该消息/
  const check = async (scope, label) => {
    await scope.getByText(guidance).first().waitFor({ state: 'visible', timeout: 9000 })
    assert.doesNotMatch(await page.locator('body').innerText(), codes)
    if (label === '01-画布说明') assert.match(await scope.innerText(), /整理贴纸/)
    if (process.env.NOVEN_RECORD_WINDOW) await delay(1650)
    if (process.env.NOVEN_CAPTURE_DIR) {
      assert(await scope.getByText(guidance).first().isVisible(), label)
      await page.screenshot({ path: join(process.env.NOVEN_CAPTURE_DIR, label + '.png'), scale: 'css' })
    }
  }
  // v24 decouples Follow mode from automatic focus hijacking: explicitly open Follow to inspect the stage page.
  if (!long) {
    assert.equal(await page.locator('[data-stage-page]:visible').count(), 0)
    await page.locator('[data-follow-toggle="free"]').first().click()
    await check(page.locator('[data-stage-page]:visible').last(), '01-画布说明')
  }
  await button(page, '查看失败原因').click()
  const reason = page.locator('[data-studio-failure]').last()
  // An expanded row can still be below the composer. Require its entire explanation on screen.
  await page.waitForFunction(() => {
    const p = document.querySelector('[data-studio-failure] p')
    const view = p?.closest('[data-native-chat-scroll]')
    if (!view) return false
    const area = p.getBoundingClientRect(), box = view.getBoundingClientRect()
    const hit = document.elementFromPoint(area.x + area.width / 2, area.y + area.height / 2)
    return area.height > 0 && area.top >= box.top && area.bottom <= box.bottom && p.contains(hit)
  }, null, { timeout: 6500 }).catch(async (error) => {
    if (process.env.NOVEN_CAPTURE_DIR) {
      await page.screenshot({ path: join(process.env.NOVEN_CAPTURE_DIR, '定位异常.png'), scale: 'css' })
    }
    throw error
  })
  await check(reason, '02-跳到失败记录')
  assert.match(await reason.locator('p').first().innerText(), guidance)
  assert.equal(await reason.locator('details').evaluate((el) => el.open), false)
  if (long) {
    const call = await reason.evaluate((el) => {
      const line = el.closest('[data-native-chat-tool-run-row]')
      const box = el.closest('[data-native-chat-scroll]').getBoundingClientRect()
      const text = el.querySelector('p').getBoundingClientRect()
      return { index: line?.dataset.index, visible: text.top >= box.top && text.bottom <= box.bottom }
    })
    assert.deepEqual(call, { index: '61', visible: true })
    return
  }
  await button(page, '查看这次操作的各个步骤').click()
  if (process.env.NOVEN_RECORD_WINDOW) await delay(850)
  await page.getByRole('button', { name: /^查看这一步的记录 .*整理贴纸/ }).last().click({ timeout: 4000 })
  const record = page.locator('.record-content:visible').last()
  await check(record, '03-回看整理')
  assert.equal(await record.locator('details').evaluate((el) => el.open), false)
  await page.keyboard.press('Escape')
}

export async function exercisePage(instance, page, studio, home, pageCase) {
  const long = pageCase === '--long-refusal'
  const otherPage = long || pageCase === '--other-page'
  const keepAll = pageCase === '--keep-all'
  const cmd = join(home, 'bin/codex')
  const override = await page.evaluate(async (cmd) => {
    const saved = await window.api.settings.set({
      agentCmdOverrides: { codex: cmd },
      telemetryEnabled: false
    })
    return saved.agentCmdOverrides.codex
  }, cmd)
  assert.equal(override, cmd)
  await page.reload()
  await button(studio, '新建项目').waitFor()
  const project = join(home, '稿件')
  mkdirSync(project)
  const files = Array.from({ length: 45 }, (_, i) => String(i + 1).padStart(2, '0') + '.md')
  for (const name of files) writeFileSync(join(project, name), '临时正文 ' + name)
  await instance.evaluate(({ dialog }, root) => {
    dialog.showOpenDialog = async (...args) =>
      args.at(-1)?.properties?.includes('openDirectory')
        ? { canceled: false, filePaths: [root] }
        : { canceled: true, filePaths: [] }
  }, project)
  await button(studio, '打开已有文件夹').first().click()
  const canvas = studio.frameLocator('iframe.nv-sp-frame')
  const stickers = canvas.locator('article.sticker:not(.morph-out)')
  const list = () => stickers.evaluateAll((els) => els.map((el) => el.dataset.id).sort())
  await stickers.first().waitFor()
  const ids = files.map((name) => 'file-' + name)
  assert.deepEqual(await list(), ids)
  const editor = page.locator('[data-native-chat-prompt-editor=true]:visible').last()
  await editor.waitFor()
  await canvas.locator('article[data-id="file-01.md"]').click()
  const file = join(project, '.noven/spatial-layout.json')
  const disk = () => (existsSync(file) ? readFileSync(file, 'utf8') : '')
  const before = disk()
  const stop = otherPage && process.env.NOVEN_RECORD_WINDOW
    ? await recordWindow(page, process.env.NOVEN_RECORD_WINDOW)
    : null
  try {
    await editor.click()
    await page.keyboard.insertText(keepAll ? '请整理当前页，保留全部贴纸。' : '请整理当前页，只留下九张贴纸。')
    if (stop) await delay(850)
    await page.locator('[data-studio-key]:visible').last().click()
    const receipt = page.getByText(otherPage ? '这次未更改。' : '本页已排好并保存。', { exact: true }).first()
    const failure = join(home, 'check-failure')
    const deadline = Date.now() + 32000
    while (!(await receipt.isVisible())) {
      if (existsSync(failure)) throw new Error(readFileSync(failure, 'utf8'))
      assert(Date.now() < deadline, 'No verified layout reply from the isolated agent')
      await delay(125)
    }
    if (otherPage) await verifyRefusal(page, long)
    if (stop) await delay(850)
  } finally {
    await stop?.()
  }
  if (otherPage) {
    assert.equal(disk(), before)
  } else {
    const placed = disk()
    const layout = Object.values(JSON.parse(placed)).find((v) => v?.layout?.['workspace-board'])
    assert.equal(layout.layout['workspace-board'].filter((tile) => tile.tucked).length, keepAll ? 0 : 36)
    assert.equal((await list()).length, keepAll ? 45 : 9)
    await canvas.locator('#grid-board').focus()
    await page.keyboard.press('Meta+z')
    for (let n = 0; n < 100 && ((await stickers.count()) !== 45 || disk() === placed); n++)
      await delay(100)
    assert.notEqual(disk(), placed)
  }
  assert.deepEqual(await list(), ids)
  assert(!disk().includes('tucked'))
  for (const name of files)
    assert.equal(readFileSync(join(project, name), 'utf8'), '临时正文 ' + name)
  console.log(
    long ? 'studio: the 62nd call and its refusal are visible in the expanded chat, original files and layout intact' :
    otherPage
      ? 'studio: cross-page refusal explained in the canvas, linked chat call and step history, no saved change'
      : 'studio: scripted agent verified single-page save 45 → ' +
          (keepAll ? 45 : 9) + ', verified receipt, manual undo and intact originals'
  )
}
