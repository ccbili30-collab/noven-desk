// Offline provider replay. The test window supplies real screenshots and reads.
// The local shell, document change and checks run at the same pace with the viewer closed.
import assert from 'node:assert/strict'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { runFollow } from './follow-agent.mjs'
import { windowTool } from './window-agent.mjs'

export async function runActions(config, notify, turnId) {
  const home = process.env.HOME
  const cwd = join(home, '潮汐镇')
  const record = join(home, 'observed.ndjson')
  const log = (data) => appendFileSync(record, JSON.stringify(data) + '\n')
  let id = turnId === 'local-review' ? 100 : 0
  const report = (type, data) => {
    const item = data.item
    if (item)
      log({
        type,
        id: item.id,
        kind: item.type,
        tool: item.tool,
        args: item.arguments,
        command: item.command,
        code: item.exitCode,
        status: item.status,
        changes: item.changes,
        // Test runner wall times vary. Keep the raw log separately and compare the verdict.
        output: item.command?.startsWith('node --test') ? undefined : item.aggregatedOutput
      })
    notify(type, data)
  }
  const begin = (event) => {
    const item = { id: 'action-' + ++id, ...event }
    report('item/started', { turnId, item: { ...item, status: 'inProgress' } })
    return (data) =>
      report('item/completed', { turnId, item: { ...item, status: 'completed', ...data } })
  }
  async function shell(command, ms = 0, commandActions = [], persistent = false) {
    const time = Date.now()
    const child = spawn('/bin/sh', ['-c', command], {
      cwd,
      env: { ...process.env, PATH: join(home, 'bin') + ':' + process.env.PATH }
    })
    const end = begin({
      type: 'commandExecution',
      cwd,
      command,
      commandActions,
      ...(persistent ? { source: 'unifiedExecStartup', processId: String(child.pid) } : {})
    })
    let aggregatedOutput = ''
    child.stdout.on('data', (bytes) => {
      aggregatedOutput += bytes
    })
    child.stderr.on('data', (bytes) => {
      aggregatedOutput += bytes
    })
    const exitCode = await new Promise((resolve, reject) => {
      child.on('error', reject)
      child.on('close', resolve)
    })
    const durationMs = Date.now() - time
    await delay(ms)
    end({ status: exitCode ? 'failed' : 'completed', exitCode, durationMs, aggregatedOutput })
    return { exitCode, aggregatedOutput }
  }
  const thought = async (ms) => {
    const done = begin({ type: 'reasoning', summary: [], content: [] })
    await delay(ms)
    done({})
  }
  const fetch = windowTool(config, report, turnId, true)
  if (existsSync(join(home, 'observe-look'))) {
    if (turnId === 'local-review') {
      await shell('echo 已进入下一轮')
      await delay(2150)
      return '上一轮的截图没有另存为文件。'
    }
    await shell('echo 开始记录画面')
    await delay(1900)
    await fetch.run({ record: 'start', x: 350, y: 465, width: 530, height: 348 })
    await delay(3600)
    const spot = await fetch.run({ x: 345, y: 110 })
    writeFileSync(join(home, 'point.png'), spot.bytes)
    writeFileSync(
      join(home, 'point-color'),
      Buffer.from(spot.meta.point.rgb).toString('hex').toUpperCase()
    )
    await delay(1200)
    const whole = await fetch.run({})
    writeFileSync(join(home, 'entire.png'), whole.bytes)
    await delay(900)
    const movie = await fetch.run({ record: 'stop' })
    writeFileSync(join(home, 'watch.webm'), readFileSync(movie.path))
    await delay(1000)
    return '查看记录期间仍能截图和录制。'
  }
  if (turnId === 'local-review') {
    await thought(1450)
    const history = begin({
      type: 'mcpToolCall',
      server: 'library',
      tool: 'search_history',
      arguments: { query: '桥头' }
    })
    const previous = readFileSync(record, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
      .find(
        (event) =>
          event.command?.startsWith('sed ') &&
          event.command.includes('渡口/README.md') &&
          event.output
      )
    assert(previous)
    await delay(750)
    history({
      result: {
        content: [{ type: 'text', text: previous.command + '\n' + previous.output.trim() }]
      }
    })
    await delay(3100)
    const probe = await shell("grep -n '桥头' 正文/上卷/末班船.md", 650)
    assert.equal(probe.exitCode, 0)
    assert(probe.aggregatedOutput.includes(previous.output.trim()))
    await delay(3150)
    return '上次读到的是「' + previous.output.trim() + '」现在正文里也是这一句。'
  }
  if (existsSync(join(home, 'tools-look'))) {
    const search = await shell("grep -n '找不到的灯光' 正文/上卷/末班船.md")
    assert.equal(search.exitCode, 1)
    assert.equal(search.aggregatedOutput, '')
    await delay(3100)
    const script =
      Array.from({ length: 15 }, (_, i) => 'count=' + i).join('\n') +
      '\necho 抄录完成，一共${count}行'
    const multi = await shell(script)
    assert.equal(multi.exitCode, 0)
    assert.match(multi.aggregatedOutput, /一共14行/)
    await delay(3250)
    const init = await shell('git init --quiet')
    assert.equal(init.exitCode, 0, init.aggregatedOutput)
    await delay(2800)
    const changes = await shell('git status --short --untracked-files=all')
    assert.equal(changes.exitCode, 0)
    await delay(2900)
    return '检索结束，已检查当前目录。'
  }
  if (existsSync(join(home, 'background-look'))) {
    await shell("sed -n '3p' 正文/上卷/末班船.md")
    await delay(3200)
    await shell("sed -n '5p' 设定/渡口/README.md")
    await delay(3200)
    const later = shell('sleep 8 && echo 后台工作已结束', 0, [], true)
    void later.then((result) => {
      assert.equal(result.exitCode, 0)
      writeFileSync(join(home, 'background-done'), result.aggregatedOutput)
    })
    await delay(2100)
    return '两份都看过了，命令还在后台执行。'
  }
  if (existsSync(join(home, 'late-look'))) {
    await Promise.all([
      shell('sleep 5.5 && echo 最晚收到的结果'),
      shell('sleep 0.8 && echo 最先收到的结果')
    ])
    return '两项命令都已退出。'
  }
  if (existsSync(join(home, 'burst-look'))) {
    // The app sees a slow process, asynchronous work with reverse finish order,
    // and consecutive temporary captures of a changing area. No presentation handshakes.
    await shell('sleep 3 && echo 慢任务已完成')
    await Promise.all([shell('sleep 0.6 && echo 先开始后完成'), shell('echo 先收到的结果')])
    const crop = { x: 250, y: 485, width: 620, height: 330 }
    const { bytes: first } = await fetch.run(crop)
    writeFileSync(join(home, 'burst-a.png'), first)
    await delay(930)
    const { bytes: second } = await fetch.run(crop)
    writeFileSync(join(home, 'burst-b.png'), second)
    await fetch.run({ x: 99999, y: 4 }, true)
    await shell('echo 全部结束')
    writeFileSync(join(home, 'burst-done'), 'ok')
    return '进程已经退出，临时截图没有保存到项目。'
  }
  await thought(2600)
  const probe = await shell("grep -n '桥头' 设定/渡口/README.md 正文/上卷/末班船.md")
  assert.match(probe.aggregatedOutput, /橘红色/)
  await delay(2950)
  await runFollow(report, turnId, () => delay(7200))
  await delay(6300)
  const command = await shell('wc -l 正文/上卷/末班船.md', 2200)
  assert.equal(command.exitCode, 0)
  await delay(2100)
  const result = await shell('node --test 校对.test.mjs')
  writeFileSync(join(home, 'checks.txt'), result.aggregatedOutput)
  assert.equal(result.exitCode, 0, result.aggregatedOutput)
  assert.match(result.aggregatedOutput, /正文和渡口设定的灯光一致/)
  await delay(3200)
  const capture = await fetch.run({ x: 266, y: 120, width: 624, height: 370, save: true })
  writeFileSync(join(home, 'look.png'), capture.bytes)
  await delay(3000)
  if (existsSync(join(home, 'long-look'))) {
    const full = await fetch.run({ save: true })
    writeFileSync(join(home, 'entire.png'), full.bytes)
    await delay(3100)
    const image = await fetch.run({ x: 525, y: 255, save: true })
    writeFileSync(join(home, 'point.png'), image.bytes)
    await delay(2700)
    const query = '末班船 渡口 灯光'
    const history = begin({
      type: 'mcpToolCall',
      server: 'library',
      tool: 'search_history',
      arguments: { query: '桥头' }
    })
    await delay(700)
    history({
      result: {
        content: [
          {
            type: 'text',
            text: '写作手记 · 渡口\n2026-12-27 13:15:43 手记\n桥头的灯在末班船靠岸时点亮。'
          }
        ]
      }
    })
    await delay(2500)
    const search = begin({ type: 'webSearch', query, action: null })
    await delay(580)
    search({
      action: { type: 'search', query },
      results: [
        {
          title: '渡口灯光与夜航 · 示例资料',
          url: 'https://tides.example/harbour',
          snippet: '本文为离线网页回放样本。灯光照亮渡口的方向。'
        },
        {
          title: '夜航信号 · 示例资料',
          url: 'https://tides.example/signals',
          snippet: '渡口的信号随船次变换。'
        }
      ]
    })
    await delay(2800)
    const visit = begin({ type: 'webSearch', query: '', action: null })
    await delay(480)
    visit({
      action: { type: 'openPage', url: 'https://tides.example/harbour' },
      results: [
        {
          title: '渡口灯光与夜航 · 示例资料',
          url: 'https://tides.example/harbour',
          text: '离线网页样本 · 暖色灯光照向水面，远处能看见岸上的灯影。'
        }
      ]
    })
    await delay(2700)
    const opaque = begin({
      type: 'mcpToolCall',
      server: 'reference',
      tool: 'compare_notes',
      arguments: {}
    })
    await delay(1750)
    opaque({
      result: { content: [{ type: 'text', text: '设定稿和正文的灯光一致，都是橘红色。' }] }
    })
    await delay(1860)
    const bad = await shell('cat 正文/上卷/旧稿.md')
    assert.notEqual(bad.exitCode, 0)
    await delay(2850)
    await fetch.run({ record: 'start', x: 266, y: 120, width: 624, height: 370 })
    await delay(3100)
    await fetch.run({ record: 'stop' })
    await delay(2800)
  }
  await thought(2100)
  const original = readFileSync(join(cwd, '正文/上卷/末班船.md'), 'utf8')
  assert.match(original, /橘红色的煤油灯/)
  writeFileSync(join(home, 'done-look'), original)
  return '已按渡口的设定，把桥头的灯改成橘红色的煤油灯。校对通过，其他文字未动。'
}
