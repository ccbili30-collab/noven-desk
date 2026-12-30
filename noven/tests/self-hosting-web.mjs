/**
 * Run explicitly after building. One browser, one throwaway Git repository, no model.
 * Every action from worktree creation through launch, inspection and stop uses the product.
 */
import { launchTestBrowser } from './test-browser.mjs'
import { execFileSync } from 'node:child_process'
import { cp, readFile, realpath, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { previewTools } from './preview-tools.mjs'
import { profile } from './support.mjs'

const data = await profile()
const base = join(import.meta.dirname, '..')
const button = (page, name) => page.getByRole('button', { name, exact: true })
let browser
try {
  const helper = join(data.home, 'preview-helper.json')
  await writeFile(
    helper,
    JSON.stringify({
      id: 'picker',
      title: '界面验收助手',
      kind: 'noven',
      command: process.execPath,
      args: [join(import.meta.dirname, 'preview-worker.mjs')],
    }),
  )
  data.agent('install', helper)
  const host = await data.start()
  browser = await launchTestBrowser()
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  const listen = (child) => {
    child.setDefaultTimeout(12000)
    child.on('pageerror', (error) => {
      console.error('window', error.message)
      errors.push(error.message)
    })
    child.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
  }
  listen(page)
  await page.goto(host.url)
  await button(page.locator('.nv-start'), '新建项目').click()
  await page.locator('[data-make=create]').click()
  const field = page.locator('.nv-found-name input[name=title]')
  await field.fill('诺文源码')
  await field.press('Enter')
  await button(page, '工程').waitFor()
  const source = await realpath(join(data.home, 'projects/诺文源码'))
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: source,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
        GIT_CONFIG_NOSYSTEM: '1',
      },
    }).trim()
  git('init', '-q', '-b', 'main')
  const sparse = (cwd) => git('-C', cwd, '-c', 'core.quotePath=false', 'sparse-checkout', 'list')
  const enabled = (key) => git('-C', base, 'config', '--get', '--default', 'false', '--bool', key) === 'true'
  let selection
  if (process.argv.includes('--committed')) {
    // Pull a single local commit into the temporary project. Neither the active
    // index nor additional untracked files can supply missing sources.
    git('fetch', '--no-tags', '--depth=1', '--no-recurse-submodules', '-q', join(base, '..'), 'HEAD')
    if (enabled('core.sparseCheckout')) {
      selection = sparse(join(base, '..'))
      git(
        'sparse-checkout',
        'set',
        enabled('core.sparseCheckoutCone') ? '--cone' : '--no-cone',
        '--',
        ...selection.split('\n'),
      )
    }
    git('checkout', '-q', '-B', 'main', 'FETCH_HEAD')
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: base, encoding: 'utf8' }).trim()
    assert.equal(git('rev-parse', 'HEAD'), commit)
  } else {
    for (const file of [
      '.gitignore',
      'tsconfig.json',
      'package.json',
      'package-lock.json',
      'scripts',
      'showroom',
      'assets',
      'src',
      'tests',
      'licenses',
    ]) {
      await cp(join(base, file), join(source, 'noven', file), { recursive: true })
    }
    git('add', 'noven')
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'Noven')
  }
  const start = git('rev-parse', 'HEAD')
  console.log('Isolated Noven repository', start.slice(0, 10))
  await button(page, '工程').click()
  const dock = page.locator('.nv-engineering')
  await button(dock, '新建工作树').click()
  const modal = page.locator('.nv-engineering-dialog')
  await modal.getByRole('textbox').fill('preview/wordmark')
  await button(modal, '创建副本').click()
  await page.waitForFunction(() => document.querySelector('.nv-engine-path')?.textContent.includes('preview-wordmark'))
  const dir = await dock.locator('.nv-engine-path').textContent()
  assert.equal(git('-C', dir, 'rev-parse', 'HEAD'), start)
  if (selection) {
    assert.equal(sparse(dir), selection)
    console.log('The source and candidate expose the same sparse selection.')
  }
  const file = 'noven/src/frontend/window-copy.ts'
  const before = await readFile(join(source, file), 'utf8')
  const input = dock.getByRole('textbox', { name: '命令', exact: true })
  const terminal = dock.locator('.xterm-rows')
  const wait = async (state, timeout = 150000) => {
    await dock.locator('[data-state=' + state + '], [data-state=failed], [data-state=unknown]').waitFor({ timeout })
    if (!(await dock.locator('[data-state=' + state + ']').count())) {
      throw new Error(
        'Unexpected exit: ' + (await terminal.innerText()).replace(/#open=\S+/g, '[private]').slice(-1100),
      )
    }
  }
  await input.fill(
    "node -e \"const fs=require('fs'),p='" +
      file +
      "';fs.writeFileSync(p,fs.readFileSync(p,'utf8').replace('收起侧栏','收起侧栏·候选'))\"",
  )
  await button(dock, '运行').click()
  await wait('succeeded')
  assert.equal(await readFile(join(source, file), 'utf8'), before)
  assert.equal(await readFile(join(dir, file), 'utf8'), before.replace('收起侧栏', '收起侧栏·候选'))
  await button(dock, '改动').click()
  await dock.getByText('收起侧栏·候选', { exact: false }).first().waitFor()
  await button(dock, '终端').click()
  const preset = async (name) => {
    const count = await dock.locator('.nv-engine-runs option').count()
    await button(dock, '常用命令').click()
    await page.getByRole('menuitem', { name, exact: true }).click()
    console.log('Running', await input.inputValue())
    await button(dock, '运行').click()
    await page.waitForFunction((n) => document.querySelectorAll('.nv-engine-runs option').length > n, count)
  }
  await preset('构建并预览')
  await Promise.race([
    button(dock, '打开预览').waitFor({ timeout: 180000 }),
    dock.locator('[data-state=failed]').waitFor({ timeout: 180000 }),
  ])
  await wait('running')
  await button(dock, '常用命令').click()
  await page.getByRole('menuitem', { name: '构建', exact: true }).click()
  await dock.getByText('请等当前构建结束，或先停止该目录的预览。', { exact: true }).waitFor()
  assert.equal(await button(dock, '运行').isDisabled(), true)
  await input.fill('')
  await dock.locator('.nv-engine-path').hover()
  if (process.env.NOVEN_EVIDENCE) await page.screenshot({ path: join(process.env.NOVEN_EVIDENCE, 'host-preview.png') })
  const opened = page.context().waitForEvent('page')
  await button(dock, '打开预览').click()
  const candidate = await opened
  listen(candidate)
  await candidate.locator('.nv-start').waitFor()
  assert.notEqual(new URL(candidate.url()).origin, host.origin)
  const side = candidate.locator('.nv-wordmark')
  assert.equal(await side.getAttribute('aria-label'), '展开侧栏')
  await side.click()
  assert.equal(await side.getAttribute('aria-label'), '收起侧栏·候选')
  assert.equal(await page.locator('.nv-wordmark').getAttribute('aria-label'), '收起侧栏')
  console.log('Candidate shows a different sidebar toggle, own port and blank data')
  if (process.env.NOVEN_EVIDENCE)
    await candidate.screenshot({ path: join(process.env.NOVEN_EVIDENCE, 'candidate.png') })
  const lamp = await previewTools({ page, candidate, source, dir, dock })
  const candidateOrigin = new URL(candidate.url()).origin
  await candidate.close()
  await button(dock, '停止').click()
  await wait('stopped')
  await button(dock, '指给助手').waitFor({ state: 'hidden' })
  await assert.rejects(fetch(candidateOrigin, { signal: AbortSignal.timeout(3000) }))
  await assert.rejects(readFile(join(dir, 'noven/dist/web/studio.js')), { code: 'ENOENT' })
  await preset('运行测试')
  // The isolated checkout builds first and runs the complete test suite serially.
  await wait('succeeded', 300_000)
  await button(dock, '改动').click()
  const changed = dock.locator('.nv-engine-changes select')
  await changed.selectOption(lamp.lampFile)
  await dock.locator('[data-line=insert]').filter({ hasText: 'r="1.3"' }).waitFor()
  await button(dock, '审阅采纳').click()
  const review = page.locator('.nv-transfer-dialog')
  await review.getByText('当前改动通过检查').waitFor()
  await review.getByRole('checkbox', { name: file, exact: true }).uncheck()
  await review.getByText(/只选择了部分文件/).waitFor()
  await review.getByRole('button', { name: /RoomEntrances\.tsx/ }).click()
  await review.locator('[data-line=insert]').filter({ hasText: 'r="1.3"' }).waitFor()
  assert.equal(await review.getByRole('checkbox', { checked: true }).count(), 1)
  if (process.env.NOVEN_EVIDENCE) await page.screenshot({ path: join(process.env.NOVEN_EVIDENCE, 'lamp-adopt.png') })
  await button(review, '采纳所选改动').click()
  await review.waitFor({ state: 'hidden' })
  assert.equal(await readFile(join(source, lamp.lampFile), 'utf8'), lamp.next)
  assert.equal(await readFile(join(source, file), 'utf8'), before)
  await button(dock, '采纳记录').click()
  await button(review, '查看撤回内容').first().click()
  await button(review, '撤回所选改动').click()
  await review.waitFor({ state: 'hidden' })
  assert.equal(await readFile(join(source, lamp.lampFile), 'utf8'), lamp.original)
  assert.equal(await readFile(join(dir, lamp.lampFile), 'utf8'), lamp.next)
  await changed.selectOption(file)
  await button(dock, '撤销修改').click()
  await button(modal, '撤销修改').click()
  await button(dock, '恢复修改').waitFor()
  assert.equal(await changed.inputValue(), file)
  await changed.selectOption(lamp.lampFile)
  await button(dock, '撤销修改').click()
  await button(modal, '撤销修改').click()
  await button(dock, '恢复修改').waitFor()
  assert.equal(await changed.inputValue(), lamp.lampFile)
  assert.equal(await readFile(join(dir, lamp.lampFile), 'utf8'), lamp.original)
  assert.equal(await readFile(join(dir, file), 'utf8'), before)
  assert.equal(git('rev-parse', 'HEAD'), start)
  assert.equal(git('status', '--porcelain', '--', 'noven'), '')
  assert.deepEqual(errors, [])
  console.log('Candidate stopped, port released, tests passed, edit reverted. Source unchanged.')
} finally {
  await browser?.close()
  await data.dispose()
}
