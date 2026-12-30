/** Continuation of the isolated original chat. Every post is a real keypress. */
import assert from 'node:assert/strict'

export async function checkHistory({ page, input, log, box, source, publish, calls, shot, click }) {
  const sent = (await calls('send')).length
  const user = text => ({ kind: 'message', role: 'user', text })
  const reply = (text, state = 'completed') => ({ kind: 'message', role: 'assistant', text, state })
  const pair = i => [user('读哪一页？' + i), reply('港口的故事，第' + i + '页。')]
  const recent = (...rows) => rows.flat().slice(-100)
  const next = user('继续')
  const queued = box.getByText('排队中', { exact: true })
  const syncing = box.getByText('正在同步回复', { exact: true })
  const send = async () => {
    await input.fill(next.text)
    await input.press('Enter')
    await page.waitForFunction(() => document.querySelector('.nv-compose textarea')?.value === '')
  }
  const queuedStatus = { status: 'timed_out', stage: 'queued' }
  const done = { status: 'done', outcome: 'success' }
  const start = recent([next, reply('早先的回复。')], ...Array.from({ length: 49 }, (_, i) => pair(i)))
  assert.equal(start.length, 100)
  source.limited = true
  source.verdict = queuedStatus
  await publish(start)
  await page.reload()
  await log.getByText(start.at(-1).text, { exact: true }).waitFor()
  await send()
  await queued.waitFor()
  await send()
  await queued.nth(1).waitFor()
  source.verdict = done
  await publish(start)
  await syncing.nth(1).waitFor()
  await input.fill('海上有雾。')
  await page.reload()
  await syncing.nth(1).waitFor()

  // The earlier "continue" is gone. The two new rows are still identifiable.
  const first = [next, reply('第一艘船回港。')]
  const partial = [next, reply('第二艘还在海上。', 'running')]
  await publish(recent(start, first, partial))
  await log.getByText(partial[1].text, { exact: true }).waitFor()
  await syncing.nth(1).waitFor({ state: 'hidden' })
  await syncing.waitFor()
  const another = [next, reply('另一趟船的答复。')]
  await publish(recent(start, first, partial, another))
  await log.getByText(another[1].text, { exact: true }).waitFor()
  await page.reload()
  await log.getByText(another[1].text, { exact: true }).waitFor()
  assert.equal(await syncing.count(), 1, 'a later answer must not confirm the second request')
  const second = [next, reply('第二艘也到港了。')]
  await publish(recent(start, first, second, another))
  await log.getByText(second[1].text, { exact: true }).waitFor()
  await box.waitFor({state:'hidden'})
  assert.equal(await input.inputValue(), '海上有雾。')
  assert.equal((await calls('send')).length - sent, 2)
  await shot('旧记录移出后两条分别核对')
  console.log('旧同文滑出一百条后，两条新消息按原顺序认领。另一轮答复未代领第二条，重开未丢草稿。')

  // A cancelled request must retain its position until it appears in history,
  // even if the author has already recovered the text and closed the app.
  source.limited = false
  source.verdict = { status:'done', outcome:'cancellation' }
  const before = pair('傍晚')
  await publish(before)
  await page.reload()
  await log.getByText(before[1].text, { exact:true }).waitFor()
  await send()
  await box.getByText('已中止', { exact:true }).waitFor()
  await click('取回原文')
  assert.equal(await input.inputValue(), next.text)
  assert.equal((await calls('send')).length - sent, 3)
  source.verdict = done
  await publish(before)
  await page.reload()
  await log.getByText(before[1].text, { exact:true }).waitFor()
  await input.press('Enter')
  await syncing.waitFor()
  await publish([...before, next, reply('刚刚取消。', 'cancelled'), next, reply('现在的答复。')])
  await log.getByText('现在的答复。', { exact:true }).waitFor()
  await box.waitFor({state:'hidden', timeout:3500})
  console.log('先收到取消、记录后到。取回原文并重开后手动发送，同文仍对应第二个位置。')

  // A missing stretch cannot be bridged by another matching word.
  await send()
  await syncing.waitFor()
  await publish([...source.entries, next, reply('先看一看。', 'running')])
  await log.getByText('先看一看。', { exact:true }).waitFor()
  source.limited = true
  const unrelated = recent(...Array.from({length:49}, (_,i)=>pair(200+i)), next, reply('另一条完整回复。'))
  await publish(unrelated)
  await page.reload()
  await log.getByText('另一条完整回复。', {exact:true}).waitFor()
  await syncing.waitFor()
  assert.equal((await calls('send')).length - sent, 5)
  await shot('原发言不在可读范围时保留提醒')
  console.log('前后记录完全接不上时保留提醒。五次手动发送，实际五次，没有自动重发。')
}

