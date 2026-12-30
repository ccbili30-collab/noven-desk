// Packaged acceptance: only the native directory picker is substituted. No credentials,
// assistant responses, transcript fixtures, renderer state overrides or outbound messages.
import {openFolderFromDesk,inspectTree} from './studio-navigation-smoke.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { engine } from './identity.mjs'
import { setTimeout as delay } from 'node:timers/promises'

const button = (view, name) => view.getByRole('button', { name, exact: true }).first()
const editor = (page) => page.locator('[data-native-chat-prompt-editor=true]:visible').last()

/** Start from an empty profile. The agent lookup must not leave a terminal beside the first chat. */
export async function exercisePlainProject(page, studio, support) {
  const mode = studio.locator('.nv-work-modes')
  const frame=page.locator('[data-studio-perspective]').first()
  const before = await frame.getAttribute('data-studio-perspective')
  await studio.locator('.sq-create').click()
  await studio.locator('[data-make=create]').first().click()
  const name = studio.locator('.nv-found-name input[name=title]').first()
  assert.equal(await name.getAttribute('placeholder'), 'My First World')
  assert.equal(await studio.locator('.nv-git-option input').first().isChecked(), false)
  await name.press('Enter')
  const firstBox = page.locator('[data-studio-first] textarea:visible, [data-native-chat-prompt-editor=true]:visible').first()
  await firstBox.fill('第一份草稿')
  await studio.frameLocator('iframe.nv-sp-frame').locator('[data-hs-act=blank]').waitFor()
  await editor(page).getByText('第一份草稿', { exact: false }).last().waitFor()
  assert.equal(await page.locator('[data-studio-first]:visible').count(), 0)
  const choose = button(page.locator('[data-studio-bar]'), '切换对话')
  await choose.waitFor({timeout:5000})
  const label = studio.locator('.nv-project-row .nv-stree-root-lbl')
  await settledBoxes(label, choose)
  assert.equal(await label.innerText(),'My First World')
  assert.equal(await label.evaluate(node=>node.scrollWidth>node.clientWidth),false)
  assert.equal(await editor(page).innerText(),'第一份草稿')
  await page.keyboard.insertText('，继续写。')
  assert.equal(await editor(page).innerText(),'第一份草稿，继续写。')
  assert.equal(await frame.getAttribute('data-studio-perspective'),before)
  assert.equal(await mode.innerText(),before === 'agent' ? '助手' : '手作')
  const folder = join(support,'studio/projects/My First World')
  assert(existsSync(folder))
  assert(!existsSync(join(folder,'.git')))
  assert(!existsSync(join(support, 'orchestration.db')), '空白对话只查已有子助手，不创建任务数据库')
  console.log('首次回车创建普通项目，保留模式与草稿，直接使用对话，不额外创建终端。')
}

// A mode change and the end of its motion happen in different frames. Measure only
// after the canvas and the conversation have both settled, then assert the actual seam.
async function settledBoxes(...elements) {
  await Promise.all(elements.map((el) => el.waitFor()))
  const measure = () => Promise.all(elements.map((el) => el.boundingBox()))
  const first = await measure()
  let previous = first
  let stable = 0
  for (let i = 0; i < 30; i++) {
    await delay(75)
    const sample = await measure()
    stable = sample.every(Boolean) && JSON.stringify(previous) === JSON.stringify(sample) ? stable + 1 : 0
    if (stable === 4) return { first, boxes: sample }
    previous = sample
  }
  assert.fail('The layout did not settle: ' + JSON.stringify(previous))
}

async function drag(page, source, destination) {
  const { boxes: [a, b] } = await settledBoxes(source, destination)
  assert(a && b)
  const from = a.x + a.width / 2
  const y = a.y + a.height / 2
  await page.mouse.move(from, y)
  await page.mouse.down()
  try {
    await page.mouse.move(from + 12, y + 2, { steps: 4 })
    await delay(100)
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 24 })
    await delay(180)
  } finally {
    await page.mouse.up()
  }
}

