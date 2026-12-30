import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

export async function checkProjects({ page, s, c, root, home, originalSession, begin, look, arrange, grant, post, call, hand, waitUntil, pick }) {
  await checkDestination(page,s,post)
  const directoryId=await page.evaluate(()=>window.project.directoryId)
  const other = join(home, '海岛')
  const token = randomUUID()
  const session = randomUUID()
  await mkdir(other)
  await writeFile(join(other, '灯塔.md'), '岛上')
  const choose = async (folder, open = false) => {
    pick(folder)
    if(open){
      await s.locator('.nv-side [data-action=addWorld]').click()
      await s.locator('[data-make=open]').click()
    } else {
      await s.locator('.nv-work-threads .nv-shelf-place').filter({hasText:folder===other?'海岛':'潮汐'}).first().click()
    }
    await page.waitForFunction((value) => window.project?.root === value, folder)
    await c.locator('article[data-id="file-灯塔.md"]').waitFor()
  }
  const read = () => call('noven_canvas_get_state', {}, token)
  const label = title => [{ kind: 'label', id: 'file-灯塔.md', title }]
  const save = (revision, title) => call('noven_canvas_arrange', { revision, ops: label(title) }, token)
  const has = async (folder, title) => (await readFile(join(folder, '.noven/spatial-layout.json'), 'utf8')).includes(title)
  const undo = async (folder, title) => {
    await c.getByText(title, { exact: true }).first().waitFor()
    await c.locator('#grid-board').focus()
    await page.keyboard.press('Meta+z')
    await waitUntil(async () => !await has(folder, title))
  }
  const alternate={session:randomUUID(),token:randomUUID(),root}
  grant(alternate)
  await begin('同项目甲',true)
  const original=await look()
  await post({kind:'view',session:alternate.session,canvasExposed:true})
  await post({kind:'submitted',session:alternate.session,message:'新对话'})
  const opened=hand('enter')
  await post({kind:'view',session:alternate.session,boardTurn:'同项目乙',message:'新对话',canvasExposed:true})
  await opened
  const another=await call('noven_canvas_get_state',{},alternate.token)
  assert.equal((await arrange(original.revision,label('同项目后台'))).status,'saved')
  assert(await has(root,'同项目后台'))
  await assert.rejects(call('noven_canvas_arrange',{revision:another.revision,ops:label('覆盖旧版本')},alternate.token))
  assert(!await has(root,'覆盖旧版本'))
  await post({kind:'board-turn',session:originalSession,turn:'同项目甲',running:false})
  await post({kind:'view',session:alternate.session,canvasExposed:true})
  await post({kind:'view',canvasExposed:true})
  await undo(root,'同项目后台')
  console.log('同项目切换对话，原任务仍可保存，另一场不能用过时凭据覆盖，可撤销')
  for (const order of ['甲先', '乙先','同时','途中切换']) {
    await begin(order, true)
    const a = await look()
    const left = () => arrange(a.revision, label('潮汐' + order))
    const mid = order==='途中切换'
    const started = mid && page.waitForRequest(req=>req.method()==='POST' && req.url().includes('/api/noven-doc') && req.postData()?.includes('潮汐途中切换'))
    const progress = mid && left()
    if (started) await started
    await choose(other, order === '甲先')
    grant({ token, session, root: other })
    const entered = hand('enter')
    await post({ kind: 'view', session, canvasExposed: true })
    await post({ kind: 'submitted', session, message: order })
    await post({ kind: 'view', session, canvasExposed: true, boardTurn: order, message: order })
    await entered
    const b = await read()
    const right = () => save(b.revision, '海岛' + order)
    if (progress || order === '同时') {
      const both = await Promise.all([progress || left(), right()])
      for (const result of both) assert.equal(result.status,'saved')
    } else {
      for (const run of order === '甲先' ? [left, right] : [right, left]) assert.equal((await run()).status, 'saved')
    }
    assert.equal((await look()).atSend.tab, a.atSend.tab)
    assert.equal(await page.evaluate(() => window.project.root), other)
    for (const [folder, title, wrong, text] of [[root, '潮汐', '海岛', '灯火'], [other, '海岛', '潮汐', '岛上']]) {
      assert.ok(await has(folder, title + order))
      assert.ok(!await has(folder, wrong + order))
      assert.equal(await readFile(join(folder, '灯塔.md'), 'utf8'), text)
    }
    await choose(root)
    await undo(root, '潮汐' + order)
    assert.ok(await has(other, '海岛' + order))
    await choose(other)
    await undo(other, '海岛' + order)
    await choose(root)
    console.log(order, '两份排版、原件、回信与撤销独立')
  }
  await post({kind:'view',canvasExposed:true})
  await c.locator('[data-id="file-灯塔.md"]').first().click()
  await post({kind:'submitted',message:'第一封'})
  await c.locator('[data-id="dir-甲"]').first().click()
  await post({kind:'submitted',message:'第二封'})
  await choose(other)
  const start = async (turn,message) => {
    const admitted=hand('enter')
    await post({kind:'board-turn',root,directoryId,session:originalSession,turn,message,running:true})
    await admitted
    return look()
  }
  const first = await start('一','第一封')
  assert.equal(first.selected,'file-灯塔.md')
  const second = await start('二','第二封')
  assert.equal(second.selected,'dir-甲')
  await assert.rejects(arrange(first.revision,label('过期凭据')))
  await writeFile(join(root,'最新.md'),'切走以后新建')
  const inventory=await look('')
  assert.ok(inventory.entries.some(item=>item.path==='最新.md'))
  assert.equal(await page.evaluate(()=>window.project.root),other)
  console.log('发话立即切项目、第二句后台开场、拒绝首轮旧凭据、重新核对后台新文件')

  // Do not let a late acknowledgement for one project's registration block another project's work.
  const surface=s.locator('body')
  await surface.evaluate(()=>{
    const request=window.fetch.bind(window)
    const paused=Promise.withResolvers()
    window.fetch=async (...args)=>{
      const result=await request(...args)
      if(result.url.endsWith('/hand') && JSON.parse(args[1].body).op==='enter'){
        window.finishOpening=()=>{window.fetch=request;paused.resolve()}
        await paused.promise
      }
      return result
    }
  })
  await post({kind:'view',session,canvasExposed:true})
  await post({kind:'submitted',session,message:'等回信'})
  const restored=hand('enter')
  await post({kind:'view',session,canvasExposed:true,boardTurn:'等',message:'等回信'})
  assert.equal((await restored).status(),200)
  await waitUntil(()=>surface.evaluate(()=>!!window.finishOpening))
  try {
    assert.equal((await look()).selected,second.selected)
  } finally {
    await surface.evaluate(()=>window.finishOpening())
  }
  console.log('海岛登记回信延迟期间，潮汐已能独立读取')
  await choose(root)
  await begin('甲仍工作',true)
  const a = await look()
  const b = await read()
  const revoke = page.waitForRequest(req=>req.method()==='POST' && req.url().includes('/api/noven-doc') && req.postData()?.includes('不应落盘'))
  const refused = assert.rejects(save(b.revision,'不应落盘'))
  await revoke
  grant({token:randomUUID(),session,root:other})
  await refused
  assert.equal((await arrange(a.revision,label('仍可写入'))).status,'saved')
  await undo(root,'仍可写入')
  assert.ok(!await has(other,'不应落盘'))
  console.log('后台撤权只停海岛，潮汐仍可写入和撤销')
}


