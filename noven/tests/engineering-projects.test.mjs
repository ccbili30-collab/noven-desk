import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdir, writeFile, readFile, symlink } from 'node:fs/promises'
import { mounted, waitFor } from './engineering-support.mjs'

function launch(tree, recipe) {
  return {
    op: 'launch',
    tree: tree.id,
    path: recipe.path,
    key: recipe.key,
    stamp: recipe.stamp,
    requestId: crypto.randomUUID(),
  }
}

test('a non-Noven project discovers its own scripts without executing them and rechecks the approved file', async (t) => {
  const { root, raw, act } = await mounted(t)
  const manifest = join(root, 'package.json')
  const body = { scripts: { dev: 'node app.mjs', test: 'node check.mjs', 'dev;echo unsafe': 'false' } }
  await writeFile(manifest, JSON.stringify(body))
  await writeFile(join(root, 'check.mjs'), "console.log('checked-456');process.exitCode=5")
  await writeFile(join(root, 'app.mjs'), "import fs from 'node:fs';fs.appendFileSync('count','1')")
  const tree = (await act({ op: 'catalog' })).trees[0]
  const run = tree.recipes?.find((r) => r.command === 'npm run dev')
  assert.equal(run?.path, 'package.json')
  assert.deepEqual(
    (await act({ op: 'commands', paths: ['package.json'] })).items,
    tree.recipes.filter((r) => r.path === 'package.json'),
  )
  assert.equal((await raw({ op: 'commands', paths: Array(65).fill('package.json') })).status, 400)
  assert.equal(run.detail, 'node app.mjs')
  assert.ok(!tree.recipes.some((r) => r.command.includes('unsafe')))
  await assert.rejects(readFile(join(root, 'count')), { code: 'ENOENT' })
  const start = launch(tree, run)
  const one = await act(start)
  assert.equal((await act(start)).id, one.id)
  assert.equal((await waitFor(act, one.id, (r) => r.endedAt)).row.state, 'succeeded')
  assert.equal(await readFile(join(root, 'count'), 'utf8'), '1')
  const check = await act(
    launch(
      tree,
      tree.recipes.find((r) => r.id === 'test'),
    ),
  )
  const receipt = await waitFor(act, check.id, (r) => r.endedAt)
  assert.equal(receipt.row.state, 'failed')
  const entry = (await act({ op: 'activity' })).entries?.find((e) => e.id === check.id)
  assert.equal(entry?.state, 'failed')
  assert.equal(entry.exitCode, 5)
  assert.equal(entry.entry.fileId, run.fileId)
  assert.equal(entry.command, undefined)
  assert.equal(entry.output, undefined)
  assert.match(receipt.output, /checked-456/)
  await writeFile(manifest, JSON.stringify({ ...body, packageManager: 'pnpm@9.2' }))
  assert.equal((await raw(launch(tree, run))).status, 409)
  assert.ok((await act({ op: 'catalog' })).trees[0].recipes.some((r) => r.command === 'pnpm run dev'))
})

test('launch files work from a room, depend on their real identity and cannot cross a linked folder', async (t) => {
  const { root, raw, act, data } = await mounted(t)
  const folder = '工作 台/草稿'
  await mkdir(join(root, folder), { recursive: true })
  const path = folder + "/启动 '灯'.command"
  const script = join(root, path)
  await writeFile(script, '#!/bin/sh\nprintf "灯已亮起" > "指示灯"')
  await symlink(data.home, join(root, 'out'))
  await writeFile(join(data.home, 'start.sh'), 'exit 7')
  await writeFile(join(root, 'main.py'), 'print(123)')
  const tree = (await act({ op: 'catalog' })).trees[0]
  assert.ok(tree.recipes?.some((r) => r.path === 'main.py'))
  const list = await act({ op: 'commands', paths: [path, 'out/start.sh', '../start.sh', path] })
  assert.equal(list.items.length, 1)
  const [task] = list.items
  assert.equal(task.path, path)
  assert.equal(list.tree, tree.id)
  assert.equal((await raw({ ...launch(tree, task), path: 'out/start.sh' })).status, 409)
  const run = await act({ ...launch(tree, task), command: 'exit 11' })
  assert.equal((await waitFor(act, run.id, (r) => r.endedAt)).row.state, 'succeeded')
  assert.equal(await readFile(join(root, folder, '指示灯'), 'utf8'), '灯已亮起')
  assert.equal(run.entry.fileId, task.fileId)
  const { rename } = await import('node:fs/promises')
  await rename(script, script + '.old')
  await writeFile(script, await readFile(script + '.old'))
  assert.equal((await raw(launch(tree, task))).status, 409)
})

