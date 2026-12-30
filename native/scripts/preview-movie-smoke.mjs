/** The file, the work grid and the tool must share the actual playhead in both opening orders. */
import { copyFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

export async function checkMovie({ page, studio, call, save, instance, project }) {
  const file = '飞往湖心岛.mp4'
  const original = studio.locator('.nv-sp-focus-panel .nv-fp-video-stage video')
  const tree = studio.locator('.nv-stree-row[data-entry-path="' + file + '"] .nv-stree-main')
  const deck = page.locator('[data-preview-deck]:visible')
  const tile = deck.locator('[data-preview-pane=video]')
  const trigger = page.locator('[data-preview-trigger]:visible').first()
  const read = () => original.evaluate(video => ({ paused:video.paused, time:video.currentTime }))
  const close = () => studio.locator('.nv-sp-focus-panel [data-action=close]').click()
  const noGuest = async () => {
    const count = await instance.evaluate(({ webContents }) =>
      webContents.getAllWebContents().filter(w => w.getURL().startsWith('https://preview.noven.invalid/')).length
    )
    assert.equal(count, 0, '不用另开网页播放器')
  }
  const open = () => call({action:'open',file})
  const first = await open()
  const control = (action,extra={}) => call({id:first.id,action,...extra})
  await noGuest()
  await original.waitFor({timeout:4300})
  assert(!await deck.isVisible(),'单独观看录像时显示带控制条的原件')
  const hand = page.locator('[data-work-stage][data-action="preview"] > .nv-assistant-cursor')
  await hand.waitFor({timeout:4500})
  const paper = page.locator('[data-work-stage][data-action="preview"] [data-stage-page]')
  await paper.waitFor({state:'hidden',timeout:2800})
  const onPicture = async () => {
    const [video, pen] = await Promise.all([original.boundingBox(), hand.boundingBox()])
    return video && pen && pen.x >= video.x && pen.x < video.x + video.width &&
      pen.y >= video.y && pen.y < video.y + video.height
  }
  const until = Date.now() + 2000
  while (!await onPicture() && Date.now() < until) await delay(32)
  assert(await onPicture(),'助手指针应落在视频上，不能盖着一张操作卡')
  await save('助手打开就是画布原件')
  const seek = await control('seek',{time:.64})
  assert(seek.media.paused && Math.abs(seek.media.time-.64)<.03)
  const again = await open()
  assert.equal(again.id,first.id)
  assert.equal(again.media.time,seek.media.time)
  assert.equal((await call({action:'list'})).windows.length,1)
  await control('play')
  if (!await deck.isVisible()) await trigger.click({timeout:3600})
  const view = tile.getByRole('button',{name:'在画布中打开视频'})
  await view.waitFor({timeout:3800})
  const current = () => view.locator('canvas').evaluate(canvas=>canvas.toDataURL())
  const from = await current()
  await delay(320)
  assert.notEqual(await current(),from,'分屏应显示前进的画面')
  await save('分屏中的录像')
  await view.click()
  await original.waitFor({timeout:4800})
  const playing = await read()
  assert(!playing.paused && playing.time>.64, JSON.stringify(playing))
  await control('pause')
  const paused = await read()
  assert(paused.paused && paused.time>=playing.time)
  await control('seek',{time:.38})
  assert(Math.abs((await read()).time-.38)<.03)
  await save('打开同一份录像')
  const duration = await original.evaluate(video=>video.duration)
  if (duration > 24) {
    const spot = 19
    await control('seek',{time:spot})
    const state = await original.evaluate(video=>({time:video.currentTime,read:video.readyState,error:video.error?.code}))
    assert(!state.error && state.read>=2 && Math.abs(state.time-spot)<.04,JSON.stringify(state))
    await save('原件中段')
  }
  console.log('先从助手打开，再点画布，画面与进度一致')
  const pausedBookmark=(await read()).time
  await control('close')
  assert.equal(await original.count(),1,'工具结束时仍保留本人正在查看的原件')
  await close()
  await original.waitFor({state:'detached'})
  await tree.click({timeout:4200})
  await original.waitFor({timeout:4800})
  await original.evaluate(async video=>{
    if (video.readyState<2) await new Promise(resolve=>video.addEventListener('loadeddata',resolve,{once:true}))
    video.pause()
  })
  assert(Math.abs((await read()).time-pausedBookmark)<.04, '文件树打开保留上次的查看位置')
  await original.press('Space')
  await delay(130)
  await original.press('Space')
  const held=await read()
  assert(held.paused)
  await call({action:'open',file},true)
  const linked=(await call({action:'list'})).windows.find(item=>item.kind==='video' && item.phase==='live')
  assert.equal(linked?.control,'person')
  await call({id:linked.id,action:'play'},true)
  assert.deepEqual(await read(),held)
  if (!await deck.isVisible()) await trigger.click()
  await tile.getByRole('button',{name:'交给助手'}).click()
  await tile.getByRole('button',{name:'我来操作'}).waitFor({timeout:3400})
  await deck.getByRole('button',{name:'收起运行画面',exact:true}).click()
  await original.evaluate(video=>{
    video.currentTime=.81
  })
  const second = await open()
  assert.equal(second.id,linked.id)
  assert(second.media.paused && Math.abs(second.media.time-.81)<.03, JSON.stringify(second.media))
  await noGuest()
  await call({id:second.id,action:'play'})
  await delay(160)
  assert(!(await read()).paused)
  await original.press('Space')
  const stopped = await read()
  assert(stopped.paused)
  await call({id:second.id, action:'play'},true)
  await call({action:'open', file},true)
  assert.deepEqual(await read(),stopped,'接管后重复打开不能把原件重新播放')
  await save('在文件里接管')
  if (!await deck.isVisible()) await trigger.click()
  const picker=deck.locator('[data-preview-picker]')
  const owner=tile.getByRole('button',{name:'交给助手'})
  await owner.waitFor()
  for(const type of ['browse','type']){
    await deck.getByRole('button',{name:'打开作品',exact:true}).click()
    await picker.waitFor()
    if(type==='browse')await picker.getByRole('button',{name:file,exact:true}).click()
    else{
      const path=picker.getByRole('textbox')
      await path.fill(file)
      await path.press('Enter')
    }
    await picker.waitFor({state:'hidden',timeout:4000})
    await owner.waitFor()
    assert.deepEqual(await read(),stopped)
  }
  const panel = tile.locator('[data-preview-transfer]').last()
  await panel.waitFor({ timeout:4200 })
  await panel.click()
  const returned = await call({id:second.id,action:'look'})
  assert.equal(returned.media.time, stopped.time)
  assert.equal((await call({action:'list'})).windows.length,1,'重开原件不会新建另一扇运行窗口')
  await tile.getByRole('button',{name:'我来操作',exact:true}).waitFor({timeout:3500})
  await deck.getByRole('button',{name:'收起运行画面',exact:true}).click()
  await close()
  await original.waitFor({state:'detached'})
  if (!await deck.isVisible()) await trigger.click()
  await view.waitFor()
  const path=join(project,file)
  const old=path+'.backup'
  renameSync(path,old)
  try {
    copyFileSync(old,path)
    await view.click()
    await deck.getByText('作品、项目或启动命令变了，请重新选择。',{exact:true}).waitFor({timeout:4900})
    assert.equal(await original.count(),0)
    await save('同名视频待重新选择')
  } finally {
    renameSync(old,path)
  }
  await call({id:second.id,action:'close'})
  console.log('先从文件树打开，再由助手播放，本人按暂停后接管，交还时进度未变')
}
