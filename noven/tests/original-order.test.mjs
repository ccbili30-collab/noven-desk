import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { profile } from './support.mjs'

const original = {
  kind: 'chat', orcaSessionId: 'e5b3101b-87d7-40ac-bbc3-5d8eb3729890',
  title: '两地来信', workspace: '港口', worktreeId: 'book::/Volumes/港口', state: 'done', agent: 'Codex',
}
const other = { ...original, orcaSessionId: 'ac5ca7f0-69a4-45b4-a335-f26770c729e7' }
const question = { kind: 'message', role: 'user', text: '继续' }
const reply = text => ({ kind: 'message', role: 'assistant', text, state: 'done' })
const done = { status: 'done', outcome: 'success' }
const queued = { status: 'timed_out', stage: 'queued' }
const refused = { status: 'refused' }
async function setup(t) {
  const temp = await profile({ NODE_OPTIONS: '--import=' + new URL('./original-host.mjs', import.meta.url) })
  t.after(() => temp.dispose())
  const source = { chats: [original, other], entries: [], verdict: done, verdicts: {} }
  const publish = fields => writeFile(join(temp.home, 'host.json'), JSON.stringify(Object.assign(source, fields)))
  await publish()
  let studio = await temp.start()
  const restart = async () => { studio = await temp.start() }
  async function project(name) {
    const path = join(temp.home, name)
    await mkdir(path)
    assert.equal((await studio.request('noven-projects', {op:'register',root:path})).status,200)
    const {root} = (await studio.projects()).find(row => row.root.endsWith('/' + name))
    const rows = (await studio.call('originalList', {root,other:true})).rows
    for (const row of rows) await studio.call('originalLink', {root,...row})
    const call = (op,fields) => studio.call(op,{root,...rows[0],...fields})
    return {
      send: fields => call('originalSend', { text: question.text,...fields }),
      wait: ticket => call('originalWait', { ticket }),
      read: (...checking) => call('originalRead',{checking}),
      call,
    }
  }
  const sent = async () => (await readFile(join(temp.home,'calls'),'utf8')).trim().split('\n')
    .map(line=>JSON.parse(line)).filter(args=>args[1]==='send').length
  return { a: await project('甲的港口'), b: await project('乙的灯塔'), publish, sent, restart, home:temp.home }
}

test('同一场原对话在两个项目各发同文，重开后按各自的发言收信', async t => {
  const {a,b,sent,restart,home,publish} = await setup(t)
  const first = await a.send()
  await restart()
  const second = await b.send()
  assert.equal(first.position.occurrence,1)
  assert.equal(second.position.occurrence,2)
  assert.equal(second.checking,true)
  assert.equal((await b.wait(second.ticket)).status,'success')
  await publish({entries:[question,reply('第一封信。'),question,reply('第二封信。')]})
  assert.equal((await a.read(second.ticket)).confirmed,undefined)
  const page = await b.read(second.ticket)
  assert.equal(page.confirmed[second.ticket].occurrence,2)
  assert.doesNotMatch(JSON.stringify(page),new RegExp(first.ticket+'|甲的港口|乙的灯塔'))
  assert.equal((await a.wait(first.ticket)).status,'success')
  const third = await a.send()
  assert.equal(third.position.occurrence,3)
  await publish({entries:[]})
  const separate = await b.send({id:other.orcaSessionId})
  assert.equal(separate.position.occurrence,1)
  const location=join(home,'library','links','orders')
  for(const file of await readdir(location)){
    const data=await readFile(join(location,file),'utf8')
    assert.doesNotMatch(data,/甲的港口|乙的灯塔|继续|第一封信|第二封信|两地来信|permission|workspace|project|\/Volumes/)
  }
  assert.equal(await sent(),4)
})

test('先收到乙的答复，甲的结果尚未确定。只为原对话的同一条明确拒绝调整乙的位置', async t => {
  const {a,b,sent,restart,publish} = await setup(t)
  const first=await a.send()
  const second=await b.send()
  await b.wait(second.ticket)
  for (const status of [queued,{...refused,orcaSessionId:other.orcaSessionId},{...refused,requestId:second.ticket}]) {
    await publish({verdicts:{[first.ticket]:status}, entries:[question,reply('乙的回信。')]})
    assert.equal((await b.read(second.ticket)).confirmed,undefined)
  }
  await restart()
  await publish({verdicts:{[first.ticket]:refused}})
  const confirmed=(await b.read(second.ticket)).confirmed[second.ticket]
  assert.equal(confirmed.occurrence,1)
  assert.equal((await a.wait(first.ticket)).status,'refused')
  assert.equal((await b.read(second.ticket)).confirmed[second.ticket].occurrence,1)
  assert.equal((await a.send()).position.occurrence,2)
  assert.equal(await sent(),3)
})

