import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdir, readFile, writeFile, symlink, link } from 'node:fs/promises'
import { git } from './engineering-support.mjs'
import { setup, prelude } from './engineering-agent-support.mjs'

function commit(root) {
  git(root, 'add', 'src', 'test.js', '.gitignore')
  git(root, '-c', 'user.name=test', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'fixture')
}
async function sample(t, program) {
  const env = await setup(t, prelude + program)
  const { root } = env
  await mkdir(join(root, 'src'))
  await writeFile(
    join(root, 'test.js'),
    "const title = require('./src/title.js')\nif (title !== 'dawn') { console.error('expected dawn, got',title); process.exit(1) }\nconsole.log('PASS', title)",
  )
  await writeFile(join(root, 'src/title.js'), "module.exports = 'night'\n")
  await writeFile(join(root, 'src/old.js'), '// old helpers\n')
  await writeFile(join(root, 'src/notes.txt'), 'title.js\nmove me\n')
  await writeFile(join(root, '.gitignore'), 'private/\n.noven/\n')
  commit(root)
  return env
}
test('a live delegated turn finds references, creates, moves, deletes, repairs a failed test and returns the decision to the author', async (t) => {
  const { ask, act, root, connect } = await sample(
    t,
    `
  const copy=(await must({action:'copy',branch:'dawn',base:first.head})).tree
  const branch={tree:copy.id}
  const query={action:'search',...branch,query:'title.js',limit:1}
  const results=await must(query)
  assert.equal(results.matches.length,1)
  assert.ok(results.next)
  const more=await must({...query,cursor:results.next})
  assert.deepEqual([results.matches[0].path,more.matches[0].path].sort(),['src/notes.txt','test.js'])
  const file={...branch,path:'src/title.js'}
  const old=await must({action:'read',...file})
  await must({action:'create',...branch,path:'lib/value.js',content:"module.exports = 'dusk'\\n"})
  await must({action:'replace',...file,version:old.version,before:"'night'",after:"require('../lib/value.js')"})
  const notes=await must({action:'read',...branch,path:'src/notes.txt',line:2,count:1})
  assert.equal(notes.content.trim(),'move me')
  await must({action:'rename',...branch,path:notes.path,version:notes.version,to:'docs/title.txt'})
  const gone=await must({action:'read',...branch,path:'src/old.js'})
  await must({action:'delete',...branch,path:gone.path,version:gone.version})
  const {items} = await must({action:'commands',...branch})
  const {key,path,stamp} = items.find(r=>r.id==='test')
  async function verify(){
    const task = await must({action:'launch',...branch,key,path,stamp})
    return must({action:'status',id:task.id,waitMs:6000})
  }
  const failed=await verify()
  assert.equal(failed.exitCode,1)
  assert.match(failed.output,/expected dawn, got dusk/)
  const candidate={...branch,path:'lib/value.js'}
  const value=await must({action:'read',...candidate})
  await must({action:'replace',...candidate,version:value.version,before:'dusk',after:'dawn'})
  const passed=await verify()
  assert.equal(passed.exitCode,0)
  assert.match(passed.output,/PASS dawn/)
  const report=await must({action:'changes',...branch})
  assert.equal(report.files.length,5)
  assert.equal((await run({action:'apply',...branch})).ok,false)
  console.log('FINISHED')
  `,
  )
  const turn = await ask()
  for (const label of [
    /创建独立副本/,
    /新建.*lib\/value\.js/,
    /修改.*src\/title\.js/,
    /移动.*notes.txt.*docs\/title.txt/,
    /废纸篓.*old.js/,
    /node .*test\.js/,
    /修改.*value\.js.*dusk.*dawn/,
    /node .*test\.js/,
  ])
    await turn.decide(label)
  assert.match(await turn.done(), /FINISHED/)
  const { trees } = await act({ op: 'catalog' })
  const copy = trees.find((t) => t.kind === 'managed')
  assert.equal(await readFile(join(root, 'src/title.js'), 'utf8'), "module.exports = 'night'\n")
  const { runs } = await act({ op: 'runs' })
  assert.deepEqual(
    runs.map((r) => r.exitCode),
    [1, 0],
  )
  const { items } = await act({ op: 'events' })
  const actions = new Set(items.filter((e) => e.actor === 'assistant').map((e) => e.action))
  for (const name of ['read', 'search', 'rename', 'create', 'replace', 'delete', 'launch'])
    assert.ok(actions.has(name), name)
  assert.ok(!JSON.stringify(items).includes('module.exports'))
  const proposal = await act({ op: 'review', tree: copy.id })
  assert.equal(proposal.files.length, 4)
  assert.equal(proposal.checks.at(-1).state, 'succeeded')
  assert.equal(proposal.checks.at(-1).current, true)
  const { id } = await act({ op: 'apply', tree: copy.id, token: proposal.token })
  assert.equal(await readFile(join(root, 'lib/value.js'), 'utf8'), "module.exports = 'dawn'\n")
  const reboot = await connect()
  const undo = await reboot.act({ op: 'reviewRollback', id })
  await reboot.act({ op: 'rollback', id, token: undo.token })
  assert.equal(git(root, 'status', '--porcelain'), '')
})

