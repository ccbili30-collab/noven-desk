import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { build } from 'esbuild'

const here = resolve(import.meta.dirname, '..')
async function setup(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'desk-tool-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const entry = join(root, 'tools.mjs')
  await build({
    absWorkingDir: here,
    tsconfig: 'tsconfig.json',
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: entry,
    entryPoints: ['src/intelligence/live-desk.ts'],
  })
  const { liveDesk } = await import(entry)
  const events = []
  const second = join(root, '星星')
  await mkdir(second)
  const authorize = async (path) => (path === root ? 'folder-1' : path === second ? 'folder-2' : null)
  const broker = liveDesk((c) => events.push(c), authorize)
  t.after(broker.dispose)
  const session = 's1'
  const token = randomUUID()
  const identity = { root, directoryId: 'folder-1', session, turn: 't-1' }
  broker.grant({ root, session, token })
  broker.enter(identity)
  const call = (name, args = {}, id = 1, signal = new AbortController().signal) =>
    broker.rpc(token, { jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }, signal)
  return { broker, identity, call, events, token, second }
}
test('two projects can publish in either order, with cancellation scoped to one original request', async (t) => {
  const { broker, identity, call, second } = await setup(t)
  const other = { ...identity, session: 's2', root: second, directoryId: 'folder-2' }
  const token = randomUUID()
  broker.grant({ ...other, token })
  const args = { revision: 'seen', ops: [{ kind: 'label', id: 'file-同名.md', title: '已整理' }] }
  for (const first of [0, 1, 'stop']) {
    broker.enter(identity)
    const left = call('noven_canvas_arrange', args)
    await new Promise((resolve) => setImmediate(resolve))
    const a = broker.take(identity)
    broker.enter(other)
    const right = broker.rpc(token, { id: 1, jsonrpc: '2.0', method: 'tools/call',
      params: { name: 'noven_canvas_arrange', arguments: args } }, new AbortController().signal)
    await new Promise((resolve) => setImmediate(resolve))
    const b = broker.take(other)
    assert.equal(broker.active(identity), a.id)
    assert.equal(await broker.publish(other.root, a.id), false)
    if (first === 'stop') broker.leave(identity)
    const pair = [[identity, a], [other, b]]
    for (const [owner, request] of first === 1 ? pair.reverse() : pair) {
      const finish = await broker.publish(owner.root, request.id)
      if (owner === identity && first === 'stop') {
        assert.equal(finish, false)
        continue
      }
      assert.equal(typeof finish, 'function')
      finish('saved')
      assert.ok(broker.reply({ ...owner, id: request.id, ok: true, content: 'saved' }))
    }
    assert.equal((await left).result.isError, first === 'stop')
    assert.equal((await right).result.isError, false)
  }
})
test('switching conversations in one folder keeps both grants bound to their own requests', async (t) => {
  const { broker, identity, call } = await setup(t)
  const other = { ...identity, session: 's2', turn: 's2-a' }
  const token = randomUUID()
  broker.grant({ ...other, token })
  const args = { revision: 'seen', ops: [{ kind: 'label', id: 'file-同名.md', title: '已整理' }] }
  const left = call('noven_canvas_arrange', args)
  await new Promise((resolve) => setImmediate(resolve))
  const a = broker.take(identity)
  broker.enter(other)
  const right = broker.rpc(token, { id: 1, jsonrpc: '2.0', method: 'tools/call',
    params: { name: 'noven_canvas_arrange', arguments: args } }, new AbortController().signal)
  await new Promise((resolve) => setImmediate(resolve))
  const b = broker.take(other)
  assert.equal(broker.active(identity), a.id)
  assert.equal(broker.active(other), b.id)
  assert.equal(broker.reply({ ...other, id:a.id, ok:true, content:'{}' }),false)
  assert.equal(await broker.handoff({ ...other, id:a.id }),'unknown')
  broker.leave(other)
  assert.equal((await right).result.isError,true)
  assert.equal(await broker.publish(identity.root,b.id),false)
  const finish=await broker.publish(identity.root,a.id)
  assert.equal(typeof finish,'function')
  finish('saved')
  assert.equal(await broker.handoff({...identity,id:a.id}),'saved')
  assert(broker.reply({ ...identity, id:a.id, ok:true, content:'{}' }))
  assert.ok(!(await left).result.isError)
  assert.equal(await broker.handoff({...identity,id:a.id}),'unknown')
  assert.equal(await broker.handoff({...other,id:a.id}),'unknown')
})

