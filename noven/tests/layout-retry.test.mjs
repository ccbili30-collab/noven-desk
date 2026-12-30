/** Exercise the actual project queue and three-way merge without a browser clock. */
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test, { after } from 'node:test'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const scratch = await mkdtemp(join(tmpdir(), 'noven-layout-'))
after(() => rm(scratch, { recursive: true, force: true }))
const entry = join(scratch, 'session.mjs')
await build({
  absWorkingDir: resolve(import.meta.dirname, '..'), tsconfig: 'tsconfig.json',
  entryPoints: ['src/frontend/canvas/layout-session.ts'], outfile: entry,
  platform: 'node', bundle: true, format: 'esm',
})
const { LayoutSession, openLayoutSession, layoutAccess, projectLayoutId } = await import(pathToFileURL(entry))
const key = 'noven.sp3:ws:/project'
const arrangement = col => ({ layout: { board: [{ id: 'file-note.md', col, row: 0, w: 4, h: 2 }] } })

test('a listing opens a clean desk without another read and cannot roll back a later edit', async () => {
  let reads = 0
  let disk = JSON.stringify({ [key]: arrangement(1) })
  const desk = new LayoutSession('listed-layout', async () => { reads++; return disk },
    async content => { disk = content; return 'ok' })
  const listing = { started: performance.now(), content: disk }
  await desk.reload(listing)
  assert.equal(reads, 0)
  assert.deepEqual(desk.get().data[key], arrangement(1))
  await desk.change(key, arrangement(3))
  await desk.reload(listing)
  assert.equal(reads, 1)
  assert.deepEqual(desk.get().data[key], arrangement(3))
})

test('a remounted project shares its write queue until both conversations finish', async () => {
  const open = () => openLayoutSession('two-turns',async ()=>'{}',async ()=>'ok',undefined,'/one')
  const first = open()
  await first.reload()
  const release = first.retain()
  const second = open()
  const finish = second.retain()
  release()
  release()
  assert.equal(open().get(),second.get())
  assert.equal(first.get(),second.get())
  finish()
  assert.notEqual(open().get(),second.get())
})

test('file-tree placement follows only its project and stays blocked through a retry', async t => {
  const root = '/one', workspace = 'room'
  const changes = []
  const locked = () => layoutAccess.locked(root, workspace)
  t.after(layoutAccess.subscribe(() => changes.push(locked())))
  let fail = true
  const writing = Promise.withResolvers(), receipt = Promise.withResolvers()
  const desk = openLayoutSession(projectLayoutId(root, workspace), async () => undefined, async () => {
    if (fail) return 'error'
    writing.resolve()
    return receipt.promise
  }, undefined, root)
  await desk.reload()
  assert.equal(locked(), false)
  await assert.rejects(desk.change(key, arrangement(2)))
  assert.equal(locked(), true)
  assert.equal(layoutAccess.locked('/two', workspace), false)
  assert.equal(layoutAccess.locked(root, 'another'), false)
  fail = false
  const retry = desk.retry()
  await writing.promise
  assert.equal(locked(), true)
  receipt.resolve('ok')
  await retry
  assert.equal(locked(), false)
  assert.deepEqual(changes, [true, false])
})

test('only the actual draft failure belongs to the layout notice', async () => {
  const failure = new Error('write failed')
  const desk = new LayoutSession('failure', async () => undefined, async () => { throw failure })
  await desk.reload()
  await assert.rejects(desk.change(key, arrangement(1)), error => error === failure)
  assert.equal(desk.get().status, 'unsaved')
  assert.equal(desk.reports(failure), true)
  assert.equal(desk.reports(new Error(failure.message)), false)
  const other = new LayoutSession('different project', async () => undefined, async () => 'ok')
  assert.equal(other.reports(failure), false)
})

