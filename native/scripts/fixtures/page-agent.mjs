// Scripted local agent for archive acceptance only. It can call just the app's own loopback
// canvas endpoint. No credentials, external model, product flags or renderer state changes.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'

if (process.argv.includes('--version')) {
  console.log('codex-cli 0.158.0')
  process.exit(0)
}
if (!process.argv.includes('app-server')) process.exit(2)

const background=existsSync(new URL('./background-check',import.meta.url))
const assistantWindow=process.argv.includes('--assistants')
const continuity=assistantWindow||process.argv.includes('--continuity')
let messageNumber=0
const threadId = background||continuity?'local-background-'+process.pid:'local-page-test'
let turnId = 'local-arrange'
const model = 'gpt-5.3-codex'
const long = process.argv.includes('--long-refusal')
const otherPage = long || process.argv.includes('--other-page')
const keepAll = process.argv.includes('--keep-all')
const send = (message) => process.stdout.write(JSON.stringify(message) + '\n')
const notify = (method, params) => send({ method, params: { threadId, ...params } })
let config
let index = 0
async function tool(name, args, expectedError) {
  const url = config['mcp_servers.noven.url']
  const authorization = config['mcp_servers.noven.http_headers']?.authorization
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/api\/noven-spatial-internal\/mcp$/)
  assert(authorization)
  const id = ++index
  const item = {
    id: 'call-' + id,
    type: 'mcpToolCall',
    server: 'noven',
    tool: name,
    arguments: args
  }
  notify('item/started', { turnId, item: { ...item, status: 'inProgress' } })
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    headers: { authorization, 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id,
      method: 'tools/call',
      params: { name, arguments: args }
    })
  })
  const { result } = await response.json()
  assert(result && !!result.isError === !!expectedError, name + ' unexpected outcome at call ' + id)
  const text = result.content[0].text
  const data = JSON.parse(text)
  if (expectedError) assert.equal(data.error?.code, expectedError)
  notify('item/completed', {
    turnId,
    item: {
      ...item,
      status: result.isError ? 'failed' : 'completed',
      result,
      ...(result.isError && { error: { message: text } })
    }
  })
  return data
}
async function run(clientId, input) {
  notify('thread/status/changed', { status: { type: 'active' } })
  notify('turn/started', { turn: { id: turnId, status: 'inProgress' } })
  const item = { id: 'speech-'+turnId, type: 'userMessage', clientId, content: [] }
  notify('item/started', { turnId, item })
  notify('item/completed', { turnId, item })
  await delay(assistantWindow?2600:continuity?80:900)
  let message
  if (continuity) {
    message=messageNumber===1?'七月的收件人在灯塔以东。':'第'+messageNumber+'封回信已经送到。'
    const shelf = new URL('./shelf-messages.json',import.meta.url)
    if (existsSync(shelf)) {
      const received=input.filter(part=>part.type==='text').map(part=>part.text)
      const match=JSON.parse(readFileSync(shelf,'utf8')).find(([line])=>received.some(t=>t.includes(line)))
      assert(match,'收到的真实对话应能对应到本次试用的一封信')
      message=match[1]
    }
    if(messageNumber===2 && existsSync(new URL('./received-count',import.meta.url))){
      message+='\n\n[查看远程文稿](./重连后出现.md)'
    }
  } else if (background) {
    const board=await tool('noven_canvas_get_state',{})
    assert(board.canvas_layout.some(tile=>tile.id==='file-灯塔.md'))
    const result=await tool('noven_canvas_arrange',{revision:board.revision,ops:[{kind:'label',id:'file-灯塔.md',title:'潮汐镇的灯塔'}]})
    assert.equal(result.status,'saved')
    writeFileSync(new URL('./board-saved',import.meta.url), JSON.stringify({room:board.room,selected:board.selected,tab:board.atSend.tab}))
    message='已改好这张贴纸。'
  } else if(existsSync(new URL('./trial-check',import.meta.url))){
    const board=await tool('noven_canvas_get_state',{})
    const result=await tool('noven_canvas_arrange',{revision:board.revision,preview:true,
      ops:[{kind:'face',id:'file-灯塔.md',art:'studio',caption:'海边的来信'}]})
    assert.equal(result.status,'preview')
    message='请看看灯塔的试放封面。'
  } else if(existsSync(new URL('./action-check',import.meta.url))){
    const { runActions }=await import('./action-agent.mjs')
    message=await runActions(config,notify,turnId)
  } else if(existsSync(new URL('./preview-check',import.meta.url))){
    const {runPreview}=await import('./preview-agent.mjs')
    message=await runPreview(config,notify,turnId)
  } else if (existsSync(new URL('./observe-case', import.meta.url))) {
    const { observeCase } = await import('./observer-agent.mjs')
    message = await observeCase(config, notify, turnId)
  } else if(existsSync(new URL('./window-check',import.meta.url))){
    const { exerciseWindowTool }=await import('./window-agent.mjs')
    message=await exerciseWindowTool(config,notify,turnId)
  } else if(process.argv.includes('--follow')){
    const { runFollow } = await import('./follow-agent.mjs')
    if(existsSync(new URL('./crew-check',import.meta.url))){
      const { runCrew }=await import('./crew-agent.mjs')
      message=await runCrew(notify,turnId,config)
    }else message=await runFollow(notify,turnId)
  } else await arrange()
  const reply = {
    type: 'agentMessage',
    id: 'verified-'+turnId,
    text: message ?? (process.argv.includes('--follow')?'已将这份副本里的「新建项目」改成「新建作品」。':otherPage ? '这次未更改。' : '本页已排好并保存。')
  }
  notify('item/started', { turnId, item: { ...reply, text: '' } })
  notify('item/agentMessage/delta', { turnId, itemId: reply.id, delta: reply.text })
  notify('item/completed', { turnId, item: reply })
  notify('thread/status/changed', { status: { type: 'idle' } })
  notify('turn/completed', { turn: { id: turnId, status: 'completed' } })
}
// The failed call must be visible even below the first window of a long, folded tool group.
function readBeforeArrangement() {
  const cwd = join(process.env.HOME, '稿件')
  for (let i = 1; i <= 30; i++) {
    const path = String(i).padStart(2, '0') + '.md'
    for (const [program, args] of [['cat', [path]], ['wc', ['-c', path]]]) {
      const command = [program, ...args].join(' ')
      const item = {
        id: `check-${program}-${i}`, type: 'commandExecution', command, cwd,
        commandActions: program === 'cat' ? [{ type: 'read', command, path, name: path }] : []
      }
      notify('item/started', { turnId, item: { ...item, status: 'inProgress' } })
      const start = Date.now()
      const aggregatedOutput = execFileSync(program === 'cat' ? '/bin/cat' : '/usr/bin/wc', args, { cwd, encoding: 'utf8' })
      notify('item/completed', {
        turnId,
        item: { ...item, status: 'completed', aggregatedOutput, exitCode: 0, durationMs: Date.now() - start }
      })
    }
  }
}

