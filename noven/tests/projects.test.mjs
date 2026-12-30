import test from 'node:test'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, realpath, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { profile } from './support.mjs'

async function setup(t) {
  const data = await profile()
  t.after(() => data.dispose())
  return data
}

test('empty installation, different data root, manual project, unmount and reattach without sessions', async t => {
  const data = await setup(t)
  const { root, request, projects, origin } = await data.start()
  assert.equal(await realpath(join(data.home, 'projects', 'project')), root)
  assert.equal((await projects()).length, 1)
  assert.equal((await fetch(origin + '/api/noven-projects')).status, 401)
  const reply = await request('noven-projects', { op: 'create', title: '海风' })
  assert.equal(reply.status, 200)
  const { row } = await reply.json()
  await writeFile(join(row.root, '开篇.md'), '保留原文')
  assert.equal((await request('noven-projects', { op: 'unregister', root: row.root })).status, 200)
  assert.equal((await projects()).length, 1)
  assert.equal((await request('noven-projects', { op: 'register', root: row.root })).status, 200)
  const again = await data.start()
  assert.equal(again.origin, origin)
  assert.equal((await again.projects()).find(item => item.root === row.root).id, row.id)
  assert.equal(await readFile(join(row.root, '开篇.md'), 'utf8'), '保留原文')
  for (const name of ['harness', 'library/conversations', 'library/agents.json', 'library/runtime']) {
    assert.equal(existsSync(join(data.home, name)), false)
  }
})

test('a replacement for the misc folder never takes the old identity or prevents opening other work', async t => {
  const data = await setup(t)
  const { projects, root, request } = await data.start()
  const old = (await projects())[0]
  const { row } = await (await request('noven-projects', { op: 'create', title: '第二本' })).json()
  await data.close()
  await rename(root, root + '-previous')
  const again = await data.start()
  assert.ok((await again.projects()).some(item => item.root === row.root))
  assert.notEqual((await again.projects()).find(item => item.misc).id, old.id)
  const book = JSON.parse(await readFile(join(data.home, 'library/projects.json'), 'utf8'))
  assert.ok(book.detached.some(item => item.id === old.id && item.directoryId === old.directoryId))
})

test('one-time import of registered, archived and detached conversations has no executable state', async t => {
  const data = await setup(t)
  const { home } = data
  const { root, request, projects } = await data.start()
  const { row } = await (await request('noven-projects', { op: 'create', title: '旧书' })).json()
  const pinned = (await projects()).find(item => item.root === row.root)
  await data.close()
  const library = join(home, 'library')
  const registry = join(library, 'projects.json')
  const book = JSON.parse(await readFile(registry, 'utf8'))
  delete book.independent
  await writeFile(registry, JSON.stringify(book))
  const old = join(home, 'harness')
  await mkdir(join(old, 'storages'), { recursive: true })
  const record = (path, sessionIds) => ({ path, sessionIds, title: '旧项目', createdAt: new Date().toISOString() })
  const previous = {
    global: {
      initialized: true, workspaceIds: ['w1'], archivedSessionIds: ['archived'], pinnedSessionIds: ['important'],
      unmounted: [{ id: 'old', record: { ...record(row.root, ['detached']), directoryId: pinned.directoryId } }],
    },
    tables: { workspaces: { w1: record(root, ['archived', 'important', 'hidden']) } },
  }
  const original = JSON.stringify(previous)
  await writeFile(join(old, 'storages/workspace.json'), original)
  await writeFile(join(old, 'noven-external-agents.json'), JSON.stringify({ active: { agentId: 'agy' } }))
  const bytes = await readFile(join(import.meta.dirname, '../assets/noven-icon.png'))
  const digest = createHash('sha256').update(bytes).digest('hex')
  const imageStore = join(old, 'attachments/v1/objects', digest.slice(0, 2))
  await mkdir(imageStore, { recursive: true })
  await writeFile(join(imageStore, digest), bytes)
  const attachment = { attachmentId: 'sha256:' + digest, mediaType: 'image/png', bytes: bytes.length }
  const picture = { type: 'image', attachment }
  for (const id of ['archived', 'important', 'detached', 'hidden']) {
    const cwd = id === 'detached' ? row.root : root
    const dir = join(old, 'sessions/group', id)
    await mkdir(dir, { recursive: true })
    const log = [
      { type: 'session', id, cwd, createdAt: 124, ...(id === 'hidden' && { origin: 'service' }) },
      { seq: 1, time: 125, type: 'user/message', data: { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '保留这句话' }, ...(id === 'important' ? [picture] : [])] } },
      { seq: 2, time: 126, type: 'turn/start', data: {} },
      { seq: 3, time: 127, type: 'agent/inbox/spliced', data: { inserted: ['不得自动发送'] } },
    ]
    await writeFile(join(dir, 'session.v4.jsonl'), log.map(item => JSON.stringify(item)).join('\n'))
  }
  const next = await data.start()
  assert.equal((await next.projects()).length, 1)
  const state = await next.call('read', { sessionId: 'important' })
  assert.equal(state.rows.length, 2)
  assert.equal(state.rows[0].pin, 0)
  assert.equal(state.rows[1].archived, true)
  assert.equal(state.current.agent, 'agy')
  assert.equal(state.current.incomplete, true)
  assert.equal(state.current.entries[0].text, '保留这句话')
  assert.ok(!JSON.stringify(state).includes('不得自动发送'))
  await assert.rejects(next.call('read', { root: row.root }))
  assert.equal(await readFile(join(old, 'storages/workspace.json'), 'utf8'), original)
  await data.close()
  await rename(old, old + '-removed')
  const independent = await data.start()
  const fetchImage = sessionId => independent.request('assistants', {
    root, sessionId, op: 'attachment', attachmentId: attachment.attachmentId,
  })
  assert.equal((await fetchImage('archived')).status, 400)
  const image = await fetchImage('important')
  assert.equal(image.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), bytes)
  assert.equal((await independent.request('noven-projects', { op: 'register', root: row.root })).status, 200)
  const attached = await independent.call('read', { root: row.root, sessionId: 'detached' })
  assert.equal(attached.current.projectId, row.id)
  assert.equal(attached.current.entries[0].text, '保留这句话')
  assert.equal((await independent.call('read')).rows.length, 2)
  assert.equal(existsSync(old), false)
})