test('one retry owns the draft across visits, even through a second writer and a conditional retry', async () => {
  let disk
  const read = async () => disk
  const sent = []
  const acknowledge = Promise.withResolvers()
  const waiting = Promise.withResolvers()
  const other = new LayoutSession('other', read, async content => {
    disk = content
    return 'ok'
  })
  await other.reload()
  const write = async (content, base) => {
    sent.push(JSON.parse(content))
    if (sent.length === 1) return 'error'
    if (sent.length === 2) await other.change('cover', 'tide')
    if (base !== (disk ?? null)) return 'conflict'
    waiting.resolve()
    await acknowledge.promise
    disk = content
    return 'ok'
  }
  const desk = openLayoutSession('shared', read, write)
  await desk.reload()
  await assert.rejects(desk.change(key, arrangement(3)))
  const steps = []
  desk.subscribe(() => steps.push(desk.get().status))
  const saving = desk.retry()
  assert.equal(desk.get().retrying, true)
  const reopened = openLayoutSession('shared', read, async () => assert.fail('duplicate writer'))
  assert.equal(reopened.retry(), saving)
  await waiting.promise
  assert.equal(reopened.get().retrying, true)
  assert.deepEqual(reopened.get().saved, { cover: 'tide' })
  assert.deepEqual(reopened.get().data, { [key]: arrangement(3), cover: 'tide' })
  await assert.rejects(reopened.change(key, arrangement(8)), /not ready/)
  const refreshing = reopened.reload()
  assert.ok(steps.length && steps.every(step => step === 'unsaved'))
  assert.equal(sent.length, 3)
  acknowledge.resolve()
  await Promise.all([saving, refreshing])
  assert.deepEqual(JSON.parse(disk), { [key]: arrangement(3), cover: 'tide' })
  assert.equal(reopened.get().status, 'ready')
  assert.equal(desk.get().retrying, undefined)
  assert.equal(desk.get().saved, undefined)
  assert.equal(sent.length, 3)
})

test('conflicting edits on the same sticker keep both versions and never expose an editable frame', async () => {
  let disk = JSON.stringify({ [key]: arrangement(0) })
  let attempts = 0
  const desk = new LayoutSession('overlap', async () => disk, async () => {
    attempts++
    return 'error'
  })
  await desk.reload()
  await assert.rejects(desk.change(key, arrangement(2)))
  const states = []
  desk.subscribe(() => states.push(desk.get().status))
  disk = JSON.stringify({ [key]: arrangement(7) })
  await assert.rejects(desk.retry(), /Conflicting layout edits/)
  assert.equal(desk.get().status, 'conflict')
  assert.equal(desk.get().retrying, undefined)
  assert.deepEqual(desk.get().saved, JSON.parse(disk))
  assert.deepEqual(desk.get().data[key], arrangement(2))
  await assert.rejects(desk.retry(), /Conflicting layout edits/)
  assert.ok(!states.includes('ready'))
  assert.equal(attempts, 1)
})

test('a read failure without a draft recovers without writing an empty desk', async () => {
  let failed = true
  const disk = { [key]: arrangement(6) }
  const desk = new LayoutSession('read', async () => {
    if (failed) throw new Error('Offline')
    return JSON.stringify(disk)
  }, async () => assert.fail('unexpected write'))
  await assert.rejects(desk.reload())
  assert.equal(desk.get().status, 'unreadable')
  failed = false
  await desk.retry()
  assert.deepEqual(desk.get(), { data: disk, status: 'ready' })
})

test('unknown handoff cannot discard the original receipt and never resubmits the layout', async () => {
  const { writePlacement } = await import('../src/frontend/canvas/placement-receipt.ts')
  for (const actual of ['ok', 'error', 'conflict']) {
    const original = Promise.withResolvers()
    const stop = new AbortController()
    let writes = 0
    const saved = writePlacement(
      { id: 'this', signal: stop.signal, handoff: async () => 'unknown' },
      () => { writes++; return original.promise },
    )
    stop.abort()
    await new Promise(resolve => setImmediate(resolve))
    original.resolve(actual)
    assert.equal(await saved, actual)
    assert.equal(writes, 1)
  }
})

test('a lost or malformed successful response is checked without resubmitting the placement', async () => {
  const { writePlacement } = await import('../src/frontend/canvas/placement-receipt.ts')
  for (const proof of ['saved', 'failed', 'unknown', 'stopped']) {
    for (const broken of [true, false]) {
      let checks = 0, writes = 0
      const status = await writePlacement(
        { id: 'this', signal: new AbortController().signal, handoff: async () => { checks++; return proof } },
        async () => { writes++; if (broken) throw new TypeError('disconnected'); return 'error' },
      )
      assert.equal(status, proof === 'saved' ? 'ok' : 'error')
      assert.equal(checks, 1)
      assert.equal(writes, 1)
    }
  }
})

test('a real conflict does not ask for a handoff or try the write twice', async () => {
  const { writePlacement } = await import('../src/frontend/canvas/placement-receipt.ts')
  let checks = 0, writes = 0
  assert.equal(await writePlacement(
    { id: 'this', signal: new AbortController().signal, handoff: async () => { checks++; return 'saved' } },
    async () => { writes++; return 'conflict' },
  ), 'conflict')
  assert.equal(checks, 0)
  assert.equal(writes, 1)
})