test('mixed dependency locks do not cause a guess, common project markers provide real launchers', async (t) => {
  const { root, act } = await mounted(t)
  for (const [file, text] of Object.entries({
    'pnpm-lock.yaml': '',
    'package-lock.json': '{}',
    'package.json': '{"scripts":{"start":"true"}}',
    Makefile: 'test:\n\t@echo tested\n',
    'Cargo.toml': '[package]\nname="demo"\n',
    'go.mod': 'module demo',
  }))
    await writeFile(join(root, file), text)
  const { items } = await act({ op: 'commands' })
  assert.deepEqual(
    items.map((r) => r.command).sort(),
    [
      'make -f ./Makefile test',
      'cargo run',
      'cargo test',
      'cargo build',
      'go run .',
      'go build ./...',
      'go test ./...',
    ].sort(),
  )
})

test('a preview belongs to the running project, not to a different server in its log', async (t) => {
  const { root, origin, act, raw } = await mounted(t)
  await writeFile(
    join(root, 'server.mjs'),
    `
    import { createServer } from 'node:http'
    console.log("docs: https://example.invalid/; ignored: ${origin}/wrong")
    const server = createServer((req,res) => {
      res.end("html:"+req.url)
      server.close(()=>console.log("closed port"))
    })
    server.listen(0,'127.0.0.1',()=>{
      console.log('secret http://user:pass@127.0.0.1:'+server.address().port+'/bad')
      console.log('private http://127.0.0.1:'+server.address().port+'/?token=example')
      process.stdout.write("\\x1b[32mhttp://127.")
      setTimeout(()=>console.log("0.0.1:"+server.address().port+"/sky\\x1b[0m"),30)
    })
    setTimeout(()=>process.exit(0),16000)
  `,
  )
  const tree = (await act({ op: 'catalog' })).trees[0]
  const run = await act(
    launch(
      tree,
      tree.recipes.find((r) => r.path === 'server.mjs'),
    ),
  )
  const { row } = await waitFor(act, run.id, (r) => r.previewPort, 2600)
  assert.notEqual(row.previewPort, Number(new URL(origin).port))
  const { url } = await act({ op: 'preview', id: run.id })
  assert.equal(url, 'http://localhost:' + row.previewPort + '/sky')
  assert.equal(await (await fetch(url)).text(), 'html:/sky')
  await waitFor(act, run.id, (_, out) => out.includes('closed port'))
  assert.equal((await raw({ op: 'preview', id: run.id })).status, 409)
  await act({ op: 'stop', id: run.id })
  assert.equal((await raw({ op: 'preview', id: run.id })).status, 409)
})

test('a managed run stays visible and unique when the same checkout is opened as a project', async (t) => {
  const { root, request, act, raw } = await mounted(t)
  await writeFile(join(root, 'server.mjs'), 'console.log("my app"); setTimeout(()=>{},15000)')
  const { git } = await import('./engineering-support.mjs')
  git(root, 'add', 'server.mjs')
  git(root, '-c', 'user.email=test@example.invalid', '-c', 'user.name=Test', 'commit', '-qm', 'server')
  const base = git(root, 'rev-parse', 'HEAD')
  const copy = await act({ op: 'add', base, branch: 'demo' })
  const recipe = copy.recipes[0]
  const run = await act(launch(copy, recipe))
  assert.equal((await request('noven-projects', { op: 'register', root: copy.path })).status, 200)
  const activity = await act({ op: 'activity', root: copy.path })
  assert.equal(activity.entries?.[0]?.id, run.id)
  assert.equal(activity.count, 1)
  assert.equal(activity.entries[0].via, root)
  assert.equal(activity.entries[0].command, undefined)
  const records = await act({ op: 'runs', root: copy.path, id: run.id })
  assert.equal(records.output, '')
  assert.deepEqual(records.runs, [])
  assert.equal((await raw({ root: copy.path, op: 'write', id: run.id, text: 'test' })).status, 404)
  assert.equal((await raw({ root: copy.path, ...launch(copy, recipe) })).status, 409)
  await act({ root: copy.path, op: 'stop', id: run.id })
  assert.ok((await act({ op: 'runs', id: run.id })).runs[0].endedAt)
  assert.equal((await act({ root: copy.path, op: 'activity' })).count, 0)
})

