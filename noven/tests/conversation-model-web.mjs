/** Exercise display of a program's own model report, including missing reports. */
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { launchTestBrowser } from './test-browser.mjs'
import { installReporter } from './reporting-program.mjs'
import { profile } from './support.mjs'

if (process.platform === 'win32') {
  console.log('No executable script support on this platform. The structured adapter uses a Unix fixture.')
  process.exit(0)
}
const data = await profile()
let browser
try {
  await installReporter(data,2000)
  const path=join(data.home,'reader.json')
  await writeFile(path,JSON.stringify({id:'reader',title:'试读',kind:'text',command:process.execPath,
    args:[join(import.meta.dirname,'worker.mjs')]}))
  data.agent('install',path)
  const {url,projects}=await data.start()
  browser=await launchTestBrowser()
  const page=await browser.newPage({viewport:{width:1260,height:760}})
  page.setDefaultTimeout(8500)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{ if(m.type()==='error') errors.push(m.text()) })
  const click=name=>page.getByRole('button',{name,exact:true}).first().click()
  const choose=async name=>{
    await click('本轮助手')
    await page.getByRole('menuitem',{name,exact:true}).click()
  }
  const shot=async name=>{
    if(process.env.SHOTS)await page.screenshot({path:join(process.env.SHOTS,name+'.png')})
  }
  await page.goto(url)
  await click('新建项目')
  await page.locator('[data-make=create]').click()
  const title='海边的旅行手记与夏季小屋的修缮记录'
  await page.locator('.nv-found-name input[name=title]').fill(title)
  await click('创建项目')
  await page.frameLocator('.nv-sp-frame').locator('#hall-starter').waitFor()
  const {root}=(await projects()).find(p=>p.root.endsWith('/'+title))
  await click('打开助手')
  const chat=page.locator('.nv-chat')
  const field=chat.locator('textarea'), model=chat.locator('.nv-model')
  await choose('Claude Code')
  await field.fill('请核对第一章。')
  assert.equal(await model.count(),0)
  await field.press('Enter')
  await model.filter({hasText:'本轮模型 · leaf-2.1'}).waitFor()
  await shot('执行程序报告本轮模型')
  const prior=model.filter({hasText:'上轮模型 · leaf-2.1'})
  await prior.waitFor()
  await click('查看工作目录')
  assert.equal(await chat.locator('.nv-original-path code').innerText(),root)
  await page.setViewportSize({width:535,height:530})
  await page.waitForFunction(()=>!document.querySelector('.nv-window').getAnimations().some(a=>a.playState==='running'))
  await shot('目录与上一轮模型')
  const available=await chat.locator('.nv-folder-line').evaluate(line=>{
    const items=[...line.children].map(i=>i.getBoundingClientRect())
    const label=line.querySelector('.nv-model')
    return label.scrollWidth<=label.clientWidth && line.scrollWidth<=line.clientWidth && items.every(i=>i.width>=44 && i.height>0) &&
      items[0].right<=items[1].left
  })
  assert.ok(available,'the folder and reported model must both remain visible')
  await page.reload()
  await prior.waitFor()
  await choose('试读')
  await model.waitFor({state:'detached'})
  await choose('Claude Code')
  await prior.waitFor()
  await field.fill('silent')
  await field.press('Enter')
  await model.waitFor({state:'detached'})
  await chat.getByRole('log').getByText('ready',{exact:true}).nth(1).waitFor()
  assert.equal(await model.count(),0)
  assert.deepEqual(errors,[])
  console.log('Model label follows reported, previous, restored, switched and unreported states.')
} finally {
  await browser?.close()
  await data.dispose()
}