/** The paired computers are test entries. Only the project picker and its message exchange run here. */
async function checkDestination(page,s,post) {
  const computers=Array.from({length:12},(_,index)=>({key:'host-'+index,label:'工作室里的电脑 '+(index+1)}))
  await page.evaluate(()=>{
    window.remoteRequests=[]
    window.room.addEventListener('message',({data})=>{
      if (data.kind==='remote-project') {
        window.remoteRequests.push(data)
        window.room.postMessage({kind:'shelf-result',request:data.request,ok:false,issue:'conflict'})
      }
    })
  })
  await post({kind:'shelf-index',index:{bots:[],computers,places:[]}})
  await s.locator('.nv-side [data-action=addWorld]').click()
  await s.locator('[data-make=create]').click()
  const title=s.locator('.nv-name-line input')
  const tray=s.locator('.nv-entry-tray')
  const device=tray.locator('.nv-destination-toggle')
  const list=tray.locator('.nv-place-options [aria-pressed]')
  const parent=tray.locator('input:not([type=checkbox])')
  await title.fill('海边')
  await tray.locator('.nv-git-option').click()
  await device.click()
  await list.last().click()
  assert.equal((await device.textContent()).trim(),computers.at(-1).label)
  assert.equal(await title.inputValue(),'海边')
  assert.ok(await tray.evaluate(node=>node.scrollWidth<=node.clientWidth+1),'电脑名不能挤走仓库开关')
  assert.ok(await device.locator('span').evaluate(node=>
    node.clientWidth>0 && node.scrollWidth<=node.clientWidth+1 && node.scrollHeight<=node.clientHeight+1
  ),'收起列表后仍能看见选中电脑的尾号')
  await parent.fill('/work')
  await parent.press('Enter')
  await tray.getByRole('alert').waitFor({timeout:2700})
  assert.deepEqual(await page.evaluate(()=>window.remoteRequests.map(({action,computer,folder,git,title})=>
    ({action,computer,folder,git,title}))),[{action:'create',computer:'host-11',folder:'/work',git:true,title:'海边'}])
  assert.equal(await title.inputValue(),'海边')
  assert.equal(await parent.inputValue(),'/work')
  await device.click()
  const visible = await tray.evaluate(node=>{
    const current=node.querySelector('[aria-pressed=true]').getBoundingClientRect()
    const area=node.getBoundingClientRect()
    return current.top>=area.top && current.bottom<=area.bottom
  })
  assert.ok(visible,'再次选电脑时能看到已选中的设备')
  await list.first().click()
  assert.equal(await parent.count(),0)
  assert.equal(await title.inputValue(),'海边')
  assert.equal(await tray.locator('input[type=checkbox]').isChecked(),true)
  await device.click()
  await list.last().click()
  assert.equal(await parent.inputValue(),'','换电脑后不能沿用前一个目录')
  await title.press('Escape')
  await s.locator('[data-make=create]').press('Escape')
  await s.locator('.nv-world-form').waitFor({state:'hidden'})
  await post({kind:'shelf-index',index:{bots:[],computers:[],places:[]}})
  console.log('同一张表单换电脑，远程位置回车只交一次，失败后名字保留，换回本机不带走远程目录')
}
