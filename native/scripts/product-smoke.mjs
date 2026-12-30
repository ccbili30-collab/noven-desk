import assert from 'node:assert/strict'
import { profile } from './identity.mjs'
import { execFileSync } from 'node:child_process'

// A clean installation must not contact the upstream release or rule feeds, even offline.
// Inspect network attempts in this test's empty profile; never print a URL or record personal traffic.
export function assertNoUpstreamRelease(log) {
  assert(Array.isArray(log.events) && log.events.length > 0)
  for (const { params } of log.events) {
    if (typeof params?.url !== 'string' || !/^https?:\/\//.test(params.url)) continue
    const { pathname, hostname } = new URL(params.url)
    if (hostname === 'github.com' || hostname === 'api.github.com') {
      assert(
        !/^\/(?:repos\/)?stablyai\/orca(?:-next)?\/releases(?:[./]|$)/i.test(pathname),
        'Unexpected upstream release check'
      )
    }
    assert(!pathname.includes('/agent-state-rules-engine-'), 'Unexpected background rule download')
  }
  console.log('Noven first-visit release and rule-feed checks passed')
}

async function checkStartupRecovery(page, studio) {
  const entry = await page.evaluate(() => document.querySelector('script[type=module][src]').src)
  // A broken entry cannot mount the renderer. The packaged HTML must still let the user recover.
  const intercept = (url) => url.href === entry
  const blank = (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: '/* failed before mount */'
    })
  await page.route(intercept, blank)
  try {
    await page.reload({ waitUntil: 'domcontentloaded' })
    const splash = page.locator('.noven-launch')
    await splash.getByText('诺文', { exact: true }).waitFor()
    await splash.locator('img').evaluate((x) => x.decode())
    assert.equal(await page.title(), profile.name)
    assert.equal(await page.locator('[data-noven-layout]').count(), 0)
    const again = splash.getByRole('link', { name: '工作台未打开？重新载入' })
    assert.equal(await again.isVisible(), false)
    await again.waitFor({ timeout: 20000 })
  } finally {
    await page.unroute(intercept, blank)
  }
  await page.getByRole('link', { name: '工作台未打开？重新载入' }).click()
  await studio.locator('.nv-side-foot').waitFor()
  assert.equal(await page.locator('.noven-launch').count(), 0)
}

export async function studioPid(instance) {
  const workers = await instance.evaluate(({ app }) =>
    app
      .getAppMetrics()
      .filter(
        (m) =>
          m.type === 'Utility' && (m.name === 'Noven Studio' || m.serviceName === 'Noven Studio')
      )
      .map((m) => m.pid)
  )
  assert.equal(workers.length, 1)
  const [pid] = workers
  assert.ok(Number.isInteger(pid) && pid > 1)
  const parent = Number(
    execFileSync('/bin/ps', ['-p', String(pid), '-o', 'ppid='], { encoding: 'utf8' }).trim()
  )
  assert.equal(parent, instance.process().pid)
  return pid
}

const action = (surface, name) => surface.getByRole('button', { name, exact: true }).first()

