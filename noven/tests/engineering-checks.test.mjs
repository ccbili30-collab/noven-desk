import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { git, mounted, waitFor } from './engineering-support.mjs'

async function sample(t) {
  const { root, act, raw, connect } = await mounted(t)
  await writeFile(
    join(root, 'test.js'),
    "const text=require('fs').readFileSync('./title.txt','utf8');console.log('private-output');setTimeout(()=>process.exit(text==='ok'?0:1),350)",
  )
  git(root, 'add', 'test.js')
  git(root, '-c', 'user.name=test', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'test')
  const copy = await act({ op: 'add', branch: 'candidate', base: git(root, 'rev-parse', 'HEAD') })
  const tree = copy.id
  const title = join(copy.path, 'title.txt')
  const verify = async () => {
    const { items } = await act({ op: 'commands', tree })
    const { path, key, stamp } = items.find((item) => item.id === 'test')
    return act({ op: 'launch', tree, path, key, stamp, requestId: crypto.randomUUID() })
  }
  return { root, act, raw, connect, tree, verify, title, copy }
}

test('check results belong to the tested copy, include failures and expire when the source changes', async (t) => {
  const { root, act, raw, tree, connect, verify, title } = await sample(t)
  await writeFile(title, 'bad')
  const failed = await verify()
  await waitFor(act, failed.id, (row) => row.endedAt)
  const failure = await act({ op: 'review', tree })
  assert.equal(failure.validation, 'failed')
  assert.equal(failure.token, undefined)
  assert.equal(failure.checks.at(-1).exitCode, 1)
  await writeFile(title, 'ok')
  assert.equal((await act({ op: 'review', tree })).validation, 'stale')
  const last = await verify()
  await waitFor(act, last.id, (row) => row.endedAt)
  const proof = await act({ op: 'review', tree })
  assert.equal(proof.validation, 'passed')
  assert.equal(proof.checks.at(-1).current, true)
  assert.equal(proof.checks.at(-1).id, last.id)
  assert.doesNotMatch(JSON.stringify(proof), /private-output/)
  assert.ok(proof.token)
  await writeFile(title, 'bad again')
  assert.equal((await raw({ op: 'apply', tree, token: proof.token })).status, 409)
  assert.equal(await readFile(join(root, 'title.txt'), 'utf8'), 'first')
  const reboot = await connect()
  const history = await reboot.act({ op: 'checks', tree })
  assert.equal(history.items.length, 2)
  assert.equal(history.items.at(-1).current, false)
  assert.doesNotMatch(JSON.stringify(history), /private-output/)
  await writeFile(title, 'ok')
  assert.equal((await reboot.act({ op: 'review', tree })).validation, 'passed')
  await writeFile(join(title, '..', 'unverified.js'), 'not tested')
  assert.equal((await reboot.act({ op: 'review', tree, paths: ['title.txt'] })).validation, 'partial')
})

test('an interrupted rerun or a later result on different bytes cannot erase a known failure', async (t) => {
  const { act, tree, verify, title, connect } = await sample(t)
  await writeFile(title, 'bad')
  const first = await verify()
  await waitFor(act, first.id, (r) => r.endedAt)
  const rerun = await verify()
  await act({ op: 'stop', id: rerun.id })
  await waitFor(act, rerun.id, (r) => r.endedAt)
  const stopped = await act({ op: 'review', tree })
  assert.equal(stopped.checks.at(-1).state, 'stopped')
  assert.equal(stopped.validation, 'failed')
  assert.equal(stopped.token, undefined)
  assert.equal((await act({ op: 'patch', tree, path: 'title.txt' })).transfer, undefined)
  await writeFile(title, 'ok')
  const changed = await verify()
  await waitFor(act, changed.id, (r) => r.endedAt)
  assert.equal((await act({ op: 'review', tree })).validation, 'passed')
  await writeFile(title, 'bad')
  const reboot = await connect()
  const returned = await reboot.act({ op: 'review', tree, paths: ['title.txt'] })
  assert.equal(returned.validation, 'failed')
  assert.equal(returned.token, undefined)
})

