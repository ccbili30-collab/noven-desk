/** Verify actual pixels, input projection, replay and the handover between two live works. */
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { checkMode } from './mode-smoke.mjs'

const button = (scope, name) => scope.getByRole('button', { name, exact: true }).first()
const pane = (page, kind) => page.locator('[data-preview-pane="' + kind + '"]').first()
const image = (p) => p.locator('.nv-run-current .nv-run-pixels > img, .nv-live-page[data-visible] webview').first()
const point = ({ x, y, width, height }) => ({
  x: Math.floor(x + width / 2),
  y: Math.floor(y + height / 2)
})
async function sameImage(screen, receipt) {
  await screen.waitFor()
  assert.equal(await screen.evaluate((el) => el.complete && el.naturalWidth), receipt.width)
  assert((await screen.getAttribute('src')).split(',')[1] === receipt.image, '同一份工具返回图')
}
async function live(p, person = false) {
  await image(p).waitFor({timeout:6000})
  if(await p.getAttribute('data-preview-pane')==='page') {
    assert(await p.locator('.nv-live-page[data-visible] webview').isVisible(),'画布直显实际运行的页面')
  }
  assert.equal(await p.getAttribute('data-phase'), 'live')
  assert.equal(await p.getAttribute('data-owner'), person ? 'person' : 'assistant')
}
/**
 * Count optional rewind images, excluding the images returned by tools.
 * @param {object} page Studio page.
 * @param {string} windowId Observed preview window.
 * @param {number} duration Sampling time in milliseconds.
 * @returns {Promise<{frames: number, bytes: number}>} Count and encoded character total.
 */
export async function visualTraffic(page, windowId, duration = 1000) {
  return page.evaluate(async ([id, ms]) => {
    let frames = 0,
      bytes = 0
    const release = window.api.app.onStudioPreview(({ update }) => {
      if (
        update.type === 'frame' &&
        update.watch &&
        update.frame.id === id &&
        update.frame.jpeg &&
        !update.frame.sight
      ) {
        frames++
        bytes += update.frame.jpeg.length
      }
    })
    await new Promise((resolve) => setTimeout(resolve, ms))
    release()
    return { frames, bytes }
  }, [windowId, duration])
}
async function outsideChat(context) {
  const { page, studio, editor, save } = context
  const full = page.locator('[data-preview-deck]:visible')
  for (const agent of [true, false]) {
    await checkMode({ page, studio, editor, save }, agent, agent ? '会话在前' : '画布在前')
    const bounds = await full.boundingBox()
    const canvas = await studio.locator('.nv-workspace').boundingBox()
    assert(Math.abs(bounds.x - canvas.x) < 3 && Math.abs(bounds.width - canvas.width) < 3)
    await live(pane(page, 'page'))
  }
  if (process.argv.includes('--preview-wide')) {
    await button(page, '收起对话').click()
    await editor.waitFor({ state: 'hidden', timeout: 4600 })
    await delay(470)
    await save('并排看游戏和视频')
    const left = await pane(page, 'page').boundingBox()
    const right = await pane(page, 'video').boundingBox()
    assert(
      left && right && left.x + left.width <= right.x && Math.abs(left.y - right.y) < 3,
      '收起对话后按并排查看'
    )
    await button(page, '打开侧边对话').click({ timeout: 4200 })
    await editor.waitFor({ timeout: 4200 })
    await delay(480)
    await live(pane(page, 'page'))
  }
  await button(full, '收起运行画面').click()
  await full.waitFor({ state: 'hidden' })
  await delay(460)
  await save('收起')
  return async () => {
    await page.locator('[data-preview-trigger]:visible').first().click()
    await full.waitFor()
    await live(pane(page, 'page'))
  }
}
async function switchAway({page,studio,save},id) {
  const current = studio.locator('section[data-project][data-here=true]').first()
  const name = await current.locator('.nv-shelf-place strong').first().innerText()
  const game=pane(page,'page')
  const actions=game.locator('.nv-run-recent')
  await button(game,'查看操作记录').click()
  const earlier=actions.getByRole('button',{name:/拖动/}).first()
  await earlier.waitFor()
  const label=await earlier.innerText()
  await button(game,'收起操作记录').click()
  const deck=page.locator('[data-preview-deck]:visible')
  await button(deck,'固定运行画面').click()
  await button(game,'查看操作记录').click()
  await earlier.click()
  await game.locator('footer[data-mode=review]').waitFor()
  await studio.locator('.nv-side [data-action=addWorld]').first().click()
  await studio.locator('[data-make=create]').first().click()
  const title=studio.locator('.nv-found-name input[name=title]').first()
  await title.fill('岬角')
  await title.press('Enter')
  await current.filter({hasText:'岬角'}).waitFor()
  await deck.waitFor({state:'hidden'})
  const idle=await visualTraffic(page,id)
  assert.equal(idle.frames,0)
  assert.equal(await page.locator('[data-preview-pane]').count(),0)
  assert.equal(await page.locator('[data-parked] footer[data-mode=review]').count(),0)
  await studio.locator('.nv-shelf-place').filter({hasText:name}).first().click()
  await current.filter({hasText:name}).waitFor()
  await deck.waitFor()
  await live(game)
  await game.locator('footer[data-mode=live]').waitFor()
  await live(pane(page,'video'))
  const surface=pane(page,'video').locator('.nv-run-movie > canvas')
  await surface.waitFor()
  const colors=()=>surface.evaluate(video=>{
    const meter=document.createElement('canvas')
    meter.width=24
    meter.height=16
    const ctx=meter.getContext('2d')
    ctx.drawImage(video,0,0,24,16)
    const pixels=ctx.getImageData(0,0,24,16).data
    return pixels.filter((channel,i)=>i%4!==3&&channel>95).length
  })
  const until=Date.now()+3500
  while(await colors()<30&&Date.now()<until)await delay(75)
  assert.ok(await colors()>=30,'回到原来的暂停视频时应显示彩色样片')
  await button(deck,'继续跟随助手切换画面').click()
  await button(game,'查看操作记录').click()
  await earlier.waitFor()
  assert.equal(await earlier.innerText(),label)
  await earlier.click()
  await game.locator('footer[data-mode=review]').waitFor()
  await save('换项目后回看拖动')
  await game.locator('footer button').first().click()
  await game.locator('footer[data-mode=live]').waitFor()
}