test('broken historical indexes never prevent ordinary creation or destroy the previous files', async t => {
  const data = await setup(t)
  const dir = join(data.home, 'harness/storages')
  const file = join(dir, 'workspace.json')
  await mkdir(dir, { recursive: true })
  await writeFile(file, '{broken')
  const { request, call } = await data.start()
  assert.equal((await call('read')).warning, true)
  const { row } = await (await request('noven-projects', { op: 'create', title: '写作' })).json()
  await writeFile(join(row.root, '正文.md'), '原件')
  assert.equal(await readFile(file, 'utf8'), '{broken')
  await data.close()
  await writeFile(file, JSON.stringify({ global: { initialized: true, workspaceIds: [] }, tables: { workspaces: {} } }))
  const book = await data.start()
  assert.equal((await book.projects()).find(p => p.root === row.root).id, row.id)
  assert.equal(await readFile(join(row.root, '正文.md'), 'utf8'), '原件')
  assert.equal((await book.call('read')).warning, undefined)
})

test('opening the same preview twice reuses the authorized live page and keys expire on exit', async t => {
  const data = await setup(t)
  const { origin } = await data.start()
  const launch = join(import.meta.dirname, '../scripts/launch.mjs')
  const { stdout } = await promisify(execFile)(process.execPath, [launch, 'web', '--no-open', '--port', '0'], {
    cwd: data.home, env: data.env, timeout: 5000,
  })
  const url = new URL(stdout.trim().split(' ').at(-1))
  assert.equal(url.origin, origin)
  const headers = { origin, 'X-Noven-Access': url.hash.slice(6) }
  assert.equal((await fetch(origin + '/api/open', { method: 'POST', headers })).status, 204)
  await data.close()
  assert.equal(existsSync(join(data.home, 'library/preview-window')), false)
  const next = await data.start()
  assert.equal(next.origin, origin)
  assert.equal((await fetch(origin + '/api/open', { method: 'POST', headers })).status, 403)
})

test('automatic projects skip occupied names and concurrent requests never share a folder', async t => {
  const data = await setup(t)
  const { request } = await data.start()
  const taken = join(data.home, 'projects', 'My First World')
  await writeFile(taken, '保留')
  const create = async () => {
    const reply = await request('noven-projects', { op: 'create' })
    assert.equal(reply.status, 200)
    const { row } = await reply.json()
    assert.equal(row.root, await realpath(join(data.home, 'projects', row.title)))
    return row.title
  }
  assert.deepEqual((await Promise.all([create(), create()])).sort(), ['My 3rd World', 'My Second world'])
  assert.equal(await readFile(taken, 'utf8'), '保留')
})