test('两个窗口同时发送，只有原消息最终进入哪一位决定顺序，取消和超时不让位',async t=>{
  const {a,b,publish,sent}=await setup(t)
  const posts=await Promise.all([a.send(),b.send()])
  const ordered=posts.map((post,i)=>({...post,owner:[a,b][i]})).sort((x,y)=>x.position.serial-y.position.serial)
  const [first,second]=ordered
  assert.deepEqual(ordered.map(p=>p.position.occurrence),[1,2])
  await publish({verdict:queued})
  assert.equal((await first.owner.wait(first.ticket)).status,'timed_out')
  await publish({verdict:done,verdicts:{[first.ticket]:{status:'done',outcome:'cancellation'}}})
  assert.equal((await second.owner.wait(second.ticket)).status,'success')
  assert.equal((await second.owner.read(second.ticket)).confirmed[second.ticket].occurrence,2)
  assert.equal((await first.owner.wait(first.ticket)).status,'cancellation')
  assert.equal((await a.send()).position.occurrence,3)
  assert.equal(await sent(),3)
})

test('原地址在选择后、读历史时和即将发送时发生变化，旧消息都不发出',async t=>{
  const {a,publish,sent} = await setup(t)
  await assert.rejects(a.send({directory:'/Volumes/以前的港口'}),/已变化/)
  assert.equal(await sent(),0)
  await publish({readFields:{worktreeId:'test::/Volumes/他处'}})
  await assert.rejects(a.send(),/不匹配|变化/)
  await assert.rejects(a.read(),/不匹配|变化/)
  await publish({readFields:{workspace:'另一份工作区'}})
  await assert.rejects(a.send(),/不匹配|变化/)
  await publish({readFields:undefined,switchAfterRead:{worktreeId:'test::/Volumes/他处'}})
  await assert.rejects(a.send(),/已变化/)
  assert.equal(await sent(),0)
  await publish({switchAfterRead:undefined})
  assert.equal((await a.send()).position.occurrence,1)
  assert.equal(await sent(),1)
})

test('读完旧地址的历史后，在原应用移动了工作目录，尚未发出的消息直接留在本机',async t=>{
  const {a,publish,sent} = await setup(t)
  await publish({switchAfterRead:{worktreeId:'test::/Volumes/他处'}})
  await assert.rejects(a.send(),/已变化/)
  assert.equal(await sent(),0)
  await publish({switchAfterRead:undefined})
  assert.equal((await a.send()).position.occurrence,1)
})

test('一组同文的前序回执超时，另一组已经拒绝，后者仍会得到核对',async t=>{
  const {a,b,publish,sent}=await setup(t)
  const one=await a.send()
  const two=await b.send()
  const three=await a.send({text:'查图'})
  const four=await b.send({text:'查图'})
  await publish({verdicts:{[one.ticket]:queued,[three.ticket]:refused}})
  await b.wait(two.ticket)
  await b.wait(four.ticket)
  const checks=await Promise.all([b.read(two.ticket,four.ticket),b.read(two.ticket,four.ticket)])
  assert.ok(checks.every(page=>!page.confirmed?.[two.ticket]))
  assert.ok(checks.some(page=>page.confirmed?.[four.ticket]?.occurrence===1))
  assert.equal(await sent(),4)
})

test('另一项目不能用同一场原对话取走前一项目的权限提示',async t=>{
  const {a,b,publish,sent}=await setup(t)
  const one=await a.send()
  await publish({verdict:{status:'timed_out',blockedOn:'permission'}})
  assert.deepEqual(await b.wait(one.ticket),{status:'unproven'})
  assert.equal((await a.wait(one.ticket)).stage,'permission')
  assert.equal(await sent(),1)
})

test('升级前留下的旧回执在项目切换后仍占用同文位置，重读不能重复计数',async t=>{
  const {a,b,publish,sent,restart}=await setup(t)
  const {originalMessageKey}=await import('../src/protocol/intelligence.ts')
  const key=await originalMessageKey('user',question.text)
  const old={ticket:crypto.randomUUID(),key,occurrence:1}
  await a.call('originalRead',{legacy:[old]})
  await restart()
  await a.call('originalRead',{legacy:[old]})
  const later=await b.send()
  assert.equal(later.position.occurrence,2)
  await publish({entries:[question,reply('旧问题的回信。'),question,{...reply('正在查。'),state:'running'}]})
  await b.wait(later.ticket)
  await b.read()
  assert.equal((await a.send()).position.occurrence,3)
  assert.equal(await sent(),2)
})
