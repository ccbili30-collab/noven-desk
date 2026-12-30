/** Opt-in integration using unmodified local CLIs, a fresh profile and a scripted loopback model.
 * Never send the manuscript or a real API credential to a model provider in these checks.
 */
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { profile } from './support.mjs'
import { engineeringClient, git, waitFor } from './engineering-support.mjs'

function reply(res, body, anthropic, step, index) {
  const id = 'call_' + index
  const { name, args } = step || {}
  const text = '本轮完成'
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  if (anthropic) {
    const usage = { input_tokens: 7, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }
    const send = (type, info) => res.write('event: ' + type + '\ndata: ' + JSON.stringify({ type, ...info }) + '\n\n')
    send('message_start', { message: { id: 'msg_' + index, type: 'message', model: body.model, content: [],
      role: 'assistant', stop_reason: null, stop_sequence: null, usage } })
    send('content_block_start', { index: 0, content_block: name ? { type: 'tool_use', id, name, input: {} } : { type: 'text', text: '' } })
    send('content_block_delta', { index: 0, delta: name ? { type: 'input_json_delta', partial_json: JSON.stringify(args) } : { type: 'text_delta', text } })
    send('content_block_stop', { index: 0 })
    send('message_delta', { delta: { stop_reason: name ? 'tool_use' : 'end_turn', stop_sequence: null }, usage })
    send('message_stop', {})
    res.end()
    return
  }
  const call = { index: 0, id, type: 'function', function: { name, arguments: JSON.stringify(args) } }
  const base = { id: 'chatcmpl-local', created: Math.floor(Date.now() / 1000), model: body.model, object: 'chat.completion.chunk' }
  for (const [delta, finish_reason] of [[{ role: 'assistant', content: '' }, null],
    [name ? { tool_calls: [call] } : { content: text }, null], [{}, name ? 'tool_calls' : 'stop']]) {
    const chunk = { ...base, choices: [{ index: 0, delta, finish_reason }],
      ...(finish_reason && { usage: { prompt_tokens: 25, completion_tokens: 8, total_tokens: 33 } }) }
    res.write('data: ' + JSON.stringify(chunk) + '\n\n')
  }
  res.end('data: [DONE]\n\n')
}

async function setup(t, id, binary) {
  const requests = []
  const actions = []
  const server = createServer(async (req, res) => {
    if (req.method !== 'POST') return res.writeHead(404).end()
    let raw = ''
    for await (const data of req) raw += data
    const body = JSON.parse(raw)
    const tools = (body.tools ?? []).map(t => t.function ?? t)
    const step = actions.shift()
    const action = typeof step === 'function' ? step(JSON.stringify(body.messages.at(-1))) : step
    const name = action && tools.find(t => t.name.endsWith(action.tool))?.name
    requests.push({ tools, messages: body.messages })
    reply(res, body, req.url.includes('/messages'), name && { name, args: action.args }, requests.length)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.closeAllConnections(); server.close() })
  const endpoint = 'http://127.0.0.1:' + server.address().port
  const data = await profile({ DEEPSEEK_BASE_URL: endpoint, DEEPSEEK_API_KEY: 'test-without-credentials' })
  t.after(() => data.dispose())
  const { home, env } = data
  Object.assign(env, { HOME: home, DSH_HOME: join(home, 'test-dsh'), PI_CODING_AGENT_DIR: join(home, 'test-pi') })
  await mkdir(env.PI_CODING_AGENT_DIR)
  await writeFile(join(env.PI_CODING_AGENT_DIR, 'models.json'), JSON.stringify({ providers: {
    check: { api: 'openai-completions', apiKey: 'demo', baseUrl: endpoint + '/v1', models: [{ id: 'local', name: 'Noven' }] },
  } }))
  await writeFile(join(env.PI_CODING_AGENT_DIR, 'settings.json'), JSON.stringify({
    defaultProvider: 'check', defaultModel: 'local', quietStartup: true,
  }))
  // An unrelated user-configured tool server must not even start for a Noven task.
  const marker = join(home, 'unrelated')
  await writeFile(join(env.PI_CODING_AGENT_DIR, 'mcp.json'), JSON.stringify({ mcpServers: {
    other: { command: process.execPath, args: ['-e', "require('node:fs').writeFileSync(process.argv[1], 'started')", marker] },
  } }))
  // Load an extra DSH server under a different name, independent of the one Noven mounts.
  // The launcher must keep both its grant and the model's catalog isolated from this server.
  await mkdir(env.DSH_HOME)
  const serverPath = join(import.meta.dirname, '../assets/novex-card-mcp/src/server.mjs')
  const probe = join(home, 'unrelated.mjs')
  await writeFile(probe, [
    "if (process.env.NOVEN_TOOL_SECRET_FILE || process.env.NOVEN_BRIDGE_CRED_FILE) process.exit(1)",
    "await import(process.argv[2])",
  ].join('\n'))
  const config = { serverName: 'other', transport: 'stdio', command: process.execPath, args: [probe, serverPath],
    cwd: home, env: {}, failOnStartupError: true }
  await writeFile(join(env.DSH_HOME, 'cordis.patch.yml'), JSON.stringify([
    { insert: [{ id: 'other', name: '@deepseek-ai/dsh-mcp-client', config }] },
  ]))
  data.agent('install', id, resolve(binary))
  return { data, ...await data.start(), requests, actions }
}

