/** Exercise a full canvas, bad media and a closed-window replacement on the installed tool path. */
import { setTimeout as delay } from 'node:timers/promises'
import { join } from 'node:path'
import { appendFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const button = (scope, name) => scope.getByRole('button', { name, exact: true }).first()
async function pauseReading(page, studio, call, save) {
  assert((await call({ read: "sed -n '1,14p' 界面/按钮/入口.ts" })).length > 30)
  const file = studio.locator('.nv-sp-focus-panel')
  await file.locator('textarea').waitFor({ timeout: 6200 })
  await button(page, '停在这里看').click({ timeout: 5300 })
  await save('在代码这里停一下')
  const content = await file.locator('textarea').inputValue()
  return async () => {
    await delay(550)
    assert(!(await page.locator('[data-preview-deck]:visible').count()))
    assert(await file.isVisible())
    assert.equal(await file.locator('textarea').inputValue(), content)
    await save('后台打开游戏仍能继续读代码')
    await button(page, '继续看').click({ timeout: 4500 })
    await page.locator('[data-preview-deck]:visible').waitFor({ timeout: 4200 })
  }
}
export async function checkGrid({ project, page, studio, call, save }) {
  const deck = page.locator('[data-preview-deck]:visible')
  const windows = deck.locator('[data-preview-pane]:visible')
  const open = (file, fail = false) => call({ action: 'open', file }, fail)
  const resume = process.argv.includes('--preview-pause')
    ? await pauseReading(page, studio, call, save)
    : null
  const game = await open('风筝邮局.html')
  await resume?.()
  writeFileSync(join(project, '风筝 · 开场.jpg'), Buffer.from(game.image, 'base64'))
  writeFileSync(join(project, '坏图.jpg'), 'incomplete')
  writeFileSync(join(project, '坏片.mp4'), 'incomplete')
  const poster = await open('风筝 · 开场.jpg')
  assert.equal(poster.kind, 'image')
  const movie = await open('飞往湖心岛.mp4')
  await call({ action: 'play', id: movie.id })
  assert.equal(await windows.count(), 3)
  await save('游戏视频和照片')
  const broken = await open('坏片.mp4')
  const view = await call({ id: broken.id, action: 'look' })
  assert.equal(view.media.failed, true)
  const error = deck.getByText('无法播放这段视频。', { exact: true })
  await error.waitFor({ timeout: 4100 })
  assert.equal(await windows.count(), 4)
  await save('四扇窗口中的坏片')
  const positions = await windows.evaluateAll((elements) =>
    elements.map((el) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return {
        x,
        y,
        width,
        height,
        overflow: el.querySelector('header').scrollWidth - el.clientWidth
      }
    })
  )
  assert(
    positions.every((el) => el.overflow <= 2),
    JSON.stringify(positions)
  )
  assert(
    positions[0].y === positions[1].y &&
      positions[2].y === positions[3].y &&
      positions[1].x > positions[0].x
  )
  const fourth = (await call({ action: 'list' })).windows
  assert.equal(fourth.length, 4)
  await open('风筝邮局.html', true)
  assert.deepEqual(
    (await call({ action: 'list' })).windows.map((v) => v.id),
    fourth.map((v) => v.id)
  )
  assert((await call({ id: movie.id, action: 'pause' })).media.time > 0)
  await button(windows.first(), '放大这个窗口').click()
  assert.equal(await windows.count(), 1)
  await call({ id: broken.id, action: 'close' })
  const follow = page.locator('.watch-controls [title="回到运行画面"]:visible').first()
  await follow.waitFor({ timeout: 4700 })
  await delay(320)
  await follow.click()
  const ended = deck.locator('[data-phase="ended"]:visible')
  await ended.waitFor({ timeout: 3800 })
  assert.equal(await windows.count(), 1)
  assert.match(await ended.locator('header').innerText(), /坏片/)
  await save('从工作条回到刚关的窗口')
  await button(ended, '返回并排').click()
  await button(ended, '上一步').click()
  await ended.locator('[data-past=true]').waitFor({ timeout: 3000 })
  const still = await ended.locator('img').first().getAttribute('src')
  await open('不存在.html', true)
  assert.equal(await ended.locator('img').first().getAttribute('src'), still)
  assert.equal(
    (await call({ action: 'list' })).windows.some((item) => item.id === broken.id),
    false
  )
  await open('坏图.jpg', true)
  const newest = button(deck, '查看新窗口')
  await newest.waitFor({ timeout: 4800 })
  assert.equal(await windows.count(), 4)
  assert.equal(await ended.locator('img').first().getAttribute('src'), still)
  await save('保留眼前回看')
  await newest.click()
  await ended.waitFor({ state: 'hidden' })
  const failed = deck.locator('[data-phase="failed"]')
  await failed.getByText(/无法显示这张图片/).waitFor({ timeout: 4500 })
  await save('无法解码')
  await button(failed, '移除回看').click()
  await failed.waitFor({ state: 'hidden' })
  const second = await open('风筝邮局.html')
  assert.notEqual(second.id, game.id)
  assert.equal(await windows.count(), 4)
  const mark = game.targets.find((t) => t.label === '放飞')
  const fire = async (id) =>
    call({
      id,
      action: 'click',
      x: Math.floor(mark.x + mark.width / 2),
      y: Math.floor(mark.y + mark.height / 2)
    })
  await fire(second.id)
  await delay(550)
  const first = await call({ id: game.id, action: 'look' })
  const changed = await call({ id: second.id, action: 'look' })
  assert.notEqual(changed.title, first.title)
  assert(
    first.targets.some((t) => t.label === '放飞') &&
      !changed.targets.some((t) => t.label === '放飞')
  )
  await save('同一游戏两次打开各自独立')
  const currentGame = deck.locator('[data-preview-pane=page]:visible[style*="order: 3"]')
  await button(currentGame, '放大这个窗口').click({timeout:2700})
  const original = await currentGame.elementHandle()
  for (const enlarged of [true, false]) {
    if (!enlarged) await button(currentGame, '返回并排').click()
    await button(deck, '打开作品').click()
    const picker=deck.locator('[data-preview-picker]')
    await button(picker, '风筝邮局.html').click()
    await picker.waitFor({state:'hidden', timeout:3800})
    assert.equal(await windows.count(), 1)
    assert(await original.isVisible(), '打开同一作品要保留已经操作的第二扇窗口')
  }
  await save('再次打开保留手中的游戏')
  await button(currentGame, '返回并排').click()
  assert.equal((await call({ action:'list' })).windows.length,4)
  await call({id:poster.id,action:'close'})
  appendFileSync(join(project,'风筝邮局.html'), '<title>新版本</title>')
  const updated = await open('风筝邮局.html')
  const latest = await currentGame.elementHandle()
  await button(deck.locator('[data-preview-pane=page][style*="order: 0"]'), '放大这个窗口').click({timeout:3200})
  await button(deck, '打开作品').click()
  const choices=deck.locator('[data-preview-picker]')
  await button(choices, '风筝邮局.html').click()
  await choices.waitFor({state:'hidden',timeout:3600})
  assert(await latest.isVisible(), '原件已变时采用仍然匹配的窗口')
  assert.equal(await windows.count(),1)
  await button(windows.first(), '返回并排').click()
  for (const id of [game.id, movie.id, second.id, updated.id]) await call({ id, action: 'close' })
  assert.equal(await deck.locator('[data-phase="ended"]:visible').count(), 4)
  await button(deck, '打开作品').click()
  await button(deck.locator('[data-preview-picker]'), '风筝邮局.html').click()
  const personal = deck.locator('[data-owner="person"][data-phase="live"]')
  await personal.locator('[data-preview-input]').waitFor({ timeout: 5100 })
  assert.equal(await windows.count(), 4)
  assert.equal((await call({ action: 'list' })).windows.length, 0)
  await save('四个回看也能手动打开')
  await button(personal, '关闭这个窗口').click()
  await personal.waitFor({ state: 'hidden' })
}