export async function checkStudioRestart(page) {
  const studio = page.frameLocator('iframe[data-noven-studio]')
  await inspectTree(studio,'分镜')
  await studio.locator('[data-entry-path="海岛.md"] .nv-stree-main').first().waitFor()
  await page.locator('[data-noven-layout="dock"]').waitFor()
  await editor(page).getByText('只给分镜。', { exact: false }).first().waitFor()
  assert(!(await editor(page).innerText()).includes('留在原稿里。'))
  await page.getByText('preview/island', { exact: true }).first().waitFor()
  console.log('studio: cold restart restored the linked checkout and only its draft')
}

// Cross the drag threshold and verify the shared grip against the packaged writer and its real undo.
async function verifyCanvasGrip(page, studio, root) {
  const frame = studio.frameLocator('iframe.nv-sp-frame')
  const note = frame.locator('article.sticker[data-source-path="开篇.md"]').first()
  const board = frame.locator('#grid-board')
  await note.waitFor()
  await delay(560)
  const original = await note.boundingBox()
  const area = await board.boundingBox()
  assert(original && area)
  const step = (area.width + 12) / 12
  const center = { x: original.x + original.width / 2, y: original.y + 18 }
  const dy = center.y + 2 * step < 830 ? 2 * step : -2 * step
  const file = join(root, '.noven/spatial-layout.json')
  const saved = () => {
    if (!existsSync(file)) return
    const entry = Object.values(JSON.parse(readFileSync(file, 'utf8'))).find(
      (value) => value?.layout?.['workspace-board']
    )
    return entry?.layout['workspace-board'].find((item) => item.id === 'file-开篇.md')
  }
  const viewport = () => board.evaluate((node) => ({
    top: node.offsetTop,
    scroll: document.getElementById('stage-wrap').scrollTop,
    centered: document.getElementById('desktop').classList.contains('fit-room')
  }))
  const before = saved()
  const initial = await viewport()
  await page.mouse.move(center.x, center.y)
  await page.mouse.down()
  try {
    await page.mouse.move(center.x, center.y + dy, { steps: 16 })
    await frame.locator('#snap-ghost.show').waitFor({ timeout: 3000 })
    assert.equal(await note.evaluate((node) => node.classList.contains('dragging')), true)
  } finally {
    await page.mouse.up()
  }
  await delay(700)
  const after = await note.boundingBox()
  const moved = await viewport()
  assert(after && Math.abs(after.y - original.y) > step * 0.85)
  assert(saved() && before?.row !== saved().row)
  // A real blank-space click keeps focus in the canvas without centering the full grid.
  const landing = await board.evaluate((node, step) => {
    const box = node.getBoundingClientRect()
    for (let y = Math.min(box.bottom, innerHeight) - 82; y > box.top; y -= step) {
      for (let x = box.left + step / 2; x < box.right; x += step) {
        if (document.elementFromPoint(x, y) === node) return { x: x - box.left, y: y - box.top }
      }
    }
  }, step)
  const movedBoard = await board.boundingBox()
  assert(landing && movedBoard, 'expected visible spare space on the board')
  await page.mouse.click(movedBoard.x + landing.x, movedBoard.y + landing.y)
  await page.keyboard.press('Meta+z')
  await delay(800)
  const restored = await note.boundingBox()
  const final = await viewport()
  assert(initial.centered && !moved.centered, 'a short project starts centered and honors a manual placement')
  assert.deepEqual(final, initial, 'undo must also restore the original viewport')
  assert(restored && Math.abs(restored.y - original.y) < 1 && Math.abs(restored.x - original.x) < 1)
  const returned = saved()
  const persisted = JSON.parse(readFileSync(file, 'utf8'))
  assert.equal(Object.values(persisted).find((value) => value?.layout?.['workspace-board'])?.centerContent, true)
  assert.equal(returned?.col, Math.round((original.x - area.x) / step))
  assert.equal(returned?.row, Math.round((original.y - area.y) / step))
  assert.equal(readFileSync(join(root, '开篇.md'), 'utf8'), '玻璃杯里有一粒冰。')
  assert.equal(await frame.locator('[data-work],[data-hand],#snap-ghost.show').count(), 0)
  await studio.locator('[data-entry-path="插画"] .nv-stree-main').first().click()
  await frame.locator('[data-source-path="插画/作品.asar"]').first().waitFor()
  await studio.locator('.nv-project-row .nv-stree-root-main').first().click()
  await note.waitFor()
  await delay(560)
  assert.deepEqual(await viewport(), initial)
  const reopened = await note.boundingBox()
  assert(reopened && Math.abs(reopened.y - original.y) < 1 && Math.abs(reopened.x - original.x) < 1)
  console.log('studio: physical pickup, snap, saved placement and undo preserved the original after return')
}