test('explicit project boundaries, ignored files, unapproved edits and stale approvals survive hostile tool inputs', async (t) => {
  const { root, ask, act } = await sample(
    t,
    `
  const search=await must({action:'search',tree,query:'hidden token'})
  assert.deepEqual(search.matches,[])
  for(const path of ['.env','private/notes.txt','credentials.json','src/nested/secret.js','dist/main.js','blocked.txt','escape.txt']){
    assert.ok(!(await run({action:'read',tree,path})).ok,path)
  }
  const copy=(await must({action:'copy',branch:'protect',base:first.head})).tree
  const make={action:'create',tree:copy.id,content:'oops'}
  for(const path of ['../main.js','absolute/../../escape','/tmp/mine','.git/config','private/note.js','src/title.js','dist/bad.js','vendor/secret.txt','keys.env','bad.bin'])
    assert.ok(!(await run({...make,path})).ok,path)
  const file={tree:copy.id,path:'src/title.js'}
  const {version}=await must({action:'read',...file})
  assert.ok(!(await run({action:'replace',...file,version,before:'e',after:'new'})).ok)
  assert.ok(!(await run({action:'delete',...file,version})).ok)
  assert.ok(!(await run({action:'rename',...file,version,to:'new.js'})).ok)
  assert.ok(!(await run({...make,path:'late.js'})).ok)
  console.log('PROTECTED')
  `,
  )
  for (const name of ['private', 'dist', 'src/nested/.git']) await mkdir(join(root, name), { recursive: true })
  for (const name of ['.env', 'credentials.json', 'private/notes.txt', 'src/nested/secret.js', 'dist/main.js'])
    await writeFile(join(root, name), 'hidden token')
  if (process.platform !== 'win32') {
    await symlink(join(root, '.env'), join(root, 'escape.txt'))
    await link(join(root, '.env'), join(root, 'blocked.txt'))
  }
  const turn = await ask()
  await turn.decide(/protect/)
  await turn.decide(/废纸篓/, false)
  await turn.next()
  const copy = (await act({ op: 'catalog' })).trees.find((t) => t.kind === 'managed')
  await writeFile(join(copy.path, 'src/title.js'), 'author changed while waiting')
  await turn.decide(/移动/)
  await turn.next()
  await writeFile(join(copy.path, 'late.js'), 'author won')
  await turn.decide(/新建/)
  assert.match(await turn.done(), /PROTECTED/)
  assert.equal(await readFile(join(copy.path, 'src/title.js'), 'utf8'), 'author changed while waiting')
  assert.equal(await readFile(join(copy.path, 'late.js'), 'utf8'), 'author won')
  const { items } = await act({ op: 'events' })
  assert.ok(items.some((e) => e.action === 'delete' && e.state === 'denied'))
  assert.ok(items.some((e) => e.action === 'rename' && e.state === 'failed'))
  assert.equal(
    items.filter((e) => ['create', 'delete', 'rename'].includes(e.action) && e.state === 'succeeded').length,
    0,
  )
})

