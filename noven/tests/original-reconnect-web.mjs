/** Test a renamed host chat with two same-title continuations using an isolated host. */
import assert from 'node:assert/strict'
import { launchTestBrowser } from './test-browser.mjs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { profile } from './support.mjs'
const data = await profile({ NODE_OPTIONS:'--import=' + new URL('./original-host.mjs', import.meta.url) })
const old = { kind:'chat', orcaSessionId:'6ca82e68-d4c8-4d72-adbc-0e6cceb39910',
  title:'第一稿', agent:'codex', worktreeId:'book::/old', workspace:'book', state:'done' }
const recent = { ...old, orcaSessionId:'fbc09a38-9df3-4bfa-abb0-16bcbbd7d8ed',
  updatedAt:1797792094682, lastAssistantMessage:'这里有最新修订' }
const earlier = { ...old, orcaSessionId:'4e79b55a-b436-48aa-93c9-2cd31b3067fd',
  updatedAt:1797684760637, lastAssistantMessage:'第一次校对' }
const publish = async chats => writeFile(join(data.home,'host.json'), JSON.stringify({
  chats, entries:[{kind:'message',role:'assistant',state:'done',text:'记录仍在'}],
  verdict:{status:'timed_out',stage:'queued'},
}))
let browser, page
try {
  const { url, request, call } = await data.start()
  let root = join(data.home, '草稿集')
  await mkdir(root)
  await writeFile(join(root,'开篇.md'),'正文')
  const registered = await request('noven-projects',{op:'register',root})
  assert.equal(registered.status,200)
  root = (await registered.json()).row.root
  await publish([old])
  const { rows:[link] } = await call('originalList',{root,other:true})
  await call('originalLink',{root,...link})
  await publish([{...old,title:'新标题',agent:'antigravity'},earlier,recent,
    {...old,orcaSessionId:crypto.randomUUID(),worktreeId:'book::/other'}])
  browser = await launchTestBrowser()
  page = await browser.newPage({viewport:{width:1420,height:860}})
  page.setDefaultTimeout(7500)
  const errors = []
  page.on('pageerror',e=>errors.push(e.message))
  const input = page.getByLabel('回复原对话')
  const button = name => page.getByRole('button',{name,exact:true}).first()
  const calls = async () => (await readFile(join(data.home,'calls'),'utf8')).trim().split('\n')
    .map(line=>JSON.parse(line)).filter(args=>args[1]==='send')
  await page.goto(url)
  await page.locator('.nv-side-foot [data-action=projects]').click()
  await page.locator('.nv-me-libbox-hit').filter({hasText:'草稿集'}).click()
  await page.locator('.nv-project-row').getByText('草稿集',{exact:true}).waitFor()
  await button('打开助手').click()
  await page.getByRole('log').getByText('记录仍在').waitFor()
  const candidates = page.locator('.nv-reconnect > button')
  await candidates.nth(1).waitFor()
  assert.equal(await candidates.count(),2)
  assert.match(await candidates.first().innerText(),/这里有最新修订/)
  await input.fill('原对话的私人草稿')
  await input.press('Enter')
  assert.equal(await button('发送').isEnabled(),false)
  assert.equal((await calls()).length,0)
  if (process.env.SHOTS) await page.screenshot({path:join(process.env.SHOTS,'同名对话核对.png')})
  await candidates.first().click()
  await page.locator('.nv-reconnect').waitFor({state:'detached'})
  await page.getByRole('log').getByText('记录仍在').waitFor()
  assert.equal(await input.inputValue(),'')
  const links = await call('originalLinks',{root})
  assert.deepEqual(links.map(c=>c.id),[recent.orcaSessionId,old.orcaSessionId])
  assert.equal(links[1].agent,'codex')
  assert.ok(!JSON.stringify(links).includes(recent.lastAssistantMessage))
  assert.equal((await calls()).length,0)
  await input.fill('继续修订')
  const reply = page.waitForResponse(r=>r.url().endsWith('/api/assistants') && r.request().postDataJSON().op==='originalSend')
  await input.press('Enter')
  assert.ok((await (await reply).json()).ticket)
  const sends = await calls()
  assert.equal(sends.length,1)
  assert.equal(sends[0][2],'orca_session_id:'+recent.orcaSessionId)
  assert.equal(sends[0][3],'--text=继续修订')
  await page.locator('.nv-thread-title').click()
  await page.locator('.nv-conversation').filter({hasText:old.orcaSessionId.slice(0,6)}).click()
  await button('改用 Antigravity').waitFor()
  assert.equal(await input.inputValue(),'原对话的私人草稿')
  await button('改用 Antigravity').click()
  await page.locator('.nv-reconnect').waitFor({state:'detached'})
  await page.waitForFunction(()=>!document.querySelector('.nv-submit')?.disabled)
  assert.equal(await input.inputValue(),'原对话的私人草稿')
  assert.equal((await calls()).length,1)
  assert.deepEqual(errors,[])
  console.log('Same-title conversations: chose exact destination, retained separate drafts, one explicit send.')
} finally {
  await browser?.close()
  await data.dispose()
}