export async function checkGame(context) {
  const { page, call, save } = context
  const game = pane(page, 'page')
  const movie = pane(page, 'video')
  const desktop = page.locator('[data-preview-deck]:visible')
  const launch = await call({ action: 'open', file: '风筝邮局.html' })
  const id = launch.id
  await live(game)
  if (process.argv.includes('--preview-retain')) {
    const reference = async (task) => {
      await call({ action: 'reference', task })
      await delay(540)
      if(!await desktop.isVisible()) await save('运行页离开')
      assert(await desktop.isVisible(), '作品留在原处 ' + task)
      await live(game)
    }
    await reference('list')
    await reference('read')
    await button(desktop, '收起运行画面').click()
    await desktop.waitFor({state:'hidden'})
    await page.locator('[data-preview-trigger]:visible').first().click()
    await desktop.waitFor({timeout:2700})
    await reference('read')
    await reference('verify')
    console.log('补读与列目录后仍能看见同一页。主动找回后继续查验也不被收走。')
  }
  const field = point(launch.targets.find((v) => v.label === '给远方的留言'))
  const send = point(launch.targets.find((v) => v.label === '放飞'))
  await delay(580)
  await save('风筝邮局')
  const tryGame = (data) => call({ id, ...data })
  const settings = page.locator('[data-settings-sidebar]')
  const owner = page.locator('[data-noven-layout]')
  const view = await owner.getAttribute('data-studio-preview-owner')
  assert(view)
  await context.studio.locator('.nv-side-foot [data-action=settings]').click()
  await settings.waitFor()
  assert.equal(await owner.getAttribute('data-studio-window'), null)
  assert.equal(await owner.getAttribute('data-studio-preview-owner'), view)
  await tryGame({ action: 'click', ...field })
  const text = await tryGame({ action: 'type', text: '小满，等风来的时候见。' })
  assert.equal(text.id, id)
  assert(await settings.isVisible())
  await button(settings, '回到画布').click()
  await settings.waitFor({ state: 'hidden' })
  await live(game)
  console.log('设置页遮住工作台时，整窗取图已收回，原作品收到点击和输入。')
  await delay(420)
  await button(game, '助手所见').click()
  const original = game.locator('.nv-run-vision img')
  await sameImage(original, text)
  await button(game, '标出助手收到的控件位置').click()
  assert.equal(await game.locator('.nv-run-box').count(), text.targets.length)
  await delay(820)
  await save('助手所见')
  await button(game, '助手所见').click()
  await tryGame({ action: 'click', ...send })
  await delay(630)
  await save('放飞')
  const first = await tryGame({ action: 'drag', x: 825, y: 212, toX: 525, toY: 246 })
  assert.equal(first.id, id)
  await delay(625)
  assert.equal((await tryGame({ action: 'look' })).title, '风筝邮局 · 1 / 3')
  await save('第一枚邮戳')
  if (process.argv.includes('--preview-records')) {
    await button(page, '操作记录').click()
    const record = page.locator('.studio-records')
    await record.getByRole('menuitem', { name: /输入/ }).first().click()
    const receipt = record.locator('.record-content')
    await receipt.waitFor()
    await delay(630)
    console.log('记录条目', (await receipt.innerText()).slice(0, 233))
    await save('操作记录')
    const displayed = receipt.locator('[data-preview-result] img')
    await sameImage(displayed, text)
    assert((await receipt.innerText()).includes('给远方的留言'))
    assert(!(await receipt.innerText()).includes('"id"'))
    await page.keyboard.press('Escape')
    await record.waitFor({ state: 'hidden' })
  }
  const film = await call(
    { action: 'open', file: '飞往湖心岛.mp4' },
    false,
    '第一枚邮戳收到了。一起看游戏和飞行录像，下一枚交给你。'
  )
  const project = async (action, more = {}) => call({ id: film.id, action, ...more })
  await live(movie)
  assert((await call({ action: 'list' })).windows.some((i) => i.id === id))
  const running = await project('play')
  assert.equal(running.media.paused, false)
  await delay(690)
  await save('两扇窗口')
  const paused = await project('pause')
  assert(paused.media.paused && paused.media.time > running.media.time)
  const moved = await project('seek', { time: 0.4 })
  assert(Math.abs(moved.media.time - 0.4) < 0.21)
  await button(movie, '助手所见').click()
  await sameImage(movie.locator('.nv-run-vision img'), moved)
  await project('play')
  await delay(1170)
  await save('实时与助手所见')
  if (process.argv.includes('--preview-wide')) {
    const now = await image(movie).boundingBox()
    const received = await movie.locator('.nv-run-vision img').boundingBox()
    assert(
      now &&
        received &&
        now.x + now.width <= received.x &&
        Math.min(now.width, received.width) > 280,
      '宽的区域内直接左右对照'
    )
  }
  await button(movie, '助手所见').click()
  await button(game, '上一步').click()
  const held = game.locator('[data-mode="review"]')
  await held.waitFor()
  const frozen = await image(game).getAttribute('src')
  await tryGame({ action: 'key', key: 'ArrowDown' })
  await tryGame({ action: 'scroll', x: 525, y: 269, deltaY: 30 })
  assert((await image(game).getAttribute('src')) === frozen, '回看时保留所选画面')
  await save('回看时仍可操作')
  await button(game, '下一步').click()
  await button(game, '播放回看').click()
  await delay(480)
  await button(game, '回到实时').click()
  await held.waitFor({ state: 'hidden' })
  await button(game, '我来操作').click()
  const person = game.locator('[data-preview-input]')
  await person.waitFor()
  await live(game, true)
  await save('我来操作')
  const before = await project('look')
  for (const action of ['click', 'close']) {
    const error = await call({ id, action, ...(action === 'click' ? { x: 28, y: 88 } : {}) }, true)
    assert.match(error, /作者/)
  }
  const options = await person.boundingBox()
  const contact = (x, y) => [
    options.x + (x * options.width) / launch.width,
    options.y + (y * options.height) / launch.height
  ]
  await page.mouse.move(...contact(525, 300))
  await page.mouse.down()
  await page.mouse.move(...contact(286, 398), { steps: 16 })
  await page.mouse.up()
  await delay(850)
  await save('我接着拖动')
  const watched = await project('pause')
  assert(watched.media.time > before.media.time || before.media.time >= before.media.duration - 0.1)
  await button(game, '交给助手').click()
  await person.waitFor({ state: 'hidden' })
  const next = await tryGame({ action: 'look' })
  assert.equal(next.title, '风筝邮局 · 2 / 3')
  await button(game, '放大这个窗口').click()
  await movie.waitFor({ state: 'hidden' })
  await delay(560)
  if (process.argv.includes('--preview-wide')) await button(game, '查看原尺寸').click()
  await tryGame({ action: 'click', x: 828, y: 375 })
  await delay(900)
  if (process.argv.includes('--preview-wide')) {
    const viewport = await game.locator('.nv-run-current .nv-run-stage').boundingBox()
    const screen = await image(game).boundingBox()
    assert(screen.width === 1152)
    const inside = screen.x + 828 > viewport.x && screen.x + 828 < viewport.x + viewport.width
    assert(inside && screen.x < viewport.x, '原图模式会把远端落点移回视野')
    await save('放大时跟到落点')
    await button(game, '适应窗口').click()
  }
  const delivered = await tryGame({ action: 'look' })
  assert.equal(delivered.title, '风筝邮局 · 信已送达')
  await save('助手寄达')
  await button(game, '返回并排').click()
  await live(movie)
  if (process.argv.includes('--preview-layout')) {
    const budget = process.argv.includes('--preview-budget')
    if (budget) {
      const live = await visualTraffic(page, id)
      console.log('游戏运行一秒内传送到画布的帧数和编码字符数', live)
      assert(live.frames > 0 && live.frames <= 22)
    }
    const back = await outsideChat(context)
    if (budget) {
      const idle = await visualTraffic(page, id)
      console.log('收起一秒内传送到画布的帧数和编码字符数', idle)
      assert.equal(idle.frames, 0)
    }
    await tryGame({ action: 'look' })
    assert.equal(await desktop.count(), 0, '手工收起后不争抢画布')
    await back()
    await save('重新打开')
  }
  if(process.argv.includes('--preview-return')){
    const before=await project('seek',{time:1.35})
    await switchAway(context,id)
    const after=await project('look')
    assert.ok(after.media.paused&&Math.abs(before.media.time-after.media.time)<.03,JSON.stringify(after.media))
  }
  await delay(590)
  await project('close')
  await call({ action: 'close', id })
  await save('留在最近画面')
}
