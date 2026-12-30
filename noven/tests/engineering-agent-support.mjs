import assert from 'node:assert/strict'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { git, mounted } from './engineering-support.mjs'

// The controlled executor drives the same revocable tool transport as an installed agent.
export async function setup(t, program) {
  const { root, data, connect } = await mounted(t)
  await data.close()
  const worker = join(data.home, 'engineering-client.mjs')
  const manifest = join(data.home, 'assistant.json')
  await writeFile(
    manifest,
    JSON.stringify({ id: 'helper', title: '工程协作', kind: 'noven', command: process.execPath, args: [worker] }),
  )
  await writeFile(
    worker,
    `
    import { callNovenHost } from '${new URL('../assets/novex-card-mcp/src/bridge-client.mjs', import.meta.url)}'
    import { listTools } from '${new URL('../assets/novex-card-mcp/src/tools.mjs', import.meta.url)}'
    import {setTimeout as wait} from 'node:timers/promises'
    import assert from 'node:assert/strict'
    const run = args => callNovenHost('engineering',args)
    const must = async args => {
      const res = await run(args)
      assert.ok(res.ok,JSON.stringify(res))
      return res
    }
    const tools = (await listTools()).map(tool=>tool.name)
    try { ${program} } catch (error) { console.log('PROBLEM '+error.stack) }
  `,
  )
  data.agent('install', manifest)
  await writeFile(join(root, 'test.js'), "console.log(require('fs').readFileSync('title.txt','utf8'))")
  git(root, 'add', 'test.js')
  git(root, '-c', 'user.email=test@example.invalid', '-c', 'user.name=Test', 'commit', '-qm', 'test')
  const api = await connect()
  const ask = async (writable = true) => {
    const { sessionId } = await api.call('send', {
      root,
      agent: 'helper',
      writable,
      text: '在独立副本中修改标题并测试',
    })
    const next = () =>
      api.poll(
        sessionId,
        (state) => !!state.running?.questions?.length || (!state.running && state.current),
        10000,
        root,
      )
    const decide = async (name, allowed = true) => {
      const state = await next()
      const question = state.running?.questions?.[0]
      assert.ok(question, 'Missing approval. ' + state.current?.entries?.at(-1)?.text?.slice(-550))
      assert.match(JSON.stringify(question), name)
      await api.call('approve', { root, sessionId, question: question.id, allowed })
    }
    const done = async () => {
      const state = await next()
      assert.ok(!state.running, JSON.stringify(state.running?.questions))
      return state.current.entries.at(-1).text
    }
    return { sessionId, decide, done, next }
  }
  return { root, ask, connect, data, ...api }
}

export const prelude = `
  assert.ok(tools.includes('noven_engineering'), 'no engineering tool')
  const first = (await must({action:'inspect'})).trees[0]
  const tree = first.id
  assert.equal((await run({action:'start',tree,command:'echo forbidden'})).ok,false)
  assert.equal((await run({action:'read',tree,path:'../other'})).ok,false)
  assert.equal((await run({action:'read',tree,path:'.git/config'})).ok,false)
  assert.equal((await run({action:'save',tree,path:'title.txt',content:'X'})).ok,false)
`