test('an entry shared by overlapping projects has one task, a reachable stop and a protected folder', async (t) => {
  const { root, act, raw, request } = await mounted(t)
  const app = join(root, '演示')
  await mkdir(app)
  await writeFile(join(app, 'start.sh'), '#!/bin/sh\nprintf "running"; sleep 45\n')
  await writeFile(join(root, 'start.sh'), '#!/bin/sh\nprintf "sibling"\n')
  assert.equal((await request('noven-projects', { op: 'register', root: app })).status, 200)
  const outer = await act({ op: 'commands', paths: ['演示/start.sh', 'start.sh'] })
  const inner = await act({ op: 'commands', root: app })
  const first = launch({ id: outer.tree }, outer.items[0])
  const second = { root: app, ...launch({ id: inner.tree }, inner.items[0]) }
  const run = await act(first)
  await waitFor(act, run.id, (_task, out) => out.includes('running'))
  // This is the same guard used before moving a project to the system trash.
  const removal = await request('noven-projects', { op: 'unregister', root: app })
  assert.equal(removal.status, 409)
  assert.match(await removal.text(), /engineeringBusy/)
  const active = (await act({ root: app, op: 'activity' })).entries?.find((row) => row.id === run.id)
  assert.equal(active?.via, root)
  assert.equal(active.entry.path, 'start.sh')
  assert.equal(active.entry.fileId, inner.items[0].fileId)
  assert.equal(active.entry.key, inner.items[0].key)
  assert.equal((await raw(second)).status, 409)
  const sibling = await act(launch({ id: outer.tree }, outer.items[1]))
  assert.match((await waitFor(act, sibling.id, (r) => r.endedAt)).output, /sibling/)
  assert.deepEqual((await act({ root: app, op: 'runs' })).runs, [])
  await act({ root: app, op: 'stop', id: run.id })
  const again = await act({ ...second, requestId: crypto.randomUUID() })
  const fromDesk = (await act({ op: 'activity' })).entries?.find((row) => row.id === again.id)
  assert.equal(fromDesk?.entry.path, first.path)
  assert.equal(fromDesk.entry.fileId, outer.items[0].fileId)
  assert.equal((await raw({ ...first, requestId: crypto.randomUUID() })).status, 409)
  await act({ op: 'stop', id: again.id })
  assert.equal((await request('noven-projects', { op: 'unregister', root: app })).status, 200)
})

test('a make target always uses the actual build file shown on the sticker', async (t) => {
  const { root, act } = await mounted(t)
  await writeFile(join(root, 'Makefile'), 'test:\n\t@echo reviewed-target\n')
  await writeFile(join(root, 'GNUmakefile'), 'test:\n\t@echo other-target\n')
  const tree = (await act({ op: 'catalog' })).trees[0]
  const run = await act(launch(tree, tree.recipes[0]))
  const { output, row } = await waitFor(act, run.id, (r) => r.endedAt)
  assert.equal(row.exitCode, 0)
  assert.match(output, /reviewed-target/)
  assert.doesNotMatch(output, /other-target/)
})

test('the full workspace runs both suites, binds the desktop runner to approval, and keeps standalone checks', async t => {
  const {root, act, raw} = await mounted(t)
  const write = (file, text) => writeFile(join(root, file), text)
  await mkdir(join(root, 'noven/scripts'), {recursive:true})
  await write('noven/package.json', JSON.stringify({name:'noven',productName:'Noven'}))
  await write('noven/scripts/launch.mjs', 'console.log("standalone")')
  const findTest = async () => {
    const tree = (await act({op:'catalog'})).trees[0]
    const tests = tree.recipes.filter(recipe => recipe.id === 'test')
    assert.equal(tests.length, 1)
    return {tree, task:tests[0]}
  }
  const bare = await findTest()
  assert.equal(bare.task.command, 'node noven/scripts/launch.mjs test')
  await mkdir(join(root, 'native/scripts'), {recursive:true})
  const runner = 'native/scripts/test-workspace.mjs'
  await write(runner, 'console.log("both")')
  const full = await findTest()
  assert.equal(full.task.command, 'node ' + runner)
  assert.equal((await raw(launch(bare.tree, bare.task))).status, 409)
  await write(runner, 'throw new Error("must not run")')
  assert.equal((await raw(launch(full.tree, full.task))).status, 409)
  assert.notEqual((await findTest()).task.stamp, full.task.stamp)
})
