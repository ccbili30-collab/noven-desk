import { installReporter } from './reporting-program.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { writeFile, readFile, readdir } from 'node:fs/promises'
import { profile } from './support.mjs'

async function setup(t) {
  const data = await profile()
  t.after(() => data.dispose())
  const { agent, home } = data
  for (const [id, title, kind] of [['author', '写作助手', 'text'], ['helper', '协作助手', 'noven']]) {
    const file = join(home, id + '.json')
    await writeFile(file, JSON.stringify({ id, title, kind, command: process.execPath, args: [join(import.meta.dirname, 'worker.mjs')] }))
    agent('install', file)
  }
  return data
}

test('one portable conversation across two installed programs, removal and restart', async t => {
  const data = await setup(t)
  const { root, origin, call, poll } = await data.start()
  const { sessionId } = await call('send', { agent: 'author', text: 'one' })
  const first = (await poll(sessionId)).current
  assert.match(first.entries.at(-1).text, /林舟/)
  await call('send', { sessionId, agent: 'helper', text: 'two' })
  const second = (await poll(sessionId)).current
  assert.equal(second.entries.length, 4)
  assert.equal(second.entries.at(-1).text, '历史保留')
  await call('disable', { agent: 'helper' })
  await assert.rejects(call('send', { sessionId, agent: 'helper', text: 'one' }))
  await call('remove', { agent: 'author' })
  await call('remove', { agent: 'helper' })
  const reopened = await data.start()
  assert.equal(reopened.origin, origin)
  assert.equal(reopened.root, root)
  assert.deepEqual((await reopened.call('read', { sessionId })).current, second)
  await reopened.call('archive', { sessionId, archived: true })
  assert.equal((await reopened.call('read')).rows[0].archived, true)
  await reopened.call('archive', { sessionId, archived: false })
  assert.equal((await reopened.call('read')).rows[0].archived, undefined)
  assert.equal(existsSync(join(data.home, 'harness')), false)
})

test('queue, stop, removal during execution and failure never choose a different provider', async t => {
  const data = await setup(t)
  const { call, poll } = await data.start()
  const { sessionId } = await call('send', { agent: 'author', text: 'delay' })
  await poll(sessionId, x => x.running && x.current)
  await call('send', { sessionId, agent: 'author', text: 'one' })
  await assert.rejects(call('send', { sessionId, agent: 'helper', text: 'two' }))
  assert.equal((await poll(sessionId)).current.entries.length, 4)
  for (const op of ['stop', 'remove']) {
    await call('send', { sessionId, agent: 'author', text: 'hang' })
    await poll(sessionId, x => x.running && x.current?.entries.at(-1).text === 'hang')
    await call(op, { sessionId, agent: 'author' })
    assert.equal((await poll(sessionId)).current.incomplete, true)
  }
  await call('send', { sessionId, agent: 'helper', text: 'error' })
  const { current } = await poll(sessionId)
  assert.equal(current.entries.at(-1).role, 'receipt')
  assert.ok(current.incomplete)
  assert.equal(current.agent, 'helper')
})

test('parallel delegated writes wait for individual authorizations and preserve dependencies', async t => {
  const data = await setup(t)
  const { call, poll, root } = await data.start()
  const { sessionId } = await call('send', { agent: 'helper', text: 'delegate group', writable: true })
  const approvals = []
  for (let n = 0; n < 2; n++) {
    const state = await poll(sessionId, s => s.running?.questions.length || (!s.running && s.current))
    const q = state.running?.questions[0]
    assert.ok(q, JSON.stringify(state.current.entries.at(-1)))
    assert.ok(!approvals.includes(q.reason))
    approvals.push(q.reason)
    await call('approve', { sessionId, question: q.id, allowed: true })
  }
  const { current } = await poll(sessionId)
  const result = JSON.parse(current.entries.at(-1).text)
  assert.equal(result.tasks.length, 3)
  assert.equal(result.tasks.at(-1).result, 'collected')
  for (const path of ['alpha.md', 'beta.md']) {
    assert.equal(await readFile(join(root, path), 'utf8'), 'saved through project service ' + path)
  }
  assert.equal((await readdir(join(data.home, 'library'))).filter(x => x.startsWith('run-bridge-')).length, 0)
})

