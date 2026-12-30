// Obtain two working copies from a repository in the private test home.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export async function exerciseCloning(P, studio, home, support, env) {
  P.setDefaultTimeout(12000)
  const B = (view, name) =>
    view.getByRole('button', { name, exact: typeof name === 'string' }).first()
  async function snap(name, wait = 200) {
    await delay(wait)
    if (process.env.NOVEN_CAPTURE_DIR)
      await P.screenshot({ path: join(process.env.NOVEN_CAPTURE_DIR, name + '.png'), scale: 'css' })
  }
  const git = (dir, ...args) =>
    execFileSync('git', args, {
      cwd: dir,
      env: { HOME: home, PATH: env.PATH, GIT_TERMINAL_PROMPT: '0' },
      encoding: 'utf8'
    }).trimEnd()
  const seed = join(home, '原库')
  mkdirSync(seed)
  git(seed, 'init', '-q', '--initial-branch=main')
  writeFileSync(join(seed, '松树.md'), '树下的信')
  git(seed, 'add', '--', '松树.md')
  git(seed, 'commit', '-qm', 'seed')
  const source = (await import('node:url')).pathToFileURL(seed).href
  async function begin(first) {
    if (first) await studio.locator('.sq-create').first().click()
    else await studio.locator('.nv-side [data-action=addWorld]').click()
    await studio.locator('[data-make=create]').first().click()
    await snap(first ? '初次新建' : '项目行展开', 430)
    await B(studio, '从仓库地址获取').click()
    const address = studio.locator('input[name=address]').first()
    if (first) {
      await studio.locator('.nv-destination-toggle:visible').first().click()
      await studio.locator('.nv-place-options:visible').waitFor()
      await P.keyboard.press('Escape')
      await studio.locator('.nv-place-options:visible').waitFor({ state: 'hidden' })
      await address.waitFor()
      await P.keyboard.press('Escape')
      const title = studio.locator('input[name=title]:visible')
      await title.waitFor()
      await title.press('Escape')
      await studio.locator('[data-make=create]:visible').first().click()
      await B(studio, '从仓库地址获取').click()
    }
    await address.fill(source)
    await snap(first ? '填写地址' : '切换仓库目录名', 420)
    return address
  }
  const first = await begin(true)
  await first.press('Enter')

  const chosen = studio.locator('section[data-project][data-here=true]').first()
  await chosen.filter({ hasText: '原库' }).waitFor()
  await snap('打开地址中的仓库')
  const destination = await chosen.getAttribute('data-project', { timeout: 10000 })
  assert.notEqual(destination, seed)
  assert.equal(git(destination, 'rev-parse', 'HEAD'), git(seed, 'rev-parse', 'HEAD'))
  assert.equal(readFileSync(join(destination, '松树.md'), 'utf8'), '树下的信')
  const second = await begin(false)
  await second.press('Enter')
  await studio.locator('.nv-entry-tray [role=alert]').filter({ hasText: '同名目录' }).waitFor()
  await snap('重复地址保留原件')
  assert.equal(await chosen.getAttribute('data-project'), destination)
  const override = studio.getByRole('textbox', { name: /目录名/ }).first()
  await override.fill('八月')
  await override.press('Enter')
  await chosen.filter({ hasText: '八月' }).waitFor()
  const copy = await chosen.getAttribute('data-project')
  assert.notEqual(copy, destination)
  assert.equal(readFileSync(join(copy, '松树.md'), 'utf8'), '树下的信')
}