// Exercise only real, installed surfaces. No account connection, invitation or project is created.
export async function exerciseFirstVisit(instance, page, studio) {
  await checkStartupRecovery(page, studio)
  const menu = await instance.evaluate(({ Menu }) => {
    const labels = []
    function read(node) {
      for (const item of node.items) {
        if (!item.visible) continue
        labels.push(item.label)
        if (item.submenu) read(item.submenu)
      }
    }
    read(Menu.getApplicationMenu())
    return labels
  })
  assert(
    !menu.some((item) => /(?:Orca|欧卡|歐卡|显示状态栏|显示自动化按钮|检查更新|软件更新|给.+点星|Check for updates)/i.test(item)),
    'Unexpected menu item'
  )
  assert(menu.includes('本机诊断'))
  await instance.evaluate(({ Menu, BrowserWindow }) => {
    const menu = Menu.getApplicationMenu()
    const find = (menu) =>
      menu?.items.find((x) => x.label === '本机诊断') ||
      menu?.items.flatMap((x) => (x.submenu ? [find(x.submenu)] : [])).find(Boolean)
    const item = find(menu)
    const main = BrowserWindow.getAllWindows().find((w) => w.webContents.getType() === 'window')
    if (!main || !item) throw new Error('No local diagnostic command')
    item.click(item, main)
  })
  const report = page.locator('[data-studio-local-report]')
  await report.waitFor()
  await report.getByText('暂无异常记录。').waitFor()
  await page.keyboard.press('Escape')
  await report.waitFor({ state: 'hidden' })
  const settings = page.locator('[data-settings-sidebar]')
  await studio.locator('.nv-side-foot [data-action=settings]').click()
  const prefs = page.locator('[data-studio-preferences]')
  await prefs.waitFor()
  assert.equal(await prefs.getByRole('switch').count(), 3)
  const build=prefs.locator('[data-studio-build]')
  assert.equal(await build.getAttribute('data-studio-build'),profile.version)
  await build.getByText(await instance.evaluate(({app})=>app.isPackaged)?'试用版':'开发版',{exact:true}).waitFor()
  assert.equal(await action(prefs, '项目外观').count(), 0)
  await action(settings, '外观').click()
  const colors=page.getByRole('switch',{name:'降低界面彩色亮度'})
  await colors.waitFor({timeout:3500})
  const paints=()=>studio.locator('body').evaluate(el=>{
    const css=getComputedStyle(el)
    return ['--nv-primary-text','--nv-surface','--nv-accent'].map(key=>css.getPropertyValue(key))
  })
  const bright=await paints()
  await colors.click()
  await studio.locator('html[data-noven-soften]').waitFor({state:'attached'})
  const calm=await paints()
  assert.notEqual(calm[2],bright[2])
  assert.deepEqual(calm.slice(0,2),bright.slice(0,2))
  await action(settings, '开源明细').click()
  await page.locator('[data-studio-credits]').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('[data-studio-credits]').waitFor({state:'hidden'})
  await action(settings, '外观').click()
  assert.equal(await colors.isChecked(),true)
  await colors.click()
  await studio.locator('html[data-noven-soften]').waitFor({state:'detached'})
  assert.deepEqual(await paints(),bright)
  await action(settings, '开源明细').click()
  const credits = page.locator('[data-studio-credits]')
  await credits.getByText(/感谢欧卡项目/).waitFor()
  assert.match(await credits.innerText(), /Copyright \(c\) 2026 Lovecast Inc\./)
  await page.keyboard.press('Escape')
  await credits.waitFor({ state: 'hidden' })
  await action(settings, '连接手机').click()
  const phone = page.locator('[data-studio-phone]')
  await phone.getByText('生成二维码', { exact: true }).first().waitFor()
  assert.equal(await phone.locator('img[alt*="二维码"]').count(), 0)
  await action(settings, '回到画布').click()
  // The canvas stays mounted behind settings. Wait for its controls to actually be interactive.
  await settings.waitFor({ state: 'hidden' })
  await page.locator('[data-noven-layout="closed"]:not([data-studio-space="utility"])').waitFor()
  // The library is a picker above the existing room. It must never open a second workbench.
  await action(studio, '新建助手').click()
  const quick = page.getByRole('dialog').filter({hasText:'新建常驻助手'})
  await quick.waitFor()
  assert.equal(await settings.isVisible(), false)
  assert.equal(await page.locator('[data-noven-layout]').getAttribute('data-noven-layout'), 'closed')
  await page.keyboard.press('Escape')
  await quick.waitFor({state:'hidden'})
  await action(studio, '带入已有项目与对话').waitFor()
  await studio.locator('.nv-side-foot [data-action=settings]').focus()
  await page.keyboard.press('Meta+k')
  const finder = page.locator('[data-studio-finder]')
  await finder.waitFor()
  assert.equal(await page.locator('[data-studio-welcome], [data-studio-navigation]:visible').count(),0)
  assert.equal(await page.locator('[data-noven-layout]').getAttribute('data-noven-layout'),'closed')
  await action(finder,'查看完整记录').click()
  await finder.waitFor({ state: 'hidden' })
  await page.locator('[data-settings-sidebar]').waitFor()
  await action(page, '带入项目与对话').click()
  const library = page.locator('[data-studio-library]')
  await library.waitFor()
  assert.deepEqual(await page.evaluate(() => window.api.app.studioLibrary({ kind: 'index' })), {
    kind: 'index',
    threads: [],
    partial: false
  })
  assert.equal(await library.locator('[data-studio-transcript]').count(), 0)
  await page.keyboard.press('Escape')
  await library.waitFor({ state: 'hidden' })
  if (await settings.isVisible()) {
    await action(settings, '回到画布').click()
    await settings.waitFor({ state: 'hidden' })
  }
  await action(studio,'新建助手').waitFor()
  await studio.locator('.nv-side-foot').waitFor()
  // Kill only this test's own isolated canvas worker. A synthetic alert would not test recovery.
  const interrupted = await studioPid(instance)
  process.kill(interrupted, 'SIGTERM')
  const failure = page.locator('[data-studio-start][role=alert]')
  await failure.waitFor()
  assert.equal(await page.locator('[data-noven-assistant]:visible').count(), 0)
  assert.equal(await page.locator('[data-studio-navigation]:visible').count(), 0)
  await failure.getByRole('button').click()
  await studio.locator('.nv-side-foot').waitFor()
  await failure.waitFor({ state: 'hidden' })
  assert.notEqual(await studioPid(instance), interrupted)
  console.log(
    'studio: local diagnostics, settings, pairing opt-in, unopened library and studio recovery passed'
  )
}
