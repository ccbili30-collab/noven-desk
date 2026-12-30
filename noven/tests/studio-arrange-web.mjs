/** A real desktop parent and canvas share the same room when the chat covers the board. */
import { checkPickedCover, checkTrialExit } from './studio-cover.mjs'
import { checkProblems } from './studio-problems.mjs'
import { checkIntent } from './studio-intent.mjs'
import { checkHandoff } from './studio-handoff.mjs'
import { checkTrial } from './studio-trial.mjs'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, readFile, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { launchTestBrowser } from './test-browser.mjs'
import { options, webFolder } from '../scripts/build-options.mjs'

const photoCase=process.argv.includes('--cover')
const paged = process.argv.includes('--paged')
const singlePage = paged || process.argv.includes('--page')
const wholeTheme=process.argv.includes('--theme')
const home = await realpath(await mkdtemp(join(tmpdir(), 'noven-hand-')))
const root = join(home, '潮汐')
const session = randomUUID()
const token = randomBytes(32).toString('hex')
const nativeStudio = randomBytes(64).toString('hex')
let picked = root
let browser,
  studio,
  grant,
  seq = 0
const errors = []
function call(name, args = {}, bearer = token) {
  return new Promise((resolve, reject) => {
    const req = request(
      studio.origin + '/api/noven-spatial-internal/mcp',
      {
        method: 'POST',
        headers: { authorization: 'Bearer ' + bearer, 'content-type': 'application/json' }
      },
      async (res) => {
        try {
          assert.equal(res.statusCode, 200)
          let data = ''
          res.setEncoding('utf8')
          for await (const chunk of res) data += chunk
          const { result } = JSON.parse(data)
          const text = result.content[0].text
          if (result.isError) throw new Error(name + ' · ' + text)
          resolve(JSON.parse(text))
        } catch (e) {
          reject(e)
        }
      }
    )
    req.on('error', reject)
    req.end(
      JSON.stringify({
        jsonrpc: '2.0',
        id: ++seq,
        method: 'tools/call',
        params: { name, arguments: args }
      })
    )
  })
}
async function cancelLastRead() {
  const result = await fetch(studio.origin + '/api/noven-spatial-internal/mcp', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({jsonrpc:'2.0',method:'notifications/cancelled',params:{requestId:seq}})
  })
  assert.equal(result.status, 202)
}
const look = (folder) => call('noven_canvas_get_state', { folder })
const arrange = (revision, ops) => call('noven_canvas_arrange', { revision, ops })
const disk = () => readFile(join(root, '.noven/spatial-layout.json'), 'utf8')
try {
  for (const key of Object.keys(process.env))
    if (/^(NOVEN_|DSH_|DEEPSEEK_|PI_)/.test(key)) delete process.env[key]
  Object.assign(process.env, {
    NOVEN_HOME: join(home, 'library'),
    NOVEN_PROJECTS_ROOT: join(home, 'projects'),
    NOVEN_DATA_ROOT: home
  })
  for (const folder of ['甲', '乙']) {
    await mkdir(join(root, folder), { recursive: true })
    await writeFile(join(root, folder, '海风.md'), folder)
  }
  await writeFile(join(root, '灯塔.md'), '灯火')
  const launcher = '#!/bin/sh\necho ready\n'
  await writeFile(join(root, '出海.command'), launcher, { mode: 0o755 })
  if(singlePage) {
    for (let i=1; i <= (paged ? 177 : 41); i++) await writeFile(join(root,'手稿'+i+'.md'),'第'+i+'篇')
  }
  if (paged) {
    for (let i=1; i<=180; i++) await writeFile(join(root, '甲', '附件'+i+'.md'), '甲')
  }
  if (process.argv.includes('--paper')) {
    const { createPages } = await import('./studio-paper.mjs')
    await createPages(root)
  }
  if(wholeTheme){
    await writeFile(join(root,'甲','.noven.json'),JSON.stringify({theme:{enabled:true,spokes:[]}}))
    await mkdir(join(root,'甲','港口'))
    for(const name of ['码头','潮位'])await writeFile(join(root,'甲','港口',name+'.md'),name)
  }
  if (photoCase) {
    await mkdir(join(root,'.noven'),{recursive:true})
    await writeFile(join(root,'.noven/spatial-layout.json'), JSON.stringify({
      'noven.sp3.faces':{'file-灯塔.md':{cover:'api/noven-spatial/media?projectDir='+encodeURIComponent(root)+'&file=abadface0000.png'}}
    }))
  }
  const outfile = join(home, 'dist/server.mjs')
  await symlink(join(import.meta.dirname, '../assets'), join(home, 'assets'), 'junction')
  await build({
    ...options,
    stdin: {
      resolveDir: join(import.meta.dirname, '../src/backend'),
      contents: [
        "export { startStudio } from './server.ts'",
        "export { inspectStudioAddress } from './studio-address.ts'"
      ].join('\n')
    },
    platform: 'node',
    splitting: false,
    external: ['trash', 'node-pty', 'electron'],
    outfile,
    logLevel: 'silent'
  })
  const { startStudio, inspectStudioAddress } = await import(pathToFileURL(outfile).href)
  studio = await startStudio({
    port: 0,
    web: webFolder,
    nativeStudio,
    acceptTools: (g) => {
      grant = g
    },
    pickDirectory: async () => picked,
    trashItem: async () => assert.fail('unexpected trash')
  })
  browser = await launchTestBrowser()
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(6500)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', response=>{
    if(response.status()>=400){
      const url=new URL(response.url())
      console.error(response.status(),response.request().method(),url.pathname,[...url.searchParams.keys()])
    }
  })
  page.on('console', (e) => {
    if (photoCase && e.location().url.includes('abadface0000.png') && /\b(?:404|403|503)\b/u.test(e.text())) return
    if (e.type() === 'error') errors.push(e.text())
  })
  const shell = join(home, 'shell.html')
  await writeFile(shell, '<!doctype html><body></body>')
  await page.goto(pathToFileURL(shell).href)
  await page.evaluate(
    ({ url, proof }) => {
      const host = document.createElement('iframe')
      host.style = 'position:fixed;inset:0;width:100%;height:100%;border:0'
      window.addEventListener('message', ({ data, source }) => {
        if (data?.kind !== 'noven-listening' || source !== host.contentWindow || window.room) return
        const channel = new MessageChannel()
        window.requests=[]
        window.room = channel.port1
        channel.port1.onmessage = ({ data }) => {
          if (data.kind === 'project') window.project = data.project
          if(['show','diagnose','write','settings','record'].includes(data.kind))window.requests.push(data)
          if (data.kind === 'trial') window.trial=data.trial
          if (data.kind === 'cue') window.cue = data.serial
        }
        source.postMessage({ kind: 'noven-room', proof }, new URL(url).origin, [channel.port2])
      })
      host.src = url
      document.body.appendChild(host)
    },
    { url: studio.url, proof: nativeStudio.slice(0, 64) }
  )
  const s = page.frameLocator('iframe')
  const c = s.frameLocator('iframe.nv-sp-frame')
  await s.locator('.nv-quick-open').click()
  await c.locator('article.sticker').first().waitFor()
  await page.waitForFunction(() => window.project?.directoryId)
  assert.equal(await page.evaluate(() => window.project.root), root)
  grant({ token, session, root })
  const post = (data) =>
    page.evaluate(
      ({ session, data }) => {
        const { root, directoryId } = window.project
        if (data.kind === 'view') {
          const host = document.querySelector('iframe')
          host.style.visibility = data.canvasExposed ? 'visible' : 'hidden'
          host.inert = !data.canvasExposed
        }
        window.room.postMessage({ root, directoryId, session, ...data })
      },
      { session, data }
    )
  const hand = (op) =>
    page.waitForResponse((r) => r.url().endsWith('/hand') && r.request().postDataJSON().op === op)
  const view = (boardTurn, canvasExposed) =>
    post({ kind: 'view', canvasExposed, boardTurn, message: 'draft-' + boardTurn, visible: true, compact: false })
  const begin = async (turn, exposed) => {
    const entered = hand('enter')
    await view(null, exposed)
    await post({ kind: 'submitted', message: 'draft-' + turn })
    await view(turn, exposed)
    await entered
  }
  const waitUntil = async (predicate) => {
    const deadline = Date.now() + 5500
    while (!(await predicate())) {
      if (Date.now() > deadline) throw new Error('排版未按时保存')
      await page.waitForTimeout(35)
    }
  }
  const tiles = c.locator('article.sticker:not(.morph-out)')
  if (process.argv.includes('--projects')) {
    const { checkProjects } = await import('./studio-projects.mjs')
    await checkProjects({page,s,c,root,home,originalSession:session,begin,look,arrange,grant,post,call,hand,waitUntil,pick:folder=>{picked=folder}})
    assert.deepEqual(errors, [])
  } else if (singlePage) {
    const { checkPage, checkPaged } = await import('./studio-page.mjs')
    if (paged) await checkPaged({begin,look,arrange,call,disk,page,cancelLastRead,c,root,waitUntil})
    else await checkPage({page,c,begin,look,call,arrange,disk,root,waitUntil})
    assert.deepEqual(errors, [])
  } else if (process.argv.includes('--flight')) {
    const { checkFlight } = await import('./studio-flight.mjs')
    await checkFlight({page, s, c, post, look, arrange, errors})
    assert.deepEqual(errors, [])
  } else if (process.argv.includes('--handoff')) {
    await checkHandoff({page,s,c,begin,look,arrange,disk,waitUntil,root})
    assert.deepEqual(errors, [])
  } else if (process.argv.includes('--paper')) {
    const { checkPages } = await import('./studio-paper.mjs')
    await checkPages({page, s, c, post, root, view, inspectStudioAddress})
    assert.deepEqual(errors, [])
  } else if(process.argv.includes('--intent')) {
    await checkIntent({page,c,root,view,post,hand,look,call,arrange,errors})
  } else if(photoCase){
    await checkPickedCover({page,s,c,disk,root})
    const exit={page,s,c,root,post,begin,look,call,waitUntil}
    await checkTrialExit(exit)
    const left=hand('leave')
    await view(null,true)
    await left
    await checkTrialExit(exit,true)
    assert.deepEqual(errors,[])
  } else if(wholeTheme){
    await c.locator('article[data-id="dir-甲"]').dblclick()
    await c.locator('article[data-id="file-甲/海风.md"]').waitFor()
    await begin('theme',true)
    const inspect=()=>call('noven_canvas_get_state',{theme:true})
    const first=await inspect()
    console.log(first.pages)
    assert.equal(first.pages.length,2)
    const changes=[
     {kind:'curate',cap:'dir-甲',cards:[{id:'file-甲/海风.md',title:'出航',art:'map',caption:'从这里出发'}]},
     {kind:'curate',cap:'dir-甲/港口',hideOthers:true,cards:[{id:'file-甲/港口/码头.md',title:'靠岸',art:'reading',caption:'靠岸指南'}]}
    ]
    await assert.rejects(arrange(first.revision,[changes[0],{kind:'hide',cap:'dir-乙',id:'file-乙/海风.md'}]))
    const one = await look()
    await assert.rejects(arrange(one.revision, changes), /deskScope/)
    assert.deepEqual((await inspect()).pages, first.pages)
    const here = await look()
    const local = await arrange(here.revision, [changes[0]])
    assert.deepEqual(local.pages.map(page => page.cap), ['dir-甲'])
    const localResult = await inspect()
    assert.deepEqual(localResult.pages.find(p=>p.cap==='dir-甲/港口'),first.pages.find(p=>p.cap==='dir-甲/港口'))
    await c.locator('#grid-board').focus()
    await page.keyboard.press('Meta+z')
    await waitUntil(async()=>!(await disk()).includes('出航'))
    assert.deepEqual((await inspect()).pages,first.pages)
    const fresh=await inspect()
    assert.ok(!JSON.stringify(fresh).includes('出航'))
    const done=await arrange(fresh.revision,changes)
    console.log(done.pages)
    assert.equal(done.status,'saved')
    assert.ok(done.items.some(e=>e.cap==='dir-甲' && e.title==='出航'))
    assert.ok(done.items.some(e=>e.cap==='dir-甲/港口' && e.title==='靠岸'))
    assert.ok(done.items.some(e=>e.cap==='dir-甲/港口' && e.id==='file-甲/港口/潮位.md' && e.hidden))
    assert.equal(done.items.length, done.total)
    const result=await inspect()
    assert.deepEqual(result.pages[0].hidden,['file-甲/港口/潮位.md'])
    assert.equal(result.pages[0].stickers[0].title,'靠岸')
    assert.ok((await disk()).includes('出航'))
    await c.locator('#grid-board').focus()
    await page.keyboard.press('Meta+z')
    await page.waitForTimeout(650)
    const undone=await inspect()
    assert.deepEqual(undone.pages,first.pages)
    const away=await arrange(undone.revision,[{kind:'hide',cap:'dir-甲/港口',id:'file-甲/港口/潮位.md'}])
    assert.ok(away.total>0 && away.items.some(item=>item.hidden && item.cap==='dir-甲/港口'))
    const held=await inspect()
    assert.equal(held.pages[0].hidden.length,1)
    await arrange(held.revision,[{kind:'restore',cap:'dir-甲/港口',id:'file-甲/港口/潮位.md'}])
    assert.equal((await inspect()).pages[0].stickers.length,2)
    assert.equal(await readFile(join(root,'甲','港口','潮位.md'),'utf8'),'潮位')
    assert.deepEqual(errors,[])
    console.log('跨页、拒绝越界、整批撤销、隐藏恢复通过')
  } else {
  await begin('covered',false)
  assert.equal((await look()).atSend.viewport,undefined)
  await post({kind:'bounds',rect:{x:0,y:0,width:1440,height:900},inset:0})
  await begin('under-chat',true)
  assert.equal((await look()).atSend.viewport,undefined)
  await post({kind:'bounds',rect:null,inset:0})
  await begin('t1', true)
  const a = await look('甲')
  assert.equal(a.atSend.kind, 'canvas')
  assert.ok(a.atSend.viewport.visible.length > 0)
  assert.ok(a.atSend.viewport.visible.every(t => t.width > 0 && t.height > 0 && a.canvas_layout.some(item => item.id === t.id)))
  console.log('甲目录 ·', a.entries.length, '项')
  await view('t1', false)
  await page.waitForTimeout(120)
  const b = await look('乙')
  assert.equal(a.revision, b.revision)
  assert.deepEqual(a.atSend, b.atSend)
  const ops = [a, b].map((state, i) => ({
    kind: 'portal',
    source: state.entries[0].source,
    col: 4 * i,
    row: 6,
    w: 4,
    h: 2
  }))
  const result = await arrange(b.revision, ops)
  assert.equal(result.status, 'saved')
  for (const state of [a, b]) {
    assert.ok(result.items.some((x) => x.link && x.path === state.folder + '/海风.md'))
    assert.ok(!(await disk()).includes(state.folder + '的海风'))
  }
  await view('t1', true)
  await c.locator('article.sticker').first().waitFor()
  assert.equal(await c.locator('[data-hand]').count(), 0)
  const carried = c.locator('article.sticker[data-hand]').first()
  const stop = async () => {
    const left = hand('leave')
    await view(null, true)
    await left
  }
  const undo = async () => {
    await c.locator('#grid-board').focus()
    await page.keyboard.press('Meta+z')
  }
  await waitUntil(async () => (await tiles.count()) === 6)
  await assert.rejects(arrange(b.revision, ops))
  const links = await look()
  const names = [a,b].map(state => ({
    kind: 'label',
    id: links.canvas_layout.find(t => t.link && t.path === state.folder + '/海风.md').id,
    title: state.folder + '的海风'
  }))
  assert.equal((await arrange(links.revision, names)).status, 'saved')
  for (const name of names) assert.ok((await disk()).includes(name.title))
  await stop()
  await undo()
  await waitUntil(async () => !(await disk()).includes('的海风') && (await tiles.count()) === 6)
  await undo()
  await waitUntil(async () => (await tiles.count()) === 4)
  console.log('跨目录摆放、后台保存、拒绝重放、读到链接后改名、分别撤销通过')
  const marker = 'file-灯塔.md'
  await begin('another-room', true)
  const homeDesk = await look()
  const lighthouse = c.locator('article[data-id="' + marker + '"]')
  const other = c.locator('article[data-id="file-甲/海风.md"]')
  await c.locator('article[data-id="dir-甲"]').dblclick()
  await other.waitFor()
  const again = await look()
  assert.equal(again.revision, homeDesk.revision)
  assert.equal(again.room, homeDesk.room)
  assert.equal(
    (await arrange(again.revision, [{ kind: 'label', id: marker, title: '航标灯' }])).status,
    'saved'
  )
  assert.ok((await disk()).includes('航标灯'))
  await other.waitFor()
  assert.equal(await c.locator('[data-hand]').count(), 0)
  await stop()
  await c.locator('#hall-id [data-action=back]').click()
  await lighthouse.getByText('航标灯', { exact: true }).first().waitFor()
  await undo()
  await waitUntil(async () => !(await disk()).includes('航标灯'))
  console.log('离开发话页后仍能读取、改名和回去撤销，未跳回或误改另一页')
  await checkTrial({page,s,c,begin,look,call,waitUntil,stop,post,undo,disk,marker,lighthouse})
  // Author continues writing in another room while the original page is being arranged.
  await begin('reading', true)
  const workPage = await look()
  await c.locator('article[data-id="dir-甲"]').dblclick()
  await other.dblclick()
  const manuscript = s.locator('.nv-sp-focus-panel')
  const editor = manuscript.locator('[contenteditable=true]').first()
  await editor.waitFor()
  await editor.click()
  await page.keyboard.press('End')
  const writing = arrange(workPage.revision, [{ kind: 'label', id: marker, title: '海岸灯' }])
  await page.keyboard.insertText('手边的稿子')
  await page.waitForTimeout(220)
  assert.equal(await c.locator('.nv-assistant-cursor,[data-hand]').count(), 0)
  assert.equal((await writing).status, 'saved')
  assert.equal(await editor.evaluate((node) => node.contains(document.activeElement)), true)
  assert.match(await editor.innerText(), /手边的稿子/)
  await stop()
  await manuscript.locator('[data-action=close]').first().click()
  await manuscript.waitFor({ state: 'detached' })
  await c.locator('#hall-id [data-action=back]').click()
  await lighthouse.getByText('海岸灯', { exact: true }).first().waitFor()
  await undo()
  await waitUntil(async () => !(await disk()).includes('海岸灯'))
  console.log('另页输入时，原页排版不夺走键盘和草稿')
  await c.locator('article[data-id="dir-乙"]').click()
  await s.locator('.nv-stree [data-entry-path="灯塔.md"] .nv-stree-main').click()
  await manuscript.waitFor()
  await begin('in-manuscript', true)
  const here = await look()
  assert.equal(here.selected, marker)
  assert.equal(here.atSend.path, '灯塔.md')
  assert.equal(here.atSend.viewport, undefined)
  const cover = { art: 'reading', caption: '为灯塔手稿配图' }
  assert.equal(
    (await arrange(here.revision, [{ kind: 'face', id: here.selected, ...cover }])).status,
    'saved'
  )
  const savedFaces = JSON.parse(await disk())['noven.sp3.faces']
  assert.deepEqual(savedFaces[marker].illustration, cover)
  assert.equal(savedFaces['dir-乙'], undefined)
  assert.ok(await manuscript.isVisible())
  await stop()
  await manuscript.locator('[data-action=close]').first().click()
  await manuscript.waitFor({ state: 'detached' })
  await undo()
  await waitUntil(async () => !(await disk()).includes(cover.caption))
  console.log('从树打开原稿后再发话，配图只改正在读的贴纸')

  await c.locator('#stage-wrap').evaluate((node) => node.scrollTo({ top: 0, behavior: 'instant' }))
  await page.waitForTimeout(180)
  const file = {
    fileId: await lighthouse.getAttribute('data-source-id'),
    mtime: Number((await stat(join(root, '灯塔.md'), { bigint: true })).mtimeNs) / 1e6,
    revision: 'original'
  }
  const step = {
    id: 'reading',
    paths: ['灯塔.md'],
    action: 'read',
    at: Date.now(),
    failed: false,
    originals: [{ id: 'reading', path: '灯塔.md', file }]
  }
  const report = (work) =>
    post({
      kind: 'activity',
      work: {
        turn: 'point',
        working: true,
        waiting: false,
        canStop: true,
        end: null,
        step: null,
        reply: '',
        edits: [],
        ...work
      }
    })
  const note = s.locator('.nv-work-whisper')
  const point = s.locator('.nv-work-presence > .nv-assistant-cursor')
  const capture = async (name) => {
    if (process.env.STUDIO_MOTION_SAMPLE)
      await page.screenshot({ path: join(process.env.STUDIO_MOTION_SAMPLE, name + '.png') })
  }
  await begin('point', true)
  await post({
    kind: 'view',
    boardTurn: 'point',
    canvasExposed: true,
    visible: false,
    compact: true
  })
  const stamp = Date.now()
  const recent = { id: 'command-a', action: 'search', outcome: 'completed', at: stamp }
  await report({ events: [recent] })
  const workChip = s.locator('.nv-native-work')
  await workChip.locator('[data-operation="search"][data-outcome="completed"]').waitFor()
  assert.match(await workChip.innerText(), /查找/)
  await report({ events: [{ ...recent, id: 'command-b', action: 'execute', outcome: 'failed' }] })
  await workChip.locator('[data-operation="execute"][data-outcome="failed"]').waitFor()
  assert.match(await workChip.innerText(), /失败/)
  await report({ step })
  await lighthouse.locator('.nv-work-mark').waitFor()
  await point.waitFor()
  assert.ok(await s.locator('.nv-native-work [data-action=stop]').isVisible())
  assert.equal(await lighthouse.getAttribute('data-work'), 'read')
  await page.waitForTimeout(260)
  await capture('read')
  const aside = { id: 'tidings', at: Date.now(), text: '我正看着灯塔。还没有修改。' }
  await report({ step, aside })
  await note.waitFor({ timeout: 1600 })
  assert.equal(await note.textContent(), aside.text)
  await page.keyboard.press('Shift')
  await note.waitFor({ state: 'detached', timeout: 1100 })
  await report({ step, aside })
  await report({ step, aside: { ...aside, id: 'old', at: 1 } })
  await page.waitForTimeout(85)
  assert.equal(await note.count(), 0)
  const earlierCue = await page.evaluate(() => window.cue)
  const nextAside = { id: 'type', at: Date.now(), text: '灯塔在这里。' }
  await report({ step, aside: nextAside })
  await note.waitFor({ timeout: 1600 })
  await post({ kind: 'yield', serial: earlierCue })
  await page.waitForTimeout(85)
  assert.equal(await note.textContent(), nextAside.text)
  const latestCue = await page.evaluate(() => window.cue)
  assert.ok(Number.isInteger(latestCue) && latestCue !== earlierCue)
  await post({ kind: 'yield', serial: latestCue })
  await note.waitFor({ state: 'detached', timeout: 1000 })
  await report({ step, aside: nextAside })
  await page.waitForTimeout(85)
  assert.equal(await note.count(), 0)
  await report({
    step: {
      ...step,
      id: 'review',
      action: 'write',
      proposals: [
        {
          path: '灯塔.md',
          lines: [
            { kind: 'del', text: '灯火' },
            { kind: 'add', text: '微光' }
          ]
        }
      ]
    }
  })
  await lighthouse.locator('.nv-work-fragment ins').waitFor()
  await page.waitForTimeout(240)
  await capture('propose')
  assert.equal(await readFile(join(root, '灯塔.md'), 'utf8'), '灯火')
  const answer = {
    working: false,
    canStop: false,
    reply: '**灯塔**里写的是“灯火”。第二句请到对话里看。'
  }
  await report(answer)
  await note.waitFor()
  assert.ok(!(await s.locator('.nv-native-work').isVisible()))
  assert.equal(await note.textContent(), '灯塔里写的是“灯火”。第二句请到对话里看。')
  assert.equal(await note.evaluate((el) => getComputedStyle(el).pointerEvents), 'auto')
  assert.equal(await point.evaluate((el) => getComputedStyle(el).pointerEvents), 'none')
  await page.waitForTimeout(270)
  await capture('answer')
  await note.click()
  await page.waitForFunction(() => window.requests.some(r=>r.kind==='show' && r.turn==='point'))
  await view(null, false)
  await note.waitFor({ state: 'detached' })
  await report(answer)
  await view(null, true)
  await report(answer)
  await page.waitForTimeout(90)
  assert.equal(await note.count(), 0)
  assert.equal(await point.count(), 0)
  await post({ kind: 'activity', work: null })
  await post({kind:'view',canvasExposed:true,visible:false,compact:true})
  await checkProblems({page,s,lighthouse,step,report:work=>report({...work,turn:'inspection'}),capture,disk})
  await post({kind:'activity',work:null})
  await begin('message', true)
  await post({kind:'view',canvasExposed:true,boardTurn:'message',visible:false,compact:true})
  const long =
    '我已经把「封面」重新排到第二排，原文件还在原地，接下来会在你的确认下继续整理其他资料并且核对全部贴纸。'
  await report({ turn: 'message', step, aside: { id: 'complete', at: Date.now(), text: long } })
  await note.waitFor()
  assert.equal(await note.textContent(), long)
  await page.keyboard.press('Shift')
  await note.waitFor({ state: 'detached' })
  await report({ turn: 'message', working: false, canStop: false, reply: long })
  await page.waitForTimeout(90)
  assert.equal(await note.count(), 0)
  await post({ kind: 'activity', work: null })
  // The last sentence can reach the canvas before the completion event.
  await begin('receipt', true)
  await post({kind:'view',canvasExposed:true,boardTurn:'receipt',visible:false,compact:true})
  await report({turn:'receipt',step,aside:{id:'last',at:Date.now(),text:answer.reply}})
  await note.waitFor()
  const sameBubble=await note.elementHandle()
  await report({...answer,turn:'receipt'})
  await page.waitForTimeout(450)
  assert.equal(await sameBubble.evaluate(el=>el.isConnected),true)
  await sameBubble.dispose()
  await post({kind:'activity',work:null})
  await begin('plain', true)
  await post({kind:'view',canvasExposed:true,boardTurn:'plain',visible:false,compact:false,edge:true})
  await post({kind:'bounds',rect:{x:1232,y:754,width:208,height:38},inset:0})
  await report({turn:'plain'})
  await report({turn:'plain',working:false,canStop:false,reply:'**第一句**在这里。第二句到侧边看。'})
  await note.waitFor({timeout:3500})
  assert.equal(await note.textContent(),'第一句在这里。第二句到侧边看。')
  const location=await note.boundingBox()
  assert(location && location.x>920 && location.y+location.height<=754)
  assert.equal(await s.locator('.nv-native-work').count(),0)
  await note.click()
  await page.waitForFunction(()=>window.requests.some(r=>r.kind==='show' && r.turn==='plain'))
  await post({kind:'activity',work:null})
  await post({kind:'bounds',rect:null,inset:0})
  // The first words may arrive before the composer has reported its geometry.
  await begin('stream',true)
  await post({kind:'view',canvasExposed:true,boardTurn:'stream',visible:false,compact:true})
  const speak=(id,text,extra={})=>report({turn:'stream',speech:{id,text,at:Date.now(),writing:true,clipped:false},...extra})
  await speak('one','请读[灯塔](https://example.org')
  await post({kind:'bounds',rect:{x:450,y:706,width:606,height:45},inset:0})
  const body=note.locator('.nv-work-words')
  await body.waitFor({timeout:2100})
  const original=await body.elementHandle()
  await speak('one','请读[灯塔](https://example.org',{events:[{...recent,id:'parallel',at:Date.now()+1}]})
  await page.waitForTimeout(60)
  assert(await original.evaluate(el=>el.isConnected))
  await body.evaluate(el=>{
    const i=el.textContent.indexOf('灯塔')
    const range=document.createRange()
    range.setStart(el.firstChild,i)
    range.setEnd(el.firstChild,i+2)
    document.getSelection().removeAllRanges()
    document.getSelection().addRange(range)
  })
  await speak('one','请读[灯塔](https://example.org)。继续。')
  await page.waitForTimeout(110)
  assert.equal(await body.evaluate(()=>document.getSelection().toString()),'灯塔')
  await body.evaluate(()=>document.getSelection().removeAllRanges())
  await waitUntil(async()=>await body.textContent()==='请读灯塔。继续。')
  assert(await original.evaluate(el=>el.isConnected))
  await original.dispose()
  await note.locator('[data-action=fold]').click()
  await speak('one','请读灯塔。继续。最后一段。')
  await page.waitForTimeout(85)
  assert.equal(await note.count(),0)
  await speak('two','下一条。')
  await body.waitFor()
  assert.equal(await body.textContent(),'下一条。')
  await speak('two','下一条。',{stopping:true})
  await note.waitFor({state:'detached'})
  await post({kind:'activity',work:null})
  await post({kind:'bounds',rect:null,inset:0})
  const instant={turn:'fast',message:'fast-draft',working:false,canStop:false,reply:'已找到。'}
  await post({kind:'submitted',message:'fast-draft'})
  await post({kind:'bounds',rect:{x:450,y:706,width:606,height:45},inset:0})
  await speak('fast','已找到。',{...instant,speech:{id:'fast',at:Date.now(),text:'已找到。',writing:false,clipped:false}})
  await note.waitFor({timeout:2200})
  assert.equal(await body.textContent(),'已找到。')
  await post({kind:'activity',work:null})
  await note.waitFor({state:'detached'})
  await report(instant)
  await page.waitForTimeout(90)
  assert.equal(await note.count(),0)
  await post({kind:'activity',work:null})
  await post({kind:'bounds',rect:null,inset:0})
  console.log('即刻完成只显示本次发送，历史回放不重弹')
  console.log('首段先到、继续输入、选中文字、收起不重弹、新消息和停止通过')
  await begin('stale', true)
  await post({kind:'view',canvasExposed:true,boardTurn:'stale',visible:false,compact:true})
  await report({ turn: 'stale', step })
  await point.waitFor()
  await page.waitForTimeout(1450)
  assert.equal(await point.locator('canvas:visible').count(), 1, '还在处理时保留主指针')
  const id = await lighthouse.getAttribute('data-source-id')
  await lighthouse.evaluate((el) => {
    el.dataset.sourceId = 'another-file'
  })
  await point.waitFor({ state: 'detached' })
  await report({ ...answer, turn: 'stale' })
  await page.waitForTimeout(130)
  assert.equal(await note.count(), 0)
  await lighthouse.evaluate((el, id) => {
    el.dataset.sourceId = id
  }, id)
  await stop()
  await post({ kind: 'activity', work: null })
  console.log('核对原件后指向，待改片段与短答只出现一次，离页不重播')
  // The integrity of a chat or a file operation cannot depend on a browser paint.
  await begin('no-engine', true)
  for (const selector of [s.locator('body'), c.locator('body')]) {
    await selector.evaluate((el) => {
      const host = el.ownerDocument.defaultView
      host.savedAnimation = host.Element.prototype.animate
      host.Element.prototype.animate = function (...args) {
        if (
          this.closest('.nv-work-presence,.sticker[data-hand],#grid-board > .nv-assistant-cursor')
        )
          throw new Error('motion unavailable')
        return host.savedAnimation.apply(this, args)
      }
    })
  }
  const fallback = await look('甲')
  assert.equal(
    (await arrange(fallback.revision, [{ kind: 'label', id: marker, title: '清水灯' }])).status,
    'saved'
  )
  assert.ok((await disk()).includes('清水灯'))
  await stop()
  for (const selector of [s.locator('body'), c.locator('body')]) {
    await selector.evaluate((el) => {
      const host = el.ownerDocument.defaultView
      host.Element.prototype.animate = host.savedAnimation
      delete host.savedAnimation
    })
  }
  await undo()
  await waitUntil(async () => !(await disk()).includes('清水灯'))
  console.log('动画引擎失效时仍能读取、写入和撤销')
  await begin('illustrate', true)
  const now = await look()
  const faces = [
    { kind: 'face', id: marker, art: 'reading', caption: '看航海记录 <i>日记</i>' },
    { kind: 'face', id: 'dir-甲', art: 'gallery', caption: '海边照片' },
    { kind: 'face', id: 'file-出海.command', art: 'desktop', caption: '打开桌面窗口' }
  ]
  const picture = c.locator('article[data-id="' + marker + '"] .nv-illustration')
  const applying = arrange(now.revision, faces)
  const reveal = lighthouse.locator('.nv-work-sheet')
  const pointer = c.locator('.nv-assistant-cursor')
  await reveal.waitFor()
  await pointer.waitFor()
  assert.equal(await pointer.evaluate((node) => getComputedStyle(node).pointerEvents), 'none')
  assert.equal(await reveal.locator('figcaption').textContent(), faces[0].caption)
  assert.equal(await lighthouse.locator('.nv-work-finish').count(), 0)
  assert.ok(
    await reveal.evaluate((node) =>
      node
        .getAnimations()
        .some((a) => a.effect?.getKeyframes().some((f) => f.clipPath?.startsWith('circle(')))
    )
  )
  await page.waitForTimeout(290)
  assert.equal(await pointer.locator('canvas:visible').count(), 3, '三张直接换图的贴纸各有一只指针')
  assert.equal(await pointer.locator('i').count(), 0)
  await capture('reveal')
  const applied = await applying
  await reveal.waitFor({ state: 'detached' })
  await pointer.waitFor({ state: 'detached' })
  assert.equal(applied.status, 'saved')
  await point.waitFor()
  assert.equal(await point.locator('canvas:visible').count(), 1, '多张保存后留下一只主指针')
  assert.equal(
    applied.items.find((item) => item.id === marker).illustration.caption,
    faces[0].caption
  )
  await picture.waitFor()
  const finish = lighthouse.locator('[data-finish=face]')
  assert.equal(await finish.count(), 1, '保存后余光由真实贴纸接住')
  assert.ok(await finish.evaluate(el => el.inert && getComputedStyle(el).pointerEvents === 'none' &&
    el.getAnimations({subtree:true}).length === 2))
  await capture('illustrated')
  await finish.waitFor({state:'detached',timeout:3500})
  assert.equal(await picture.locator('figcaption').textContent(), faces[0].caption)
  assert.equal(await picture.locator('figcaption i,iframe,script').count(), 0)
  const current = await look()
  assert.equal(current.canvas_layout.find((t) => t.id === 'dir-甲').illustration.art, 'gallery')
  assert.deepEqual(
    current.canvas_layout.map(({ illustration, ...tile }) => tile),
    now.canvas_layout
  )
  await stop()
  const action = c.locator('article[data-face=desktop]')
  await action.locator('button[data-action=runFile]').click()
  await s.getByRole('button', { name: '确认运行' }).waitFor()
  await s.getByRole('button', { name: '取消', exact: true }).click()
  assert.equal(await readFile(join(root, '出海.command'), 'utf8'), launcher)
  await begin('illustrate-again', true)
  const repainted = faces.map((face) => ({ ...face, caption: '第二版' + face.caption }))
  const captions = arrange((await look()).revision, repainted)
  await carried.waitFor()
  const captionOnly = await reveal.count()
  const captionMotion = await picture
    .locator('figcaption')
    .first()
    .evaluate((node) => node.getAnimations({ subtree: true }).length)
  assert.equal((await captions).status, 'saved')
  assert.equal(captionOnly, 0, '只改说明时不重揭整张插画')
  assert.ok(captionMotion > 0)
  assert.equal(await finish.count(),0)
  assert.ok(await picture.locator('figcaption').evaluate(el=>el.getAnimations().some(a=>
    a.effect.getKeyframes().some(frame=>frame.backgroundColor))), '文字变更只在对应行留下短暂高亮')
  await waitUntil(
    async () => (await picture.locator('figcaption').textContent()) === repainted[0].caption
  )
  await stop()
  await action.click({ button: 'right' })
  await s.getByText('贴纸外观', { exact: true }).click()
  await s.getByText('恢复原卡面', { exact: true }).click()
  await action.waitFor({ state: 'detached' })
  await waitUntil(async () => !(await disk()).includes('打开桌面窗口'))
  await undo()
  await waitUntil(
    async () =>
      !(await disk()).includes('第二版') &&
      (await picture.locator('figcaption').textContent()) === faces[0].caption
  )
  assert.equal(await action.count(), 0)
  await undo()
  await waitUntil(async () => !(await disk()).includes('海边照片') && !(await picture.count()))
  console.log('图文卡面保持原位、纯文本、重读和整批撤销通过')
  const rename = (title) => ({ kind: 'label', id: marker, title })
  const move = (title) => [{ kind: 'place', id: marker, col: 5, row: 5, w: 4, h: 3 }, rename(title)]
  await begin('settings', true)
  await s.locator('.nv-side-foot [data-action=settings]').click()
  // The desktop owns preferences. Only its project-specific action should mount the design sheet.
  await page.waitForFunction(()=>window.requests.some(r=>r.kind==='settings' && r.pane==='general'))
  assert.equal(await s.locator('.nv-window-settings').count(),0)
  await post({kind:'project-design',directoryId:'not-the-open-project'})
  await page.waitForTimeout(75)
  assert.equal(await s.locator('.nv-window-settings').count(),0)
  await post({kind:'project-design'})
  await s.locator('.nv-window-settings').waitFor()
  assert.equal(await s.locator('.nv-window-settings .nv-window-tabs').count(),0)
  const whileOpen = await look('甲')
  await page.keyboard.press('Escape')
  await s.locator('.nv-window-settings').waitFor({ state: 'hidden' })
  assert.equal((await look('乙')).revision, whileOpen.revision)
  await stop()
  await begin('t2', false)
  const [p, q] = await Promise.all([look('甲'), look('乙')])
  assert.equal(p.revision, q.revision)
  assert.equal((await arrange(p.revision, [rename('雾灯')])).status, 'saved')
  assert.ok((await disk()).includes('雾灯'))
  await stop()
  await c.getByText('雾灯', { exact: true }).first().waitFor()
  const card = c.locator('[data-id="file-灯塔.md"]').first()
  await begin('behind-input', true)
  await post({ kind: 'bounds', rect: { x: 0, y: 0, width: 1440, height: 900 } })
  const behind = arrange((await look()).revision, [rename('被挡住的灯')])
  await page.waitForTimeout(250)
  assert.equal(await c.locator('[data-hand],.nv-assistant-cursor').count(), 0)
  assert.equal((await behind).status, 'saved')
  assert.equal(await c.locator('.nv-work-finish').count(),0)
  await post({ kind: 'bounds', rect: null })
  await stop()
  await card.getByText('被挡住的灯', { exact: true }).first().waitFor()
  assert.equal(await pointer.count(), 0)
  await undo()
  await waitUntil(async () => !(await disk()).includes('被挡住的灯'))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await begin('still', true)
  const quiet = arrange((await look()).revision, [rename('书桌灯')])
  await carried.waitFor()
  assert.equal(await pointer.count(), 0)
  assert.equal(
    await carried.evaluate(
      (node) => node.getAnimations().filter((a) => a.constructor.name === 'Animation').length
    ),
    0
  )
  assert.equal((await quiet).status, 'saved')
  assert.equal(await c.locator('.nv-work-finish').count(),0)
  assert.equal(await card.locator('.st-title').first().evaluate(node=>node.getAnimations().length),0)
  await stop()
  await undo()
  await waitUntil(async () => !(await disk()).includes('书桌灯'))
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await c.locator('#stage-wrap').evaluate((node) => node.scrollTo({ top: 0, behavior: 'instant' }))
  await begin('travel', true)
  const travel = arrange((await look()).revision, [{ kind: 'move', id: marker, col: 0, row: 4 }])
  await carried.waitFor()
  const elasticity = await card.evaluate((node) =>
    node
      .getAnimations()
      .some((a) =>
        a.effect
          ?.getKeyframes()
          .some((f) => f.transform?.includes('rotate(') && /scale\(1\.0[23]/.test(f.transform))
      )
  )
  const inFlight = await pointer.evaluate(async el=>{
    const samples=[]
    const motion=el.getAnimations()[0]
    while(el.isConnected && motion?.currentTime < 425 && samples.length<36){
      await new Promise(resolve=>el.ownerDocument.defaultView.requestAnimationFrame(resolve))
      const tip=el.querySelector('canvas')
      if(tip) samples.push(Math.max(tip.offsetWidth,tip.offsetHeight))
    }
    return samples
  })
  assert.ok(inFlight.some(size=>size>55),'快速移位时应绘制跨过握点的残影')
  await capture('flight')
  assert.equal((await travel).status, 'saved')
  assert.ok(elasticity, '横移需能看到方向拉伸')
  await stop()
  await undo()
  await waitUntil(async () => !(await disk()).includes('"row":4'))
  console.log('遮挡、减少动态和真实移位弹性通过')
  await begin('frozen-view', true)
  const frozenDesk = await look()
  const input = await c.locator('#stage-wrap').evaluate((el) => el.scrollTop)
  const placing = arrange(frozenDesk.revision, move('望海')).catch((error) => error)
  await carried.waitFor()
  const frozen = await carried.evaluate((el) => {
    const motions = el.getAnimations().filter((a) => a.effect.getTiming().iterations === 1)
    for (const animation of motions) animation.pause()
    return motions.length
  })
  assert.ok(frozen > 0)
  const stage = c.locator('#stage-wrap')
  async function clickBlankGrid() {
    // The add button is placed on hover. Confirm the target after its frame, before pressing.
    const spaces = await stage.evaluate((el) => {
      const { left, top, width, height } = el.getBoundingClientRect()
      const points = []
      for (let y = height - 64; y > 56; y -= 31)
        for (let x = width - 60; x > 40; x -= 29) {
          const hit = el.ownerDocument.elementFromPoint(left + x, top + y)
          if (hit?.id === 'grid-board') points.push({ x, y })
        }
      return points
    })
    for (const position of spaces) {
      await stage.hover({ position })
      const blank = await stage.evaluate(async (el, { x, y }) => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        const { left, top } = el.getBoundingClientRect()
        return el.ownerDocument.elementFromPoint(left + x, top + y)?.id === 'grid-board'
      }, position)
      if (!blank) continue
      await stage.click({ position })
      assert.equal(await c.locator('article.sticker.is-selected').count(), 0)
      assert.equal(await page.locator('.nv-create-entry').count(), 0)
      return
    }
    assert.fail('未找到可取消选中的画布空白处')
  }
  await clickBlankGrid()
  await waitUntil(async () => (await disk()).includes('望海'))
  assert.equal((await placing).status, 'saved')
  assert.equal(await c.locator('#stage-wrap').evaluate((el) => el.scrollTop), input)
  await stop()
  await undo()
  await waitUntil(async () => !(await disk()).includes('望海'))
  console.log('动画时钟暂停、点空白，真实摆放仍完成，没有追着目标滚动')
  await begin('scroll', true)
  const scrolling = arrange((await look()).revision, move('晚潮'))
  await carried.waitFor()
  await stage.evaluate((el) => el.scrollBy({ top: 45, behavior: 'instant' }))
  const scrolled = await stage.evaluate((el) => el.scrollTop)
  assert.ok(scrolled > input, '工程样例需要留有可滚动的画布')
  await carried.waitFor({ state: 'detached' })
  assert.equal((await scrolling).status, 'saved')
  await page.waitForTimeout(160)
  assert.equal(await stage.evaluate((el) => el.scrollTop), scrolled)
  await stage.evaluate((el) => el.scrollTo({ top: 0, behavior: 'instant' }))
  await stop()
  await undo()
  await waitUntil(async () => !(await disk()).includes('晚潮'))

  await begin('t3', true)
  const first = await look()
  const moving = arrange(first.revision, move('海边灯塔'))
  await carried.waitFor()
  await pointer.waitFor()
  const contact = await card.evaluate(async (paper) => {
    const cursor = paper.ownerDocument.querySelector('#grid-board > .nv-assistant-cursor')
    const view = paper.ownerDocument.defaultView
    const samples = []
    for (let i = 0; i < 32 && cursor?.isConnected; i++) {
      await new Promise((resolve) => view.requestAnimationFrame(resolve))
      const motion = cursor.getAnimations()[0]
      const t = motion?.effect.getComputedTiming().progress
      if (t == null || t < 0.31) continue
      if (t > 0.62) break
      const r = paper.getBoundingClientRect()
      const surface = cursor.offsetParent.getBoundingClientRect()
      const origin = new view.DOMPoint(paper.offsetWidth / 2 - 5, paper.offsetHeight / 2 - 5)
      const grip = origin.matrixTransform(
        new view.DOMMatrix(view.getComputedStyle(paper).transform)
      )
      const dx = r.x + r.width / 2 + grip.x - (surface.left + cursor.offsetLeft + 3)
      const dy = r.y + r.height / 2 + grip.y - (surface.top + cursor.offsetTop + 3)
      samples.push(Math.round(Math.hypot(dx, dy) * 10) / 10)
    }
    return samples
  })
  console.log('调整大小时的接触偏差（像素）', contact)
  await capture('transport')
  assert.ok(contact.length && Math.max(...contact) < 4, '调整大小的指针应留在贴纸的右下角')
  await view('t3', false)
  assert.equal((await moving).status, 'saved')
  assert.ok((await disk()).includes('海边灯塔'))
  await stop()
  await c.getByText('海边灯塔', { exact: true }).first().waitFor()
  assert.equal(await c.locator('[data-hand]').count(), 0)
  await undo()
  await waitUntil(async () => !(await disk()).includes('海边灯塔'))
  await c.getByText('雾灯', { exact: true }).first().waitFor()
  console.log('从展开对话发起、拖到一半展开、回到画布后撤销通过')
  // The modifier arrives at the canvas before the OS handles the app switch.
  await begin('app-switch', true)
  await c.locator('#grid-board').focus()
  const switching = arrange((await look()).revision, move('归航'))
  const finished = switching.catch((error) => error)
  await Promise.race([
    carried.waitFor(),
    finished.then((value) => {
      throw new Error('未等到拖动 · ' + String(value))
    })
  ])
  await page.keyboard.press('Meta')
  const studioFrame = await (await page.locator('iframe').elementHandle()).contentFrame()
  await studioFrame.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  assert.equal((await finished).status, 'saved', String(await finished))
  console.log('切换后已落定')
  assert.ok((await disk()).includes('归航'))
  await stop()
  await begin('hidden', true)
  const hidden = await look()
  assert.equal((await arrange(hidden.revision, [rename('薄雾')])).status, 'saved')
  await studioFrame.evaluate(() => {
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await stop()
  await c.getByText('薄雾', { exact: true }).first().waitFor()
  await begin('toggle', true)
  const toggling = arrange((await look()).revision, [
    { kind: 'move', id: marker, col: 0, row: 1 },
    rename('灯影')
  ])
  const toggled = toggling.catch((error) => error)
  await carried.waitFor()
  await s.locator('[data-action="conversationDesk"]').click()
  assert.equal((await toggled).status, 'saved', String(await toggled))
  await stop()
  await c.getByText('灯影', { exact: true }).first().waitFor()
  console.log('切应用、后台发话、打开会话库不打断整理通过')
  await begin('browse-away', true)
  const idle = await c.locator('[data-id="dir-乙"]').first().boundingBox()
  await page.mouse.move(idle.x + idle.width / 2, idle.y + idle.height / 2)
  await page.mouse.down()
  try {
    assert.ok((await look()).revision)
  } finally {
    await page.mouse.up()
  }
  const elsewhere = arrange((await look()).revision, [rename('远方灯影')])
  await carried.waitFor()
  await c.locator('article[data-id="dir-甲"]').dblclick()
  await other.waitFor()
  await c.locator('#grid-board').focus()
  await page.keyboard.press('Escape')
  assert.equal((await elsewhere).status, 'saved')
  await other.waitFor()
  await stop()
  await c.locator('#hall-id [data-action=back]').click()
  await lighthouse.getByText('远方灯影', { exact: true }).first().waitFor()
  await undo()
  await waitUntil(async () => !(await disk()).includes('远方灯影'))
  for (const action of ['stop', 'takeover', 'after-resize', 'from-covered']) {
    console.log('接手检查', action)
    // Start each attempt without the previous selection. Two quick presses on the same paper
    // are a real double-click and open the document in front of the next attempt.
    await clickBlankGrid()
    assert.equal(await manuscript.count(), 0)
    await begin(action, true)
    const state = await look()
    const before = await disk()
    if (action === 'from-covered') {
      await view(action, false)
      await page.waitForTimeout(50)
    }
    const denied = assert.rejects(arrange(state.revision, move('不应落盘')))
    if (action === 'from-covered') {
      await page.waitForTimeout(180)
      await view(action, true)
      await card.waitFor()
    } else await carried.waitFor()
    if (action === 'after-resize') {
      await page.setViewportSize({ width: 1400, height: 880 })
      await carried.waitFor({ state: 'detached' })
    }
    if (action === 'stop') {
      await stop()
    } else {
      const left = hand('leave')
      if (action === 'from-covered') await card.click()
      else {
        const box = await card.boundingBox()
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      }
      await left
    }
    await denied
    await carried.waitFor({ state: 'detached' })
    await assert.rejects(look())
    await page.waitForTimeout(300)
    assert.equal(await disk(), before)
  }
  // Revoke after the browser took the job and prepared its layout, before the server receives the write.
  const beforeRevocation = await disk()
  const pending = Promise.withResolvers()
  await page.route('**/api/noven-doc?*', async (route) => {
    const req = route.request()
    if (req.method() !== 'POST' || !req.postData()?.includes('不可落盘')) return route.continue()
    const cookie = (await page.context().cookies())
      .map(({ name, value }) => name + '=' + value)
      .join('; ')
    assert.ok(cookie)
    grant({ token: randomBytes(32).toString('hex'), session, root })
    // Force delivery even if the client's cancellation already arrived.
    const res = await fetch(req.url(), {
      method: 'POST',
      headers: { cookie, origin: studio.origin, 'content-type': 'application/json' },
      body: req.postData()
    })
    pending.resolve(res.status)
    await route.fulfill({ status: 200, json: { ok: false } })
  })
  await begin('revoke', false)
  const revoked = (await look()).revision
  await assert.rejects(arrange(revoked, [rename('不可落盘')]))
  assert.equal(await pending.promise, 403)
  await view(null, true)
  await page.waitForTimeout(280)
  assert.equal(await disk(), beforeRevocation)
  assert.equal(await c.getByText('不可落盘', { exact: true }).count(), 0)
  await undo()
  await waitUntil(async () => (await disk()).includes('薄雾') && !(await disk()).includes('灯影'))
  assert.equal(await readFile(join(root, '灯塔.md'), 'utf8'), '灯火')
  assert.equal(await readFile(join(root, '甲', '海风.md'), 'utf8'), '甲手边的稿子')
  assert.equal(await readFile(join(root, '乙', '海风.md'), 'utf8'), '乙')
  assert.deepEqual(errors, [])
  console.log('studio-arrange-web: 停止、接手与原件检查通过')
  }
} finally {
  if (errors.length) console.error(errors)
  await browser?.close()
  await studio?.close()
  await rm(home, { recursive: true, force: true })
}
