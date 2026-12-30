/** Drive the real project window against a local, isolated replacement for the original chat command. */
import { launchTestBrowser } from './test-browser.mjs'
import assert from 'node:assert/strict'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { profile } from './support.mjs'
import { checkHistory, checkMissingTicket } from './original-history.mjs'

const data = await profile({ NODE_OPTIONS: '--import=' + new URL('./original-host.mjs', import.meta.url) })
const chat = {
  kind: 'chat', orcaSessionId: 'd06db104-f633-4f01-b617-6cb81059b858', title: '渡船到港',
  agent: 'Codex', worktreeId: 'repo::/Volumes/创作/港口', workspace: '港口', state: 'done',
}
const prompt = { kind: 'message', role: 'user', text: '船到哪了？' }
const reply = (text, state) => ({ kind: 'message', role: 'assistant', text, state })
const source = { chats: [chat], entries: [], verdict: { status: 'done', outcome: 'success' } }
async function publish(entries) {
  source.entries = entries
  await writeFile(join(data.home, 'host.tmp'), JSON.stringify(source))
  await rename(join(data.home, 'host.tmp'), join(data.home, 'host.json'))
}
async function calls(verb) {
  const log = await readFile(join(data.home, 'calls'), 'utf8')
  return log.trim().split('\n').map(line => JSON.parse(line)).filter(args => args[1] === verb)
}

