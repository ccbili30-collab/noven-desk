/** Deliberately deterministic process used only by the installation and grant tests. */
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'
import { callNovenHost, workspaceTools } from '../assets/novex-card-mcp/src/bridge-client.mjs'

const raw = readFileSync(0, 'utf8').trim()
const request = process.env.NOVEN_BRIDGE_CRED_FILE ? JSON.parse(raw) : { prompt: raw }
const prompt = request.prompt
const key = prompt.split('\n').at(-1)
if (key === 'hang') await pause(90000)
if (key === 'delay') await pause(600)
if (key === 'error') process.exit(2)
if (key === 'capture-image' || key === 'capture-desk') {
  const server = process.argv[2] || join(import.meta.dirname, '../assets/novex-card-mcp/src/server.mjs')
  const message = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: {
    name: 'noven_canvas_capture', arguments: key === 'capture-image' ? { path: '测试图片.png' } : {},
  } }
  const output = JSON.parse(execFileSync(process.execPath, [server], {
    input: JSON.stringify(message) + '\n', encoding: 'utf8', timeout: 15000, maxBuffer: 8_000_000,
  })).result
  const data = JSON.parse(output.content[0].text)
  if (!data.ok) throw new Error(data.error)
  const pixels = output.content.find(item => item.type === 'image')
  if (key === 'capture-image' && Buffer.from(pixels?.data ?? '', 'base64').readUInt32BE(0) !== 0x89504e47) {
    throw new Error('Expected a PNG from the selected image')
  }
  console.log('现场 ' + data.activeCapId + ' 贴纸 ' + data.stickers.length + (pixels ? ' 含图片' : ''))
} else if (key === '取消信后写摘记') {
  const result = await callNovenHost('workspace', { op: 'create_document', name: '摘记', content: '今夜星光' })
  console.log(result.ok ? '已放好摘记' : result.error)
} else if (key === '摘要放在当前工作台') {
  const result = await callNovenHost('workspace', { op: 'create_document', name: '摘要', content: '潮水渐落' })
  console.log(result.ok ? '已放好摘要' : result.error)
} else if (key === 'direct') {
  const opened = await callNovenHost('document', { action: 'read', path: 'story.md' })
  if (!opened.ok) throw new Error(opened.error)
  const result = await callNovenHost('document', { action: 'save', path: 'story.md', content: opened.content + '续写' })
  console.log(result.saved ? '完成' : result.error)
} else if (key === 'handoff') {
  console.log(prompt.includes('诺文已保存 · story.md') ? '记住作品' : '未接到回执')
} else if (request.role === 'worker') {
  const tools = await workspaceTools()
  if (tools.some(tool => tool.name === 'noven_team')) throw new Error('Nested delegation')
  const target = /target=([\w.-]+)/u.exec(prompt)?.[1]
  if (target) {
    const edit = prompt.includes('edit existing')
    if (edit) {
      const previous = await callNovenHost('document', { action: 'read', path: target })
      if (!previous.ok) throw new Error(previous.error)
    }
    const result = await callNovenHost('document', {
      action: edit ? 'save' : 'create', path: target, content: 'saved through project service ' + target,
    })
    console.log(JSON.stringify(result))
  } else console.log(prompt.includes('saved through project service') || prompt.includes('saved') ? 'collected' : 'missing')
} else if (key.startsWith('delegate')) {
  const task = (id, path) => ({
    id, agent: 'helper', prompt: 'target=' + path + (key.endsWith('edit') ? ' edit existing' : ''), outputs: [path],
  })
  const tasks = [task('alpha', 'alpha.md')]
  if (key === 'delegate group') {
    tasks.push(task('beta', 'beta.md'))
    tasks.push({ id: 'finish', agent: 'helper', access: 'read-only', dependsOn: ['alpha', 'beta'], prompt: 'collect' })
  }
  const answer = await callNovenHost('team', { action: 'run', runId: 'team', tasks })
  console.log(JSON.stringify(answer))
} else if (key === 'one') console.log('已经记下林舟的海边小屋。')
else if (key === 'long') console.log('起笔' + '海'.repeat(130000) + '落款')
else if (key === 'continue') console.log(['主角名为林舟', '起笔', '落款', '省略'].every(t => prompt.includes(t)) ? '有效交接' : '缺失')
else if (key === 'two') console.log(prompt.includes('林舟') ? '历史保留' : '历史丢失')
else if (key === '写一段文字') console.log('风从海面吹过来。林舟拢起手里的画稿，望着远处慢慢亮起的灯。')
else console.log(key + ' · 已收到')
