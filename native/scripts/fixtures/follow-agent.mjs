/** Window tests issue real reads, one edit and a check in the disposable project only. */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export async function runFollow(notify, turnId, waitForWork) {
  let index = 0
  const story = existsSync(join(process.env.HOME, 'story'))
  const cwd = join(process.env.HOME, story ? '潮汐镇' : '诺文开发')
  const reading = existsSync(join(process.env.HOME, 'reading'))
  const path = reading ? '正文/上卷/末班船.md' : story ? '正文/上卷/末班船.txt' : '文案/中文/词条.ts'
  const first = reading ? '设定/渡口/README.md' : story ? '设定/地点/渡口.txt' : '界面/按钮/入口.ts'
  if (existsSync(join(process.env.HOME, 'files'))) {
    const support = join(process.env.HOME, 'Library/Application Support')
    const scratch = join(support, existsSync(join(support, 'Noven Source')) ? 'Noven Source' : 'Noven Desk', 'chat-scratch')
    const folders = existsSync(scratch)
      ? readdirSync(scratch).filter((name) => /^[0-9a-f]{32}$/.test(name))
      : []
    if (folders.length !== 1) return '未找到本次对话的临时目录。'
    const film = join(scratch, folders[0], '完整窗口实录.mp4')
    const sample = join(cwd, '文案/中文/样片.mp4')
    const gif = join(scratch, folders[0], '诺文实录-收窄正文只调第二张图.gif')
    const cover = join(scratch, folders[0], '封面.png')
    const audio = join(scratch, folders[0], '音频.wav')
    copyFileSync(join(process.env.HOME, '音频.wav'), audio)
    copyFileSync(join(process.env.HOME, '文稿插图.gif'), gif)
    copyFileSync(join(process.env.HOME, '封面.png'), cover)
    copyFileSync(sample, film)
    if(existsSync(join(process.env.HOME,'link-page')))return `[打开交互原型](<${join(cwd,'开发工作/原型/诺文23-项目与对话.html')}>)`
    return `[完整窗口实录](<${film}>) · [查看操作动图](<${gif}>) · [封面图片](<${cover}>) · [试听](<${audio}>)\n\n[查看入口](<${join(cwd, first)}>) · [项目样片](<${sample}>) · [第 315 行](<${join(cwd, path)}#L315C3>)`
  }
  const runCmd = async (command, action, ms = 30) => {
    const item = {
      id: 'cmd' + ++index,
      type: 'commandExecution',
      command,
      cwd,
      commandActions: action ? [action] : []
    }
    notify('item/started', { turnId, item: { ...item, status: 'inProgress' } })
    const result = spawnSync('/bin/sh', ['-c', command], { cwd, encoding: 'utf8' })
    await delay(ms)
    notify('item/completed', {
      turnId,
      item: {
        ...item,
        status: result.status ? 'failed' : 'completed',
        exitCode: result.status,
        durationMs: ms,
        aggregatedOutput: result.stdout + result.stderr
      }
    })
  }
  const sync = async (key) => {
    for (let i = 0; i < 650 && !existsSync(join(process.env.HOME, key)); i++) await delay(80)
    assert(existsSync(join(process.env.HOME, key)), key)
  }
  if (existsSync(join(process.env.HOME,'parallel'))) {
    const { readFile }=await import('node:fs/promises')
    const read=async path=>{
      const item={id:'cmd'+ ++index,type:'commandExecution',cwd,command:'cat '+path,
        commandActions:[{type:'read',path}]}
      notify('item/started',{turnId,item:{...item,status:'inProgress'}})
      const aggregatedOutput=await readFile(join(cwd,path),'utf8')
      await sync('together')
      notify('item/completed',{turnId,item:{...item,status:'completed',exitCode:0,aggregatedOutput}})
    }
    await Promise.all([read('潮汐.md'),read('航线.md')])
    await sync('merged')
  }
  if (existsSync(join(process.env.HOME, 'author'))) await sync('author-ready')
  if (!story) {
    await runCmd('grep -n createProject ' + first, {
      type: 'search',
      query: 'createProject',
      path: '界面/按钮'
    })
  }
  if (!existsSync(join(process.env.HOME, 'direct'))) {
    const needle = story ? '橘红色的煤油灯' : 'createProject:'
    const row = readFileSync(join(cwd, first), 'utf8').split('\n').findIndex(line => line.includes(needle)) + 1
    assert(row > 0, needle)
    await runCmd(`sed -n '${row}p' ` + first, { type: 'read', path: first })
    const pause = { id: 'pause', type: 'reasoning', summary: [], content: [] }
    notify('item/started', { turnId, item: pause })
    if(waitForWork)await waitForWork()
    else if (!existsSync(join(process.env.HOME, 'rapid'))) await sync('read-now')
    notify('item/completed', { turnId, item: pause })
  }
  if (!story) {
    const row=readFileSync(join(cwd, path),'utf8').split('\n').findIndex(text=>text.includes("'me.project.dialog.title':"))
    assert(row>1)
    await runCmd(`sed -n '${row-1},${row+4}p' ` + path, { type: 'read', path })
  }
  const before = readFileSync(join(cwd, path), 'utf8')
  const multiline = existsSync(join(process.env.HOME, 'multiline'))
  const blank = existsSync(join(process.env.HOME, 'blank-line'))
  let after = story
    ? before.replace('雪白的电灯', '橘红色的煤油灯')
    : multiline
    ? before.replace(
        "'me.project.dialog.title': '新建项目',\n  'me.project.dialog.name': '项目名称',",
        "'me.project.dialog.title': '新建作品',\n  'me.project.dialog.name': '作品名称',\n  'me.project.dialog.prompt': '给作品起个名字',"
      )
    : before.replace(
        "'me.project.dialog.title': '新建项目'",
        "'me.project.dialog.title': '新建作品'"
      )
  if (blank) {
    after = after.replace("  'me.project.dialog.direct'", "\n  'me.project.dialog.direct'")
  }
  async function writeChange(text) {
    assert.notEqual(readFileSync(join(cwd, path), 'utf8'), text)
    const revised = join(process.env.HOME, 'changed.ts')
    writeFileSync(revised, text)
    const delta = spawnSync('/usr/bin/diff', ['-U', '6', path, revised], { cwd, encoding: 'utf8' })
    assert.equal(delta.status, 1)
    assert.ok(delta.stdout.includes('@@'))
    const diff = delta.stdout.slice(delta.stdout.indexOf('@@'))
    const file = {
      id: 'edit' + ++index,
      type: 'fileChange',
      changes: [{ path, kind: { type: 'update' }, diff }]
    }
    notify('item/started', { turnId, item: { ...file, status: 'inProgress' } })
    await delay(160)
    writeFileSync(join(cwd, path), text)
    notify('item/completed', { turnId, item: { ...file, status: 'completed' } })
  }
  const sequence = story && existsSync(join(process.env.HOME, 'sequence'))
  if (sequence) after = after.replace('渡船向东驶去', '渡船向西驶去')
  await writeChange(after)
  if (sequence) {
    await writeChange(after.replace('橘红色的煤油灯', '暖黄色的煤油灯'))
    return '已修改灯光和船的方向，再把灯光改成了暖黄色。'
  }
  if (story) return '已把《末班船》里那盏雪白的电灯改成了橘红色的煤油灯。'
  await sync('test-now')
  await runCmd('grep -n "me.project.dialog.title" ' + path + ' | head -1', null, 300)
  await sync('done-now')
  if (multiline)
    return (
      '已在副本里改好作品标题和名称，加上填写提示。' + (blank ? '「创建方式」下面也留了一行。' : '')
    )
}
