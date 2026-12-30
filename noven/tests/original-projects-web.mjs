import { openTree } from './open-tree.mjs'
/** Two real project folders, one original chat and one isolated local command. */
import { launchTestBrowser } from './test-browser.mjs'
import assert from 'node:assert/strict'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { profile } from './support.mjs'

const data = await profile({ NODE_OPTIONS: '--import=' + new URL('./original-host.mjs', import.meta.url) })
const chat = {
  kind: 'chat', orcaSessionId: 'dee59526-17be-4565-98ae-fb5c5be68d22', title: '渡船到港',
  agent: 'Codex', workspace: '码头', worktreeId: 'seaside::/Volumes/海边/码头', state: 'done',
}
const question = { kind: 'message', role: 'user', text: '继续' }
const reply = (text, state = 'done') => ({ kind: 'message', role: 'assistant', text, state })
const done = { status: 'done', outcome: 'success' }
const queued = { status: 'timed_out', stage: 'queued' }
const state = { chats: [chat], limited: true, delivery: 'admitted_queued', verdict: queued, verdicts: {} }
const start = [question, reply('上次的回音。'), ...Array.from({ length: 49 }, (_, i) =>
  [{ ...question, text: '来信 ' + (i+1) }, reply('海岸线上的第 ' + (i+1) + ' 个驿站。')]).flat()]
assert.equal(start.length,100)
async function publish(...extra) {
  state.entries = [...start,...extra].slice(-100)
  await writeFile(join(data.home,'host.tmp'),JSON.stringify(state))
  await rename(join(data.home,'host.tmp'),join(data.home,'host.json'))
}
const calls = async verb => (await readFile(join(data.home,'calls'),'utf8')).trim().split('\n')
  .map(line => JSON.parse(line)).filter(row => row[1] === verb)