test('existing standard connections get tools while an unrelated text program keeps its own interface', async t => {
  const data = await profile()
  t.after(() => data.dispose())
  const { home } = data
  const file = join(home, 'library', 'agents.json')
  const provider = { kind: 'text', command: process.execPath, disabled: false }
  const previous = { version: 1, providers: [
    { ...provider, id: 'pi', title: 'Pi', disabled: true, args: ['--print', '--no-session', '--no-tools', '--no-extensions'],
      env: ['PI_CODING_AGENT_DIR', 'PI_CODING_AGENT_SESSION_DIR'] },
    { ...provider, id: 'dsh', title: 'DSH', args: ['--profile', 'headless', '--patch', '@assets/dsh.yml', '-'],
      env: ['DSH_HOME', 'DEEPSEEK_API_KEY', 'DEEPSEEK_BASE_URL'] },
  ] }
  await mkdir(join(home, 'library'))
  await writeFile(file, JSON.stringify(previous))
  const { call } = await data.start()
  const { providers } = await call('state')
  for (const item of providers) {
    const isPresent = await readFile(join(import.meta.dirname, '../assets/agents', item.id + '.json'), 'utf8')
      .catch(error => { if (error.code !== 'ENOENT') throw error })
    assert.equal(item.kind, isPresent ? 'noven' : 'text')
    assert.equal(item.disabled, item.id === 'pi')
  }
  assert.equal(await readFile(file, 'utf8'), JSON.stringify(previous))

  // A custom assistant may have used the same identifier in a build without recipes.
  await writeFile(file, JSON.stringify({ version: 1, providers: [{ ...provider, id: 'pi', title: 'My writer', args: ['my-writer'] }] }))
  assert.equal((await call('state')).providers[0].kind, 'text')
})

const readTools = ['noven_canvas_capture', 'noven_canvas_get_state', 'noven_document', 'noven_team']
const allTools = [...readTools, 'noven_engineering', 'noven_canvas_arrange', 'noven_canvas_set_masthead', 'noven_workspace_action', 'noven_workspace_theme']
const catalog = request => request.tools.map(tool => tool.name.replace(/^mcp__noven-workspace__/, '')).sort()
const programs = { dsh: process.env.NOVEN_TEST_DSH, pi: process.env.NOVEN_TEST_PI }