export async function exerciseStudio(instance, page, home) {
  const root = join(home, '白帆小岛')
  const original = '玻璃杯里有一粒冰。'
  mkdirSync(join(root, '插画'), { recursive: true })
  // A project that builds desktop apps can itself contain archives. They are files,
  // not subtrees. A nested archive used to make the whole project unreadable.
  const { createPackage } = createRequire(join(engine, 'package.json'))('@electron/asar')
  const payload = join(home, '档案内容')
  const nested = join(home, '内层')
  mkdirSync(payload)
  mkdirSync(nested)
  writeFileSync(join(nested, '样稿.txt'), '文件内的预览不属于文件树')
  await createPackage(nested, join(payload, '内部.asar'))
  await createPackage(payload, join(root, '插画', '作品.asar'))
  writeFileSync(join(root, '开篇.md'), original)
  writeFileSync(join(root, '尾声.txt'), '灯塔亮了。')
  writeFileSync(join(root, '开场.command'), '#!/bin/sh\nprintf "海风" > "航标.txt"\n', {
    mode: 0o700
  })
  writeFileSync(
    join(root, '试读.html'),
    '<html lang="zh"><meta charset="utf-8"><body><h1>等潮</h1><script>document.querySelector("h1").textContent="海上来信"</script></body></html>'
  )
  page.setDefaultTimeout(15000)
  const studio = page.frameLocator('iframe[data-noven-studio]')
  const pickFolder = async (directory) => {
    await instance.evaluate(({ dialog, BrowserWindow }, path) => {
      BrowserWindow.getAllWindows()
        .find((w) => !w.isDestroyed() && w.webContents.getType() === 'window')
        ?.setContentSize(1440, 910)
      const pick = dialog.showOpenDialog
      dialog.showOpenDialog = async (...args) => {
        if (!args.at(-1)?.properties?.includes('openDirectory')) return pick(...args)
        dialog.showOpenDialog = pick
        return { canceled: false, filePaths: [path] }
      }
    }, directory)
    await openFolderFromDesk(studio)
  }
  const layout = (mode) => page.locator('[data-noven-layout="' + mode + '"]').waitFor()
  const card = studio
    .frameLocator('iframe.nv-sp-frame')
    .locator('[data-tid="file-开篇.md"]')
    .first()
  const tree = studio.locator('[data-entry-path="尾声.txt"] .nv-stree-main').first()
  await pickFolder(root)
  await card.waitFor()
  const archive = await studio.locator('body').evaluate(async (_, root) => {
    const response = await fetch('api/noven-workspace/files?' + new URLSearchParams({ root }))
    if (!response.ok) return response.status
    const { entries } = await response.json()
    return entries.filter((x) => x.path.startsWith('插画/作品.asar')).map((x) => [x.path, !!x.dir])
  }, root)
  assert.deepEqual(archive, [['插画/作品.asar', false]])
  console.log('studio: nested application archive stayed a single physical file')
  await layout('dock')
  await page.locator('[data-studio-status]').waitFor({ state: 'hidden' })
  await editor(page).waitFor()
  const mode = studio.locator('.nv-mode')
  assert.equal(await mode.count(), 1)
  assert.equal(await mode.innerText(), '手作')
  assert.equal(await mode.getAttribute('data-agent'), 'false')
  assert.equal(await page.locator('[data-studio-read]:visible').count(), 0)
  assert.equal(await page.locator('[data-native-chat-prompt-editor=true]:visible').count(),1)
  assert.equal(await tree.isVisible(),false)
  await inspectTree(studio,'白帆小岛')
  await tree.waitFor()
  await verifyCanvasGrip(page, studio, root)
  const launch = studio
    .frameLocator('iframe.nv-sp-frame')
    .locator('[data-id="file-开场.command"]')
    .first()
  const output = join(root, '航标.txt')
  await button(launch, '启动').click()
  await button(studio, '确认运行').waitFor()
  assert(!existsSync(output))
  await button(studio, '取消').click()
  await button(studio, '确认运行').waitFor({ state: 'hidden' })
  assert(!existsSync(output))
  await button(launch, '启动').click()
  await button(studio, '确认运行').click()
  await button(launch, '查看运行记录 · 已完成').waitFor()
  assert.equal(readFileSync(output, 'utf8'), '海风')
  console.log(
    'studio: run sticker respected cancel and produced output in the right folder on approval'
  )
  const canvas = studio.frameLocator('iframe.nv-sp-frame')
  await button(canvas, '运行 试读').click()
  const preview = canvas.locator('[data-id="file-试读.html"]').frameLocator('iframe')
  await preview.getByRole('heading', { name: '海上来信' }).waitFor()
  await button(canvas, '停止 试读').click()
  console.log('studio: confirmed a live HTML preview in the packaged nested canvas')
  await layout('dock')
  await editor(page).waitFor()
  const originalEditor = await editor(page).elementHandle()
  const sameEditor = async () => assert(await editor(page).evaluate((node, original)=>node===original,originalEditor))
  const field = page.locator('[data-studio-composer]:visible').last()
  const testBox = async () => {
    await sameEditor()
    const [edit, tools] = await Promise.all([editor(page).boundingBox(), field.locator('[data-studio-controls]').boundingBox()])
    assert(edit && tools && edit.height >= 48 && tools.y >= edit.y + edit.height-1)
    assert.equal(await page.locator('[data-studio-line]:visible').count(),0)
    assert.equal(await page.locator('[data-studio-read]:visible').count(),0)
  }
  await testBox()
  await drag(page, tree, editor(page))
  await editor(page).getByText('尾声.txt', { exact: false }).first().waitFor()
  const selected = studio.frameLocator('iframe.nv-sp-frame').locator('article.sticker[data-id="file-开篇.md"].is-selected')
  await card.click()
  await selected.waitFor()
  await button(page, '收起对话').click()
  await button(page, '继续输入').click()
  await layout('compact')
  await sameEditor()
  await page.locator('[data-studio-line]:visible').waitFor()
  await drag(page, card, editor(page))
  await editor(page).getByText('开篇.md', { exact: false }).first().waitFor()
  await selected.waitFor()
  await editor(page).click()
  await page.keyboard.insertText('保留这一句。')
  await editor(page).press('Shift+ArrowLeft')
  await editor(page).press('Shift+ArrowLeft')
  const selection = () => editor(page).evaluate((node) => {
    const value = node.ownerDocument.getSelection()
    return value && { text: value.toString(), anchor: value.anchorOffset, focus: value.focusOffset }
  })
  const mark = await selection()
  assert.equal(mark?.text, '句。')
  assert.equal(await page.locator('[data-studio-read]:visible').count(), 1)
  assert.equal(await page.getByRole('button', { name: '打开侧边对话', exact: true }).count(), 1)
  await button(page, '打开侧边对话').click()
  await layout('dock')
  await testBox()
  assert.deepEqual(await selection(), mark)
  await button(page, '放大对话').click()
  await layout('full')
  await testBox()
  assert.deepEqual(await selection(), mark)
  await editor(page).press('Escape')
  await layout('dock')
  await editor(page).press('Escape')
  await layout('closed')
  const strip = page.locator('[data-studio-rest=edge][data-has-draft]')
  await strip.waitFor()
  const { boxes: [box, canvasArea, opener] } = await settledBoxes(
    page.locator('[data-studio-status]:visible'),
    studio.locator('.nv-workspace'),
    strip.locator('[data-studio-read]')
  )
  assert(opener && opener.width >= 28 && opener.height >= 28, '侧边对话的点击范围不得小于相邻按钮')
  console.log('studio: collapsed bar and canvas', box, canvasArea)
  assert(box && canvasArea && box.height <= 48)
  assert(Math.abs(box.x * 2 + box.width - canvasArea.x * 2 - canvasArea.width) < 3)
  await button(page, '打开侧边对话').click()
  await layout('dock')
  await button(page, '放大对话').click()
  await layout('full')
  await testBox()
  const { first, boxes: [nav, frame] } = await settledBoxes(
    studio.locator('[data-sidebar]'),
    page.locator('[data-noven-assistant]')
  )
  const gap = (nav, frame) => nav && frame ? frame.x - nav.x - nav.width : NaN
  console.log('studio: full conversation seam, first and settled (px)', gap(...first), gap(nav, frame))
  assert(nav && frame && Math.abs(gap(nav, frame)) < 2)
  await button(page, '恢复分栏').click()
  await layout('dock')
  await card.waitFor()
  const resize = async (width) => {
    await instance.evaluate(({ BrowserWindow }, value) => {
      const window = BrowserWindow.getAllWindows().find(
        (w) => !w.isDestroyed() && w.webContents.getType() === 'window'
      )
      window.setContentSize(value, value < 1010 ? 620 : 910)
    }, width)
    await page.waitForFunction((target) => window.innerWidth === target, width)
  }
  await resize(820)
  await layout('dock')
  await card.waitFor()
  await editor(page).getByText('保留这一句。',{exact:false}).last().waitFor()
  // [设计意图] 新宽度已生效但侧栏还没重画时，退出键也只能让画布获得空间。
  // 在第一帧之前发一次，再用真实键盘按一次，防止偶然等到重画完成掩盖时序问题。
  await page.evaluate(() => {
    const beforePaint = () => {
      if (window.innerWidth >= 716) return
      window.removeEventListener('resize', beforePaint, true)
      const key = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      window.dispatchEvent(key)
    }
    window.addEventListener('resize', beforePaint, true)
  })
  await resize(700)
  await page.keyboard.press('Escape')
  await layout('closed')
  await card.waitFor()
  await resize(1440)
  await layout('dock')
  await button(page, '收起对话').click()
  await resize(700)
  await resize(1440)
  await layout('closed')
  // 按住到松开之间，工作条不能滑走，把点击交给旁边的按钮。
  await button(page, '打开侧边对话').click({ delay: 90 })
  await layout('dock')
  await editor(page).getByText('保留这一句。', { exact: false }).last().waitFor()
  await testBox()
  await originalEditor.dispose()
  const draft = await editor(page).innerText()
  for (const text of ['开篇.md', '尾声.txt', '保留这一句。']) assert(draft.includes(text), text)
  assert.deepEqual(
    await page.evaluate(async () => (await window.api.repos.list()).map((r) => r.path)),
    [root]
  )
  assert.equal(readFileSync(join(root, '开篇.md'), 'utf8'), original)
  await exerciseCheckouts(page, home, studio, pickFolder, layout)
  assert.equal(
    await instance.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().some((w) => w.isVisible() || w.isFocused())
    ),
    false
  )
  console.log(
    'studio: opened local project, dragged tree + sticker, kept native draft in expanded workspace and narrow window, preserved deliberate close'
  )
}