test('successful builds cannot evict a failing test on the same version even after the history window fills', async (t) => {
  const { act, tree, copy, verify, title, connect } = await sample(t)
  await writeFile(title, 'bad')
  await writeFile(join(copy.path, 'build.js'), 'process.exit(0)')
  const failed = await verify()
  await waitFor(act, failed.id, (r) => r.endedAt)
  const { items } = await act({ op: 'commands', tree })
  const { path, key, stamp } = items.find((item) => item.id === 'build')
  for (let i = 0; i < 32; i++) {
    const run = await act({ op: 'launch', tree, path, key, stamp, requestId: crypto.randomUUID() })
    const { row } = await waitFor(act, run.id, (r) => r.endedAt)
    assert.equal(row.state, 'succeeded')
  }
  const reboot = await connect()
  const plan = await reboot.act({ op: 'review', tree })
  assert.equal(plan.validation, 'failed')
  assert.equal(plan.token, undefined)
  assert.ok(plan.checks.some((item) => item.current && item.id === failed.id))
  assert.ok(plan.checks.length <= 32)
})

test('a successful command during which the copy changed does not verify either version', async (t) => {
  const { act, tree, verify, title } = await sample(t)
  await writeFile(title, 'ok')
  const { id } = await verify()
  await waitFor(act, id, (_, output) => output.includes('private-output'))
  await writeFile(title, 'changed')
  await waitFor(act, id, (row) => row.endedAt)
  const checks = await act({ op: 'checks', tree })
  assert.equal(checks.items[0].state, 'succeeded')
  assert.equal(checks.items[0].current, false)
  await writeFile(title, 'ok')
  assert.equal((await act({ op: 'review', tree })).validation, 'stale')
})

test('selecting just one file never hides a failed check on the exact same copy', async (t) => {
  const { act, tree, verify, title } = await sample(t)
  await writeFile(title, 'bad')
  await writeFile(join(title, '..', 'more.js'), 'additional')
  const failed = await verify()
  await waitFor(act, failed.id, (row) => row.endedAt)
  const review = await act({ op: 'review', tree, paths: ['title.txt'] })
  assert.equal(review.validation, 'failed')
  assert.equal(review.token, undefined)
  assert.equal((await act({ op: 'patch', tree, path: 'title.txt' })).transfer, undefined)
})

test('the standalone registration of a managed copy writes its result to the same record, separately from desk data', async (t) => {
  const env = await mounted(t)
  const { root, act, request } = env
  await writeFile(join(root, 'test.js'), "process.exit(require('fs').existsSync('.force-fail')?1:0)")
  await writeFile(join(root, '.gitignore'), '.force-fail\n')
  git(root, 'add', 'test.js', '.gitignore')
  git(root, '-c', 'user.email=t@example.invalid', '-c', 'user.name=test', 'commit', '-qm', 'test')
  const { path: folder, id: tree } = await act({ op: 'add', branch: 'separate', base: git(root, 'rev-parse', 'HEAD') })
  await writeFile(join(folder, 'title.txt'), 'edited')
  await mkdir(join(folder, '.noven'), { recursive: true })
  await writeFile(join(folder, '.noven/spatial-layout.json'), '{}')
  async function verify(where) {
    const { items } = await act({ op: 'commands', root: where, tree })
    const { key, path, stamp } = items.find((item) => item.id === 'test')
    const { id } = await act({ op: 'launch', root: where, tree, key, path, stamp, requestId: crypto.randomUUID() })
    await waitFor(
      (options) => act({ root: where, ...options }),
      id,
      (row) => row.endedAt,
    )
  }
  await verify(root)
  const first = await act({ op: 'review', tree })
  assert.equal(first.validation, 'passed')
  assert.ok(first.token)
  assert.ok((await request('noven-projects', { op: 'register', root: folder })).ok)
  await writeFile(join(folder, '.force-fail'), '')
  await verify(folder)
  await rm(join(folder, '.force-fail'))
  const last = await act({ op: 'review', tree })
  assert.equal(last.validation, 'failed')
  assert.equal(last.token, undefined)
})
