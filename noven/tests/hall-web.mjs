/** One browser, isolated profile, real project and assistant handlers. */
import { launchTestBrowser } from './test-browser.mjs'
import assert from 'node:assert/strict'
import { assertAligned } from './alignment.mjs'
import { profile } from './support.mjs'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const data = await profile()
let browser
try {
  const manifest = join(data.home, 'author.json')
  await writeFile(manifest, JSON.stringify({
    id: 'author', title: '写作助手', kind: 'text', command: process.execPath,
    args: [join(import.meta.dirname, 'worker.mjs')],
  }))
  data.agent('install', manifest)
  const { origin, projects, cookie, call } = await data.start()
  await call('disable', { agent: 'author' })
  browser = await launchTestBrowser()
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  await page.context().addCookies([{ name: cookie.split('=')[0], value: cookie.slice(cookie.indexOf('=') + 1), url: origin }])
  // Use the inline path field without asking the operating system to put up a picker on the user's desktop.
  await page.route('**/api/studio', async route => {
    const response = await route.fetch()
    await route.fulfill({response, json:{...await response.json(), directoryPicker:false}})
  })
  await page.goto(origin)
  const frame = page.frameLocator('.nv-sp-frame')
  const entry = page.locator('.nv-start')
  const create = entry.getByRole('button', { name: '新建项目' })
  const form = page.locator('.nv-world-form')
  const title = form.locator('input[name=title]')
  const fromHeader = page.locator('.nv-header-make .nv-split button').first()
  const begin = async () => {
    if (await entry.isVisible()) await create.click()
    else await fromHeader.click()
    await form.locator('[data-make=create]').click()
  }
  const agent = page.locator('.nv-agent-row').filter({ hasText: '写作助手' })
  const hall = frame.locator('#hall-starter')
  const root = name => join(data.home, 'projects', name)
  const choose = async name => {
    await begin()
    await title.fill(name)
    await title.press('Enter')
    await hall.getByRole('heading', { name, exact: true }).waitFor()
    assert.ok(existsSync(join(root(name), '.noven', 'project.json')))
  }

  await entry.getByRole('heading', { name: '开始创作' }).waitFor()
  const sidebar = await page.locator('.nv-side').elementHandle()
  await page.locator('.nv-window[data-narrow]').waitFor()
  await page.locator('.nv-wordmark').click()
  await page.locator('.nv-window:not([data-narrow])').waitFor()
  await page.locator('.nv-wordmark').click()
  await page.locator('.nv-window[data-narrow]').waitFor()
  await page.locator('.nv-wordmark').click()
  await page.locator('.nv-window:not([data-narrow])').waitFor()
  await page.locator('.nv-window').evaluate(el => Promise.allSettled(el.getAnimations().map(a => a.finished)))
  assert.deepEqual(await entry.locator('button').allTextContents(), ['新建项目', '配置智能体'])
  for (const width of [1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 })
    await page.locator(".nv-window").evaluate(async node => { await new Promise(requestAnimationFrame); await Promise.allSettled(node.getAnimations().map(a => a.finished)) })
    const side = await page.locator('.nv-side').boundingBox()
    const area = await entry.boundingBox()
    const art = await entry.locator('.nv-start-landscape').boundingBox()
    assert.ok(Math.abs(area.x - side.width) < 1)
    assert.ok(Math.abs(art.width - area.width * .46) < 1)
    await entry.locator('img').evaluate(img => img.decode())
    assert.equal(art.height, area.height)
    const imgMetrics = await entry.locator('img').evaluate(img => {
      const rect = img.getBoundingClientRect()
      const style = getComputedStyle(img)
      return {
        x: rect.x, y: rect.y, width: rect.width, height: rect.height,
        naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight,
        radii: [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius],
      }
    })
    assert.ok(Math.abs(imgMetrics.width / imgMetrics.height - imgMetrics.naturalWidth / imgMetrics.naturalHeight) < 0.02)
    assert.ok(imgMetrics.x > art.x && imgMetrics.y > art.y)
    assert.ok(imgMetrics.x + imgMetrics.width < art.x + art.width)
    assert.ok(imgMetrics.y + imgMetrics.height < art.y + art.height)
    assert.ok(imgMetrics.radii.every(radius => parseFloat(radius) >= 16))
    const group = await entry.locator('.nv-start-actions').boundingBox()
    assert.ok(Math.abs(group.x + group.width / 2 - area.x - area.width * .27) < 1)
    assert.ok(Math.abs(group.y + group.height / 2 - 450) < 1)
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  const roomTiles = entry.locator('.room-squares button')
  const captureStart = async suffix => {
    if (!process.env.START_IMAGE) return
    await page.locator('.nv-world-form').evaluateAll(nodes => Promise.allSettled(
      nodes.flatMap(node => node.getAnimations({ subtree: true }).map(a => a.finished))))
    await page.screenshot({ path: process.env.START_IMAGE.replace(/\.png$/, suffix + '.png') })
  }
  await page.mouse.move(10, 10)
  await page.evaluate(() => document.fonts.ready)
  const wide = await roomTiles.evaluateAll(nodes => nodes.map(el => [el.offsetWidth, el.offsetHeight, el.getBoundingClientRect().top]))
  assert.deepEqual(wide, [[198, 198, wide[0][2]], [198, 198, wide[0][2]]])
  assert.deepEqual(await entry.locator('img').evaluate(el => [el.naturalWidth,el.naturalHeight]), [1086,1448])
  assert.equal(await entry.locator('.sq-plus').count(), 0)
  const interior = entry.locator('.door-room-svg')
  const beforeDoor = await interior.boundingBox()
  await captureStart('')
  for (const [index, label] of ['推门', '点灯'].entries()) {
    const tile = roomTiles.nth(index)
    await tile.hover()
    if (index === 0) {
      await page.waitForFunction(() => document.querySelector('.sq-create').style.getPropertyValue('--angle') === '74deg')
      assert.deepEqual(await interior.boundingBox(), beforeDoor)
    } else {
      await page.waitForSelector('.sq-agent [data-tip][cy="73"]')
      assert.equal(await tile.locator('.lamp-light').evaluate(el => getComputedStyle(el).opacity), '1')
    }
    await captureStart(label)
  }
  await page.mouse.move(10, 10)
  await page.setViewportSize({ width: 940, height: 740 })
  await entry.evaluate(async el => {
    await new Promise(requestAnimationFrame)
    await Promise.allSettled(el.getAnimations({ subtree: true }).map(a => a.finished))
  })
  assert.ok(await roomTiles.evaluateAll(([a,b]) => a.getBoundingClientRect().left === b.getBoundingClientRect().left && b.getBoundingClientRect().top > a.getBoundingClientRect().bottom))
  await captureStart('窄屏')
  await entry.focus()
  await page.keyboard.press('Tab')
  assert.ok(await create.evaluate(el => el.matches(':focus-visible')))
  await page.keyboard.press('Tab')
  assert.ok(await roomTiles.nth(1).evaluate(el => el.matches(':focus-visible')))
  await page.setViewportSize({ width: 1440, height: 900 })
  await entry.getByRole('button', { name: '配置智能体' }).click()
  await agent.getByText('启用', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await create.click()
  await form.locator('[data-make=open]').click()
  await form.locator('input[name=path]').waitFor()
  await captureStart('目录')
  await page.keyboard.press('Escape')
  await form.locator('[data-make=create]').click()
  await title.fill('取消这个名字')
  await title.dispatchEvent('compositionstart')
  await title.press('Enter')
  await title.dispatchEvent('compositionend')
  await title.press('Enter')
  await page.waitForTimeout(220)
  assert.equal(await title.inputValue(),'取消这个名字')
  assert.equal(existsSync(root('取消这个名字')), false)
  await captureStart('命名')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await create.waitFor()
  assert.equal((await projects()).length, 1)
  assert.equal(existsSync(root('取消这个名字')), false)
  await choose('潮汐来信')
  await page.mouse.move(10, 10)
  await page.waitForTimeout(260)
  if (process.env.HALL_IMAGE) await page.screenshot({ path: process.env.HALL_IMAGE })
  const cards = hall.locator('.hs-fan button:not([data-hs-act=blank])')
  const blank = hall.locator('[data-hs-act=blank]')
  assert.equal(await cards.count(), 6)
  for (const [width,height] of [[1440,900],[780,560]]) {
    await page.setViewportSize({width,height})
    await page.mouse.move(10, 10)
    await page.waitForTimeout(530)
    const pageBox=await hall.evaluate(el=>el.getBoundingClientRect().toJSON())
    const main=await blank.boundingBox()
    const boxes=await cards.evaluateAll(els=>els.map(el=>el.getBoundingClientRect().toJSON()))
    for(const box of boxes){
      assert(main.width * main.height > box.width * box.height)
      assert(box.left >= pageBox.left-1 && box.right <= pageBox.right+1)
      assert(box.width > 56 && box.height > 56)
    }
  }
  if (process.env.HALL_NARROW_IMAGE) await page.screenshot({ path: process.env.HALL_NARROW_IMAGE })
  const settle = element => element.evaluate(async node => {
    await new Promise(requestAnimationFrame)
    await Promise.allSettled(node.getAnimations({ subtree: true }).map(animation => animation.finished))
  })
  await page.locator('.nv-window').evaluate(async node => {
    await new Promise(requestAnimationFrame)
    await Promise.allSettled(node.getAnimations().map(animation => animation.finished))
  })
  if (process.env.HALL_CUT_IMAGE) {
    const worldCard = cards.nth(1)
    const wb = await worldCard.locator('strong').boundingBox()
    await page.mouse.move(wb.x + wb.width / 2, wb.y + wb.height / 2)
    await page.waitForTimeout(320)
    await settle(worldCard)
    await page.screenshot({ path: process.env.HALL_CUT_IMAGE })
    await page.mouse.move(10, 10)
    await page.waitForTimeout(280)
  }
  for (let index = 0; index < 6; index++) {
    await page.mouse.move(10, 10)
    await page.waitForTimeout(260)
    await settle(hall)
    const card = cards.nth(index)
    const label = card.locator('strong')
    const name = await label.innerText()
    const box = await label.boundingBox()
    const x = box.x + box.width / 2, y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.waitForTimeout(300)
    await settle(card)
    if(await card.getAttribute('data-hs-preset')) await card.locator('.hs-preview span').first().waitFor()
    assert.ok((await label.boundingBox()).y < box.y - 3, name + ' did not rise')
    await page.mouse.click(x, y)
    const popup = page.locator('.nv-desk-fold')
    const opened = await popup.locator('header strong').innerText()
    assert.ok(opened.includes(name), `${name} opened ${opened}`)
    await page.keyboard.press('Escape')
    await popup.waitFor({ state: 'hidden' })
  }
  // A pointer parked over the fan must not hide the keyboard selection.
  await cards.first().focus()
  await page.keyboard.press('Tab')
  const focused = cards.nth(1)
  assert.ok(await focused.evaluate(node => node.matches(':focus-visible')))
  assert.equal(await focused.locator('.hs-card').evaluate(node => getComputedStyle(node).outlineStyle), 'solid')
  await page.keyboard.press('Enter')
  await page.locator('.nv-desk-fold[aria-label*="世界"]').waitFor()
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForTimeout(380)
  await hall.getByRole('button', { name: '文档与素材' }).click()
  await page.locator('.nv-desk-fold[aria-label="文档与素材"]').waitFor()
  assert.equal(await page.locator('.nv-starter-files button').count(), 3)
  await page.keyboard.press('Escape')
  // Configure assistant right inside the project via sidebar settings modal, then stay in project on close.
  await page.locator('.nv-side-foot [data-action="settings"]').click()
  await page.locator('.nv-window-tabs').getByRole('button', { name: '助手' }).click()
  await agent.getByText('启用', { exact: true }).click()
  await agent.getByText('停用', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  assert.equal((await call('state')).providers.find(p => p.id === 'author').disabled, false)
  assert.equal(await hall.locator('.eh-actions,.eh-sub').count(),0)
  await page.getByRole('button',{name:'打开助手'}).waitFor()
  const current = (await projects()).find(project => project.title === '潮汐来信')
  assert.deepEqual((await call('read', { root: current.root })).rows, [])

  // A successful create must not leave a disabled dialog if the inventory cannot be read.
  let interruptListing = false
  await page.route('**/api/noven-workspace/files?*', route => interruptListing && route.request().method() === 'GET'
    ? route.fulfill({ json: {} }) : route.continue())
  for (const [id, name, first] of [
    ['char', '海风', '角色总览'], ['world', '远山', '世界总览'],
    ['game', '潮汐', '企划总览'], ['art', '水色', '主画板'], ['free', '随笔', '主空间'],
  ]) {
    const project = id === 'char' ? '潮汐来信' : name + '项目'
    if (id !== 'char') {
      await page.locator('.nv-launch').click()
      await choose(project)
    }
    await hall.locator('[data-hs-preset="' + id + '"]').click()
    if (id === 'world') await page.getByRole('radio',{name:'卡片版'}).click()
    if (id === 'art') await page.getByRole('radio',{name:'带示例内容'}).click()
    const field=page.locator('#pr-name')
    await field.fill(name)
    if(id==='char'){
      await field.dispatchEvent('compositionstart')
      await field.press('Enter')
      await field.dispatchEvent('compositionend')
      await field.press('Enter')
      await page.waitForTimeout(230)
      assert.equal(await field.isVisible(),true,'finishing a Chinese name must not submit the form')
    }
    if(id==='world'||id==='char'){
      await page.waitForTimeout(235)
      if(process.env.SHOTS)await page.screenshot({path:join(process.env.SHOTS,id==='world'?'世界预设.png':'角色预设.png')})
    }
    await assertAligned(page, {
      container:'.nv-starter-dialog', from:'.nv-starter-title > span', to:'[role=radiogroup]', tolerance:1,
    })
    interruptListing = id === 'world'
    await page.locator('#pr-confirm').click()
    if (interruptListing) {
      const retry = page.locator('.nv-layout-notice[role="alert"] button')
      await retry.waitFor()
      await page.locator('.nv-starter-dialog').waitFor({ state: 'detached' })
      interruptListing = false
      await retry.click()
    }
    await frame.locator('#mh-title').filter({ hasText: name }).waitFor()
    const room = join(root(project), name)
    const { theme } = JSON.parse(await readFile(join(room, '.noven.json'), 'utf8'))
    assert.equal(theme.enabled, true)
    assert.equal(theme.spokes[0], first)
    assert.ok(existsSync(join(room, first)))
    assert.equal(existsSync(join(room, '草稿')), false)
    assert.equal(await page.locator('.nv-layout-notice').count(), 0)
    assert.ok(await sidebar.evaluate(el => el === document.querySelector('.nv-side')))
    if (id === 'char') {
      await page.locator('.nv-stree-root-main').filter({ hasText: project }).click()
      await frame.locator('.stage-wrap.is-project-home:not(.is-empty-hall)').waitFor()
      await page.locator('.nv-stree-row').filter({ hasText: name }).first().locator('.nv-stree-main').click()
      await frame.locator('.stage-wrap:not(.is-project-home)').waitFor()
      await frame.locator('#mh-title').filter({ hasText: name }).waitFor()
    }
    console.log('Entered', id, first)
  }
  await page.reload()
  await page.locator('.nv-project-row').getByText('随笔项目', { exact: true }).waitFor()
  await page.locator('.nv-launch').click()
  await page.locator('.nv-header-make .nv-split button').last().click()
  await page.locator('.nv-work-threads .nv-split button').first().click()
  await agent.getByText('停用', { exact: true }).click()
  await agent.getByText('启用', { exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.nv-agent-dialog').waitFor({ state: 'hidden' })
  await page.keyboard.press('Escape')
  await page.locator('.nv-project-row').getByText('随笔项目', { exact: true }).waitFor()
  await page.locator('.nv-launch').click()
  await begin()
  const previous = await projects()
  await title.fill('随笔项目')
  await title.press('Enter')
  await form.getByText(/名字已被占用/).waitFor()
  assert.equal(await title.inputValue(),'随笔项目')
  assert.equal(existsSync(root('随笔项目-2')),false,'重试同一次创建时不能暗建副本')
  assert.equal((await projects()).length,previous.length)
  await title.fill('又一份随笔')
  await title.press('Enter')
  await hall.getByRole('heading', { name: '又一份随笔', exact: true }).waitFor()
  await hall.locator('[data-hs-preset="free"]').click()
  await page.locator('#pr-name').fill('手稿')
  await page.locator('.nv-starter-dialog [data-plain]').click()
  const plain = page.locator('.nv-desk-name input')
  await plain.waitFor()
  assert.equal(await plain.inputValue(), '手稿')
  await plain.press('Enter')
  await frame.locator('#mh-title').filter({ hasText: '手稿' }).waitFor()
  assert.equal(existsSync(join(root('又一份随笔'), '手稿', '草稿')), false)
  await frame.locator('.capsule[data-cap-id="dir-手稿"]').waitFor()
  const folder = join(data.home, '旧稿')
  await mkdir(folder)
  await page.locator('.nv-launch').click()
  await fromHeader.click()
  await form.locator('[data-make=open]').click()
  await form.locator('input[name=path]').fill(folder)
  assert.ok(!(await projects()).some(row => row.root === folder))
  await form.getByRole('button', { name: '打开项目', exact: true }).click()
  await page.locator('.nv-project-row').getByText('旧稿', { exact: true }).waitFor()
  assert.ok((await projects()).some(row => row.root.endsWith('/旧稿')))
  // The new folder already exists on disk, but the original window has not received the reply.
  // Switching away while waiting must keep the user's new choice, including after the list refresh.
  for (const op of ['create','register']) {
    const delayed = Promise.withResolvers()
    const release = Promise.withResolvers()
    const address = '**/api/noven-projects'
    const hold = async route => {
      if(route.request().method() !== 'POST' || route.request().postDataJSON()?.op !== op) return route.continue()
      const response = await route.fetch()
      delayed.resolve()
      await release.promise
      await route.fulfill({response})
    }
    await page.route(address, hold)
    const created = op === 'create' ? '迟到的新项目' : '迟到的旧项目'
    const stay = op === 'create' ? '又一份随笔' : '随笔项目'
    await page.locator('.nv-launch').click()
    if (op === 'create') {
      await begin()
      await title.fill(created)
      await title.press('Enter')
    } else {
      const path = join(data.home,created)
      await mkdir(path)
      await fromHeader.click()
      await form.locator('[data-make=open]').click()
      await form.locator('input[name=path]').fill(path)
      await form.getByRole('button', { name:'打开项目',exact:true }).click()
    }
    const chosen = page.locator('[data-here=true][data-project$="/'+stay+'"]')
    try {
      await Promise.race([delayed.promise,page.waitForTimeout(8000).then(()=>{throw new Error('项目请求未发出')})])
      await page.locator('.nv-shelf-place').getByText(stay,{exact:true}).click()
      await chosen.waitFor()
    } finally { release.resolve() }
    await page.locator('.nv-work-threads').filter({ hasText: created }).waitFor()
    await form.waitFor({state:'hidden'})
    await page.unroute(address, hold)
    assert.ok(await chosen.isVisible(),op+' 的迟到回信切走了正在看的项目')
  }
  assert.deepEqual(errors, [])
  console.log('Start page, projects, agent settings, theme selection and reload passed.')
} finally {
  await browser?.close()
  await data.dispose()
}
