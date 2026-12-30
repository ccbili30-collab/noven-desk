import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

/** An actual missing project cover, local image picker, real file writer and undo. */
export async function checkPickedCover({page,s,c,disk,root}) {
  const media = () => readdir(join(root,'.noven/media')).catch(error=>{
    if (error.code==='ENOENT') return []
    throw error
  })
  const card = c.locator('article[data-id="file-灯塔.md"]')
  const issue = card.locator('button.nv-cover-cause')
  const bar = c.locator('.nv-face-choice')
  const file = join(import.meta.dirname,'../assets/hero-day.png')
  const before = await disk()
  const shots = process.env.STUDIO_MOTION_SAMPLE
  const shot=async name=>{
    if (!shots) return
    await page.waitForTimeout(320)
    await page.screenshot({path:join(shots,name+'.png')})
  }
  const select = async (choice=file)=>{
    await issue.click()
    const note = s.locator('.nv-problem')
    await note.getByText(/找不到这张封面/).waitFor()
    await shot('缺图原因')
    const [picker] = await Promise.all([
      page.waitForEvent('filechooser'),
      note.getByRole('button',{name:'换图'}).click()
    ])
    await picker.setFiles(choice)
    await bar.waitFor()
    if(choice!==file)return
    await card.locator('[data-trial] img').evaluate(img=>img.decode())
    assert.match(await card.locator('[data-trial] .st-title').innerText(),/灯塔/)
    assert.ok(await card.locator('[data-trial] .ref-scrim').isVisible())
    assert.ok(await bar.evaluate(el=>parseFloat(getComputedStyle(el).borderRadius)>0 && parseFloat(getComputedStyle(el).paddingTop)>0))
    assert.deepEqual(await media(),[])
    assert.equal(await disk(),before)
  }
  await issue.waitFor()
  await shot('缺图')
  const [button,box] = await Promise.all([issue.boundingBox(),card.boundingBox()])
  assert.ok(Math.abs(button.x+button.width-box.x-box.width)<12)
  assert.ok(Math.abs(button.y+button.height-box.y-box.height)<12)
  await issue.click()
  await s.locator('.nv-problem').getByText(/找不到这张封面/).waitFor()
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.url().includes('abadface0000.png') && r.request().resourceType()==='image'),
    s.getByRole('button',{name:'重新载入封面'}).click()
  ])
  assert.equal(response.status(),404)
  await issue.waitFor()
  assert.equal(await issue.count(),1)
  // Reading the diagnosis again must reflect the current image, including restored files.
  const pattern='**/*abadface0000.png*'
  for(const [status,body,message] of [
    [403,'',/无法访问封面/],
    [503,'',/这张封面暂时无法读取/],
    [200,'not an image',/封面文件还在，但无法显示为图片/],
    [200,await readFile(file),/现在能读到图片了/],
  ]){
    const probe=route=>route.request().resourceType()==='fetch'
      ? route.fulfill({status,contentType:'image/png',body})
      : route.continue()
    await page.route(pattern,probe)
    try{
      await issue.click()
      const note=s.locator('.nv-problem')
      await note.getByText(message).waitFor({timeout:4200})
      await page.keyboard.press('Escape')
      await note.waitFor({state:'hidden'})
      assert.equal(await disk(),before)
      assert.deepEqual(await media(),[])
    }finally{await page.unroute(pattern,probe)}
  }
  console.log('封面拒绝读取、暂时不可用、文件损坏和恢复可读能分别查明，查看原因不写盘')
  await select({name:'破损.png',mimeType:'image/png',buffer:Buffer.from('not a picture')})
  await bar.getByText(/无法显示为图片/).waitFor({timeout:3200})
  assert.equal(await bar.getByRole('button',{name:'采用这张卡面'}).count(),0)
  assert.ok(await issue.isVisible())
  await shot('无法试放')
  await bar.getByRole('button',{name:'知道了'}).click()
  await bar.waitFor({state:'detached'})
  assert.deepEqual(await media(),[])
  assert.equal(await disk(),before)
  await select()
  await shot('本地选图')
  const compare=bar.getByRole('button',{name:'对照原样'})
  await compare.click()
  assert.ok(await card.locator('[data-trial]').isHidden())
  await shot('查看原样')
  await compare.click()
  assert.ok(await card.locator('[data-trial]').isVisible())
  await bar.getByRole('button',{name:'不用'}).click()
  await bar.waitFor({state:'detached'})
  await issue.waitFor()
  assert.deepEqual(await media(),[])
  assert.equal(await disk(),before)
  await shot('不用这张')
  await select()
  await bar.getByRole('button',{name:'采用这张卡面'}).click()
  await bar.waitFor({state:'detached'})
  await card.locator('.st-body img:not([data-cover-error])').evaluate(img=>img.decode())
  await issue.waitFor({state:'detached'})
  const images=await media()
  assert.equal(images.length,1)
  assert.ok((await disk()).includes(images[0]))
  await shot('更换完成')
  await c.locator('#grid-board').focus()
  await page.keyboard.press('Meta+z')
  await issue.waitFor()
  assert.ok((await disk()).includes('abadface0000.png'))
  assert.equal(await readFile(join(root,'灯塔.md'),'utf8'),'灯火')
  await shot('撤销换图')
  console.log('封面确实缺失、单独查看、损坏图片不采用、对照、拒绝不上传、采用一次写入、还原旧卡面和保留原稿通过')
}

