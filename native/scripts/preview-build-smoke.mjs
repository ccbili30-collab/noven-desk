/** Verify the two builds with and without the trial folder guard, in the throwaway creation library only. */
import { writeFileSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

export const prefix = process.argv.includes('--joint') ? 'noven/' : ''
const dialog = prefix + 'src/frontend/pages/WorldEntry.tsx'
let prior, lineNumber
const revised = fileURLToPath(
  new URL('../../noven/' + dialog.slice(prefix.length), import.meta.url)
)
export const repairing = process.argv.includes('--repair')
export function previousVersion(project) {
  if (!repairing) return
  assert(process.argv.includes('--local-codex'), '修复过程需要本机客户端')
  const path = join(project, dialog)
  const text = readFileSync(path, 'utf8')
  const guard = 'const canOpenFolder = !inTrialWindow()'
  lineNumber = text.slice(0, text.indexOf(guard)).split('\n').length
  prior = text.replace(guard, 'const canOpenFolder = true')
  assert.notEqual(text, prior)
  writeFileSync(path, prior)
}
async function repair(project, call, save, page, studio) {
  const entry = join(project, dialog)
  const diff = spawnSync('/usr/bin/diff', ['-U3', entry, revised], { encoding: 'utf8' })
  assert.equal(diff.status, 1)
  const change =
    '*** Begin Patch\n*** Update File: ' +
    dialog +
    '\n' +
    diff.stdout
      .split('\n')
      .slice(2)
      .join('\n')
      .replace(/^@@ [^\n]*@@.*$/gm, '@@') +
    '*** End Patch'
  const seen = await call(
    { read: `sed -n '${lineNumber-4},${lineNumber+10}p' ${dialog}` },
    false,
    '试用窗口访问不了本机文件夹，创建项目时却能选它。我会把这个入口留在正式窗口里。'
  )
  assert.match(seen, /canOpenFolder = true/)
  await page.locator('[data-preview-deck]:visible').waitFor({state:'hidden', timeout:4500})
  const reading = studio.locator('[data-walk-file="' + dialog + '"]')
  await reading.waitFor({timeout:4500})
  await delay(580)
  assert(await reading.isVisible(), '试用程序已经关了，读源文件时要跟到编辑器')

  await save('定位新建项目')
  const pending = call({ change })
  const ask = page.getByText('应用文件更改？', { exact: true })
  await Promise.race([
    ask.waitFor({ timeout: 17000 }),
    pending.then(() => assert.fail('修改需要同意'))
  ])
  const files = await ask.evaluate((el) => {
    while (el.parentElement && !el.innerText.includes('在本次会话中允许')) el = el.parentElement
    return el.innerText.replaceAll('\u200b', '')
  })
  assert(files.includes(entry) && files.includes('update'), files.slice(0, 320))
  assert.equal(readFileSync(entry, 'utf8'), prior)
  await delay(910)
  await save('应用前')
  await page.getByRole('button', { name: /^允许/ }).click({ timeout: 2500 })
  const reply = await pending
  assert.equal(readFileSync(entry, 'utf8'), readFileSync(revised, 'utf8'), reply.slice(0, 240))
  await delay(1050)
  await save('改好新建项目')
  const target = studio.locator(
    '[data-walk-file="' + dialog + '"][data-walk-view="editing"] .nv-sp-focus-actions small'
  )
  await target.filter({ hasText: '第 ' + lineNumber + ' 行' }).waitFor({ timeout: 20400 })
  await save('切换入口')
  await delay(1350)
  await save('文件修改后')
}
export async function build({ page, home, project, call, save, studio }) {
  page.on('console', (msg) => {
    if (msg.text().startsWith('run-phase')) console.log(msg.text())
  })
  await page.evaluate(() => {
    window.api.app.onStudioPreview(({ update }) => {
      if (update.type === 'status')
        console.log(
          'run-phase',
          update.info.phase,
          update.info.progress ?? '',
          update.info.failure ?? ''
        )
    })
  })
  let latest
  async function launch(again = false) {
    const label = again ? '再次' : ''
    const started = call(
      { action: 'open', build: true },
      false,
      again ? '已改好。重新编译，再建一份角色档案，关掉重开检查文字。' : undefined
    )
    const allow = page.locator('[data-preview-allow]')
    await Promise.race([
      allow.waitFor({ timeout: 24000 }),
      started.then(() => assert.fail('编译需要同意'))
    ])
    await delay(660)
    await save(label + '编译确认')
    await allow.click()
    await delay(1230)
    await save(label + '编译中')
    latest = await started
    await delay(600)
    await save(label + '编译后')
  }
  async function inspect(label, query, wait = 490) {
    const id = latest.id
    const received = await call({ id, ...query })
    console.log(label, received.targets.map((t) => t.label).join('/'))
    await delay(wait)
    latest = received
    await save(label)
  }
  async function compareControl(label, text, wait) {
    const control = () => latest.targets.find((item) => item.label === text)
    const initial = control()
    assert(initial, '刚打开的画面需要包含「' + text + '」')
    await inspect(label, { action: 'look' }, wait)
    assert.deepEqual(control(), initial, '打开后位置不应漂移 · ' + text)
    console.log('首次返回与复查位置一致', text, initial.x, initial.y)
  }
  async function click(label, text, wait) {
    const match = latest.targets.find((t) => t.label === text)
    assert(match, text)
    return inspect(
      label,
      {
        action: 'click',
        x: Math.floor(match.x + match.width / 2),
        y: Math.floor(match.y + match.height / 2)
      },
      wait
    )
  }
  await launch()
  if (repairing) {
    await click('修改前', '新建项目', 680)
    await compareControl('再次确认入口', '打开本地', 900)
    assert(latest.targets.some((t) => t.label === '打开本地'))
    await click('错误的入口', '打开本地')
    await click('输入路径', '已有文件夹')
    await inspect('临时项目路径', { action: 'type', text: project })
    await click('尝试打开', '打开项目')
    await inspect('原窗口确实报错', { action: 'look' }, 900)
    assert(latest.alerts?.length, '旧入口在不能挂载其他项目的试用窗口应显示错误')
    console.log('旧入口返回', latest.alerts)
    await call({ action: 'close', id: latest.id })
    await repair(project, call, save, page, studio)
    await launch(true)
  }
  await click('新建项目', '新建项目')
  await compareControl('检查新建入口', '项目名称')
  assert(!latest.targets.some((t) => t.label === '打开本地'))
  assert(!latest.alerts?.length)
  await click('命名', '项目名称')
  await inspect('输入名称', { action: 'type', text: '风筝邮局' })
  await click('建立风筝邮局', '创建项目', 900)
  await inspect('试用项目', { action: 'look' })
  assert(latest.targets.some((t) => t.label === '风筝邮局'))
  const preset=latest.targets.find(t=>t.label==='角色')
  assert(preset)
  await inspect('预览角色',{action:'move',x:Math.floor(preset.x+preset.width/2),y:Math.floor(preset.y+preset.height/2)},600)
  await click('打开角色', '角色', 740)
  assert(latest.targets.some((t) => t.label === '主题名称'), '角色名称已就位')
  await inspect('取名小满', { action: 'type', text: '小满' })
  await click('创建角色', '创建并进入', 1090)
  await inspect('档案目录', { action: 'look' })
  assert(latest.targets.some((t) => t.label === '小满'))
  await click('填写档案', '角色档案.html', 740)
  await compareControl('取得画面', '角色姓名')
  await click('姓名', '角色姓名')
  await inspect('写下名字', { action: 'type', text: '小满' })
  const line = '风知道，每一封信该去哪里。'
  await click('台词', '写一句代表台词…')
  await inspect('填写台词', { action: 'type', text: line }, 950)
  await click('合上档案', '关闭', 650)
  await click('重开档案', '角色档案.html', 900)
  await compareControl('核对已保存的台词', '写一句代表台词…', 1160)
  const stored = readdirSync(home, { recursive: true }).filter(
    (p) => p.includes('window-tests/') && p.endsWith('/角色档案.html')
  )
  assert.equal(stored.length, 1)
  const saved = readFileSync(join(home, stored[0]), 'utf8')
  assert(saved.includes(line) && saved.includes('小满'), '档案已写入试用目录')
  await call({ action: 'close', id: latest.id })
}
