import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readFile, writeFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { git, waitFor } from './engineering-support.mjs'
import { setup, prelude } from './engineering-agent-support.mjs'

test('the assistant prepares, edits and tests a managed worktree with separate host approvals', async (t) => {
  const { root, ask, act } = await setup(
    t,
    prelude +
      `
    const copy = (await must({action:'copy',branch:'try/title',base:first.head})).tree
    const file = {tree:copy.id,path:'title.txt'}
    const read = await must({action:'read', ...file})
    assert.equal(read.content,'first')
    await must({action:'save', ...file,version:read.version,content:'lighting'})
    assert.equal((await run({action:'save',...file,version:read.version,content:'stale'})).ok,false)
    const {items} = await must({action:'commands',tree:copy.id})
    const {key,path,stamp} = items.find(r=>r.id==='test')
    const receipt = await must({action:'launch',tree:copy.id,key,path,stamp})
    let completed=false
    for(let i=0;i<120;i++){
      const state = await must({action:'status',id:receipt.id})
      if (state.endedAt) {
        assert.equal(state.exitCode,0)
        assert.match(state.output,/lighting/)
        completed=true
        break
      }
      await wait(35)
    }
    assert.ok(completed)
    assert.ok((await must({action:'changes',tree:copy.id})).files.some(row=>row.path==='title.txt'))
    console.log('VERIFIED')
  `,
  )
  const trial = await ask()
  await trial.decide(/try\/title/)
  await trial.decide(/title\.txt.*第 1 行.*- first.*\+ lighting/)
  await trial.decide(/node .*test\.js/)
  assert.match(await trial.done(), /VERIFIED/)
  const copy = (await act({ op: 'catalog' })).trees.find((t) => t.kind === 'managed')
  assert.equal(await readFile(join(copy.path, 'title.txt'), 'utf8'), 'lighting')
  assert.equal(await readFile(join(root, 'title.txt'), 'utf8'), 'first')
  assert.equal((await act({ op: 'activity' })).revision, 2)
  const { runs } = await act({ op: 'runs' })
  assert.equal(runs.length, 1)
  assert.equal(runs[0].tree, copy.id)
  assert.equal(runs[0].exitCode, 0)
})

test('refusing a command never starts it, whether read-only or declined', async (t) => {
  const { ask, act } = await setup(
    t,
    `
    const listing = await run({action:'inspect'})
    if (listing.ok) {
      const tree = listing.trees[0].id
      const task = (await must({action:'commands',tree})).items[0]
      assert.equal((await run({action:'launch',tree,key:task.key,path:task.path,stamp:task.stamp})).ok,false)
    }
    console.log('DENIED')
  `,
  )
  assert.match(await (await ask(false)).done(), /DENIED/)
  const trial = await ask()
  await trial.decide(/test\.js/, false)
  assert.match(await trial.done(), /DENIED/)
  assert.deepEqual((await act({ op: 'runs' })).runs, [])
})

test('an approval for a file cannot be reused after an edit', async (t) => {
  const { root, ask, act } = await setup(
    t,
    prelude +
      `
    const item = (await must({action:'commands',tree})).items[0]
    const receipt = await run({action:'launch',tree,path:item.path,key:item.key,stamp:item.stamp})
    assert.equal(receipt.ok,false)
    console.log('CHANGED')
  `,
  )
  const trial = await ask()
  const state = await trial.next()
  assert.ok(state.running?.questions?.length)
  await writeFile(join(root, 'test.js'), 'console.log(123)')
  await trial.decide(/test\.js/)
  assert.match(await trial.done(), /CHANGED/)
  assert.deepEqual((await act({ op: 'runs' })).runs, [])
})

test('the host applies an approved layout to the requested desk and reports real deltas without moving files', async (t) => {
  const { root, ask } = await setup(
    t,
    `
    const canvas = async (op,options={}) => {
      const result = await callNovenHost('canvas',{op,room:'',...options})
      assert.ok(result.ok,JSON.stringify(result))
      return result
    }
    const initial = await canvas('get_state')
    const launcher = initial.canvas_layout.find(x => x.path==='test.js')
    assert.ok(launcher)
    const id = launcher.id
    const find = async () => (await canvas('get_state')).canvas_layout.find(x=>x.id===id)
    await canvas('arrange',{ops:[{kind:'move',id,col:1,row:8}]})
    assert.equal((await find()).row,8)
    const declined = await callNovenHost('canvas',{op:'arrange',room:'',ops:[{kind:'compose'}]})
    assert.equal(declined.ok,false)
    assert.equal((await find()).row,8)
    const saved = await canvas('arrange',{ops:[{kind:'compose'}]})
    const delta = saved.spatial_deltas.find(x=>x.id===id)
    assert.equal(delta.from.row,8)
    assert.equal(delta.to.row,0)
    assert.equal((await find()).row,0)
    console.log('ARRANGED')
  `,
  )
  const trial = await ask()
  await trial.decide(/移动贴纸/)
  await trial.decide(/整理桌面/, false)
  await trial.decide(/整理桌面/)
  const final = await trial.next()
  assert.ok(!final.running)
  assert.match(final.current.entries.map((row) => row.text).join('\n'), /ARRANGED/)
  assert.match(final.current.entries.at(-1).text, /未获批准/)
  assert.equal(await readFile(join(root, 'title.txt'), 'utf8'), 'first')
  assert.equal(git(root, 'status', '--porcelain', '--untracked-files=all'), '?? .noven/spatial-layout.json')
})

test('manual terminal input ends the assistant session’s access to the running task', async (t) => {
  const { root, ask, act } = await setup(
    t,
    prelude +
      `
    const item = (await must({action:'commands',tree})).items[0]
    const {id} = await must({action:'launch',tree,path:item.path,key:item.key,stamp:item.stamp})
    let revoked=false
    for(let i=0;i<120;i++){
      const result=await run({action:'status',id})
      if(!result.ok){
        revoked=true
        break
      }
      assert.doesNotMatch(result.output,/personal-note/)
      await wait(35)
    }
    assert.ok(revoked)
    assert.equal((await run({action:'stop',id})).ok,false)
    console.log('REVOKED')
  `,
  )
  await writeFile(
    join(root, 'test.js'),
    "process.stdin.once('data',value=>{console.log('got:',String(value).trim());process.exit()});console.log('ready-for-user')",
  )
  const trial = await ask()
  await trial.decide(/test\.js/)
  let run
  for (let i = 0; i < 120 && !run; i++) {
    run = (await act({ op: 'runs' })).runs[0]
    if (!run) await wait(35)
  }
  assert.ok(run)
  const { id } = run
  await waitFor(act, id, (_row, output) => output.includes('ready-for-user'))
  await act({ op: 'write', id, text: 'personal-note\r' })
  assert.match(await trial.done(), /REVOKED/)
  const { output } = await waitFor(act, id, (row) => !!row.endedAt)
  assert.match(output, /got: personal-note/)
})

test('the assistant sees when the project has more changes than the review list can hold', async (t) => {
  const { root, ask } = await setup(
    t,
    prelude +
      `
    const report=await must({action:'changes',tree})
    assert.equal(report.limited,true)
    assert.equal(report.files.length,500)
    console.log('LIMITED')
  `,
  )
  for (let i = 0; i < 501; i += 25)
    await Promise.all(Array.from({ length: 25 }, (_, n) => writeFile(join(root, 'item-' + (i + n) + '.txt'), 'a')))
  assert.match(await (await ask()).done(), /LIMITED/)
})
