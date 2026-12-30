import test from 'node:test'
import assert from 'node:assert/strict'
import { writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { profile } from './support.mjs'

test('原会话按目录筛选，关联跨重启保留，失败不重发，解除后禁止访问', async (t) => {
  const data = await profile()
  t.after(() => data.dispose())
  const mock = data.home + '/transport.mjs'
  await writeFile(
    mock,
    `
    import child from 'node:child_process'
    import {syncBuiltinESMExports} from 'node:module'
    let count=0, waited=false
    child.execFile=(file,args,opts,cb)=>{
      if(!file.endsWith('/bin/orca'))throw Error('unexpected command')
      const chat={kind:'chat',orcaSessionId:'12345678-1234-1234-1234-123456789012',workspace:'test',worktreeId:'test::/old'}
      const result={
        list:{agents:[chat,{...chat,kind:'terminal'}]},show:{places:[chat]},
        read:{...chat,entries:[{kind:'message',role:'assistant',text:'收到'}]},
        wait:{...chat,requestId:args[2],status:'done',outcome:'success'}
      }[args[1]]
      if(args[1]==='wait'&&!waited){
        waited=true
        return cb({code:2,stdout:JSON.stringify({ok:true,result:{...result,status:'timed_out',stage:'queued'}})})
      }
      if(args[1]==='send'&&++count===2&&args[3]==='--text=--now')
        return cb(null,{stdout:JSON.stringify({ok:true,result:{status:'accepted',receipt:{...chat,requestId:chat.orcaSessionId}}})})
      cb(null,{stdout:JSON.stringify({ok:!!result,result})})
    }
    syncBuiltinESMExports()
  `,
  )
  data.env.NODE_OPTIONS = '--import=' + pathToFileURL(mock)
  const first = await data.start()
  assert.equal((await first.call('originalList')).rows.length, 0)
  const { rows } = await first.call('originalList', { other: true })
  assert.equal(rows.length, 1)
  const chat = rows[0]
  assert.equal(chat.directory, '/old')
  await assert.rejects(first.call('originalLink', { ...chat, directory: first.root }))
  await assert.rejects(first.call('originalLink', { ...chat, agent: 'stale' }))
  await first.call('originalLink', chat)
  const { call } = await data.start()
  assert.equal((await call('originalLinks'))[0].id, chat.id)
  await assert.rejects(call('originalSend', { ...chat, text: '失败' }))
  const { ticket } = await call('originalSend', { ...chat, text: '--now' })
  assert.equal((await call('originalWait', { ...chat, ticket })).stage, 'queued')
  assert.equal((await call('originalWait', { ...chat, ticket })).status, 'success')
  assert.equal((await call('originalRead', chat)).entries[0].text, '收到')
  await call('originalRemove', chat)
  await assert.rejects(call('originalRead', chat))
  await assert.rejects(call('originalSend', { ...chat, text: '禁止' }))
})

test('moving the original workspace always blocks reading and sending', async (t) => {
  const data = await profile({ NODE_OPTIONS: '--import=' + new URL('./original-host.mjs', import.meta.url) })
  t.after(() => data.dispose())
  const { call,root } = await data.start()
  const chat = {
    kind: 'chat',
    orcaSessionId: '51edb1eb-5646-483e-bb5a-9c658ed908b2',
    workspace: 'art',
    worktreeId: 'art::/art',
    agent: 'codex',
  }
  const control = (patch) =>
    writeFile(join(data.home, 'host.json'), JSON.stringify({ chats: [{ ...chat, ...patch }], entries: [] }))
  await control({})
  const [linked] = (await call('originalList', { other: true })).rows
  await call('originalLink', linked)
  await writeFile(join(root,'原件.md'),'同名替换品')
  const stale={kind:'reference',label:'原件',root,path:'原件.md',fileId:'wrong-file-id'}
  await assert.rejects(call('originalSend',{...linked,text:'核对',refs:[stale]}),/原件|引用/)
  for (const moved of [{ workspace: 'other' }, { worktreeId: 'art::/elsewhere' }]) {
    await control(moved)
    await assert.rejects(call('originalRead', linked), /工作区或助手已变化/)
    await assert.rejects(call('originalSend', { ...linked, text: 'stay here' }), /工作区或助手已变化/)
  }
  const commands = (await readFile(join(data.home, 'calls'), 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line)[1])
  assert.equal(commands.filter((op) => op === 'read' || op === 'send').length, 0)
  await control({})
  assert.deepEqual((await call('originalRead', linked)).entries, [])
})

test('同文排队只接受原会话、原发送编号的明确结果', async (t) => {
  const data = await profile({ NODE_OPTIONS: '--import=' + new URL('./original-host.mjs', import.meta.url) })
  t.after(() => data.dispose())
  const { call } = await data.start()
  const chat = {
    kind: 'chat', agent: 'codex', workspace: 'art', worktreeId: 'art::/art',
    orcaSessionId: '3e4fbc29-c411-4103-b5e3-55d4fbd55e01',
  }
  const set = (verdict) => writeFile(join(data.home, 'host.json'),
    JSON.stringify({ chats: [chat], entries: [], delivery: 'admitted_queued', verdict }))
  await set({})
  const [original] = (await call('originalList', { other: true })).rows
  await call('originalLink', original)
  const { ticket } = await call('originalSend', { ...original, text: '继续' })
  const refused = { status: 'refused', reason: 'not admitted' }
  for (const [verdict, expected] of [
    [refused, 'refused'],
    [{ ...refused, requestId: chat.orcaSessionId }, 'unproven'],
    [{ ...refused, orcaSessionId: ticket }, 'unproven'],
    [{ status: 'done', outcome: 'success' }, 'success'],
    [{ status: 'done', outcome: 'failure' }, 'failure'],
    [{ status: 'done', outcome: 'cancellation' }, 'cancellation'],
    [{ status: 'fenced' }, 'fenced'],
    [{ status: 'done', outcome: 'refused' }, 'unproven'],
    [{ status: 'success' }, 'unproven'],
    [{ status: 'timed_out', stage: 'syncing' }, 'timed_out'],
  ]) {
    await set(verdict)
    const result = await call('originalWait', { ...original, ticket })
    assert.equal(result.status, expected, JSON.stringify(verdict))
    assert.notEqual(result.stage, 'syncing')
  }
  const calls = (await readFile(join(data.home, 'calls'), 'utf8')).trim().split('\n').map(line => JSON.parse(line))
  assert.equal(calls.filter(args => args[1] === 'send').length, 1)
})

test('明确拒绝入队无须等待，原应用没有确认时仍须核对', async (t) => {
  const data = await profile({ NODE_OPTIONS: '--import=' + new URL('./original-host.mjs', import.meta.url) })
  t.after(() => data.dispose())
  const { call } = await data.start()
  const chat = {
    kind:'chat', orcaSessionId:'17c9c5f2-3e9f-4f02-9bac-638922960995',
    title:'等回音', workspace:'海边', worktreeId:'book::/book', agent:'codex',
  }
  const set = fields => writeFile(join(data.home,'host.json'),JSON.stringify({ chats:[chat], ...fields }))
  await set({rejectBeforeAdmission:true})
  const [linked] = (await call('originalList', {other:true})).rows
  await call('originalLink', linked)
  const post = () => call('originalSend',{...linked,text:'继续'})
  assert.deepEqual(await post(), {refused:true})
  await set({reject:['send']})
  await assert.rejects(post, /未确认送达/)
  const log = (await readFile(join(data.home,'calls'),'utf8')).trim().split('\n').map(line=>JSON.parse(line)[1])
  assert.equal(log.filter(op=>op==='send').length,2)
  assert.equal(log.filter(op=>op==='wait').length,0)
})


test('an assistant switch in the same workspace is readable but only a deliberate relink enables sending', async (t) => {
  const data = await profile({ NODE_OPTIONS: '--import=' + new URL('./original-host.mjs', import.meta.url) })
  t.after(() => data.dispose())
  const { call } = await data.start()
  const source = {
    kind: 'chat', title: '第一稿', workspace: 'art', worktreeId: 'art::/art',
    orcaSessionId: '51edb1eb-5646-483e-bb5a-9c658ed908b2', agent: 'codex',
  }
  const publish = (patch, readFields = {}) => writeFile(join(data.home,'host.json'), JSON.stringify({
    chats: [{ ...source, ...patch }], entries: [{ kind:'message', role:'assistant', text:'旧稿' }], readFields,
  }))
  await publish({})
  const [linked] = (await call('originalList', { other:true })).rows
  await call('originalLink', linked)
  const changed = { title:'改稿', agent:'another' }
  await publish(changed)
  const page = await call('originalRead', linked)
  assert.equal(page.entries[0].text, '旧稿')
  assert.equal(page.reconnect.agent, changed.agent)
  assert.equal(page.reconnect.title, changed.title)
  assert.equal((await call('originalLinks'))[0].agent, source.agent)
  await assert.rejects(call('originalSend', { ...linked, text:'old' }), /助手已变化/)
  await assert.rejects(call('originalSend', { ...page.reconnect, text:'new' }), /助手已变化/)
  await publish(changed, {agent:'switched'})
  await assert.rejects(call('originalRead', linked), /不匹配/)
  await publish({agent:'switched'})
  await assert.rejects(call('originalLink', page.reconnect), /已变化/)
  await publish(changed)
  await call('originalLink', page.reconnect)
  await assert.rejects(call('originalSend', { ...linked, text:'old' }), /助手已变化/)
  assert.equal((await call('originalRead',page.reconnect)).reconnect, undefined)
  assert.ok((await call('originalSend', { ...page.reconnect, text:'继续' })).ticket)
  const commands = (await readFile(join(data.home,'calls'),'utf8')).trim().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(commands.filter(c => c[1] === 'send').map(c=>c[3]), ['--text=继续'])
})
