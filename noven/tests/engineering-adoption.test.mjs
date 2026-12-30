import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { git, mounted } from './engineering-support.mjs'

async function copy(t) {
  const env = await mounted(t)
  const { act, head, root } = env
  const { id } = (await act({ op: 'catalog' })).trees[0]
  const file = 'title.txt'
  const fork = await act({ op: 'add', base: head, branch: 'draft' })
  const candidate = join(fork.path, file)
  const original = join(root, file)
  const target = { tree: fork.id, path: file }
  await writeFile(candidate, 'proposal')
  return { ...env, original, candidate, id, fork, target, review: () => act({ op: 'patch', ...target }) }
}

test('review and adopt one exact change, undo from the original even after closing the studio', async (t) => {
  const { act, raw, review, connect, candidate, original, id, target } = await copy(t)
  const patch = await review()
  assert.equal(patch.transfer?.op, 'adopt')
  const start = { ...target, ...patch.transfer }
  assert.equal((await raw({ ...start, token: patch.token })).status, 409)
  await act(start)
  assert.equal(await readFile(original, 'utf8'), 'proposal')
  assert.equal(await readFile(candidate, 'utf8'), 'proposal')
  assert.equal((await raw(start)).status, 409)
  assert.equal((await review()).transfer.op, 'retract')
  await writeFile(candidate, 'next proposal')
  const reboot = await connect()
  const dest = { ...target, tree: id }
  const undo = (await reboot.act({ op: 'patch', ...dest })).transfer
  assert.equal(undo.op, 'retract')
  await reboot.act({ ...dest, ...undo })
  assert.equal(await readFile(original, 'utf8'), 'first')
  assert.equal(await readFile(candidate, 'utf8'), 'next proposal')
  assert.equal((await reboot.raw({ ...dest, ...undo })).status, 409)
})

test('neither stale approvals, manual edits, staged files nor active tasks permit adoption', async (t) => {
  const { act, raw, root, review, candidate, original, id, target } = await copy(t)
  const first = { ...target, ...(await review()).transfer }
  await writeFile(candidate, 'new')
  assert.equal((await raw(first)).status, 409)
  const second = { ...target, ...(await review()).transfer }
  await writeFile(original, 'author')
  assert.equal((await raw(second)).status, 409)
  assert.equal((await review()).transfer, undefined)
  assert.equal(await readFile(original, 'utf8'), 'author')
  git(root, 'add', 'title.txt')
  await writeFile(original, 'first')
  assert.equal((await review()).transfer, undefined)
  git(root, 'restore', '--staged', 'title.txt')
  const next = { ...target, ...(await review()).transfer }
  const run = await act({
    op: 'start',
    tree: id,
    command: 'node -e "setTimeout(()=>{},15000)"',
    requestId: crypto.randomUUID(),
  })
  assert.equal((await raw(next)).status, 409)
  await act({ op: 'stop', id: run.id })
  await act(next)
  const undo = { ...target, ...(await review()).transfer }
  await writeFile(original, 'after adoption')
  assert.equal((await raw(undo)).status, 409)
  assert.equal(await readFile(original, 'utf8'), 'after adoption')
})

test('a mounted subdirectory never silently broadens to the enclosing repository', async (t) => {
  const { root, request, act } = await mounted(t)
  const nested = join(root, 'nested')
  await mkdir(nested)
  await writeFile(join(nested, 'main.py'), 'print(321)')
  const registered = await request('noven-projects', { op: 'register', root: nested })
  assert.equal(registered.status, 200)
  const listing = await act({ op: 'catalog', root: nested })
  assert.equal(listing.repository, null)
  assert.equal(listing.trees.length, 1)
  assert.equal(listing.trees[0].recipes[0].command, 'python3 ./main.py')
})

test('a Git binary diff cannot approve unseen text for discard or adoption', async (t) => {
  const { fork, review } = await copy(t)
  await writeFile(join(fork.path, '.gitattributes'), 'title.txt -diff\n')
  const patch = await review()
  assert.equal(patch.action, undefined)
  assert.equal(patch.transfer, undefined)
})

test('tasks started from a nested registration also block adoption and discard in the containing copy', async (t) => {
  const { act, raw, request, review, target, fork, original, candidate } = await copy(t)
  const app = join(fork.path, 'app')
  await mkdir(app)
  await writeFile(join(app, 'server.mjs'), 'setTimeout(()=>{},20000)')
  assert.equal((await request('noven-projects', { op: 'register', root: app })).status, 200)
  const {
    tree,
    items: [file],
  } = await act({ op: 'commands', root: app })
  const { id } = await act({
    op: 'launch',
    root: app,
    tree,
    key: file.key,
    stamp: file.stamp,
    path: file.path,
    requestId: crypto.randomUUID(),
  })
  const patch = await review()
  assert.equal(patch.transfer?.op, 'adopt')
  assert.equal((await raw({ ...target, ...patch.transfer })).status, 409)
  assert.equal((await raw({ ...target, op: 'discard', token: patch.token })).status, 409)
  assert.equal(await readFile(original, 'utf8'), 'first')
  assert.equal(await readFile(candidate, 'utf8'), 'proposal')
  await act({ op: 'stop', root: app, id })
  await act({ ...target, ...patch.transfer })
  assert.equal(await readFile(original, 'utf8'), 'proposal')
})