test('read-only, declined, stopped and concurrent edits leave the original safe', async t => {
  const data = await setup(t)
  const { call, poll, root } = await data.start()
  const file = join(root, 'alpha.md')
  for (const mode of ['read', 'decline', 'stop', 'conflict']) {
    const edit = mode === 'conflict'
    if (edit) await writeFile(file, 'old')
    const { sessionId } = await call('send', { agent: 'helper', text: edit ? 'delegate edit' : 'delegate', writable: mode !== 'read' })
    if (mode !== 'read') {
      const state = await poll(sessionId, x => x.running?.questions.length || (!x.running && x.current))
      const question = state.running?.questions[0]?.id
      assert.ok(question, JSON.stringify(state.current))
      if (edit) await writeFile(file, 'newer')
      if (mode === 'stop') await call('stop', { sessionId })
      else await call('approve', { sessionId, question, allowed: edit })
      await assert.rejects(call('approve', { sessionId, question, allowed: true }))
    }
    await poll(sessionId)
    if (edit) assert.equal(await readFile(file, 'utf8'), 'newer')
    else assert.equal(existsSync(file), false)
  }
})


test('one primary edits text with approval, removing an idle provider does not stop the active one', async t => {
  const data = await setup(t)
  const { root, call, poll } = await data.start()
  const path = join(root, 'story.md')
  await writeFile(path, '原稿')
  const { sessionId } = await call('send', { agent: 'helper', text: 'direct', writable: true })
  const pending = await poll(sessionId, item => item.running?.questions.length)
  await call('disable', { agent: 'author' })
  assert.equal(await readFile(path, 'utf8'), '原稿')
  await call('approve', { sessionId, question: pending.running.questions[0].id, allowed: true })
  const { current } = await poll(sessionId)
  assert.equal(current.entries.at(-1).text, '完成')
  assert.equal(await readFile(path, 'utf8'), '原稿续写')
  await call('enable', { agent: 'author' })
  await call('send', { sessionId, agent: 'author', text: 'handoff' })
  assert.equal((await poll(sessionId)).current.entries.at(-1).text, '记住作品')
})

test('terminal removal revokes a live write and preserves unsent text on disk without auto-resuming', async t => {
  const data = await setup(t)
  const { root, call, poll } = await data.start()
  const path = join(root, 'story.md')
  await writeFile(path, '原稿')
  const { sessionId } = await call('send', { agent: 'helper', text: 'direct', writable: true })
  const pending = await poll(sessionId, item => item.running?.questions.length)
  await call('send', { sessionId, agent: 'helper', text: '未发出的长文' })
  data.agent('remove', 'helper')
  await poll(sessionId)
  await assert.rejects(call('approve', { sessionId, question: pending.running.questions[0].id, allowed: true }))
  const next = await data.start()
  const item = await next.call('read', { sessionId })
  assert.equal(item.current.drafts[0].text, '未发出的长文')
  assert.equal(item.running, undefined)
  assert.equal(await readFile(path, 'utf8'), '原稿')
  await next.call('send', { sessionId, agent: 'author', text: 'one', draftId: item.current.drafts[0].id })
  assert.equal((await next.poll(sessionId)).current.drafts?.length ?? 0, 0)
})

test('switch after a very long answer keeps the recent request and both ends of the answer', async t => {
  const data = await setup(t)
  const { call, poll } = await data.start()
  const { sessionId } = await call('send', { agent: 'author', text: '主角名为林舟\nlong' })
  const first = await poll(sessionId)
  assert.ok(first.current.entries.at(-1).text.length > 64000)
  await call('send', { sessionId, agent: 'helper', text: 'continue' })
  const next = await poll(sessionId)
  assert.equal(next.current.entries.at(-1).text, '有效交接')
  assert.deepEqual(next.current.entries.slice(0, 2), first.current.entries)
})

test('model names come from a reported session, never from a provider label or prior turn',
  { skip: process.platform === 'win32' }, async t => {
    const data = await setup(t)
    await installReporter(data)
    const {call,poll}=await data.start()
    const {sessionId}=await call('send',{agent:'claude',text:'start'})
    const live=await poll(sessionId,s=>s.running?.reportedModel)
    assert.equal(live.running.reportedModel,'leaf-2.1')
    const completed=await poll(sessionId)
    assert.equal(completed.current.reportedModel,'leaf-2.1')
    assert.equal(completed.current.entries.at(-1).text,'ready')
    const again=await data.start()
    assert.equal((await again.call('read',{sessionId})).current.reportedModel,'leaf-2.1')
    for(const [agent,text,expected] of [
      ['claude','bad',undefined], ['claude','silent',undefined], ['claude','again','leaf-2.1'], ['author','plain',undefined],
    ]) {
      await again.call('send',{sessionId,agent,text})
      const {current}=await again.poll(sessionId)
      assert.equal(current.incomplete,false,text)
      assert.equal(current.reportedModel,expected,text)
    }
  })
