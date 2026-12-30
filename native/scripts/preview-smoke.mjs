/** Acceptance in a separate user directory. The fixture sends only real tools/call requests. */
import {
  copyFileSync,
  mkdirSync,
  existsSync,
  readFileSync,
  writeFileSync,
  renameSync
} from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { build, previousVersion, repairing, prefix } from './preview-build-smoke.mjs'
import { recordWindow } from './record-window.mjs'
import { checkGame } from './preview-game-smoke.mjs'
import { prepareVideo } from './file-links-smoke.mjs'

const self = process.argv.includes('--self-run')
export function preparePreview(project) {
  if(process.argv.includes('--follow-bench'))copyFileSync(process.env.NOVEN_TEST_PROTOTYPE,join(project,'对话原型.html'))
  if (self) {
    const src = fileURLToPath(new URL('../../noven/', import.meta.url))
    const root = join(project, prefix)
    mkdirSync(root, { recursive: true })
    for (const name of [
      'assets',
      'licenses',
      'src',
      'scripts',
      'showroom',
      'package.json',
      'package-lock.json',
      'tsconfig.json',
      'node_modules'
    ])
      execFileSync('/bin/cp', ['-cR', join(src, name), root])
    previousVersion(project)
    return
  }
  copyFileSync(new URL('../示例/风筝邮局.html', import.meta.url), join(project, '风筝邮局.html'))
  if (process.argv.includes('--preview-still')) {
    writeFileSync(join(project, '信号灯.html'), '<!doctype html><meta charset=utf-8><title>停</title><style>body{margin:0;background:#de3010}button{font-size:18px;margin:15px}</style><button onclick="setTimeout(()=>{document.title=this.textContent=\'通\';document.body.style.backgroundColor=\'#2020ee\'},380)">点亮</button>')
  }
  if(process.argv.includes('--preview-retain')) {
    writeFileSync(join(project, '校对.md'), '给远方的留言')
    writeFileSync(join(project, '画面.test.cjs'), "require('node:assert').match(require('node:fs').readFileSync('风筝邮局.html','utf8'), /给远方的留言/)")
  }
  if(process.argv.includes('--preview-detail')){
    writeFileSync(join(project,'颗粒画.html'), `<!doctype html><meta charset="utf-8"><title>未动</title>
      <style>*{margin:0}button{position:fixed;right:15px;bottom:18px;min-height:50px;min-width:140px}canvas{width:100vw;height:100vh;display:block}</style>
      <canvas></canvas><button onclick="document.title=this.textContent='已定位'">看这里</button>
      <script>
      const canvas=document.querySelector('canvas')
      const ctx=canvas.getContext('2d')
      const paint=()=>{
        canvas.width=innerWidth
        canvas.height=innerHeight
        const image=ctx.createImageData(innerWidth,innerHeight)
        const pixels=new Uint32Array(image.data.buffer)
        let x=17
        for(let i=0;i<pixels.length;i++){
          x=(Math.imul(x,1664525)+1013904223)>>>0
          pixels[i]=0xff000000|x>>>8
        }
        ctx.putImageData(image,0,0)
      }
      window.addEventListener('resize',paint)
      paint()
      </script>`)
  }
  prepareVideo(project)
  renameSync(join(project, '文案/中文/样片.mp4'), join(project, '飞往湖心岛.mp4'))
}
function channel(home) {
  let order = 0
  return async (input, fail = false) => {
    const id = ++order
    const ready = join(home, 'preview-answer-' + id)
    writeFileSync(join(home, 'question'), JSON.stringify(input))
    renameSync(join(home, 'question'), join(home, 'preview-ask-' + id))
    if (input.done) return
    const until = Date.now() + 80000
    const failure = join(home, 'check-failure')
    while (!existsSync(ready)) {
      if (existsSync(failure)) throw Error(readFileSync(failure, 'utf8'))
      if (Date.now() > until) throw Error('未收到回复 ' + input.action)
      await delay(60)
    }
    const result = JSON.parse(readFileSync(ready, 'utf8'))
    if (input.action === 'reference') return assert.equal(result.reference, input.task)
    const [text, image] = result.content
    console.log(
      '操作',
      id,
      input.action,
      !!result.isError ? '未执行' : '完成',
      text.text.slice(0, 124)
    )
    assert.equal(!!result.isError, fail, text.text.slice(0, 250))
    if (fail) {
      assert(!image)
      return text.text
    }
    const meta = JSON.parse(text.text)
    if (!['list', 'close'].includes(input.action)) {
      assert.equal(image.type, 'image')
      assert.equal(image.mimeType, 'image/jpeg')
      if (process.env.NOVEN_CAPTURE_DIR)
        writeFileSync(
          join(process.env.NOVEN_CAPTURE_DIR, '收到-' + id + '.jpg'),
          Buffer.from(image.data, 'base64')
        )
    }
    return { ...meta, image: image?.data }
  }
}
async function checkRemoval({ project, page, studio, instance, save }) {
  const windows = () =>
    instance.evaluate(
      ({ webContents }) =>
        webContents.getAllWebContents().filter((w) =>
          w.getURL().startsWith('https://preview.noven.invalid/')
        ).length
    )
  const deck = page.locator('[data-preview-deck]:visible')
  if (!(await deck.count())) await page.locator('[data-preview-trigger]:visible').first().click()
  if (!(await page.locator('[data-preview-picker]:visible').count()))
    await deck.getByRole('button', { name: '打开作品' }).first().click({ timeout: 4200 })
  await page.locator('[data-preview-picker]').getByRole('button', { name: '风筝邮局.html' }).click()
  await deck.locator('[data-preview-input]').waitFor({ timeout: 4900 })
  const count = await windows()
  assert.equal(count, 1)
  await deck.getByRole('button', { name: '收起运行画面' }).click()
  await studio.getByRole('button',{name:'筛选与排列',exact:true}).click()
  await studio.getByRole('menuitem',{name:'项目与历史',exact:true}).click()
  const projectCard = studio
    .locator('#root .nv-mehome .nv-me-libbox')
    .filter({ hasText: '诺文开发' })
  const more = projectCard.getByRole('button', { name: '更多' })
  await more.click({ timeout: 5100 })
  const menu = studio.getByRole('menu')
  await menu.getByRole('menuitem', { name: /从侧栏移出/ }).waitFor()
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  assert.equal(await windows(), 1)
  await more.click()
  await save('移除测试项目前')
  await menu.getByRole('menuitem', { name: /从侧栏移出/ }).click()
  await projectCard.waitFor({ state: 'hidden', timeout: 4100 })
  for (let i = 0; i < 30 && (await windows()); i++) await delay(80)
  assert.equal(await windows(), 0)
  assert(existsSync(join(project, '风筝邮局.html')))
  console.log('取消移除保留原窗口，从侧栏移出后试用窗口已关闭且原文件仍在')
}
export async function checkPreview({
  home,
  project,
  page,
  instance,
  studio,
  editor,
  save,
  provider,
  earlyRecording
}) {
  copyFileSync(
    new URL('./fixtures/preview-agent.mjs', import.meta.url),
    join(home, 'preview-agent.mjs')
  )
  writeFileSync(join(home, 'preview-check'), project)
  const call = provider?.preview?.reply ?? channel(home)
  const stop =
    earlyRecording ??
    (process.env.NOVEN_RECORD_WINDOW
      ? await recordWindow(page, process.env.NOVEN_RECORD_WINDOW)
      : null)
  try {
    await save('打开前')
    await editor.click()
    const manual = process.argv.includes('--preview-author')
    const grid = process.argv.includes('--preview-grid')
    const movie = process.argv.includes('--preview-movie')
    const interactive = process.argv.includes('--by-sight')
    await page.keyboard.insertText(
      process.argv.includes('--follow-bench') ? '打开对话原型，拖动侧栏，再试试在对话里输入中文。' : interactive
        ? self
          ? '编译另一个诺文。在里面新建一个项目，以风筝邮局为背景设计一个角色，写下姓名和台词。关掉档案再打开，检查有没有保存。'
          : '打开风筝邮局，给未来的我写一句话，把信送到岛上。再看录像，比一比里面写的是什么。'
        : movie
          ? '一起看飞往湖心岛这段录像。我来暂停，你接着看。'
        : grid
          ? '一起检查四个运行画面。试一份损坏的视频和图片，再打开两次游戏核对相互独立。'
          : manual
            ? self
              ? '等我把编译好的试用窗口交给你，再检查一下新建项目入口。'
              : '接着我写好的留言，放飞风筝。'
            : repairing
              ? '编译另一个诺文，看看试用窗口的新建项目。修好后用小满的角色档案试试保存。'
              : self
                ? '在画布上编译并试用另一个诺文。'
                : '一起打开风筝邮局和视频。写句话，放飞风筝，和我一起把信送到岛上。'
    )
    await page.locator('[data-studio-key]:visible').last().click()
    if (interactive)
      return await (
        await import('./fixtures/preview-hands-on.mjs')
      ).tryBySight({ call, save, page, home, self })
    if(process.argv.includes('--follow-bench')){
      await (await import('./preview-response-smoke.mjs')).followPrototype({call,instance,page,save})
      await call({done:'侧栏宽度调整后，对话和未发的文字仍在。'})
      await delay(550)
      return
    }
    if (movie)
      await (await import('./preview-movie-smoke.mjs')).checkMovie({ page, studio, call, save, instance, project })
    else if (grid)
      await (
        await import('./preview-grid-smoke.mjs')
      ).checkGrid({ project, page, studio, call, save })
    else if (manual) await (await import('./preview-author-smoke.mjs')).offer({ call, page, save,instance })
    else if (self) await build({ page, call, save, project, home, studio })
    else {
      await checkGame({ page, studio, call, save, editor, instance })
    }
    await call({
      done: process.argv.includes('--preview-still')?'信号灯已打开。':process.argv.includes('--preview-detail')?'看到了，按钮能用。':movie ? '我们看的是同一段录像。' : grid
        ? '检查了坏图、坏片和两份游戏。'
        : manual
          ? self
            ? '收到了，能看到新建项目入口。'
            : '风筝已放飞。'
          : self
            ? '小满的姓名和台词已经保存，重开档案后仍在。'
            : '三枚邮戳收齐了。信已送达。'
    })
    await delay(900)
    await save('结束')
    if (process.argv.includes('--preview-remove'))
      await checkRemoval({ project, page, studio, instance, save })
  } catch (error) {
    if (self) {
      console.log(
        await studio.locator('body').evaluate(async (_, root) => {
          const runs = async (id) =>
            (
              await fetch('api/engineering', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'X-Noven-Engineering': sessionStorage.getItem('noven.engineering')
                },
                body: JSON.stringify({ root, op: 'runs', id })
              })
            ).json()
          const list = await runs()
          if (!list.runs?.length) return list.error || '没有运行'
          const job = list.runs.at(-1)
          const result = await runs(job.id)
          return [job.issue, job.state, job.exitCode, result.output?.slice(-1080)]
        }, project)
      )
    }
    await save('未通过')
    throw error
  } finally {
    await stop?.()
  }
}