test('one authorized arrangement carries the illustrated face for the selected sticker', async (t) => {
  const { broker, identity, call, token } = await setup(t)
  const signal = new AbortController().signal
  const { tools } = (await broker.rpc(token, { id: 1, jsonrpc: '2.0', method: 'tools/list' }, signal)).result
  const write = tools.find((tool) => tool.name === 'noven_canvas_arrange')
  const fields = write.inputSchema.properties.ops.items.properties
  assert.ok(fields.kind.enum.includes('face'))
  assert.ok(fields.art.enum.includes('browser'))
  const op = { kind: 'face', id: 'file-open.command', art: 'browser', caption: '在浏览器里查看页面' }
  const pending = call(write.name, { revision: 'seen', ops: [op] })
  await new Promise((resolve) => setImmediate(resolve))
  const request = broker.take(identity)
  assert.deepEqual(request.ops, [op])
  broker.reply({ ...identity, id: request.id, ok: true, content: 'saved' })
  assert.equal((await pending).result.isError, false)
})
test('a full page is one operation in both the published tool schema and the live queue', async (t) => {
  const { broker, identity, call, token } = await setup(t)
  const request = { id: 1, jsonrpc: '2.0', method: 'tools/list' }
  const { tools } = (await broker.rpc(token, request, new AbortController().signal)).result
  const write = tools.find((tool) => tool.name === 'noven_canvas_arrange')
  const cards = Array.from({ length: 45 }, (_, index) => ({ id: 'file-note-' + index }))
  const spec = write.inputSchema.properties.ops.items.properties.cards
  assert.ok(cards.length <= (spec.maxItems ?? Infinity))
  const op = { kind: 'curate', cards }
  const pending = call(write.name, { revision: 'seen', ops: [op] }, 2)
  await new Promise((resolve) => setImmediate(resolve))
  const job = broker.take(identity)
  assert.deepEqual(job.ops, [op])
  broker.reply({ ...identity, id: job.id, ok: true, content: 'saved' })
  assert.equal((await pending).result.isError, false)
})
test('large requests declare their batch limit and never partially dispatch', async (t) => {
  const { broker, identity, call, token } = await setup(t)
  const signal = new AbortController().signal
  const { tools } = (await broker.rpc(token, { id: 1, jsonrpc: '2.0', method: 'tools/list' }, signal)).result
  const write = tools.find((tool) => tool.name === 'noven_canvas_arrange')
  const field = write.inputSchema.properties.ops
  assert.equal(field.minItems, 1)
  assert.equal(field.maxItems, 12)
  const ops = Array.from({ length: field.maxItems + 1 }, (_, i) => ({
    kind: 'face', id: 'file-page' + i, art: 'map', caption: '航线' + i,
  }))
  const denied = (await call(write.name, { revision: 'seen', ops })).result
  assert.equal(denied.isError, true)
  assert.match(denied.content[0].text, /12/)
  assert.equal(broker.active(identity), undefined)
  const first = call(write.name, { revision: 'seen', ops: ops.slice(0, field.maxItems) })
  await new Promise((resolve) => setImmediate(resolve))
  const request = broker.take(identity)
  assert.equal(request.ops.length, field.maxItems)
  broker.reply({ ...identity, id: request.id, ok: true, content: 'saved' })
  assert.equal((await first).result.isError, false)
  assert.equal(broker.active(identity), undefined)
})
test('a request for tucked IDs does not ask to list originals or read another page', async (t) => {
  const { broker, identity, call, token } = await setup(t)
  const { tools } = (await broker.rpc(token, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, new AbortController().signal)).result
  const read = tools.find((tool) => tool.name === 'noven_canvas_get_state')
  assert.equal(read.inputSchema.properties.hidden.type, 'boolean')
  const pending = call(read.name, { hidden: true, offset: 2 })
  await new Promise((resolve) => setImmediate(resolve))
  const request = broker.take(identity)
  assert.deepEqual(request, { id: request.id, action: 'look', hidden: true, offset: 2 })
  broker.reply({ ...identity, id: request.id, ok: true, content: 'seen' })
  assert.equal((await pending).result.content[0].text, 'seen')
})
test('only the requesting chat, original project and turn can claim a canvas action', async (t) => {
  const { broker, identity, call, token } = await setup(t)
  const signal = new AbortController().signal
  assert.equal(await broker.rpc('missing', { id: 1, method: 'tools/list' }, signal), null)
  assert.equal(
    (await broker.rpc(token, { id: 2, jsonrpc: '2.0', method: 'tools/list' }, signal)).result.tools.length,
    2,
  )
  const pending = call('noven_canvas_get_state')
  await new Promise((resolve) => setImmediate(resolve))
  for (const patch of [
    { session: 'other' },
    { directoryId: 'replacement' },
    { root: '/' },
    { turn: '' },
    { turn: 'other' },
  ])
    assert.equal(broker.take({ ...identity, ...patch }), null)
  const task = broker.take(identity)
  assert.equal(task.action, 'look')
  assert.equal(broker.take(identity), null)
  assert.equal(broker.reply({ ...identity, turn: 'next', id: task.id, ok: true }), false)
  assert.equal(broker.reply({ ...identity, id: task.id, ok: true, content: 'seen' }), true)
  assert.equal((await pending).result.content[0].text, 'seen')
  assert.equal(broker.reply({ ...identity, id: task.id, ok: true, content: 'again' }), false)
})
test('a previous tool cannot wake a future turn or an abandoned canvas', async (t) => {
  const { broker, identity, call } = await setup(t)
  const pending = call('noven_canvas_get_state')
  const next = { ...identity, turn: 't-2' }
  broker.enter(next)
  assert.equal((await pending).result.isError, true)
  assert.equal(broker.take(next), null)
  const started = call('noven_canvas_get_state')
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(broker.take(next).action, 'look')
  assert.equal(broker.active(identity), undefined)
  broker.leave(identity)
  assert.ok(broker.active(next))
  broker.leave(next)
  assert.equal((await started).result.isError, true)
  assert.equal((await call('noven_canvas_get_state')).result.isError, true)
})
test('parallel folder reads arrive once each and never cross an edit or outlive their turn', async (t) => {
  const { broker, identity, call, token } = await setup(t)
  const next = () => new Promise((resolve) => setImmediate(resolve))
  const folders = ['甲', '乙', '丙']
  const reads = folders.map((folder, i) => call('noven_canvas_get_state', { folder }, i + 1))
  await next()
  const first = broker.take(identity)
  assert.equal(first.folder, '甲')
  assert.equal(broker.take(identity), null)
  await broker.rpc(
    token,
    { jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 2 } },
    new AbortController().signal,
  )
  assert.equal((await reads[1]).result.isError, true)
  assert.equal(
    (await call('noven_canvas_arrange', { revision: 'v1', ops: [{ kind: 'compose' }] }, 4)).result.isError,
    true,
  )
  assert.equal(broker.reply({ ...identity, id: first.id, ok: true, content: '甲' }), true)
  await next()
  const last = broker.take(identity)
  assert.equal(last?.folder, '丙')
  broker.reply({ ...identity, id: last.id, ok: true, content: '丙' })
  assert.deepEqual(
    (await Promise.all(reads)).map((r) => r.result.isError),
    [false, true, false],
  )
  const more = folders.map((folder, i) => call('noven_canvas_get_state', { folder }, 10 + i))
  await next()
  const prior = broker.take(identity)
  const another = { ...identity, turn: 'new' }
  broker.enter(another)
  assert.ok((await Promise.all(more)).every((r) => r.result.isError))
  assert.equal(broker.take(another), null)
  assert.equal(broker.reply({ ...identity, id: prior.id, ok: true, content: 'late' }), false)
})
test('the same capability works for a subsequent submitted turn, never another project or chat', async (t) => {
  const { broker, identity, call, token } = await setup(t)
  for (const change of [{ session: 'other' }, { root: '/other' }, { directoryId: 'replacement' }]) {
    broker.enter({ ...identity, ...change })
    assert.equal((await call('noven_canvas_get_state')).result.isError, true)
  }
  const same = { ...identity, turn: 'next' }
  broker.enter(same)
  const pending = call('noven_canvas_get_state')
  await new Promise((resolve) => setImmediate(resolve))
  const task = broker.take(same)
  assert.ok(task)
  assert.equal(broker.reply({ ...same, id: task.id, ok: true, content: 'seen' }), true)
  assert.equal((await pending).result.isError, false)
  const reads = [1, 2, 3].map((id) => call('noven_canvas_get_state', {}, id))
  await new Promise((resolve) => setImmediate(resolve))
  broker.grant({ ...same, token: randomUUID() })
  assert.ok((await Promise.all(reads)).every((r) => r.result.isError))
  assert.equal(
    await broker.rpc(token, { jsonrpc: '2.0', id: 5, method: 'tools/list' }, new AbortController().signal),
    null,
  )
  assert.equal(broker.take(same), null)
})
test('only a taken placement can commit once, while this exact project and chat still own the turn', async (t) => {
  const { broker, identity, call, token } = await setup(t)
  const tick = () => new Promise((resolve) => setImmediate(resolve))
  const read = call('noven_canvas_get_state')
  await tick()
  const lookup = broker.take(identity)
  assert.equal(await broker.publish(identity.root, lookup.id), false)
  broker.reply({ ...identity, id: lookup.id, ok: true, content: 'seen' })
  await read
  const submit = () => call('noven_canvas_arrange', { revision: 'v1', ops: [{ kind: 'compose' }] })
  const current = submit()
  await tick()
  const id = broker.active(identity)
  assert.equal(await broker.publish(identity.root, id), false)
  assert.equal(broker.take(identity).id, id)
  broker.grant({ root: identity.root, session: identity.session, token })
  assert.equal(await broker.publish('/other', id), false)
  assert.equal(await broker.publish(identity.root, lookup.id), false)
  const approvals = await Promise.all([broker.publish(identity.root, id), broker.publish(identity.root, id)])
  assert.equal(approvals.filter(Boolean).length, 1)
  approvals.find(Boolean)('saved')
  broker.reply({ ...identity, id, ok: true, content: 'saved' })
  assert.equal((await current).result.isError, false)
  assert.equal(await broker.publish(identity.root, id), false)
  for (const change of [
    { turn: 'next' },
    { directoryId: 'replacement', session: 'other' },
    { directoryId: 'replacement' },
    { root: '/other' },
  ]) {
    broker.enter(identity)
    const command = submit()
    await tick()
    const request = broker.take(identity)
    const finalCheck = broker.publish(identity.root, request.id)
    broker.enter({ ...identity, ...change })
    assert.equal(await finalCheck, false)
    assert.equal((await command).result.isError, true)
  }
})
test('handoff fences a pending write, only for the exact sticker request and owner', async (t) => {
  const { broker, identity, call } = await setup(t)
  const command = call('noven_canvas_arrange', { revision: 'v1', ops: [{ kind: 'compose' }] })
  await new Promise((resolve) => setImmediate(resolve))
  const id = broker.active(identity)
  const current = { ...identity, id }
  assert.equal(await broker.handoff(current), 'unknown', 'not yet taken')
  assert.equal(broker.take(identity).id, id)
  for (const other of [{ id: 'old' }, { root: '/other' }, { session: 'other' }, { directoryId: 'new' }, { turn: 'old' }])
    assert.equal(await broker.handoff({ ...current, ...other }), 'unknown')
  const approval = broker.publish(identity.root, id)
  assert.equal(await broker.handoff(current), 'stopped')
  assert.equal(await approval, false)
  assert.equal(await broker.publish(identity.root, id), false)
  broker.reply({ ...current, ok: false, content: 'stopped' })
  assert.equal((await command).result.isError, true)
  assert.equal(await broker.handoff(current), 'unknown')
})
test('handoff waits for file replacement, never treats write permission as a successful save', async (t) => {
  const { broker, identity, call } = await setup(t)
  for (const outcome of ['saved', 'failed', 'stopped']) {
    const command = call('noven_canvas_arrange', { revision: 'v1', ops: [{ kind: 'compose' }] })
    await new Promise((resolve) => setImmediate(resolve))
    const { id } = broker.take(identity)
    const current = { ...identity, id }
    assert.equal(await broker.handoff({ ...current, turn: 'old' }), 'unknown')
    const finish = await broker.publish(identity.root, id)
    assert.equal(typeof finish, 'function')
    const pending = broker.handoff(current)
    assert.equal(await Promise.race([pending, new Promise(r => setImmediate(r, 'pending'))]), 'pending')
    finish(outcome)
    assert.equal(await pending, outcome)
    assert.equal(await broker.handoff(current), outcome)
    assert.equal(await broker.publish(identity.root, id), false)
    broker.reply({ ...current, ok: outcome === 'saved', content: outcome })
    assert.equal((await command).result.isError, outcome !== 'saved')
    assert.equal(await broker.handoff(current), 'unknown')
  }
})
test('a saved placement survives a lost reply only for the originating turn', async (t) => {
  const { broker, identity, call } = await setup(t)
  const controller = new AbortController()
  const job = call('noven_canvas_arrange', { revision: 'v1', ops: [{ kind: 'compose' }] }, 4, controller.signal)
  await new Promise((resolve) => setImmediate(resolve))
  const { id } = broker.take(identity)
  const finish = await broker.publish(identity.root, id)
  finish('saved')
  controller.abort()
  const { result } = await job
  assert.equal(result.isError, false)
  assert.equal(JSON.parse(result.content[0].text).status, 'saved')
  assert.equal(await broker.handoff({ ...identity, id }), 'saved')
  assert.equal(await broker.handoff({ ...identity, id, turn: 'other' }), 'unknown')
  assert.equal(await broker.publish(identity.root, id), false)
  broker.leave(identity)
  broker.enter(identity)
  assert.equal(await broker.handoff({ ...identity, id }), 'unknown')
})
test('the assistant must not retry a committed write even if the renderer lost all receipts', async (t) => {
  const { broker, identity, call } = await setup(t)
  const job = call('noven_canvas_arrange', { revision: 'v1', ops: [{ kind: 'compose' }] })
  await new Promise((resolve) => setImmediate(resolve))
  const { id } = broker.take(identity)
  const finish = await broker.publish(identity.root, id)
  finish('saved')
  broker.reply({ ...identity, id, ok: false, content: 'No receipt' })
  const { result } = await job
  assert.equal(result.isError, false)
  const notice = JSON.parse(result.content[0].text)
  assert.equal(notice.status, 'saved')
  assert.match(notice.message, /不要重复提交/u)
  assert.equal(await broker.publish(identity.root, id), false)
})
test('interruption during replacement reports the eventual write result exactly once', async (t) => {
  const { broker, identity, call } = await setup(t)
  for (const outcome of ['saved', 'failed', 'stopped']) {
    const controller = new AbortController()
    const job = call('noven_canvas_arrange', { revision: 'v1', ops: [{ kind: 'compose' }] }, 5, controller.signal)
    await new Promise(resolve => setImmediate(resolve))
    const { id } = broker.take(identity)
    const finish = await broker.publish(identity.root, id)
    controller.abort()
    assert.equal(await Promise.race([job, new Promise(r => setImmediate(r, 'pending'))]), 'pending')
    finish(outcome)
    const { result } = await job
    assert.equal(result.isError, outcome !== 'saved')
    if (outcome === 'saved') assert.equal(JSON.parse(result.content[0].text).status, 'saved')
    assert.equal(await broker.handoff({ ...identity, id }), outcome)
  }
})
test('huge reports fail immediately rather than leaving a hidden pending request', async (t) => {
  const { broker, identity, call } = await setup(t)
  const pending = call('noven_canvas_get_state')
  await new Promise((resolve) => setImmediate(resolve))
  const task = broker.take(identity)
  assert.equal(broker.reply({ ...identity, id: task.id, ok: true, content: '长'.repeat(150001) }), false)
  assert.equal(broker.active(identity), undefined)
  assert.equal((await pending).result.isError, true)
})
test('cancel and revoke cannot leave a command waiting for a different surface', async (t) => {
  const { broker, identity, call, token } = await setup(t)
  for (const [name, args] of [
    ['noven_workspace_action', {}],
    ['noven_canvas_arrange', { ops: [] }],
    ['noven_canvas_arrange', { ops: [{ kind: 'move' }] }],
    ['noven_canvas_get_state', { root: '/' }],
    ['noven_canvas_get_state', { hidden: 'true' }],
  ])
    assert.equal((await call(name, args)).result.isError, true)
  const abort = new AbortController()
  const pending = call(
    'noven_canvas_arrange',
    { revision: 'v1', ops: [{ id: 'a', kind: 'move', row: 0 }] },
    4,
    abort.signal,
  )
  await new Promise((resolve) => setImmediate(resolve))
  const task = broker.take(identity)
  assert.equal(task.action, 'arrange')
  assert.equal((await call('noven_canvas_get_state')).result.isError, true)
  abort.abort()
  assert.equal((await pending).result.isError, true)
  assert.equal(broker.reply({ ...identity, id: task.id, ok: true, content: 'again' }), false)
  const next = call('noven_canvas_get_state')
  await new Promise((resolve) => setImmediate(resolve))
  broker.grant({ ...identity, token: randomUUID() })
  assert.equal((await next).result.isError, true)
  assert.equal(await broker.rpc(token, { id: 2, method: 'tools/list' }, abort.signal), null)
})