async function arrange(){
  if (long) readBeforeArrangement()
  const page = await tool('noven_canvas_get_state', {})
  assert.equal(page.truncated, false)
  assert.equal(page.totalHidden, 0)
  assert.ok(!('hidden' in page) && !('entries' in page))
  assert.equal(page.canvas_layout.length, 45)
  assert.equal(page.selected, 'file-01.md')
  const cards = page.canvas_layout
    .slice(0, keepAll ? 45 : 9)
    .reverse()
    .map(({ id }) => ({ id }))
  const op = { kind: 'curate', cards, ...(!keepAll && { hideOthers: true }) }
  if (otherPage) op.cap = 'different-page'
  const placed = await tool(
    'noven_canvas_arrange',
    { revision: page.revision, ops: [op] },
    otherPage ? 'deskScope' : undefined
  )
  if (!otherPage) {
    assert.equal(placed.status, 'saved')
    assert.equal(placed.truncated, false)
    assert.equal(placed.pages[0].visible, cards.length)
    assert.equal(placed.pages[0].hidden, 45 - cards.length)
    assert.equal(placed.items.length, 45)
    const ordered = placed.items.filter(t => !t.hidden).sort((a, b) => a.row - b.row || a.col - b.col)
    assert.equal(new Set(ordered.map((card) => card.row)).size, cards.length / 3)
    assert.deepEqual(
      ordered.map(({ id }) => ({ id })),
      cards
    )
  }
}
for await (const line of createInterface({ input: process.stdin })) {
  const { method, id, params } = JSON.parse(line)
  if (!method || id === undefined) continue
  const reply = (result) => send({ id, result })
  switch (method) {
    case 'thread/start':
    case 'thread/resume':
      config = params.config
      reply({ thread: { id: threadId }, model })
      break
    case 'turn/start':
      if (continuity) {
        turnId='mail-'+(++messageNumber)
        const counter = new URL('./received-count',import.meta.url)
        if (existsSync(counter)) writeFileSync(counter,'x',{flag:'a'})
      }
      if (existsSync(new URL('./second-look',import.meta.url))) turnId = 'local-review'
      if (background) {
        writeFileSync(new URL('./agent-waiting',import.meta.url),'ok')
        for(let tick=0;tick<350 && !existsSync(new URL('./allow-start',import.meta.url));tick++)await delay(65)
      }
      reply({ turn: { id: turnId, status: 'inProgress' } })
      try {
        await run(params.clientUserMessageId,params.input)
      } catch (error) {
        const detail = error.code === 'ERR_ASSERTION' ? error.message.slice(0, 160) : String(error.stack||error.name).slice(0,360)
        writeFileSync(new URL('./check-failure', import.meta.url), 'Call ' + index + ' · ' + detail)
        process.exitCode = 1
        break
      }
      break
    case 'model/list':
      reply({
        data: [
          { model, displayName: 'Offline test', isDefault: true, supportedReasoningEfforts: [] }
        ],
        nextCursor: null
      })
      break
    case 'config/read':
      reply({ config: {} })
      break
    case 'account/read':
      reply({ account: { type: 'apiKey' }, requiresOpenaiAuth: false })
      break
    case 'skills/list':
    case 'thread/backgroundTerminals/list':
    case 'thread/turns/list':
      reply({ data: [], nextCursor: null })
      break
    case 'initialize':
    case 'skills/extraRoots/set':
      reply({})
      break
    default:
      send({ id, error: { code: -32601, message: 'method not found' } })
  }
}