const shore = '潮声'
const beacon = '灯塔'
const draftA = '先留在潮声，看看下一班船。'
const draftB = '灯塔的草稿，等第二封回信。'
let browser, page
const errors = []
const shot = async name => {
  if (page && process.env.SHOTS) await page.screenshot({path:join(process.env.SHOTS,name+'.png'),animations:'disabled'})
}
try {
  await publish()
  const {url,request,call} = await data.start()
  for (const title of [shore,beacon]) {
    const folder = join(data.home,title)
    await mkdir(folder)
    await writeFile(join(folder,title+'.md'),title+'的原稿')
    const registered = await request('noven-projects',{op:'register',root:folder})
    assert.equal(registered.status,200)
    const {row:{root}} = await registered.json()
    const {rows:[link]} = await call('originalList',{root,other:true})
    await call('originalLink',{root,...link})
  }
  browser = await launchTestBrowser()
  page = await browser.newPage({viewport:{width:1380,height:854}})
  page.setDefaultTimeout(6500)
  page.on('pageerror',error=>errors.push(error.stack || error.message))
  page.on('console',event=>{if(event.type()==='error') errors.push(event.text())})
  await page.goto(url)
  const input = page.getByLabel('回复原对话')
  const box = page.locator('.nv-chat-outbox')
  const log = page.getByRole('log')
  const jump = page.locator('.nv-chat-jump')
  const lastRecord = () => {
    const last = state.entries.at(-1)
    return log.getByText(last.text,{exact:last.kind==='message'})
  }
  const viewLatest = async () => {
    if (await jump.isVisible()) await jump.click()
    await jump.waitFor({state:'hidden'})
    await lastRecord().scrollIntoViewIfNeeded()
  }
  const syncing = box.getByText('正在同步回复',{exact:true})
  const denied = box.getByText('原应用拒绝了这条消息。',{exact:true})
  const review = page.getByText(/^请回原窗口(?:确认|回答)$/)
  const open = async title => {
    await page.locator('.nv-side-foot [data-action=projects]').click()
    await page.locator('#root .nv-mehome .nv-me-libbox-hit').filter({has:page.getByText(title,{exact:true})}).click()
    await page.locator('.nv-project-row').getByText(title,{exact:true}).waitFor()
    const toggle = page.getByRole('button',{name:'打开助手',exact:true})
    if(await toggle.isVisible()) await toggle.click()
    await input.waitFor()
    await lastRecord().waitFor()
  }
  async function send() {
    await input.fill(question.text)
    const response = page.waitForResponse(r=>r.url().endsWith('/api/assistants') &&
      r.request().postDataJSON().op === 'originalSend')
    await input.press('Enter')
    const receipt = await (await response).json()
    assert.ok(receipt.ticket)
    await page.waitForFunction(()=>document.querySelector('.nv-compose textarea')?.value==='')
    return receipt
  }

  // No new user row yet. A permission wait and a private draft belong to the first project.
  await open(shore)
  const first = await send()
  state.verdicts[first.ticket] = {status:'timed_out',blockedOn:'permission'}
  await publish()
  await review.waitFor()
  await input.fill(draftA)
  await open(beacon)
  assert.equal(await input.inputValue(),'')
  assert.equal(await box.count(),0)
  assert.equal(await review.count(),0)
  const second = await send()
  assert.deepEqual([first.position.occurrence,second.position.occurrence],[2,3])
  assert.ok(second.checking)
  async function checkSticker(attention) {
    const click = name => page.getByRole('button',{name,exact:true}).first().click()
    const menu = name => page.getByRole('menuitem',{name,exact:true}).click()
    await click('对话选项')
    await menu('浮在画布上')
    await click('收成贴纸')
    const sticker = page.locator('.nv-mini-chat')
    await sticker.waitFor()
    assert.equal(await sticker.getAttribute('data-alert'),attention?'true':null)
    assert.equal(await sticker.innerText(), attention || chat.title)
    await sticker.click()
    await click('对话选项')
    await menu('左右并排')
    await input.waitFor()
  }
  // A pending event in the shared transcript cannot identify the requesting project.
  // The receipt of the local request is the only evidence for an action prompt.
  for (const [blockedOn, text] of [['permission','申请调整潮声原稿'], ['question','请选潮声的章节']]) {
    state.verdicts[first.ticket] = {status:'timed_out',blockedOn}
    await publish({kind:blockedOn==='permission'?'approval':'question',pending:true,text})
    await log.getByText(text,{exact:false}).waitFor()
    assert.equal(await review.count(),0,'shared history must not ask the other project to act')
    assert.equal(await log.getByText(/请回原窗口(?:确认|回答)/).count(),0)
    if (blockedOn==='permission') {
      await viewLatest()
      await shot('跨项目·灯塔只有原记录')
      await checkSticker()
    }
    await open(shore)
    await page.waitForFunction(stage=>Object.entries(sessionStorage).some(([key,value])=>
      key.includes('.outbox.') && key.includes('潮声') && JSON.parse(value).pending.some(p=>p.stage===stage)),blockedOn)
    await review.waitFor()
    const permission = blockedOn==='permission'
    const label = permission?'请回原窗口确认':'请回原窗口回答'
    assert.equal(await page.getByText(/请回原窗口(?:确认|回答)/).count(),1)
    const action = box.getByText(label,{exact:true})
    assert.equal(await action.count(),1)
    const signal = await action.evaluate(node=>{
      const mark = getComputedStyle(node,'::before')
      const row = node.parentElement.getBoundingClientRect()
      const self = node.getBoundingClientRect()
      return mark.display !== 'inline' && parseFloat(mark.width)>0 && parseFloat(mark.height)>0 &&
        self.height<=24 && Math.abs(self.left-row.left)<1 && self.right<=row.right
    })
    assert.equal(signal,true,'the action and its visible status dot must fit on a single aligned line')
    await viewLatest()
    await shot(permission?'跨项目·潮声等待确认':'跨项目·潮声等你回答')
    await checkSticker(permission?'等待确认':'等你回答')
    await open(beacon)
    assert.equal(await review.count(),0)
    assert.equal(await log.getByText(/请回原窗口(?:确认|回答)/).count(),0)
  }
  console.log('两边保留同一份原记录，权限和提问只向发起项目提示一次。')
  state.verdicts[second.ticket] = done
  const arrived = [question,reply('潮声的第一艘船已经靠岸。')]
  await publish(...arrived)
  await syncing.waitFor()
  await input.fill(draftB)
  await page.reload()
  await log.getByText(arrived[1].text,{exact:true}).waitFor()
  await syncing.waitFor()
  assert.equal(await review.count(),0)
  assert.equal(await input.inputValue(),draftB)
  state.verdicts[first.ticket] = done
  const shared = reply('只看到一条完整答复。')
  await publish(question,question,shared)
  await log.getByText(shared.text,{exact:true}).waitFor()
  await page.waitForFunction(()=>Object.entries(sessionStorage).some(([key,value])=>
    key.includes('.outbox.') && key.includes('灯塔') && JSON.parse(value).pending.some(p=>!p.checking)))
  await syncing.waitFor()
  await open(shore)
  await syncing.waitFor()
  await open(beacon)
  await syncing.waitFor()
  console.log('两条同文紧邻且只有一条答复，两边都保留提醒。')
  const writing = [question,reply('灯塔的第二艘船还在海上。','running')]
  const later = [question,reply('这是下一班船的回信。')]
  await publish(...arrived,...writing,...later)
  await log.getByText(later[1].text,{exact:true}).waitFor()
  assert.equal(await syncing.count(),1)
  await viewLatest()
  await shot('跨项目·灯塔仍待核对')

  await open(shore)
  await box.waitFor({state:'hidden'})
  assert.equal(await input.inputValue(),draftA)
  await viewLatest()
  await shot('跨项目·潮声已核对')
  await open(beacon)
  await syncing.waitFor()
  assert.equal(await input.inputValue(),draftB)
  const ready = [question,reply('灯塔的第二艘船也到了。')]
  const previous = [...arrived,...ready,...later]
  await publish(...previous)
  await log.getByText(ready[1].text,{exact:true}).waitFor()
  await box.waitFor({state:'hidden'})
  assert.equal(await input.inputValue(),draftB)
  await viewLatest()
  await shot('跨项目·灯塔已核对')
  assert.equal((await calls('send')).length,2)
  console.log('潮声与灯塔共用同一场原对话的顺序。两处独立草稿、确认请求和回复提醒均留在本项目。')
  console.log('旧发言移出一百条，第一条完成和第三轮答复均未撤掉第二条提醒。切换、重开后仍能逐条核对。')

  // Leave the first project before the decision. The other project must not need to reopen it.
  await open(shore)
  const third = await send()
  await box.getByText('排队中',{exact:true}).waitFor()
  await input.fill(draftA)
  await open(beacon)
  const fourth = await send()
  state.verdicts[fourth.ticket] = done
  const single = [...previous,question,reply('只有后一封进入了原文。')]
  await publish(...single)
  await syncing.waitFor()
  await input.fill(draftB)
  await page.reload()
  await log.getByText(single.at(-1).text,{exact:true}).waitFor()
  await syncing.waitFor()
  state.verdicts[third.ticket] = {status:'refused'}
  await publish(...single)
  await box.waitFor({state:'hidden'})
  assert.equal(await denied.count(),0)
  assert.equal(await input.inputValue(),draftB)
  await open(shore)
  await denied.waitFor()
  assert.equal(await input.inputValue(),draftA)
  await shot('跨项目·只在潮声取回原文')
  await box.getByRole('button',{name:'取回原文'}).click()
  assert.equal(await input.inputValue(),draftA+'\n\n'+question.text)
  await open(beacon)
  assert.equal(await input.inputValue(),draftB)
  assert.equal(await box.count(),0)
  console.log('第三次被明确拒绝后，第四次在灯塔直接核对到自己的回信。只有潮声可取回被拒原文。')
  // Keep the return path open after submission, switch projects, then lose the
  // original window. Neither the closed draft nor its receipt belongs to the beacon.
  await open(shore)
  const accepted = Promise.withResolvers()
  const release = Promise.withResolvers()
  const delay = async route => {
    if (route.request().postDataJSON().op !== 'originalSend' || route.request().postDataJSON().root.endsWith('/灯塔'))
      return route.continue()
    const response = await route.fetch()
    accepted.resolve(await response.json())
    await release.promise
    await route.abort().catch(()=>{})
  }
  await page.route('**/api/assistants',delay)
  const arrival = [...single,question,reply('第五封到港了。'),question]
  try {
    await input.fill(question.text)
    await input.press('Enter')
    const fifth = await Promise.race([accepted.promise,page.waitForTimeout(4500).then(()=>undefined)])
    assert.ok(fifth?.ticket)
    await open(beacon)
    assert.equal(await input.inputValue(),draftB)
    const sixth = await send()
    assert.equal(sixth.position.occurrence,fifth.position.occurrence+1)
    assert.equal(sixth.checking,true)
    state.verdicts[fifth.ticket] = done
    state.verdicts[sixth.ticket] = done
    await publish(...arrival,reply('第六封仍在写。','running'))
    await syncing.waitFor()
    await log.getByText('第六封仍在写。',{exact:true}).waitFor()
    await input.fill(draftB)
    await page.reload()
    await syncing.waitFor()
  } finally {
    release.resolve()
    await page.unroute('**/api/assistants',delay)
  }
  await syncing.waitFor()
  await log.getByText('第六封仍在写。',{exact:true}).waitFor()
  assert.equal(await input.inputValue(),draftB)
  assert.equal(await page.getByRole('button',{name:'已核对',exact:true}).count(),0)
  await publish(...arrival,reply('第六封已经抵达。'))
  await log.getByText('第六封已经抵达。',{exact:true}).waitFor()
  await box.waitFor({state:'hidden'})
  await open(shore)
  assert.equal(await input.inputValue(),question.text)
  await page.getByRole('button',{name:'已核对',exact:true}).click()
  await input.fill(draftA)
  await open(beacon)
  assert.equal(await input.inputValue(),draftB)
  assert.equal(await box.count(),0)
  console.log('第五次已受理，发送结果返回前切到灯塔再发一次，重开时丢失先前的发送结果。第五次的提醒仍在潮声，第六次只等自己的回信。')

  // Live references stay with their own unsent draft. Restart restores no file grants.
  const chip = page.locator('.nv-compose-above .nv-chat-ref')
  const attach = async title => {
    await openTree(page)
    const file = title + '.md'
    await page.locator('[data-entry-path="' + file + '"]').click({button:'right'})
    await page.getByText('添加到 AI 对话',{exact:true}).click()
    await chip.getByRole('button',{name:file}).waitFor()
    assert.equal(await chip.count(),1)
  }
  await attach(beacon)
  await open(shore)
  assert.equal(await chip.count(),0)
  await attach(shore)
  await open(beacon)
  await chip.getByRole('button',{name:'灯塔.md'}).waitFor()
  assert.equal(await chip.count(),1)
  assert.equal(await input.inputValue(),draftB)
  await shot('跨项目·灯塔的引用')
  await open(shore)
  await chip.getByRole('button',{name:'潮声.md'}).waitFor()
  assert.equal(await chip.count(),1)
  await page.reload()
  await page.getByRole('alert').filter({hasText:'曾有引用'}).waitFor()
  assert.equal(await chip.count(),0)
  assert.ok(await page.getByRole('button',{name:'发送',exact:true}).isDisabled())
  await open(beacon)
  await page.getByRole('alert').filter({hasText:'曾有引用'}).waitFor()
  assert.equal(await chip.count(),0)
  assert.equal(await input.inputValue(),draftB)
  console.log('两份不同的原稿引用切换后各归其主。重开后只提醒重新选择，没有恢复授权或代发。')
  assert.deepEqual((await calls('send')).map(row=>row[3]),Array(6).fill('--text=继续'))
  assert.deepEqual(errors,[])
  console.log('按下发送六次，原应用实际收到六次请求。自动重发零次，页面报错零次。')
} catch(error) {
  if (errors.length) console.error(errors)
  await shot('跨项目·未通过')
  throw error
} finally {
  await browser?.close()
  await data.dispose()
}