let browser
try {
  const previous = reply('港口来了一班渡船。')
  await publish([previous])
  const { url } = await data.start()
  browser = await launchTestBrowser()
  const page = await browser.newPage({ viewport: { width: 1320, height: 830 } })
  page.setDefaultTimeout(6500)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  const click = name => page.getByRole('button', { name, exact: true }).first().click()
  const shot = async name => {
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, name + '.png'), animations: 'disabled' })
  }
  await page.goto(url)
  await click('新建项目')
  await page.locator('[data-make=create]').click()
  await page.locator('.nv-found-name input[name=title]').fill('潮声')
  await click('创建项目')
  await page.frameLocator('.nv-sp-frame').locator('#hall-starter').waitFor()
  await click('打开助手')
  await click('接续原对话')
  await click('其他工作区')
  await page.getByRole('button', { name: /渡船到港/ }).first().click()
  await click('关联并打开')
  const input = page.getByLabel('回复原对话')
  const log = page.getByRole('log')
  await log.getByText(previous.text, { exact: true }).waitFor()
  const box = page.locator('.nv-chat-outbox')
  const syncing = box.getByText('正在同步回复', { exact: true })
  const later = box.getByText('尚未核对到完整回复', { exact: true })
  const draft = '先问问船长。'
  const progress = reply('我去看一下航线。')
  // The history returned before the success receipt can already contain a
  // plausible answer. Check again after success without replaying the send.
  const history = []
  await page.route('**/api/assistants', async route => {
    const { op } = route.request().postDataJSON()
    if (op === 'originalSend') {
      const response = await route.fetch()
      await publish([prompt, reply('这是较早的记录。')])
      return route.fulfill({ response })
    }
    if (op === 'originalWait') await publish([prompt, progress, { ...reply('', 'done'), name: '码头助手' }])
    if (op === 'originalRead') history.push(source.entries.at(-1)?.text)
    await route.continue()
  })
  await input.fill(prompt.text)
  assert.ok(await page.getByRole('button', { name: '发送', exact: true }).isEnabled())
  await input.press('Enter')
  await log.getByText(progress.text, { exact: true }).waitFor()
  assert.deepEqual(history.slice(-2), ['这是较早的记录。', ''])
  assert.equal(await log.getByText('码头助手', { exact: true }).count(), 0)
  await syncing.waitFor()
  await input.fill(draft)
  for (const [text, state] of [['正在联系船长', 'running'], ['暂时没有信号', 'failed'], ['已取消查询', 'cancelled']]) {
    await publish([prompt, progress, reply(text, state)])
    await log.getByText(text, { exact: true }).waitFor()
    assert.equal(await syncing.count(), 1, state)
    assert.equal(await log.getByRole('button', { name: '对照这条回复' }).count(), 0)
    assert.equal(await input.inputValue(), draft)
    if (state === 'running') {
      await shot('片段未算收到')
      await page.reload()
      await log.getByText(text, { exact: true }).waitFor()
      await syncing.waitFor()
    }
  }
  await later.waitFor({ timeout: 16000 })
  await click('对话选项')
  await page.getByRole('menuitem', { name: '浮在画布上' }).click()
  await click('收成贴纸')
  const sticker = page.locator('.nv-mini-chat[data-alert]')
  await sticker.waitFor()
  assert.match(await sticker.innerText(), /回复待核对/)
  await sticker.click()
  await later.waitFor()
  await shot('尚未核对到完整回复')
  const reads = (await calls('read')).length
  await page.waitForTimeout(1350)
  assert.equal((await calls('read')).length, reads, 'automatic reads stop at the limit')
  await page.reload()
  await log.getByText('已取消查询', { exact: true }).waitFor()
  assert.ok(await later.isVisible())
  assert.equal(await input.inputValue(), draft)
  const next = { ...prompt, text: '还有多久开船？' }
  const nextAnswer = reply('明天早上。')
  const refresh = box.getByRole('button', { name: '刷新', exact: true })
  await publish([prompt, progress, next, nextAnswer])
  await refresh.click()
  await log.getByText(nextAnswer.text, { exact: true }).waitFor()
  assert.ok(await later.isVisible(), 'a new user message does not confirm an earlier progress note')
  await publish([prompt, reply('已经抵达东码头。', 'completed'), next, nextAnswer])
  await refresh.click()
  await log.getByText('已经抵达东码头。', { exact: true }).waitFor()
  await box.waitFor({ state: 'hidden' })
  assert.equal(await input.inputValue(), draft)
  assert.equal(await log.getByRole('button', { name: '对照这条回复' }).count(), 2)
  await shot('完整回复到达')
  await page.reload()
  await log.getByText('已经抵达东码头。', { exact: true }).waitFor()
  assert.equal(await box.count(), 0)
  assert.equal(await input.inputValue(), draft)
  assert.deepEqual((await calls('send')).map(args => args[3]), ['--text=' + prompt.text])
  assert.equal((await calls('wait')).length, 1)
  assert.deepEqual(errors, [])
  console.log('收到回执后重新读取，未用先前的记录、助手名或进度说明确认回复。')
  console.log('生成中、失败、取消均未算收到。达到上限停止自动核对，贴纸和重开保留提醒，刷新读到完整答复。')
  console.log('后续问答没有销掉前一条提醒。实际发送 1 次，成功回执 1 次，自动重发 0 次，未发草稿保留。')

  // Two identical prompts have independent tickets. Let the second succeed
  // first and withhold the original's refusal until after reopening the page.
  await page.unroute('**/api/assistants')
  const again = { ...prompt, text: '继续' }
  const refused = { status: 'refused', reason: 'no longer queued' }
  const done = { status: 'done', outcome: 'success' }
  const refusedText = box.getByText('原应用拒绝了这条消息。', { exact: true })
  const queued = box.getByText('排队中', { exact: true })
  source.verdict = { status: 'timed_out', stage: 'queued' }
  source.delivery = 'admitted_queued'
  source.verdicts = {}
  await publish(source.entries)
  const post = async () => {
    await input.fill(again.text)
    const result = page.waitForResponse(r => r.url().endsWith('/api/assistants') &&
      r.request().postDataJSON().op === 'originalSend')
    await input.press('Enter')
    const { ticket } = await (await result).json()
    assert.ok(ticket)
    return ticket
  }
  const first = await post()
  await queued.waitFor()
  const second = await post()
  await queued.nth(1).waitFor()
  assert.notEqual(first, second)
  source.verdicts[second] = done
  const harbor = reply('门口的渡船已经靠岸。', 'completed')
  await publish([...source.entries, again, harbor])
  await log.getByText(harbor.text, { exact: true }).waitFor()
  await syncing.waitFor()
  await queued.waitFor()
  await input.fill(draft)
  await page.reload()
  await syncing.waitFor()
  await queued.waitFor()
  source.verdicts[first] = refused
  await publish(source.entries)
  await refusedText.waitFor()
  await syncing.waitFor({ state: 'hidden', timeout: 3400 })
  assert.equal(await box.locator('small').count(), 1, 'only the refused prompt remains')
  assert.equal(await input.inputValue(), draft)
  await shot('同文首条被拒后第二条已核对')
  await page.reload()
  await refusedText.waitFor()
  await click('取回原文')
  assert.equal(await input.inputValue(), draft + '\n\n' + again.text)
  assert.equal((await calls('send')).length, 3)

  // Refusal can arrive while the next send is still waiting for its ticket.
  // Hold the real local send response. Do not depend on a chosen timer delay.
  const third = await post()
  await queued.waitFor()
  const held = Promise.withResolvers()
  const release = Promise.withResolvers()
  const pause = async route => {
    if (route.request().postDataJSON().op !== 'originalSend') return route.continue()
    const response = await route.fetch()
    held.resolve()
    await release.promise
    await route.fulfill({ response })
  }
  await page.route('**/api/assistants', pause)
  const last = post()
  try {
    await Promise.race([held.promise, last.then(() => assert.fail('the response must be held until refusal'))])
    source.verdicts[third] = refused
    await publish(source.entries)
    await refusedText.waitFor()
    assert.ok(await page.getByRole('button', { name: '取回原文' }).isDisabled())
  } finally {
    release.resolve()
  }
  const fourth = await last
  await queued.waitFor()
  await page.unroute('**/api/assistants', pause)
  source.verdicts[fourth] = done
  await publish(source.entries)
  await syncing.waitFor()
  await page.reload()
  await syncing.waitFor()
  const nextStop = reply('下一站是北岸灯塔。')
  await publish([...source.entries, again, nextStop])
  await log.getByText(nextStop.text, { exact: true }).waitFor()
  await syncing.waitFor({ state: 'hidden', timeout: 3400 })
  await refusedText.waitFor()
  await click('取回原文')
  assert.equal(await input.inputValue(), again.text)
  assert.equal(await box.count(), 0)
  assert.deepEqual((await calls('send')).slice(1).map(args => args[3]), Array(4).fill('--text=' + again.text))
  assert.deepEqual(errors, [])
  console.log('同文四次手动发送，原应用明确拒绝两条。先收到后一条成功、下一条还在发送时收到拒绝都逐条核对。')
  console.log('重开前后被拒原文可取回，未误用历史答复，自动重发 0 次。')
  await checkMissingTicket({ page, input, log, box, source, publish, calls, click, errors })
  await checkHistory({ page, input, log, box, source, publish, calls, shot, click })
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  await data.dispose()
}
