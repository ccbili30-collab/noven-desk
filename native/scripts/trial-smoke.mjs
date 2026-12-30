import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'

/** Finish the assistant turn before the author's decision. Fail one write in an isolated project. */
export async function checkCoverChoice({page,studio,editor,canvas,project,save}) {
  const card=canvas.locator('article[data-id="file-灯塔.md"]').first()
  await card.click()
  await canvas.locator('article.is-selected[data-id="file-灯塔.md"]').waitFor()
  await editor.click()
  await page.keyboard.insertText('给灯塔试放一张封面，等我选。')
  await page.locator('[data-studio-key]:visible').last().click()
  const choose=canvas.locator('.nv-face-choice [data-action=trialUse]')
  await choose.waitFor()
  await page.getByText('请看看灯塔的试放封面。',{exact:true}).first().waitFor()
  await page.locator('[data-studio-status] .watch-controls').getByText(/等你选择卡面/).first().waitFor()
  await save('01-收工后等待选择')
  const disk=join(project,'.noven/spatial-layout.json')
  const saved=()=>existsSync(disk)&&readFileSync(disk,'utf8').includes('海边的来信')
  assert(!saved())
  let attempts=0
  const path='**/api/noven-doc?*'
  const fail=route=>{
    const req=route.request()
    if(req.method()!=='POST'||new URL(req.url()).searchParams.get('path')!=='.noven/spatial-layout.json')return route.continue()
    attempts++
    if(attempts===1)return route.fulfill({status:200,contentType:'application/json',body:'incomplete'})
    return route.continue()
  }
  await page.route(path,fail)
  await choose.click()
  const retry=studio.getByRole('button',{name:'重试保存排版'})
  await retry.waitFor()
  const locate=page.locator('[data-studio-status]').getByText(/卡面 · 灯塔/)
  await locate.waitFor()
  assert.equal(await page.locator('[data-noven-choice="failed"]:visible').count(),0)
  assert.equal(await canvas.locator('.nv-face-choice:visible').count(),0)
  await locate.click()
  await studio.locator('.nv-layout-notice [data-action=retryLayout]:focus').waitFor()
  assert.equal(attempts,1)
  await save('02-重试和工作条')
  assert.equal(attempts,1)
  assert(!saved())
  const bounds=await retry.boundingBox()
  const label=await page.locator('[data-studio-status]').boundingBox()
  assert(label&&bounds&&bounds.y+bounds.height<=label.y,JSON.stringify({label,bounds}))
  await retry.click()
  await retry.waitFor({state:'detached'})
  await card.locator(':scope > .nv-illustration figcaption').waitFor({state:'attached'})
  await page.unroute(path,fail)
  assert.equal(attempts,2)
  assert(saved())
  await save('03-采用已保存')
  console.log('正常收工保留卡面，第一次保存失败，工作条没有遮挡，点一次重试后保存')
}