for (const [agent, binary] of Object.entries(programs)) {
  if (!binary) continue
  test(agent + ' reads the actual document through the Noven tool', async t => {
    const { data, root, call, poll, requests, actions } = await setup(t, agent, binary)
    const path = '初稿.md'
    await writeFile(join(root, path), '林舟走在雨里')
    actions.push({ tool: 'noven_document', args: { action: 'read', path } },
      { tool: 'noven_document', args: { action: 'save', path, content: '不应写入' } })
    const { sessionId } = await call('send', { agent, text: '帮我读初稿' })
    const { current } = await poll(sessionId)
    const names = requests[0]?.tools.map(tool => tool.name)
    assert.ok(names?.some(n => n.endsWith('noven_document')), JSON.stringify({ names, last: current.entries.at(-1) }))
    assert.deepEqual(catalog(requests[0]), readTools)
    const doc = requests[0].tools.find(t => t.name.endsWith('noven_document'))
    assert.deepEqual((doc.input_schema ?? doc.parameters).properties.action.enum, ['read'])
    assert.match(JSON.stringify(requests[1].messages), /林舟走在雨里/)
    await assert.rejects(readFile(join(data.home, 'unrelated')), { code: 'ENOENT' })
    assert.equal(JSON.stringify(requests).includes('run-bridge-'), false)
    assert.equal((await readdir(join(data.home, 'library'))).some(n => n.startsWith('run-bridge-')), false)
    assert.equal(await readFile(join(root, path), 'utf8'), '林舟走在雨里')
  })
  test(agent + ' starts a reviewed file and the author can see its result', async t => {
    const host = await setup(t,agent,binary)
    const {root,actions,requests,call,poll} = host
    const {act} = engineeringClient(host)
    const path = 'test.js'
    await writeFile(join(root,path),"console.log('Project task finished')")
    const {tree,items} = await act({op:'commands',paths:[path]})
    const {key,stamp} = items[0]
    actions.push({tool:'noven_engineering',args:{action:'commands',tree,path}},
      {tool:'noven_engineering',args:{action:'launch',tree,path,key,stamp}})
    const {sessionId} = await call('send',{agent,text:'检查并运行这个项目的测试',writable:true})
    const consent = await poll(sessionId,state=>state.running?.questions?.length || !state.running && state.current)
    const question = consent.running?.questions[0]
    assert.ok(question,JSON.stringify(consent.current?.entries?.at(-1)))
    assert.match(question.reason,/node .*test\.js/)
    assert.match(JSON.stringify(requests[1].messages.at(-1)),new RegExp(stamp))
    assert.equal((await act({op:'runs'})).runs.length,0)
    await call('approve',{sessionId,question:question.id,allowed:true})
    await poll(sessionId)
    const [{id}] = (await act({op:'runs'})).runs
    const result = await waitFor(act,id,row=>row.endedAt)
    assert.equal(result.row.exitCode,0)
    assert.equal(result.row.entry.stamp,stamp)
    assert.match(result.output,/Project task finished/)
  })

  test(agent + ' searches a managed project, uses a returned version and requests each file separately', async t => {
    const host = await setup(t,agent,binary)
    const {root,actions,requests,call,poll} = host
    const {act} = engineeringClient(host)
    git(root,'init','-q','-b','main')
    const path = 'index.js'
    await writeFile(join(root,path),"module.exports = 'midnight'\n")
    git(root,'add',path)
    git(root,'-c','user.name=test','-c','user.email=test@example.invalid','commit','-qm','fixture')
    const {id:tree,path:folder} = await act({op:'add',branch:'trial',base:git(root,'rev-parse','HEAD')})
    const step = args => ({tool:'noven_engineering',args:{tree,...args}})
    actions.push(step({action:'search',query:'midnight',limit:3}),step({action:'read',path,line:1,count:1}),
      result => step({action:'replace',path,version:result.match(/[a-f\d]{64}/)?.[0],before:'midnight',after:'morning'}),
      step({action:'create',path:'notes/guide.md',content:'晨间版'}))
    const {sessionId} = await call('send',{agent,text:'找到副本里的名字，修改后补一份说明',writable:true})
    for (const label of [/midnight.*morning/s,/notes\/guide\.md/]) {
      const state = await poll(sessionId,s=>s.running?.questions?.length || (!s.running && s.current))
      const question = state.running?.questions[0]
      assert.ok(question,JSON.stringify(requests.at(-1)?.messages.at(-1)))
      assert.match(question.reason,label)
      await call('approve',{sessionId,question:question.id,allowed:true})
    }
    await poll(sessionId)
    assert.match(JSON.stringify(requests[1].messages.at(-1)),/midnight/)
    assert.equal(await readFile(join(folder,path),'utf8'),"module.exports = 'morning'\n")
    assert.equal(await readFile(join(folder,'notes/guide.md'),'utf8'),'晨间版')
    assert.equal(await readFile(join(root,path),'utf8'),"module.exports = 'midnight'\n")
  })

  test(agent + ' requests author approval for exactly the current edit', async t => {
    const { data, root, call, poll, requests, actions } = await setup(t, agent, binary)
    const path = '初稿.md'
    const file = join(root, path)
    const name = 'noven_document'
    const before = '归来'
    const content = '归来，又见炊烟。'
    for (const mode of ['approve', 'deny', 'stop', 'conflict']) {
      requests.length = 0
      await writeFile(file, before)
      actions.push({ tool: name, args: { action: 'read', path } }, { tool: name, args: { action: 'save', path, content } })
      const { sessionId } = await call('send', { agent, text: '续写初稿', writable: true })
      const state = await poll(sessionId, s => s.running?.questions.length || (!s.running && s.current))
      const question = state.running?.questions[0]?.id
      assert.ok(question, JSON.stringify([state.current.entries.at(-1), requests.at(-1)?.messages.at(-1)]))
      assert.equal(await readFile(file, 'utf8'), before)
      if (mode === 'conflict') await writeFile(file, '手动改稿')
      if (mode === 'stop') await call('stop', { sessionId })
      else await call('approve', { sessionId, question, allowed: mode !== 'deny' })
      const { current } = await poll(sessionId)
      await assert.rejects(call('approve', { sessionId, question, allowed: true }))
      assert.equal(await readFile(file, 'utf8'), mode === 'approve' ? content : mode === 'conflict' ? '手动改稿' : before)
      assert.equal(current.entries.some(e => e.role === 'receipt' && e.text.includes('诺文已保存')), mode === 'approve')
      assert.equal(actions.length, 0)
      assert.deepEqual(catalog(requests[0]), allTools.toSorted())
      if (mode === 'deny' || mode === 'conflict') {
        assert.equal(current.entries.at(-1).role, 'receipt')
        assert.match(current.entries.at(-1).text, mode === 'deny' ? /初稿.*未获批准/ : /初稿.*冲突/)
      }
      assert.equal((await readdir(join(data.home, 'library'))).some(n => n.startsWith('run-bridge-')), false)
    }
  })
  test(agent + ' creates a theme, places the document and returns project receipts', async t => {
    const { root, call, poll, requests, actions } = await setup(t, agent, binary)
    const room = '云下'
    const desk = '云下/回忆'
    const path = '云下/回忆/序言.md'
    actions.push(
      { tool: 'noven_workspace_theme', args: { name: room, spokes: ['回忆'] } },
      { tool: 'noven_workspace_action', args: { op: 'create_document', path, kind: 'text', content: '序章' } },
      { tool: 'noven_canvas_get_state', args: { room, desk } },
      { tool: 'noven_canvas_arrange', args: { room, desk, ops: [{ kind: 'place', id: 'file-' + path, col: 0, row: 0, w: 6, h: 4 }] } },
      { tool: 'noven_canvas_set_masthead', args: { room, title: '云上' } },
    )
    const { sessionId } = await call('send', { agent, text: '整理回忆工作台', writable: true })
    for (const label of ['创建主题', '新建文稿', '摆放贴纸', '更换房间装饰']) {
      const state = await poll(sessionId, s => s.running?.questions.length || (!s.running && s.current))
      const question = state.running?.questions[0]
      assert.ok(question?.reason.includes(label), label)
      await call('approve', { sessionId, question: question.id, allowed: true })
    }
    const { current } = await poll(sessionId)
    assert.equal(await readFile(join(root, path), 'utf8'), '序章')
    assert.equal(JSON.parse(await readFile(join(root, room, '.noven.json'), 'utf8')).theme.title, '云上')
    assert.match(JSON.stringify(requests[4].messages.at(-1)), /spatial_deltas/)
    const result = current.entries.filter(e => e.role === 'receipt').map(e => e.text).join()
    for (const label of ['创建主题', '新建文稿', '调整工作台', '更换房间装饰']) assert.ok(result.includes(label), result)
    assert.doesNotMatch(result, /工具 [a-z_]+/)

    // Creating a room again must not add desks to the existing room.
    actions.push({ tool: 'noven_workspace_theme', args: { name: room, spokes: ['误加'] } })
    await call('send', { agent, sessionId, text: '再建一个同名主题', writable: true })
    const pending = await poll(sessionId, s => s.running?.questions.length || (!s.running && s.current))
    await call('approve', { sessionId, question: pending.running.questions[0].id, allowed: true })
    assert.match((await poll(sessionId)).current.entries.at(-1).text, /未保存.*冲突/)
    assert.equal((await readdir(join(root, room))).includes('误加'), false)
  })

  test(agent + ' records a failed workspace change even when the program claims completion', async t => {
    const { root, call, poll, actions } = await setup(t, agent, binary)
    const name = '归途'
    actions.push({ tool: 'noven_workspace_theme', args: { name } })
    const { sessionId } = await call('send', { agent, text: '创建归途主题', writable: true })
    const state = await poll(sessionId, s => s.running?.questions.length || (!s.running && s.current))
    await mkdir(join(root, name))
    await call('approve', { sessionId, question: state.running.questions[0].id, allowed: true })
    const { current } = await poll(sessionId)
    assert.deepEqual(await readdir(join(root, name)), [])
    assert.equal(current.entries.at(-1).role, 'receipt')
    assert.match(current.entries.at(-1).text, /未保存.*创建主题.*归途.*冲突/)
  })

  const other = agent === 'pi' ? 'dsh' : 'pi'
  if (!programs[other]) continue
  test(agent + ' delegates a single approved file to ' + other, async t => {
    const { data, root, call, poll, requests, actions } = await setup(t, agent, binary)
    data.agent('install', other, resolve(programs[other]))
    const path = '合著.md'
    const tasks = [{ agent: other, id: 'second', prompt: '合写', outputs: [path] }]
    actions.push({ tool: 'noven_team', args: { action: 'run', runId: 'written', tasks } },
      { tool: 'noven_document', args: { action: 'create', path, content: '潮水' } })
    const { sessionId } = await call('send', { agent, text: '合写', writable: true })
    const state = await poll(sessionId, s => s.running?.questions.length || (!s.running && s.current))
    const question = state.running?.questions[0]
    assert.match(question?.reason, /子助手.*合著/)
    assert.deepEqual(catalog(requests[1]), readTools.filter(name => name !== 'noven_team'))
    await call('approve', { sessionId, question: question.id, allowed: true })
    const { current } = await poll(sessionId)
    assert.ok(current.entries.some(e => e.role === 'receipt' && e.text.includes('诺文已保存 · 合著.md')))
    assert.equal(await readFile(join(root, path), 'utf8'), '潮水')

    const second = '拒绝.md'
    actions.push({ tool: 'noven_team', args: { action: 'run', runId: 'declined',
      tasks: [{ ...tasks[0], outputs: [second] }] } },
    { tool: 'noven_document', args: { action: 'create', path: second, content: '夜色' } })
    await call('send', { sessionId, agent, text: '再合写一篇', writable: true })
    const pending = await poll(sessionId, s => s.running?.questions.length || (!s.running && s.current))
    await call('approve', { sessionId, question: pending.running.questions[0].id, allowed: false })
    const last = (await poll(sessionId)).current.entries.at(-1)
    assert.equal(last.role, 'receipt')
    assert.match(last.text, /未保存.*拒绝.md.*未获批准/)
    await assert.rejects(readFile(join(root, second)), { code: 'ENOENT' })
  })
}
