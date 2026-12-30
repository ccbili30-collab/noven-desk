/** Exercise the authenticated application, real Git checkouts and local processes in disposable profiles. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { git, fixture, mounted, waitFor } from './engineering-support.mjs'

test('only the original Noven window can inspect the mounted project and its real worktrees', async t => {
  const { root, head, raw, act, request, windowKey } = await fixture(t)
  const inspect = { op: 'catalog' }
  assert.equal((await raw(inspect)).status, 403)
  assert.equal((await request('noven-projects', { op: 'register', root })).status, 200)
  assert.equal((await request('engineering', { root, ...inspect })).status, 403)
  assert.equal((await raw(inspect, 'other')).status, 403)
  assert.ok(windowKey)
  const result = await act(inspect)
  assert.equal(result.repository, root)
  assert.equal(result.trees.length, 1)
  assert.equal(result.trees[0].branch, 'main')
  assert.equal(result.trees[0].head, head)
  assert.equal(result.trees[0].kind, 'project')
})

test('create from the reviewed commit only and recognize the same linked worktree after restart', async t => {
  const { root, head, raw, act, connect } = await mounted(t)
  await writeFile(join(root, 'title.txt'), 'unsaved change')
  const add = { op: 'add', branch: '试作/one', base: head }
  assert.equal((await raw({ ...add, branch: '../escape' })).status, 400)
  assert.equal((await raw({ ...add, base: '0'.repeat(40) })).status, 409)
  const created = await act(add)
  assert.equal(created.kind, 'managed')
  assert.equal(created.branch, add.branch)
  assert.equal(created.head, head)
  assert.equal(await readFile(join(created.path, 'title.txt'), 'utf8'), 'first')
  assert.equal(git(created.path, 'branch', '--show-current'), add.branch)
  assert.equal(git(root, 'branch', '--show-current'), 'main')
  assert.equal(await readFile(join(root, 'title.txt'), 'utf8'), 'unsaved change')
  assert.equal((await raw(add)).status, 409)
  const reopened = await connect()
  const list = await reopened.act({ op: 'catalog' })
  assert.deepEqual(list.trees.find(t => t.id === created.id), created)
})

test('sparse checkout keeps its selection and removal preserves branches and refuses local files or a lock', async t => {
  const { root, raw, act } = await mounted(t)
  await writeFile(join(root, 'legacy.txt'), 'outside')
  await writeFile(join(root, '.gitignore'), 'local.db\n')
  git(root, 'add', '.')
  git(root, '-c', 'user.email=test@example.invalid', '-c', 'user.name=Test', 'commit', '-qm', 'second')
  git(root, 'sparse-checkout', 'set', '--no-cone', '/title.txt', '/.gitignore')
  const base = git(root, 'rev-parse', 'HEAD')
  const { path, id } = await act({ op: 'add', branch: 'sparse', base })
  assert.equal(await readFile(join(path, 'title.txt'), 'utf8'), 'first')
  await assert.rejects(readFile(join(path, 'legacy.txt')), { code: 'ENOENT' })
  const remove = { op: 'remove', tree: id, head: base }
  assert.equal((await raw({ ...remove, tree: (await act({ op: 'catalog' })).trees[0].id })).status, 409)
  git(root, 'worktree', 'lock', path)
  assert.equal((await raw(remove)).status, 409)
  git(root, 'worktree', 'unlock', path)
  const { unlink } = await import('node:fs/promises')
  for (const name of ['local.db', 'unfinished']) {
    const file = join(path, name)
    await writeFile(file, 'keep')
    assert.equal((await raw(remove)).status, 409)
    assert.equal(await readFile(file, 'utf8'), 'keep')
    await unlink(file)
  }
  await act(remove)
  assert.equal(git(root, 'rev-parse', 'refs/heads/sparse'), base)
  assert.equal((await act({ op: 'catalog' })).trees.length, 1)
  assert.equal(git(root, 'status', '--porcelain'), '')
})

test('run in the chosen checkout, capture a real terminal, preserve nonzero exit and reject duplicate launches', async t => {
  const { root, raw, act, head } = await mounted(t)
  const tree = await act({ op: 'add', branch: 'jobs', base: head })
  const command = 'node -e "console.log(String(process.stdout.isTTY), process.cwd());require(\'fs\').appendFileSync(\'note\',\'1\');process.exitCode=7"'
  const start = { op: 'start', tree: tree.id, command, requestId: crypto.randomUUID() }
  assert.equal((await raw({ ...start, tree: 'bogus' })).status, 409)
  const run = await act(start)
  assert.equal((await act(start)).id, run.id)
  const receipt = await waitFor(act, run.id, row => !!row.endedAt)
  assert.equal(receipt.row.state, 'failed')
  assert.equal(receipt.row.exitCode, 7)
  assert.ok(receipt.output.includes('true ' + tree.path), receipt.output)
  assert.equal(await readFile(join(tree.path, 'note'), 'utf8'), '1')
  await assert.rejects(readFile(join(root, 'note')), { code: 'ENOENT' })
  assert.equal((await act({ op: 'runs', id: run.id, cursor: receipt.cursor })).output, '')
  assert.equal((await raw({ op: 'write', id: run.id, text: 'again' })).status, 409)
  assert.deepEqual(await act({ op: 'resize', id: run.id, rows: 20, cols: 90 }), { applied: false })
  await act({ op: 'forget', id: run.id })
  assert.deepEqual((await act({ op: 'runs' })).runs, [])
  assert.equal((await raw(start)).status, 409, 'closing a record never re-enables the same launch')
  assert.equal(await readFile(join(tree.path, 'note'), 'utf8'), '1')
})

const posixOnly = { skip: process.platform === 'win32' }
const gone = pid => {
  try { process.kill(pid, 0); return false } catch (error) { return error.code === 'ESRCH' }
}

test('stopping retires the command and its stubborn child before releasing a checkout', posixOnly, async t => {
  const { root, raw, act, head } = await mounted(t)
  const tree = await act({ op: 'add', branch: 'retire', base: head })
  const script = join(tree.path, 'job.cjs')
  await writeFile(script, `
    process.on('SIGHUP', () => {})
    process.on('SIGTERM', () => {})
    if (!process.argv[2]) require('child_process').spawn(process.execPath, [__filename, 'child'], {stdio: 'inherit'})
    else console.log('child:', String(process.pid))
    setTimeout(() => process.exit(), 9000)
  `)
  const run = await act({ op: 'start', tree: tree.id, command: 'node job.cjs', requestId: crypto.randomUUID() })
  const { row, output } = await waitFor(act, run.id, (_, text) => /child: (\d+)/.test(text))
  const child = Number(output.match(/child: (\d+)/)[1])
  assert.ok(!gone(child))
  assert.equal((await raw({ op: 'remove', tree: tree.id, head })).status, 409)
  assert.equal((await act({ op: 'stop', id: run.id })).state, 'stopped')
  assert.ok(gone(row.pid) && gone(child))
  assert.equal(git(root, 'rev-parse', 'HEAD'), head)
})

function launch(act, tree, command, timeoutMs = 0) {
  return act({ op: 'start', tree: tree.id, command, timeoutMs, requestId: crypto.randomUUID() })
}

test('interactive shell receives ordered input and size, concurrent runs stay with the original project', posixOnly, async t => {
  const { root, data, request, raw, act } = await mounted(t)
  const tree = (await act({ op: 'catalog' })).trees[0]
  const { id } = await launch(act, tree, null)
  const { row } = await waitFor(act, id, run => run.state === 'running')
  await act({ op: 'resize', id, cols: 112, rows: 28 })
  await act({ op: 'write', id, text: 'stty size; echo $((123 + 3))\r' })
  const state = await waitFor(act, id, (_, text) => text.includes('28 112') && text.includes('126'))
  const pending = act({ op: 'runs', id, version: state.version, cursor: state.cursor })
  const otherRoot = join(data.home, 'second')
  await mkdir(otherRoot)
  const second = (await (await request('noven-projects', { op: 'register', root: otherRoot })).json()).row
  assert.equal((await act({ op: 'catalog', root: second.root })).repository, null)
  assert.deepEqual((await act({ op: 'runs', root: second.root, id })).runs, [])
  assert.equal((await raw({ op: 'stop', root: second.root, id })).status, 404)
  const run = await launch(act, tree, 'echo independent')
  assert.ok((await pending).version > state.version)
  assert.equal((await waitFor(act, run.id, r => r.endedAt)).row.state, 'succeeded')
  assert.equal((await raw({ op: 'forget', id })).status, 409)
  assert.equal((await request('noven-projects', { op: 'unregister', root })).status, 409)
  assert.equal((await request('noven-projects', { op: 'trash', root, directoryId: tree.id })).status, 409)
  await act({ op: 'write', id, text: 'exit 0\r' })
  assert.equal((await waitFor(act, id, r => r.endedAt)).row.state, 'succeeded')
  assert.ok(gone(row.pid))
  assert.equal((await request('noven-projects', { op: 'unregister', root })).status, 200)
  assert.equal((await raw({ op: 'runs' })).status, 403)
})

test('timeout, bounded output and shutdown produce no automatic replay', posixOnly, async t => {
  const { act, connect } = await mounted(t)
  const tree = (await act({ op: 'catalog' })).trees[0]
  const run = await launch(act, tree, 'node -e "console.log(\'x\'.repeat(100000))"; echo DONE; sleep 30', 750)
  const { row, output, truncated } = await waitFor(act, run.id, r => r.endedAt)
  assert.equal(row.state, 'timeout')
  assert.ok(gone(row.pid))
  assert.ok(truncated && output.length === 65536 && output.includes('DONE'))
  const open = await launch(act, tree, 'echo READY; sleep 30')
  const saved = await waitFor(act, open.id, (_, text) => text.includes('READY'))
  const next = await connect()
  assert.ok(gone(saved.row.pid))
  assert.deepEqual((await next.act({ op: 'runs' })).runs, [])
})

test('review from the creation commit, restore only the reviewed edit, recover across restart', async t => {
  const { act, head, raw, root, connect } = await mounted(t)
  const tree = await act({ op: 'add', branch: 'art', base: head })
  const file = join(tree.path, 'title.txt')
  const target = { tree: tree.id, path: 'title.txt' }
  const inspect = { ...target, op: 'patch' }
  await writeFile(file, 'second')
  await writeFile(join(tree.path, '插画 notes.txt'), 'new')
  const list = await act({ op: 'changes', tree: tree.id })
  assert.equal(list.base, head)
  assert.ok(list.files.some(item => item.path === 'title.txt' && item.added === 1 && item.removed === 1))
  assert.ok(list.files.some(item => item.path === '插画 notes.txt' && item.untracked))
  assert.equal((await raw({ ...inspect, path: '../title.txt' })).status, 400)
  const patch = await act(inspect)
  assert.ok(patch.diff.includes('-first') && patch.diff.includes('+second'))
  assert.equal(patch.action, 'discard')
  const discard = { ...target, op: 'discard', token: patch.token }
  await writeFile(file, 'third')
  assert.equal((await raw(discard)).status, 409)
  assert.equal(await readFile(file, 'utf8'), 'third')
  git(tree.path, 'add', 'title.txt')
  assert.equal((await act(inspect)).action, undefined)
  git(tree.path, 'restore', '--staged', '--', 'title.txt')
  await act({ ...discard, token: (await act(inspect)).token })
  assert.equal(await readFile(file, 'utf8'), 'first')
  assert.equal((await raw(discard)).status, 409)
  const next = await connect()
  assert.ok((await next.act({ op: 'changes', tree: tree.id })).files.some(item => item.restorable))
  const backup = await next.act(inspect)
  assert.equal(backup.action, 'undo')
  assert.match(backup.diff, /\+third/)
  const undo = { ...target, op: 'undo', token: backup.token }
  const main = (await next.act({ op: 'catalog' })).trees[0]
  assert.equal((await next.raw({ ...undo, tree: main.id })).status, 409)
  await next.act(undo)
  assert.equal(await readFile(file, 'utf8'), 'third')
  assert.equal(await readFile(join(root, 'title.txt'), 'utf8'), 'first')
  git(tree.path, '-c', 'user.email=test@example.invalid', '-c', 'user.name=Test', 'commit', '-qam', 'new')
  assert.equal((await next.act({ op: 'changes', tree: tree.id })).base, head)
  const committed = await next.act(inspect)
  assert.match(committed.diff, /\+third/)
  assert.equal(committed.action, undefined)
})

test('linked sparse project under a bare repository keeps the chosen tree and all external checkouts protected', async t => {
  const { root, act, raw, request } = await fixture(t)
  const { rename } = await import('node:fs/promises')
  await mkdir(join(root, 'noven'))
  await writeFile(join(root, 'noven/app.txt'), 'Noven')
  await writeFile(join(root, '启动开发版.command'), 'launcher')
  git(root, 'add', '.')
  git(root, '-c', 'user.email=test@example.invalid', '-c', 'user.name=Test', 'commit', '-qm', 'base')
  const bare = root + '.git'
  git(root, 'clone', '--quiet', '--bare', root, bare)
  const project = root + '-source'
  git(bare, 'worktree', 'add', '--quiet', '--no-checkout', '-b', 'feat/host', project, 'main')
  git(project, 'sparse-checkout', 'set', '--no-cone', '/noven/', '/启动开发版.command')
  git(project, 'checkout', '-q', 'feat/host')
  const external = root + '-other'
  git(bare, 'worktree', 'add', '--quiet', external, 'main')
  assert.ok((await request('noven-projects', { op: 'register', root: project })).ok)
  const { trees } = await act({ op: 'catalog', root: project })
  assert.equal(trees[0].branch, 'feat/host')
  const base = trees[0].head
  const tree = await act({ op: 'add', root: project, branch: 'test-copy', base })
  assert.equal(await readFile(join(tree.path, 'noven/app.txt'), 'utf8'), 'Noven')
  assert.equal(await readFile(join(tree.path, '启动开发版.command'), 'utf8'), 'launcher')
  await assert.rejects(readFile(join(tree.path, 'title.txt')), { code: 'ENOENT' })
  for (const item of trees) {
    assert.equal((await raw({ op: 'remove', root: project, tree: item.id, head: base })).status, 409)
    assert.ok(git(item.path, 'branch', '--show-current'))
  }
  await rename(tree.path, tree.path + '-original')
  await mkdir(tree.path)
  await writeFile(join(tree.path, 'mine'), 'belongs to someone else')
  await writeFile(join(tree.path, '.git'), await readFile(join(tree.path + '-original', '.git')))
  assert.equal((await raw({ op: 'start', root: project, tree: tree.id, command: 'echo nope', requestId: crypto.randomUUID() })).status, 409)
  assert.equal((await raw({ op: 'remove', root: project, tree: tree.id, head: base })).status, 409)
  assert.equal(await readFile(join(tree.path, 'mine'), 'utf8'), 'belongs to someone else')
})

for (const phase of ['exit', 'stop']) test('detached child created during ' + phase + ' cannot outlive the task unnoticed', posixOnly, async t => {
  const { root, act } = await mounted(t)
  const [tree] = (await act({ op: 'catalog' })).trees
  await writeFile(join(root, 'detach.cjs'), `
    function detach() {
      const child = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(()=>{},6000)'], {
        detached: true, stdio: 'ignore',
      })
      child.unref()
      require('node:fs').writeFileSync('detached.pid', String(child.pid))
      process.exit(0)
    }
    if (process.argv[2] === 'exit') detach()
    else {
      process.once('SIGTERM', detach)
      console.log('READY')
      setTimeout(() => process.exit(), 6000)
    }
  `)
  const run = await launch(act, tree, 'node detach.cjs ' + phase)
  if (phase === 'stop') {
    await waitFor(act, run.id, (_, text) => text.includes('READY'))
    await act({ op: 'stop', id: run.id })
  }
  const { row } = await waitFor(act, run.id, job => !!job.endedAt)
  const pid = Number(await readFile(join(root, 'detached.pid'), 'utf8'))
  assert.ok(gone(pid), 'A detached child is still live after ' + row.state)
  assert.equal(row.state, 'stopped')
})

test('a command can finish its shutdown handler before its terminal is hung up', posixOnly, async t => {
  const { root, act } = await mounted(t)
  const tree = (await act({ op: 'catalog' })).trees[0]
  const script = `
    process.on('SIGTERM', () => {
      console.log('saving')
      setTimeout(() => { require('node:fs').writeFileSync('saved', 'completed'); process.exit(0) }, 100)
    })
    console.log('ready')
    setTimeout(() => process.exit(), 6000)
  `
  await writeFile(join(root, 'finish.cjs'), script)
  const { id } = await launch(act, tree, 'node finish.cjs')
  await waitFor(act, id, (_, text) => text.includes('ready'))
  const result = await act({ op: 'stop', id })
  assert.equal(result.state, 'stopped')
  assert.equal(await readFile(join(root, 'saved'), 'utf8'), 'completed')
})

test('changing branches keeps the running terminal reachable after a refresh without authorizing removal', async t => {
  const { act, raw, head } = await mounted(t)
  const tree = await act({ op: 'add', base: head, branch: 'editor' })
  const run = await launch(act, tree, 'node -e "console.log(\'Ready\'); setTimeout(()=>{},30000)"')
  await waitFor(act, run.id, (_, text) => text.includes('Ready'))
  git(tree.path, 'switch', '-q', '-c', 'different')
  const stillHere = (await act({ op: 'catalog' })).trees.find(item => item.id === tree.id)
  assert.equal(stillHere?.kind, 'external')
  assert.equal(stillHere?.branch, 'different')
  assert.equal((await raw({ op: 'write', id: run.id, text: 'unsafe' })).status, 409)
  assert.equal((await act({ op: 'stop', id: run.id })).state, 'stopped')
  assert.equal((await raw({ op: 'remove', tree: tree.id, head })).status, 409)
  assert.equal((await raw({ op: 'start', tree: tree.id, command: 'echo nope', requestId: crypto.randomUUID() })).status, 409)
})

test('local shell strips server credentials and uses a candidate-specific data root', async t => {
  const { act, head, data } = await mounted(t, { NOVEN_SESSION_SECRET: 'example', OPENAI_API_KEY: 'example', DSH_TOKEN: 'example' })
  const tree = await act({ op: 'add', branch: 'separate', base: head })
  const command = 'node -e "const e=process.env; console.log([e.NOVEN_SESSION_SECRET,e.OPENAI_API_KEY,e.DSH_TOKEN].map(v=>v===undefined).join(\',\'),e.NOVEN_DATA_ROOT)"'
  const run = await launch(act, tree, command)
  const receipt = await waitFor(act, run.id, r => r.endedAt)
  assert.equal(receipt.row.state, 'succeeded')
  assert.ok(receipt.output.includes('true,true,true ' + join(data.home, 'library', 'candidates', tree.id)),receipt.output)
})

test('a second preset cannot overwrite a live build and an unverified preview never reports success', async t => {
  const { act, raw, root } = await mounted(t)
  await mkdir(join(root, 'scripts'))
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'noven', productName: 'Noven' }))
  await writeFile(join(root, 'scripts/launch.mjs'), `
    if (process.argv[2] === 'build') {
      console.log('BUILDING')
      setTimeout(() => process.exit(), 8000)
    } else console.log('old preview at http://127.0.0.1:1')
  `)
  const tree = (await act({ op: 'catalog' })).trees[0]
  const command = name => tree.recipes.find(item => item.id === name).command
  const first = await launch(act, tree, command('build'))
  await waitFor(act, first.id, (_, text) => text.includes('BUILDING'))
  assert.equal((await raw({ op: 'start', tree: tree.id, command: command('preview'), requestId: crypto.randomUUID() })).status, 409)
  await act({ op: 'stop', id: first.id })
  const wrong = await launch(act, tree, command('preview'))
  const { row } = await waitFor(act, wrong.id, run => !!run.endedAt)
  assert.equal(row.state, 'failed')
  assert.equal(row.issue, 'unverified')
  assert.equal(row.previewPort, undefined)
  assert.equal((await raw({ op: 'preview', id: wrong.id })).status, 409)
})

test('loss of the source directory never prevents stopping a known live task', async t => {
  const { rename } = await import('node:fs/promises')
  const { act, raw, root, request } = await mounted(t)
  const other = (await (await request('noven-projects')).json()).miscRoot
  const tree = (await act({ op: 'catalog' })).trees[0]
  const job = await launch(act, tree, 'node -e "console.log(\'ready\'); setTimeout(()=>{},30000)"')
  await waitFor(act, job.id, (_, text) => text.includes('ready'))
  assert.deepEqual(await act({ op: 'activity', root: other }), { count: 0, lost: [] })
  await rename(root, root + '-moved')
  const status = await act({ op: 'activity', root: other })
  assert.equal(status.count, 1)
  assert.equal(status.lost.length, 1)
  const [lost] = status.lost
  assert.equal(lost.id, job.id)
  assert.equal(lost.root, root)
  assert.equal(lost.state, 'running')
  assert.equal(lost.command, undefined)
  assert.equal((await raw({ op: 'stop', root: other, id: job.id })).status, 404)
  assert.equal((await raw({ op: 'write', id: job.id, text: 'x' })).status, 403)
  const stale = await act({ op: 'runs', id: job.id })
  assert.equal(stale.output, '')
  assert.equal(stale.runs[0].command, null)
  await mkdir(root)
  assert.ok((await request('noven-projects', { op: 'register', root })).ok)
  assert.deepEqual((await act({ op: 'runs', id: job.id })).runs, [])
  assert.equal((await raw({ op: 'write', id: job.id, text: 'unsafe' })).status, 404)
  const moved = root + '-moved'
  assert.ok((await request('noven-projects', { op: 'register', root: moved })).ok)
  assert.deepEqual((await act({ op: 'runs', root: moved })).runs, [])
  assert.equal((await act({ op: 'activity', root: moved })).lost[0]?.id, job.id)
  assert.equal((await request('noven-projects', { op: 'unregister', root: moved })).status, 409)
  assert.equal((await act({ op: 'stop', id: job.id })).state, 'stopped')
  assert.deepEqual(await act({ op: 'activity', root: other }), { count: 0, lost: [] })
})

test('a partial patch cannot authorize a whole-file restore', async t => {
  const { act, head } = await mounted(t)
  const tree = await act({ op: 'add', base: head, branch: 'long-text' })
  await writeFile(join(tree.path, 'title.txt'), 'tiny\n'.repeat(4500))
  const patch = await act({ op: 'patch', tree: tree.id, path: 'title.txt' })
  assert.equal(patch.limited, true)
  assert.ok(patch.diff.split('\n').length <= 4000)
  assert.equal(patch.action, undefined)
  assert.equal(patch.token, undefined)
})