test('the assistant can follow returned directories verbatim, including tracked sources with ignored script names', async (t) => {
  const { root, ask } = await setup(
    t,
    prelude +
      `
    const {files}=await must({action:'list',tree})
    assert.ok(files.includes('src/'))
    const inside=await must({action:'list',tree,path:files.find(item=>item==='src/')})
    assert.deepEqual(inside.files,['src/main.ts'])
    const result=await must({action:'search',tree,path:'src',query:'const input'})
    assert.equal(result.matches[0].path,'src/main.ts')
    const commands=await must({action:'commands',tree})
    assert.ok(!JSON.stringify(commands).includes('SECRET_DETAIL'))
    assert.ok(!(await run({action:'commands',tree,path:'sub/package.json'})).ok)
    console.log('NAVIGATED')
  `,
  )
  await mkdir(join(root, 'src'))
  await mkdir(join(root, 'sub/.git'), { recursive: true })
  await writeFile(join(root, 'src/main.ts'), 'const input=1')
  await writeFile(join(root, '.gitignore'), '*.js\n/package.json\n')
  for (const name of ['package.json', 'sub/package.json'])
    await writeFile(join(root, name), JSON.stringify({ scripts: { test: 'echo SECRET_DETAIL' } }))
  assert.match(await (await ask()).done(), /NAVIGATED/)
})

test('the ignore list applies before the very first commit', async (t) => {
  const { root, ask } = await setup(
    t,
    `
    const tree=(await must({action:'inspect'})).trees[0].id
    assert.ok(!(await run({action:'read',tree,path:'private.txt'})).ok)
    assert.deepEqual((await must({action:'search',tree,query:'hidden first'})).matches,[])
    console.log('EMPTY_REPO')
  `,
  )
  git(root, 'checkout', '--orphan', 'unborn')
  git(root, 'rm', '--cached', '-r', '.')
  await writeFile(join(root, '.gitignore'), 'private.txt\n')
  await writeFile(join(root, 'private.txt'), 'hidden first')
  assert.match(await (await ask()).done(), /EMPTY_REPO/)
})
test('activity filters separate concurrent conversations, including final task events, without publishing session keys', async (t) => {
  const { ask, act, raw } = await setup(
    t,
    `
    const tree=(await must({action:'inspect'})).trees[0].id
    await must({action:'read',tree,path:'title.txt'})
    const {key,path,stamp}=(await must({action:'commands',tree})).items.find(item=>item.id==='test')
    const task=await must({action:'launch',tree,key,path,stamp})
    const done=await must({action:'status',id:task.id,waitMs:4000})
    console.log('task '+done.state)
  `,
  )
  const one = await ask()
  const two = await ask()
  assert.notEqual(one.sessionId, two.sessionId)
  await two.decide(/test\.js/, false)
  await one.decide(/test\.js/)
  assert.match(await one.done(), /task succeeded/)
  await two.done()
  const select = (sessionId) => act({ op: 'events', sessionId })
  const first = await select(one.sessionId)
  const second = await select(two.sessionId)
  assert.ok(first.items.some((row) => row.action === 'launch' && row.state === 'succeeded'))
  assert.ok(second.items.some((row) => row.state === 'denied'))
  const unique = new Set(first.items.map((row) => row.id))
  assert.ok(second.items.every((row) => !unique.has(row.id)))
  assert.equal(first.cursor, second.cursor)
  assert.deepEqual((await select('other')).items, [])
  assert.deepEqual((await act({ op: 'events', sessionId: one.sessionId, after: first.cursor })).items, [])
  const all = await act({ op: 'events' })
  assert.equal((await act({ op: 'activity' })).eventCursor, all.cursor)
  assert.equal(all.items.length, first.items.length + second.items.length)
  assert.ok(!JSON.stringify(all).includes(one.sessionId))
  assert.equal((await raw({ op: 'events', sessionId: 3 })).status, 400)
})