/** Take away the return path after the local original has accepted the text.
 * A user who checks and manually repeats it must still get a fresh position. */
export async function checkMissingTicket({ page, input, log, box, source, publish, calls, click, errors }) {
  const sent = (await calls('send')).length
  const reply = (text, state = 'completed') => ({ kind: 'message', role: 'assistant', text, state })
  source.limited = false
  source.verdict = { status:'done', outcome:'success' }
  for (const [index, mode] of ['lost','interrupted'].entries()) {
    const question = { kind: 'message', role:'user', text: index ? '接着往下。' : '写下一节。' }
    const head = reply('码头第' + index + '页。')
    await publish([head])
    await page.reload()
    await log.getByText(head.text, {exact:true}).waitFor()
    const accepted = Promise.withResolvers()
    const release = Promise.withResolvers()
    const interrupt = async route => {
      if (route.request().postDataJSON().op !== 'originalSend') return route.continue()
      const response = await route.fetch()
      const receipt = await response.json()
      accepted.resolve(receipt.ticket)
      if (mode === 'interrupted') {
        await release.promise
        await route.abort().catch(()=>{})
      } else {
        await route.fulfill({status:400,json:{error:'原应用未确认送达。'}})
      }
    }
    await page.route('**/api/assistants', interrupt)
    try {
      await input.fill(question.text)
      await input.press('Enter')
      assert.ok(await Promise.race([accepted.promise,
        page.waitForTimeout(4000).then(()=>undefined)]))
      if (mode === 'lost') {
        await page.getByRole('alert').filter({hasText:'未确认送达'}).waitFor()
        assert.deepEqual(errors, ['Failed to load resource: the server responded with a status of 400 (Bad Request)'])
        errors.length = 0
      }
      await page.reload()
      await log.getByText(head.text, {exact:true}).waitFor()
    } finally {
      release.resolve()
      await page.unroute('**/api/assistants',interrupt)
    }
    assert.equal(await input.inputValue(), question.text)
    await click('已核对')
    assert.equal((await calls('send')).length, sent + index*2 + 1)
    await input.press('Enter')
    const status = box.getByText('正在同步回复', {exact:true})
    await status.waitFor()
    const progress = reply('后来那封刚动笔。','running')
    await publish([head,question,reply('第一封写好了。'),question,progress])
    await log.getByText(progress.text, {exact:true}).waitFor()
    await page.reload()
    await log.getByText(progress.text, {exact:true}).waitFor()
    assert.equal(await status.count(), 1, 'the second ticket must not reuse the late first reply')
    await publish([head,question,reply('第一封写好了。'),question,reply('后来那封也写好了。')])
    await log.getByText('后来那封也写好了。', {exact:true}).waitFor()
    await box.waitFor({state:'hidden'})
    assert.equal((await calls('send')).length, sent + index*2 + 2)
  }
  console.log('已受理但发送结果丢失、发送途中重开。手动核对并再发同文后，第一条迟到的答复不会确认第二条。')
  const declined = { kind: 'message', role:'user', text:'先看看海。' }
  source.rejectBeforeAdmission = true
  const before = reply('上次来信。')
  await publish([before])
  await page.reload()
  await log.getByText(before.text, {exact:true}).waitFor()
  await input.fill(declined.text)
  await input.press('Enter')
  await page.getByRole('alert').filter({hasText:'原应用拒绝了这条消息。'}).waitFor()
  assert.equal(await input.inputValue(),declined.text)
  assert.equal(await box.count(),0)
  assert.equal((await calls('send')).length, sent + 5)
  delete source.rejectBeforeAdmission
  await publish([before])
  await input.press('Enter')
  await box.getByText('正在同步回复', {exact:true}).waitFor()
  await publish([before,declined,reply('海面很静。')])
  await log.getByText('海面很静。',{exact:true}).waitFor()
  await box.waitFor({state:'hidden'})
  assert.equal((await calls('send')).length, sent + 6)
  console.log('原应用在入队前明确拒绝时保留输入，手动再发仍核对第一条。')
  console.log('六次手动发送，实际六次。主动模拟一次发送结果丢失，除此以外无页面错误。')
}
