import test from 'node:test'
import assert from 'node:assert/strict'
import { chmod, mkdir, readFile, rename, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { git, mounted } from './engineering-support.mjs'

const text = (root, name) => readFile(join(root, name), 'utf8')
const missing = (root, name) => assert.rejects(stat(join(root, name)), { code: 'ENOENT' })
async function project(t) {
  const env = await mounted(t)
  const { root, act } = env
  for (const name of ['drop.txt', 'old.js', 'keep.md']) await writeFile(join(root, name), name + '\n')
  await writeFile(join(root, '.gitignore'), '.noven/\nignored/\n')
  git(root, 'add', 'drop.txt', 'old.js', 'keep.md', '.gitignore')
  git(root, '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'project')
  const base = git(root, 'rev-parse', 'HEAD')
  const copy = await act({ op: 'add', branch: 'edit', base })
  const entry = { tree: copy.id }
  const review = (paths) => act({ op: 'review', ...entry, paths })
  const apply = ({ token }, paths) => ({ op: 'apply', ...entry, token, paths })
  const edit = async () => {
    await writeFile(join(copy.path, 'title.txt'), 'second')
    await rm(join(copy.path, 'drop.txt'))
    await mkdir(join(copy.path, '新目录'))
    await writeFile(join(copy.path, '新目录/run.sh'), '#!/bin/sh\necho hi\n')
    if (process.platform !== 'win32') await chmod(join(copy.path, '新目录/run.sh'), 0o755)
    await rename(join(copy.path, 'old.js'), join(copy.path, '新目录/new.js'))
  }
  return { ...env, copy, base, edit, review, apply }
}

test('review an entire task, transfer mixed text changes and roll them back after a restart', async (t) => {
  const { root, edit, review, apply, act, raw, copy, connect, base } = await project(t)
  await edit()
  await writeFile(join(root, 'keep.md'), 'author only')
  const proposal = await review()
  assert.equal(proposal.base, base)
  assert.deepEqual(Object.fromEntries(proposal.files.map((f) => [f.path, f.kind])), {
    'drop.txt': 'delete',
    'title.txt': 'edit',
    '新目录/new.js': 'move',
    '新目录/run.sh': 'create',
  })
  assert.equal(proposal.files.find((f) => f.kind === 'move').from, 'old.js')
  assert.ok(proposal.files.every((f) => f.diff.includes(f.path) && !f.limited))
  assert.match(proposal.token, /^[\da-f]{64}$/)
  const receipt = await act(apply(proposal))
  assert.equal(receipt.ok, true)
  await missing(root, 'drop.txt')
  await missing(root, 'old.js')
  assert.equal(await text(root, '新目录/new.js'), 'old.js\n')
  assert.equal(await text(root, 'title.txt'), 'second')
  assert.equal(await text(root, '新目录/run.sh'), '#!/bin/sh\necho hi\n')
  if (process.platform !== 'win32') assert.ok((await stat(join(root, '新目录/run.sh'))).mode & 0o100)
  assert.equal((await raw(apply(proposal))).status, 409)
  await writeFile(join(copy.path, 'title.txt'), 'copy has moved on')
  const restarted = await connect()
  const { items } = await restarted.act({ op: 'transfers' })
  assert.equal(items[0].id, receipt.id)
  assert.equal(items[0].state, 'applied')
  const undo = await restarted.act({ op: 'reviewRollback', id: receipt.id })
  assert.equal(undo.files.length, 4)
  assert.match(undo.files.find((f) => f.path === 'title.txt').diff, /\+first/)
  const back = { op: 'rollback', id: receipt.id, token: undo.token }
  await restarted.act(back)
  assert.equal((await restarted.raw(back)).status, 409)
  assert.equal(await text(root, 'drop.txt'), 'drop.txt\n')
  assert.equal(await text(root, 'old.js'), 'old.js\n')
  assert.equal(await text(root, 'title.txt'), 'first')
  assert.equal(await text(root, 'keep.md'), 'author only')
  await missing(root, '新目录/new.js')
  await missing(root, '新目录/run.sh')
  await missing(root, '新目录')
  assert.equal(await text(copy.path, 'title.txt'), 'copy has moved on')
  assert.equal(git(root, 'diff', '--cached', '--name-only'), '')
  assert.equal(git(root, 'status', '--porcelain'), 'M keep.md')
  assert.equal((await restarted.act({ op: 'transfers' })).items[0].state, 'reverted')
})

test('explicit selection binds paths and bytes, whole review detects scope changes, rollback protects later work', async (t) => {
  const { act, raw, copy, root, review, apply, edit } = await project(t)
  await edit()
  const whole = await review()
  const paths = ['title.txt', 'drop.txt']
  const part = await review(paths)
  assert.equal((await raw(apply(part))).status, 409)
  assert.equal((await raw(apply(part, ['drop.txt']))).status, 409)
  await writeFile(join(copy.path, 'later.js'), 'late')
  assert.equal((await raw(apply(whole))).status, 409)
  const { id } = await act(apply(part, paths))
  await missing(root, 'drop.txt')
  await missing(root, 'later.js')
  assert.equal(await text(root, 'old.js'), 'old.js\n')
  const undo = await act({ op: 'reviewRollback', id })
  await writeFile(join(root, 'title.txt'), 'human')
  assert.equal((await raw({ op: 'rollback', id, token: undo.token })).status, 409)
  await missing(root, 'drop.txt')
  const subset = { id, paths: ['drop.txt'] }
  const { token } = await act({ op: 'reviewRollback', ...subset })
  await act({ op: 'rollback', ...subset, token })
  assert.equal(await text(root, 'drop.txt'), 'drop.txt\n')
  assert.equal(await text(root, 'title.txt'), 'human')
  const blocked = await act({ op: 'reviewRollback', id })
  assert.equal(blocked.token, undefined)
  assert.deepEqual(
    blocked.conflicts.map((f) => f.path),
    ['title.txt'],
  )
})

test('conflicts, staged files, binary or hidden changes never authorize a silent subset', async (t) => {
  const { act, raw, root, copy, review, apply, edit } = await project(t)
  await edit()
  const ready = await review()
  await writeFile(join(root, '新目录'), 'blocking parent')
  assert.equal((await raw(apply(ready))).status, 409)
  assert.equal(await text(root, 'title.txt'), 'first')
  await rm(join(root, '新目录'))
  git(copy.path, 'add', 'drop.txt')
  await writeFile(join(copy.path, 'data.bin'), Buffer.from([1, 0, 255]))
  await writeFile(join(copy.path, '.env'), 'private')
  const proposal = await review()
  assert.equal(proposal.token, undefined)
  assert.deepEqual(proposal.conflicts.map((f) => f.path).sort(), ['.env', 'data.bin', 'drop.txt'])
  assert.ok(!JSON.stringify(proposal).includes('private'))
  assert.equal((await raw({ op: 'review', tree: copy.id, paths: [] })).status, 400)
  assert.equal((await raw({ op: 'review', tree: copy.id, paths: ['title.txt', 'title.txt'] })).status, 400)
  const selection = ['title.txt']
  const safe = await review(selection)
  const { id } = await act({
    op: 'start',
    tree: copy.id,
    command: 'node -e "setTimeout(()=>{},20000)"',
    requestId: crypto.randomUUID(),
  })
  assert.equal((await raw(apply(safe, selection))).status, 409)
  await act({ op: 'stop', id })
  await act(apply(safe, selection))
  assert.equal(await text(root, 'title.txt'), 'second')
})

test(
  'new files never follow a replaced parent or overwrite a concurrent original',
  { skip: process.platform === 'win32' },
  async (t) => {
    const { root, raw, review, copy, apply } = await project(t)
    const dir = join(root, 'sub')
    await mkdir(dir)
    await mkdir(join(copy.path, 'sub'))
    await writeFile(join(copy.path, 'sub', 'a.txt'), 'proposal')
    const proposal = await review()
    const elsewhere = join(root, 'another')
    await rename(dir, elsewhere)
    await symlink(elsewhere, dir)
    assert.equal((await raw(apply(proposal))).status, 409)
    await missing(elsewhere, 'a.txt')
    await rm(dir)
    await mkdir(dir)
    assert.equal((await raw(apply(proposal))).status, 409)
    const again = await review()
    await writeFile(join(dir, 'a.txt'), 'mine')
    assert.equal((await raw(apply(again))).status, 409)
    assert.equal(await text(dir, 'a.txt'), 'mine')
  },
)

test('a late failure compensates earlier writes, retaining both the source and the author version', async (t) => {
  const { root, act, raw, copy, review, apply } = await project(t)
  await writeFile(join(copy.path, 'keep.md'), 'candidate')
  await rm(join(copy.path, 'title.txt'))
  const ready = await review()
  assert.ok(ready.token)
  await mkdir(join(root, '.noven'), { recursive: true })
  await writeFile(join(root, '.noven', 'trash'), 'occupied')
  assert.equal((await raw(apply(ready))).status, 409)
  assert.equal(await text(root, 'keep.md'), 'keep.md\n')
  assert.equal(await text(root, 'title.txt'), 'first')
  assert.equal(await text(copy.path, 'keep.md'), 'candidate')
  assert.equal(await text(root, '.noven/trash'), 'occupied')
  assert.equal((await act({ op: 'transfers' })).items[0].state, 'reverted')
})

test('a hard stop mid-transfer does not replay on restart, and permits recovery of precisely the completed part', async (t) => {
  const { root, data, connect, raw, copy, review, apply } = await project(t)
  await writeFile(join(copy.path, 'title.txt'), 'second')
  for (let i = 0; i < 12; i++) await writeFile(join(copy.path, 'x' + i + '.js'), 'added ' + i)
  const ready = await review()
  assert.ok(ready.token)
  const applyRequest = raw(apply(ready)).catch(() => null)
  const deadline = Date.now() + 12000
  while ((await text(root, 'title.txt')) === 'first' && Date.now() < deadline)
    await new Promise((done) => setTimeout(done, 5))
  assert.equal(await text(root, 'title.txt'), 'second')
  await data.crash()
  await applyRequest
  const restarted = await connect()
  const { items } = await restarted.act({ op: 'transfers' })
  assert.equal(items[0].state, 'applying')
  const { id } = items[0]
  const current = await restarted.act({ op: 'reviewRollback', id })
  assert.ok(current.token, JSON.stringify(current.conflicts))
  assert.ok(current.files.length > 0 && current.files.length < 13)
  await restarted.act({ op: 'rollback', id, token: current.token })
  assert.equal(await text(root, 'title.txt'), 'first')
  assert.equal(git(root, 'status', '--porcelain'), '')
  assert.equal((await restarted.act({ op: 'transfers' })).items[0].state, 'reverted')
})

test('a moved and then edited file keeps its identity and unrelated new contents never count as a move', async (t) => {
  const { root, copy, act, review, apply, connect } = await project(t)
  const after = join(copy.path, 'feature.js')
  await rename(join(copy.path, 'old.js'), after)
  await writeFile(after, 'edited while moving\n')
  await rm(join(copy.path, 'drop.txt'))
  await writeFile(join(copy.path, 'different.txt'), 'drop.txt\n')
  const review1 = await review()
  const changes = Object.fromEntries(review1.files.map((f) => [f.path, f.kind]))
  assert.deepEqual(changes, { 'feature.js': 'move', 'different.txt': 'create', 'drop.txt': 'delete' })
  const move = review1.files.find((f) => f.kind === 'move')
  assert.match(move.diff, /edited while moving/)
  assert.match(move.diff, /old\.js/)
  const { id } = await act(apply(review1))
  await missing(root, 'old.js')
  assert.equal(await text(root, 'feature.js'), 'edited while moving\n')
  const reboot = await connect()
  const undo = await reboot.act({ op: 'reviewRollback', id })
  assert.ok(undo.token)
  await reboot.act({ op: 'rollback', id, token: undo.token })
  assert.equal(await text(root, 'old.js'), 'old.js\n')
  assert.equal(await text(root, 'drop.txt'), 'drop.txt\n')
  await missing(root, 'feature.js')
})

test('a second move follows the name in the original, including selection by either endpoint and undo', async (t) => {
  const { root, copy, act, review, apply, connect, request } = await project(t)
  // An atomic content save can replace the inode. The desk's persistent
  // identity is what references, stickers and restoration rely on.
  async function identity(fetch, path) {
    const data = await (await fetch('noven-workspace/files?root=' + encodeURIComponent(root))).json()
    return data.entries.find((entry) => entry.path === path)?.fileId
  }
  const original = await identity(request, 'old.js')
  assert.ok(original)
  await rename(join(copy.path, 'old.js'), join(copy.path, 'part.js'))
  const first = await act(apply(await review()))
  await rename(join(copy.path, 'part.js'), join(copy.path, 'final.js'))
  await writeFile(join(copy.path, 'final.js'), 'third version')
  for (const selection of [undefined, ['part.js'], ['final.js']]) {
    const current = await review(selection)
    assert.deepEqual(current.conflicts, [])
    assert.ok(current.token)
    assert.deepEqual(
      current.files.map((f) => [f.kind, f.from, f.path]),
      [['move', 'part.js', 'final.js']],
    )
  }
  const paths = ['part.js']
  const last = await act(apply(await review(paths), paths))
  await missing(root, 'part.js')
  assert.equal(await text(root, 'final.js'), 'third version')
  assert.equal(await identity(request, 'final.js'), original)
  const reboot = await connect()
  for (const [id, path] of [
    [last.id, 'part.js'],
    [first.id, 'old.js'],
  ]) {
    const plan = await reboot.act({ op: 'reviewRollback', id })
    assert.ok(plan.token)
    await reboot.act({ op: 'rollback', id, token: plan.token })
    assert.equal(await identity(reboot.request, path), original)
    assert.equal(await text(root, path), 'old.js\n')
  }
})

test('a tracked file moves back to its original name without losing either undo step', async (t) => {
  const { root, copy, act, review, apply } = await project(t)
  await rename(join(copy.path, 'old.js'), join(copy.path, 'middle.js'))
  const first = await act(apply(await review()))
  await rename(join(copy.path, 'middle.js'), join(copy.path, 'old.js'))
  const plan = await review()
  assert.deepEqual(
    plan.files.map((f) => [f.kind, f.from, f.path]),
    [['move', 'middle.js', 'old.js']],
  )
  const second = await act(apply(plan))
  for (const [id, path] of [
    [second.id, 'middle.js'],
    [first.id, 'old.js'],
  ]) {
    const undo = await act({ op: 'reviewRollback', id })
    assert.ok(undo.token, JSON.stringify(undo.conflicts))
    await act({ op: 'rollback', id, token: undo.token })
    assert.equal(await text(root, path), 'old.js\n')
  }
})

test('a second file can reuse a vacated tracked name and both moves can be undone after reopening', async (t) => {
  const { root, copy, act, connect, review, apply } = await project(t)
  await rename(join(copy.path, 'old.js'), join(copy.path, 'first.js'))
  const first = await act(apply(await review()))
  await rename(join(copy.path, 'keep.md'), join(copy.path, 'old.js'))
  const plan = await review()
  assert.deepEqual(
    plan.files.map((f) => [f.kind, f.from, f.path]),
    [['move', 'keep.md', 'old.js']],
  )
  const second = await act(apply(plan))
  const reboot = await connect()
  assert.equal(await text(root, 'old.js'), 'keep.md\n')
  assert.equal((await reboot.act({ op: 'reviewRollback', id: first.id })).token, undefined)
  for (const { id } of [second, first]) {
    const undo = await reboot.act({ op: 'reviewRollback', id })
    assert.ok(undo.token, JSON.stringify(undo.conflicts))
    await reboot.act({ op: 'rollback', id, token: undo.token })
    assert.equal(await text(root, 'keep.md'), 'keep.md\n')
  }
  await missing(root, 'first.js')
  assert.equal(await text(root, 'old.js'), 'old.js\n')
})

test('a created file follows a later move and undo without treating the old path as an independent deletion', async (t) => {
  const { root, copy, act, review, apply } = await project(t)
  await writeFile(join(copy.path, 'new.js'), 'new')
  const first = await act(apply(await review()))
  await rename(join(copy.path, 'new.js'), join(copy.path, 'chapter.js'))
  const plan = await review(['new.js'])
  assert.deepEqual(
    plan.files.map((f) => [f.kind, f.from, f.path]),
    [['move', 'new.js', 'chapter.js']],
  )
  const second = await act(apply(plan, ['new.js']))
  for (const id of [second.id, first.id]) {
    const undo = await act({ op: 'reviewRollback', id })
    assert.ok(undo.token)
    await act({ op: 'rollback', id, token: undo.token })
  }
  await missing(root, 'new.js')
  await missing(root, 'chapter.js')
})

test('follow-up review skips only confirmed identical files, reverses rounds in order and rejects spent approvals', async (t) => {
  const { root, copy, act, raw, review, apply } = await project(t)
  await writeFile(join(copy.path, 'title.txt'), 'v2')
  const one = await review()
  const first = await act(apply(one))
  await writeFile(join(copy.path, 'keep.md'), 'second file')
  const next = await review()
  assert.deepEqual(next.already, ['title.txt'])
  assert.deepEqual(
    next.files.map((f) => f.path),
    ['keep.md'],
  )
  await act(apply(next))
  await writeFile(join(copy.path, 'title.txt'), 'v3')
  const proposal = await review()
  assert.ok(proposal.token)
  assert.match(proposal.files[0].diff, /-v2/)
  assert.match(proposal.files[0].diff, /\+v3/)
  const last = await act(apply(proposal))
  assert.equal(await text(root, 'title.txt'), 'v3')
  const single = await act({ op: 'patch', tree: copy.id, path: 'title.txt' })
  assert.equal(single.transfer.op, 'retract')
  assert.match(single.transfer.diff, /-v3/)
  assert.match(single.transfer.diff, /\+v2/)
  assert.doesNotMatch(single.transfer.diff, /\bfirst\b/)
  assert.ok(!(await act({ op: 'reviewRollback', id: first.id })).token)
  for (const [id, value] of [
    [last.id, 'v2'],
    [first.id, 'first'],
  ]) {
    const { token } = await act({ op: 'reviewRollback', id })
    await act({ op: 'rollback', id, token })
    assert.equal(await text(root, 'title.txt'), value)
  }
  await writeFile(join(copy.path, 'title.txt'), 'v2')
  await writeFile(join(copy.path, 'keep.md'), 'keep.md\n')
  assert.equal((await raw(apply(one))).status, 409)
})

test('rollback never removes a folder the author populated or one that existed before the transfer', async (t) => {
  const { root, copy, act, review, apply } = await project(t)
  await mkdir(join(root, 'existing'))
  for (const name of ['existing', 'new']) {
    await mkdir(join(copy.path, name, 'inner'), { recursive: true })
    await writeFile(join(copy.path, name, 'inner', 'work.js'), name)
  }
  const { id } = await act(apply(await review()))
  await writeFile(join(root, 'new', 'memo.txt'), 'mine')
  const { token } = await act({ op: 'reviewRollback', id })
  await act({ op: 'rollback', id, token })
  await missing(root, 'existing/inner')
  await missing(root, 'new/inner')
  assert.equal(await text(root, 'new/memo.txt'), 'mine')
  assert.ok((await stat(join(root, 'existing'))).isDirectory())
})

test('a move with a text edit restores the original desk identity, placement, visibility and later edits to neighbouring stickers', async (t) => {
  const { root, copy, act, review, apply } = await project(t)
  const layout = join(root, '.noven', 'spatial-layout.json')
  await mkdir(join(root, '.noven'), { recursive: true })
  const board = 'noven.sp3:ws:' + root
  const row = { id: 'file-old.js', col: 4, row: 8, w: 3, h: 2 }
  const neighbour = { id: 'file-title.txt', col: 1, row: 5 }
  const readDesk = async () => JSON.parse(await readFile(layout, 'utf8'))
  await writeFile(layout, JSON.stringify({ [board]: { layout: { 'workspace-board': [row, neighbour] } } }))
  await writeFile(join(root, '.noven.json'), JSON.stringify({ view: { 'old.js': 'hidden' } }))
  await mkdir(join(copy.path, 'lib'))
  await rename(join(copy.path, 'old.js'), join(copy.path, 'lib/feature.js'))
  await writeFile(join(copy.path, 'lib/feature.js'), 'new body')
  const proposal = await review(['lib/feature.js'])
  assert.equal(proposal.files[0].kind, 'move')
  const { id } = await act(apply(proposal, ['lib/feature.js']))
  const current = await readDesk()
  const items = current[board].layout['workspace-board']
  // The destination now owns an ordinary desk. Keep the single original there,
  // including its dimensions and whitespace, until the transfer is undone.
  assert.deepEqual(items, [neighbour])
  assert.deepEqual(current['noven.sp3:dir:lib'].layout['dir-lib'], [{ ...row, id: 'file-lib/feature.js' }])
  items.find((item) => item.id === neighbour.id).col = 2
  await writeFile(layout, JSON.stringify(current))
  const { token } = await act({ op: 'reviewRollback', id })
  await act({ op: 'rollback', id, token })
  const after = await readDesk()
  assert.deepEqual(after['noven.sp3:dir:lib']?.layout?.['dir-lib'] ?? [], [])
  const restored = after[board].layout['workspace-board']
  assert.deepEqual(
    restored.map(({ id, col, row }) => ({ id, col, row })),
    [
      { id: row.id, col: 4, row: 8 },
      { ...neighbour, col: 2 },
    ],
  )
  assert.equal(JSON.parse(await text(root, '.noven.json')).view['old.js'], 'hidden')
  assert.equal(await text(root, 'old.js'), 'old.js\n')
  await missing(root, 'lib')
})

test('a source change during a long transfer stops the remaining steps and restores earlier files', async (t) => {
  const { root, copy, raw, review, apply } = await project(t)
  await writeFile(join(copy.path, 'keep.md'), 'candidate')
  for (let i = 0; i < 6; i++) await writeFile(join(copy.path, 'u' + i + '.js'), 'new')
  await writeFile(join(copy.path, 'z.js'), 'reviewed')
  const ready = await review()
  const request = raw(apply(ready))
  const deadline = Date.now() + 10000
  while ((await text(root, 'keep.md')) !== 'candidate' && Date.now() < deadline)
    await new Promise((done) => setTimeout(done, 5))
  await writeFile(join(copy.path, 'z.js'), 'changed during transfer')
  assert.equal((await request).status, 409)
  assert.equal(await text(root, 'keep.md'), 'keep.md\n')
  assert.equal(git(root, 'status', '--porcelain'), '')
  assert.equal(await text(copy.path, 'z.js'), 'changed during transfer')
})