test('a repeated name cannot create another project and suggestions avoid occupied display names', async t => {
  const data = await setup(t)
  const { request } = await data.start()
  const create = async title => (await (await request('noven-projects', { op: 'create', title })).json()).row
  const first = await create('甲')
  assert.ok((await request('noven-projects', { op: 'rename', root: first.root, title: '乙' })).ok)
  for (const title of ['乙','甲']) {
    const collision = await request('noven-projects', {op:'create', title, git:true})
    assert.equal(collision.status,409)
    assert.equal(await collision.text(),'nameTaken')
    assert.equal(existsSync(join(data.home, 'projects', title + '-2')), false)
  }
  await create('丙')
  assert.ok((await request('noven-projects', { op: 'rename', root: first.root, title: 'My 3rd World' })).ok)
  assert.equal((await create()).title, 'My World 4')
})

test('the initial version contains no files, and an absent Git identity leaves the project available',async t=>{
  const data=await setup(t)
  Object.assign(data.env,{HOME:data.home,USERPROFILE:data.home,XDG_CONFIG_HOME:data.home})
  const {request}=await data.start()
  const create=async title=>(await (await request('noven-projects',{op:'create',title,git:true})).json()).row
  const missing=await create('潮汐')
  assert.equal(missing.gitReady,true)
  assert.equal(missing.firstVersionIssue,'author')
  assert.ok(existsSync(join(missing.root,'.noven/project.json')))
  await writeFile(join(data.home,'.gitconfig'),'[user]\n\tname = Reader\n\temail = reader@example.invalid\n')
  const row=await create('七月')
  assert.equal(row.gitReady,true)
  assert.equal(row.firstVersionIssue,undefined)
  const git=async(...args)=>(await promisify(execFile)('git',args,{env:data.env,cwd:row.root})).stdout.trim()
  assert.equal(await git('rev-list','--count','HEAD'),'1')
  assert.equal(await git('ls-tree','HEAD'),'')
  assert.equal(await git('branch','--show-current'),'main')
})

test('one gesture creates a plain project, repository initialisation is only for a new folder on request', async t => {
  const data = await setup(t)
  const { request } = await data.start()
  const create = async options => (await (await request('noven-projects', { op: 'create', ...options })).json()).row
  const first = await create({})
  assert.equal(first.title, 'My First World')
  assert.equal(existsSync(join(first.root, '.git')), false)
  const parent = join(data.home, '夏天')
  await mkdir(parent)
  const second = await create({ git: true, parent })
  assert.equal(second.title, 'My Second world')
  assert.equal(second.gitReady, true)
  assert.equal(second.root, await realpath(join(parent, second.title)))
  assert.ok(existsSync(join(second.root, '.git', 'HEAD')))
  assert.equal(existsSync(join(parent, '.git')), false)
  assert.equal((await create({})).title, 'My 3rd World')
  assert.equal((await create({})).title, 'My World 4')
  assert.ok((await request('noven-projects', { op: 'register', root: first.root, git: true })).ok)
  assert.equal(existsSync(join(first.root, '.git')), false)
})

test('missing projects and paths replaced by a regular file unregister cleanly with normalized paths', async t => {
  const data = await setup(t)
  const { request, projects } = await data.start()
  const { row: gone } = await (await request('noven-projects', { op: 'create', title: '已删项目' })).json()
  const { row: replaced } = await (await request('noven-projects', { op: 'create', title: '同名占坑' })).json()
  await rm(gone.root, { recursive: true, force: true })
  await rm(replaced.root, { recursive: true, force: true })
  await writeFile(replaced.root, 'now a regular file')

  const listed = await projects()
  assert.equal(listed.find(item => item.root === gone.root).missing, true)
  assert.equal(listed.find(item => item.root === replaced.root).missing, true)

  // Unregistering a deleted folder with trailing slash succeeds without 403/500.
  const resGone = await request('noven-projects', { op: 'unregister', root: gone.root + '/' })
  assert.equal(resGone.status, 200)
  // Unregistering a path now occupied by a regular file succeeds without throwing invalidEntry.
  const resReplaced = await request('noven-projects', { op: 'unregister', root: replaced.root })
  assert.equal(resReplaced.status, 200)

  const remaining = await projects()
  assert.equal(remaining.some(item => item.root === gone.root), false)
  assert.equal(remaining.some(item => item.root === replaced.root), false)
})