// Portaled controls must use the visible desk. The full frame stays under the assistant for drags.
async function exerciseOverlays(page, studio, layout) {
  const assistant = page.locator('[data-noven-assistant]')
  const modal = studio.locator('.nv-engineering-dialog')
  const panel = studio.locator('.nv-engineering')
  await button(studio, '工程').click()
  await button(panel, '新建工作树').click()
  await modal.waitFor()
  await button(modal, '取消').click({ trial: true })
  const desk = await assistant.boundingBox()
  const box = await modal.boundingBox()
  assert(box && desk && box.x + box.width < desk.x)
  assert(Math.abs(box.x + box.width / 2 - desk.x / 2) < 2)
  await button(modal, '取消').click()
  await modal.waitFor({ state: 'hidden' })
  await button(page, '收起对话').click()
  await button(page, '继续输入').click()
  await layout('compact')
  await button(panel, '新建工作树').click()
  await modal.waitFor()
  await assistant.waitFor({ state: 'hidden' })
  await button(modal, '取消').click()
  await assistant.waitFor({ state: 'visible' })
  await button(page, '继续输入').click()
  await layout('compact')
  await editor(page).getByText('留在原稿里。', { exact: false }).first().waitFor()
  const read = page.locator('[data-studio-read]:visible')
  await settledBoxes(assistant, read)
  assert.equal(await read.getAttribute('aria-label'), '打开侧边对话')
  await read.click()
  await layout('dock')
  await button(studio, '工程').click()
  await panel.waitFor({ state: 'hidden' })
  console.log(
    'studio: dialogs fit the visible desk; the floating prompt yields and returns with the draft'
  )
}

