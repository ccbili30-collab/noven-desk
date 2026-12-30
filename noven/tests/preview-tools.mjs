import { join } from 'node:path'
import { readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const button = (page, name) => page.getByRole('button', { name, exact: true })
export async function previewTools({ page, candidate, source, dir, dock }) {
  const lamp = candidate.locator('.sq-agent [data-tip]')
  const location = await lamp.getAttribute('data-nv-location')
  assert.match(location || '', /RoomEntrances\.tsx:\d+:\d+/)
  assert.equal(await lamp.getAttribute('r'), '1.8')
  await button(candidate, '选择界面元素').click()
  await lamp.click({ force: true })
  await dock
    .getByText(/RoomEntrances\.tsx:\d+/)
    .first()
    .waitFor()
  await button(dock, '指给助手').click()
  await button(dock, '指给助手').waitFor({ state: 'hidden' })
  const request = page.locator('.nv-compose textarea')
  await request.waitFor()
  await page.waitForFunction(() => document.querySelector('.nv-compose textarea')?.value.includes('RoomEntrances.tsx'))
  const prompt = await request.inputValue()
  assert.ok(prompt.includes(dir),'the target must identify the running checkout')
  assert.equal(prompt.trim().split(prompt.trim().split('\n')[0]).length,2,'only insert a selected element once')
  assert.match(prompt, /room-entrances\.css/)
  assert.match(prompt, /motion\/room-entrances\.ts/)
  assert.equal(await page.locator('.nv-chat-log [data-reply]').count(), 0)
  if (process.env.NOVEN_EVIDENCE) await page.screenshot({ path: join(process.env.NOVEN_EVIDENCE, 'picked.png') })
  const lampFile = 'noven/src/frontend/ui/RoomEntrances.tsx'
  const original = await readFile(join(source, lampFile), 'utf8')
  const inputFile = join(dir, lampFile)
  const tip = 'data-tip="" cx="57" cy="65" r="1.8"'
  const newTip = tip.replace('1.8', '1.3')
  const next = original.replace(tip, newTip)
  assert.notEqual(original, next)
  const css = join(dir, 'noven/src/frontend/ui/room-entrances.css')
  const oldStyle = await readFile(css, 'utf8')
  await candidate.evaluate(() => {
    window.presence = 'same-document'
  })
  await writeFile(css, oldStyle + '\n.sq-agent { --test-reload: yes; }\n')
  await candidate.waitForFunction(
    () => getComputedStyle(document.querySelector('.sq-agent')).getPropertyValue('--test-reload').trim() === 'yes',
  )
  assert.equal(await candidate.evaluate(() => window.presence), 'same-document')
  await writeFile(css, oldStyle)
  const chat = page.locator('.nv-chat')
  for (const approved of [false, true]) {
    await request.fill(prompt + '请只把台灯拉绳末端小点半径从 1.8 改成 1.3，别的都不变。')
    await button(chat,'本轮助手').click()
    await page.getByRole('menuitem',{ name: '可申请修改' }).click()
    assert.match(await button(chat,'本轮助手').innerText(), /可申请修改/)
    const submit = async () => {
      await button(chat, '发送').click()
      await chat.locator('.nv-chat-consent').filter({ hasText: 'RoomEntrances.tsx' }).waitFor()
    }
    if (!approved) {
      // The first send gives the blank draft its permanent conversation id.
      // Returning a previously selected location must follow that id exactly once.
      await button(candidate, '选择界面元素').click()
      await lamp.click({ force: true })
      await whileCheckingSource(page, dock, submit)
      await page.waitForFunction(text => document.querySelector('.nv-compose textarea')?.value === text, prompt)
      await request.fill('')
    } else await submit()
    assert.match(await chat.locator('.nv-chat-consent').innerText(), /1\.8[\s\S]*1\.3/)
    assert.equal(await readFile(inputFile, 'utf8'), original)
    if (approved && process.env.NOVEN_EVIDENCE)
      await page.screenshot({ path: join(process.env.NOVEN_EVIDENCE, 'approval.png') })
    await button(chat, approved ? '允许这一次' : '拒绝').click()
    await chat
      .getByText(approved ? '副本的小点已缩小' : '未写入副本', { exact: true })
      .first()
      .waitFor()
    assert.equal(await readFile(inputFile, 'utf8'), approved ? next : original)
  }
  await button(chat, '对话选项').click()
  await page.getByRole('menuitem', { name: '本对话的工程操作' }).click()
  const records = page.getByRole('dialog', { name: '本对话的工程操作' })
  const lampActions = records.getByRole('listitem').filter({ hasText: 'RoomEntrances.tsx' })
  await lampActions.filter({ hasText: '未获允许' }).first().waitFor()
  await lampActions.filter({ hasText: '保存文件' }).filter({ hasText: '已完成' }).first().waitFor()
  await lampActions.getByText('preview/wordmark',{exact:true}).first().waitFor()
  assert.equal(await lampActions.filter({hasText:'保存文件'}).count(),2)
  assert.equal(await records.getByText('我', { exact: true }).count(), 0)
  if (process.env.NOVEN_EVIDENCE)
    await page.screenshot({ path: join(process.env.NOVEN_EVIDENCE, 'chat-events.png'), animations:'disabled' })
  await button(records, '关闭').click()
  await records.waitFor({ state: 'hidden' })
  // The last successful update has not been viewed yet. Breaking and restoring
  // the very same source must not make the pending update disappear.
  await button(candidate, '查看新版').waitFor()
  await writeFile(inputFile, 'export const notValid = /')
  await candidate.getByText('更新失败，仍在使用上一版').waitFor()
  await writeFile(inputFile, next)
  await candidate.getByText('更新失败，仍在使用上一版').waitFor({ state: 'hidden' })
  assert.equal(await lamp.getAttribute('r'), '1.8')
  await button(candidate, '查看新版').click()
  await candidate.waitForFunction(() => document.querySelector('.sq-agent [data-tip]')?.getAttribute('r') === '1.3')
  assert.equal(await readFile(join(source, lampFile), 'utf8'), original)
  const [baseline] = await Promise.all([
    page.context().waitForEvent('page', { timeout: 12000 }),
    button(candidate, '对照初版').click(),
  ])
  baseline.setDefaultTimeout(8500)
  const errors = []
  baseline.on('pageerror', (err) => errors.push(err.message))
  baseline.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  await baseline.getByText('启动时的界面').waitFor()
  for (const [screen, radius] of [
    [baseline, '1.8'],
    [candidate, '1.3'],
  ]) {
    await screen.bringToFront()
    const tip = screen.locator('.sq-agent [data-tip]')
    await screen.locator('.sq-create').hover()
    await screen.waitForFunction(
      () => document.querySelector('.sq-create').style.getPropertyValue('--angle') === '74deg',
    )
    await screen.locator('.sq-agent').hover()
    await screen.waitForFunction(
      () =>
        document.querySelector('.sq-agent [data-tip]').getAttribute('cy') === '73' &&
        document.querySelector('.sq-create').style.getPropertyValue('--angle') === '12deg',
    )
    assert.equal(await tip.getAttribute('r'), radius)
    if (process.env.NOVEN_EVIDENCE)
      await screen.screenshot({
        path: join(process.env.NOVEN_EVIDENCE, screen === baseline ? 'lamp-initial.png' : 'lamp-updated.png'),
      })
    await screen.mouse.move(20, 20)
    await screen.waitForFunction(() => document.querySelector('.sq-agent [data-tip]').getAttribute('cy') === '65')
  }
  await candidate.bringToFront()
  await button(chat, '关闭').first().click()
  await button(candidate, '选择界面元素').click()
  await lamp.click({ force: true })
  await button(dock, '指给助手').waitFor()
  await writeFile(inputFile, 'export const notValid = /')
  await candidate.getByText('更新失败，仍在使用上一版').waitFor()
  assert.equal(await lamp.getAttribute('r'), '1.3')
  // A previously valid selection is no longer actionable after an external edit.
  await button(dock, '指给助手').click()
  await dock.getByText('对应源码已变化，请在最新预览里重新选取。', { exact: false }).waitFor()
  await button(dock, '指给助手').waitFor({ state: 'hidden' })
  await dock.locator('[role=alert]').getByRole('button', { name: '关闭' }).click()
  await button(candidate, '选择界面元素').click()
  await lamp.click({ force: true })
  await candidate.getByText('标记失败，请重新选择').waitFor()
  await writeFile(inputFile, next)
  await candidate.getByText('标记失败，请重新选择').waitFor({ state: 'hidden' })
  await button(candidate, '选择界面元素').click()
  await lamp.click({ force: true })
  await button(dock, '指给助手').waitFor()
  await compareCanvas(dir, candidate, baseline)
  await Promise.all([baseline.waitForEvent('close'), button(baseline, '关闭对照').click()])
  assert.deepEqual(errors, [])
  await checkPointDestination(page, dock, chat, request)
  console.log(
    'Pointing, live CSS, working comparison, door and lamp motion, build failure recovery and stale target verified.',
  )
  return { lampFile, original, next }
}

async function whileCheckingSource(page, dock, action) {
  const checked = Promise.withResolvers()
  const release = Promise.withResolvers()
  const endpoint = '**/api/engineering'
  async function delay(route) {
    if (route.request().postDataJSON()?.op !== 'selection') return route.continue()
    const response = await route.fetch()
    checked.resolve(await response.json())
    await release.promise
    await route.fulfill({ response })
  }
  await page.route(endpoint, delay)
  try {
    const returned = page.waitForResponse(r => r.url().endsWith('/api/engineering') && r.request().postDataJSON()?.op === 'selection')
    await button(dock, '指给助手').click()
    const result = await Promise.race([checked.promise, returned])
    assert.equal(result.valid, true)
    await action()
    release.resolve()
    await returned
  } finally {
    release.resolve()
    await page.unroute(endpoint, delay)
  }
}

// A late source check must return to the draft that requested it, even if another
// conversation is open and the author has already started writing there.
async function checkPointDestination(page, dock, chat, input) {
  await page.bringToFront()
  await button(page, '打开助手').first().click()
  await chat.getByText('副本的小点已缩小', { exact: true }).first().waitFor()
  const earlier = '留给第一段对话的草稿'
  const later = '另一段对话的文字'
  await input.fill(earlier)
  await whileCheckingSource(page, dock, async () => {
    await button(chat, '本项目的对话').click()
    await button(chat, '新对话').click()
    await input.waitFor()
    assert.equal(await input.inputValue(), '')
    await input.fill(later)
  })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.equal(await input.inputValue(), later)
  await button(chat, '本项目的对话').click()
  await chat.locator('.nv-conversation').first().click()
  await page.waitForFunction(() => document.querySelector('.nv-compose textarea')?.value.includes('RoomEntrances.tsx'))
  const value = await input.inputValue()
  assert.ok(value.startsWith(earlier + '\n'))
  assert.equal(value.split('RoomEntrances.tsx').length, 2)
  await input.fill('')
  await button(chat, '关闭').first().click()
  console.log('Delayed source location reached its original draft exactly once.')
}

async function compareCanvas(dir, candidate, baseline) {
  const style = join(dir, 'noven/assets/spatial-project.css')
  const script = join(dir, 'noven/assets/spatial-body.js')
  const css = await readFile(style, 'utf8')
  const js = await readFile(script, 'utf8')
  try {
    await writeFile(style, css + '\n:root{--nv-compare:updated}\n')
    await writeFile(script, js + '\ndocument.documentElement.dataset.compareTest="updated";\n')
    await button(candidate.locator('.nv-start'), '新建项目').click()
    await candidate.locator('[data-make=create]').click()
    await candidate.locator('.nv-found-name input[name=title]').fill('对照实验')
    await candidate.locator('.nv-found-name input[name=title]').press('Enter')
    await candidate
      .frameLocator('.nv-sp-frame')
      .locator('#hall-starter')
      .getByRole('heading', { name: '对照实验' })
      .waitFor()
    for (const screen of [candidate, baseline]) {
      await screen.bringToFront()
      if (screen === baseline) {
        await screen.reload()
        await screen.locator('.nv-side-foot [data-action=projects]').click()
        await screen.locator('.nv-me-libbox-hit').getByText('对照实验',{exact:true}).click()
      }
      const frame = screen.frameLocator('.nv-sp-frame')
      await frame.locator('#hall-starter').getByRole('heading', { name: '对照实验' }).waitFor()
      const result = await frame
        .locator('html')
        .evaluate((el) => [getComputedStyle(el).getPropertyValue('--nv-compare').trim(), el.dataset.compareTest || ''])
      assert.deepEqual(result, screen === candidate ? ['updated', 'updated'] : ['', ''])
    }
  } finally {
    await writeFile(style, css)
    await writeFile(script, js)
  }
}
