import assert from 'node:assert/strict'
import test from 'node:test'
import { writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { profile } from './support.mjs'

globalThis.document = { documentElement: { lang:'zh' } }
const { reconcile, receipts, waitingForHost, settle } = await import('../src/frontend/assistant/readback.ts')
delete globalThis.document

test('同一会话改用另一助手后同文都在第一位，只核对当前助手的回执', async t => {
  const data = await profile({ NODE_OPTIONS:'--import=' + new URL('./original-host.mjs', import.meta.url) })
  t.after(() => data.dispose())
  const chat = { kind:'chat', orcaSessionId:'4337f45b-d771-461f-87e6-61c9ebec6c5b',
    title:'来信', workspace:'港口', worktreeId:'book::/港口', state:'done' }
  const publish = (agent, entries = []) => writeFile(join(data.home,'host.json'), JSON.stringify({
    chats:[{ ...chat, agent }], entries, verdict:{status:'done',outcome:'success'},
  }))
  let { call } = await data.start()
  const send = async agent => {
    await publish(agent)
    const [link] = (await call('originalList', {other:true})).rows
    await call('originalLink', link)
    const result = await call('originalSend', {...link,text:'检查'})
    assert.equal(result.position.occurrence,1)
    assert.equal((await call('originalWait',{...link,ticket:result.ticket})).status,'success')
    return { ticket:result.ticket, binding:result.binding, text:'检查', stage:'syncing', ...result.position }
  }
  const first = await send('old')
  const second = await send('new')
  await publish('new',[
    { kind:'message',role:'user',text:'检查' },
    { kind:'message',role:'assistant',state:'done',text:'已核对' },
  ])
  ;({call} = await data.start())
  const read = () => call('originalRead', {id:chat.orcaSessionId,unbound:[first.ticket,second.ticket]})
  const page = await read()
  const reconcileAfterReload = rows => reconcile(receipts(JSON.parse(JSON.stringify(rows))),page,new Map())
  const retained = reconcileAfterReload([first, second])
  assert.deepEqual(retained.map(row=>row.ticket), [first.ticket])
  assert.equal(retained[0].stage,'unseen')
  assert.equal(waitingForHost(retained[0]),false)
  assert.deepEqual(reconcileAfterReload(retained),retained)
  assert.deepEqual(settle(retained,retained[0],'checked'),[])
  assert.equal(second.binding,page.binding)
  assert.notEqual(first.binding,page.binding)
  // A pre-upgrade ticket is migrated only when the current assistant's existing
  // order already knew the exact receipt. Unknown legacy records stay visible.
  assert.deepEqual(page.owned,[second.ticket])
  const legacy = reconcileAfterReload([{ ...first,binding:undefined,stage:'queued' },{ ...second,binding:undefined }])
  assert.deepEqual(legacy.map(row=>row.ticket),[first.ticket])
  assert.equal(legacy[0].stage,'unseen')
  const calls = (await readFile(join(data.home,'calls'),'utf8')).trim().split('\n').map(line=>JSON.parse(line))
  assert.equal(calls.filter(row=>row[1]==='send').length,2)
})