// Git returns the previously registered main repository for its linked checkouts.
// A real chat must pick the exact working directory even when this checkout is new to it.
async function exerciseCheckouts(page, home, studio, pickFolder, layout) {
  const main = join(home, '绘本')
  const copy = join(home, '分镜')
  const other = join(home, '未打开的工作树')
  mkdirSync(main)
  const git = (...args) =>
    execFileSync('/usr/bin/git', args, {
      cwd: main,
      env: {
        HOME: home,
        PATH: '/usr/bin:/bin',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null'
      },
      stdio: 'pipe',
      encoding: 'utf8'
    })
  git('init', '-q', '-b', 'main')
  writeFileSync(join(main, '海岛.md'), '一朵云')
  git('add', '海岛.md')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', '海岛')
  await pickFolder(main)
  await layout('dock')
  await page.getByText('main', { exact: true }).first().waitFor()
  await editor(page).waitFor()
  await editor(page).click()
  await page.keyboard.insertText('留在原稿里。')
  await editor(page).getByText('留在原稿里。', { exact: false }).first().waitFor()
  // A fresh linked checkout must be usable even when the main folder list was just cached.
  git('worktree', 'add', '-q', '-b', 'preview/island', copy)
  git('worktree', 'add', '-q', '-b', 'preview/other', other)
  await pickFolder(copy)
  await layout('dock')
  await editor(page).waitFor()
  await page.getByText('preview/island', { exact: true }).first().waitFor()
  assert(!(await editor(page).innerText()).includes('留在原稿里。'))
  await editor(page).click()
  await page.keyboard.insertText('只给分镜。')
  await editor(page).getByText('只给分镜。', { exact: false }).first().waitFor()
  const included = await page.evaluate(async (folder) => {
    const repo = (await window.api.repos.list()).find((item) => item.path === folder)
    return repo?.importedExternalWorktreePaths ?? []
  }, main)
  assert.deepEqual(included, [copy], 'opening a checkout cannot opt in its siblings')
  await pickFolder(main)
  await editor(page).getByText('留在原稿里。', { exact: false }).first().waitFor()
  assert(!(await editor(page).innerText()).includes('只给分镜。'))
  await exerciseOverlays(page, studio, layout)
  await pickFolder(copy)
  await editor(page).getByText('只给分镜。', { exact: false }).first().waitFor()
  await page.getByText('preview/island', { exact: true }).first().waitFor()
  assert.equal(git('status', '--short'), '')
  assert.equal(git('-C', copy, 'status', '--short'), '')
  console.log(
    'studio: separate drafts in the original and a newly linked checkout; both original files unchanged'
  )
}
