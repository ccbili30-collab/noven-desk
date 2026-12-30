import { sourceModule } from './source-module.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { destinations } from '../src/frontend/assistant/work-targets.ts'

import {
  changesInContext,
  locatePhrase,
  amendment
} from '../src/frontend/assistant/change-fragment.ts'
test('a different line or an unrelated longer word is not the saved edit', () => {
  const [, change] = changesInContext([{ kind: 'del', text: '旧', line: 3 }, { kind: 'add', text: '新', line: 3 }])
  assert.equal(locatePhrase('新建\n中\n草稿', change), undefined)
  assert.equal(locatePhrase('新\n中\n草稿', change), undefined)
  assert.deepEqual(locatePhrase('甲\n中\n新', change), [4,5])
})

test('the word in the original is located by its sentence, never by an ambiguous fragment', () => {
  const lines = changesInContext([
    { kind: 'context', text: '风铃。' },
    { kind: 'del', text: '风铃响了两声。', line: 2 },
    { kind: 'add', text: '晚钟响了两声。', line: 2 }
  ])
  const [before, after] = amendment(lines)
  assert.equal(before.text, '风铃')
  assert.equal(after.text, '晚钟')
  assert.deepEqual(locatePhrase('风铃。\n风铃响了两声。', before), [4, 6])
  assert.equal(locatePhrase('风铃响了两声。\n风铃响了两声。', before), undefined)
  assert.equal(locatePhrase('这里有风铃。', before), undefined)
  assert.equal(amendment([...lines, { ...before }]), undefined)
})

const path = '海边/港口/第一章.md'
const file = { fileId: 'd1', mtime: 123 }
const rows = new Map([
  [path, file],
  ['海边', { dir: true, fileId: 'a' }],
  ['海边/港口', { dir: true, fileId: 'b' }],
  ['别处/第一章.md', { fileId: 'd2', mtime: 123 }]
])
const step = { id: 'read', action: 'read', paths: [path], originals: [{ path, file }] }
const active = { step, working: true, edits: [] }
test('the original and both folded ancestors refer to the same active edit, never its namesake', () => {
  const view = destinations(active, rows)
  assert.deepEqual([...view.keys()], [path, '海边/港口', '海边'])
  assert.equal(view.get('海边').light, 'read')
  assert.equal(view.get('海边').path, path)
  assert.equal(view.get('海边').fileId, 'a')
  assert.equal(
    destinations({ ...active, step: { ...step, action: 'write' } }, rows).get(path).light,
    'write'
  )
})
test('quick reads fade, pending writes outrank reads, past work does not replay', () => {
  const read = { ...step, at: 110 }
  const last = { ...active, working: false, step: null, read }
  assert.equal(destinations(last, rows, 100).get(path)?.light, 'seen')
  assert.equal(destinations(last, rows, 111).size, 0)
  assert.equal(destinations(last, rows).size, 0)
  const write = {
    ...step,
    action: 'write',
    paths: ['别处/第一章.md'],
    originals: [{ path: '别处/第一章.md', file: rows.get('别处/第一章.md') }]
  }
  assert.equal(
    destinations({ ...active, parallel: [write] }, rows).get('别处/第一章.md')?.light,
    'write'
  )
  const changed = { ...last, edits: [{ path, at: 112, original: file, changeKind: 'edited' }] }
  assert.equal(destinations(changed, rows, 100).get(path)?.light, 'saved')
  assert.equal(destinations(changed, rows, 113).get(path)?.light, 'changed')
})
test('助手读完后可停在原件上，换稿、收工或离开后不再指向它', () => {
  const crew = { ...active, step: null, agents: [{ id:'a', name:'青岚', read: { ...step, agent:'a' } }] }
  const seen = destinations(crew, rows)
  assert.equal(seen.get(path).light,'seen')
  assert.equal(seen.get(path).active,false)
  assert.equal(seen.has('别处/第一章.md'),false)
  assert.equal(destinations(crew, new Map([...rows,[path,{...file,fileId:'replacement'}]])).size,0)
  assert.equal(destinations({ ...crew, working:false },rows).size,0)
  assert.equal(destinations({ ...crew, agents:[] },rows).size,0)
  assert.equal(destinations({ ...crew, step:{...step,action:'write'} },rows).get(path).light,'write')
})

test('pending notices belong to their action, never to the previous manuscript', async () => {
  const { workOn } = await import('../src/frontend/assistant/work-targets.ts')
  const other = '别处/第一章.md'
  const writing = {
    ...step,
    id: 'second',
    action: 'write',
    paths: [other],
    originals: [{ path: other, file: rows.get(other) }]
  }
  const busy = { ...active, waiting: true, parallel: [writing] }
  const view = destinations(busy, rows)
  assert.equal(workOn(busy, view.get(path)).step, step)
  assert.equal(workOn(busy, view.get(path)).waiting, false)
  assert.equal(workOn(busy, view.get(other)).waiting, true)
  const sent = {
    ...busy,
    step: writing,
    parallel: [],
    edits: [{ path, original: file, changeKind: 'edited' }]
  }
  const done = workOn(sent, destinations(sent, rows).get(path))
  assert.ok(!done.step && !done.waiting)
})
test('no false edit on replacement, refusal or interruption', () => {
  for (const changed of [{ mtime: 124 }, { fileId: 'other' }, { hidden: true }, { dir: true }]) {
    assert.equal(destinations(active, new Map([...rows, [path, { ...file, ...changed }]])).size, 0)
  }
  for (const delta of [
    { end: 'stopped' },
    { working: false },
    { step: { ...step, failed: true } },
    { step: { ...step, originals: [] } }
  ]) {
    assert.equal(destinations({ ...active, ...delta }, rows).size, 0)
  }
})
test('when a write settles the mark opens only the witnessed version', () => {
  const edits = [{ path, original: file, changeKind: 'edited' }]
  const work = { ...active, working: false, edits }
  assert.equal(destinations(work, rows).get(path).light, 'changed')
  assert.equal(destinations(work, new Map([...rows, [path, { ...file, mtime: 124 }]])).size, 0)
})

test('工作提示先到，原件核实后刷新一次，重复提示不会重新刷新', async (t) => {
  const { nativeActivity } = await sourceModule(t, 'frontend/assistant/native-activity.ts')
  const stream = nativeActivity()
  const item = { id: 'a', path: '入口.ts', at: stream.connected + 1, changeKind: 'edited' }
  const confirmed = { ...item, original: { fileId: 'local', revision: '2', mtime: 2 } }
  const receive = (edits) =>
    stream.receive({ root: 'r', session: 's', work: { turn: 'first', edits } })
  const current = () => stream.edits.getSnapshot().lastResult
  receive([])
  receive([item])
  assert.equal(current(), null)
  receive([confirmed])
  assert.equal(current().seq, 1)
  receive([item])
  receive([confirmed])
  assert.equal(current(), null)
  receive([{ ...confirmed, id: 'b' }])
  assert.equal(current().seq, 2)
})