/** Returning from a different manuscript must await the real document writer. */
export async function checkTrialExit({page,s,c,root,post,begin,look,call,waitUntil},abandon=false) {
  const marker='file-灯塔.md'
  const folder=abandon?'乙':'甲'
  const text=()=>readFile(join(root,folder,'海风.md'),'utf8')
  await begin('doc-pending-'+folder,true)
  const {revision}=await look()
  const proposal=await call('noven_canvas_arrange',{revision,preview:true,
    ops:[{kind:'face',id:marker,art:'studio',caption:'回到灯塔'}]})
  assert.equal(proposal.saved,false)
  await page.waitForFunction(()=>window.trial?.id)
  const id=await page.evaluate(()=>window.trial.id)
  const choose=choice=>post({kind:'choose',id,choice})
  await c.locator('article[data-id="dir-'+folder+'"]').dblclick()
  await c.locator('article[data-id="file-'+folder+'/海风.md"]').dblclick()
  const editor=s.locator('.nv-sp-focus-panel [contenteditable=true]').first()
  await editor.click()
  await page.keyboard.press('End')
  let held=false
  let resume
  const ready=new Promise(done=>{resume=done})
  const pattern='**/api/noven-doc?*'
  const hold=async route=>{
    if(route.request().method()!=='GET') {
      held=true
      await ready
    }
    await route.continue()
  }
  await page.route(pattern,hold)
  await page.keyboard.insertText('海边的草稿')
  await choose('show')
  try{
    await page.waitForTimeout(330)
    assert.ok(await editor.isVisible(),'写入未结束，仍留在原稿')
    assert.equal(held,true,'点开试放时应立即保存原稿')
    assert.equal(await text(),folder)
    if(abandon){
      await choose('decline')
      await page.waitForFunction(()=>!window.trial)
    }
  }finally{resume()}
  if(abandon){
    await waitUntil(async()=>await text()===folder+'海边的草稿')
    await page.waitForTimeout(220)
    assert.ok(await editor.isVisible())
    await page.unroute(pattern,hold)
    console.log('保存时拒绝提议，写入完成后仍停在文稿')
    return
  }
  await editor.waitFor({state:'hidden'})
  await page.unroute(pattern,hold)
  await c.locator('article[data-id="file-灯塔.md"] [data-trial]').waitFor()
  assert.equal(await text(),folder+'海边的草稿')
  await choose('decline')
  await page.waitForFunction(()=>!window.trial)
  console.log('跨页查看试放等待新写入的原稿，保留文字后才离开')
}
