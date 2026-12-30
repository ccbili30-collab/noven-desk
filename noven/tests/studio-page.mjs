import assert from 'node:assert/strict'
import { readFile, readdir, rename } from 'node:fs/promises'
import { join } from 'node:path'

/** Exercise the default read, not the more powerful cross-page grant. */
export async function checkPage({ page, c, begin, look, call, arrange, disk, root, waitUntil }) {
  const withHidden = () => call('noven_canvas_get_state', { hidden: true })
  await begin('project-page', true)
  const first = await look()
  assert.equal(first.atSend.cap, 'workspace-board')
  assert.equal(first.canvas_layout.length, 45)
  assert.equal(first.totalHidden, 0)
  for (const field of ['entries', 'totalEntries', 'hidden']) assert.ok(!(field in first))
  const original = await readdir(root)
  const cards = first.canvas_layout
    .slice(0, 9)
    .reverse()
    .map(({ id }, i) => ({ id, title: '入口' + (i + 1) }))
  const op = { kind: 'curate', cards, hideOthers: true }
  const saved = await arrange(first.revision, [op])
  assert.equal(saved.status, 'saved')
  assert.equal(saved.items.filter((tile) => tile.hidden).length, 36)
  assert.equal(saved.total, 45)
  const arranged = await look()
  const ordered = [...arranged.canvas_layout].sort((a, b) => a.row - b.row || a.col - b.col)
  assert.deepEqual(
    ordered.map(({ id, title }) => ({ id, title })),
    cards
  )
  assert.deepEqual(
    ordered.map(({ row, col }) => [row, col]),
    cards.map((_, i) => [2 * Math.floor(i / 3), 4 * (i % 3)])
  )
  assert.equal(arranged.totalHidden, 36)
  assert.ok(!('entries' in arranged) && !('hidden' in arranged))
  const tucked = await withHidden()
  assert.equal(tucked.revision, arranged.revision)
  assert.equal(tucked.hidden.length, 36)
  assert.ok(!('entries' in tucked))
  const directory = await look('')
  assert.equal(directory.entries.length, 45)
  assert.equal(directory.totalEntries, 45)
  assert.ok(!('hidden' in directory))
  const layout = await disk()
  assert.ok(layout.includes('tucked'))
  assert.deepEqual(
    (await readdir(root)).filter((name) => name !== '.noven'),
    original.filter((name) => name !== '.noven')
  )
  await assert.rejects(arrange(first.revision, [op]), /deskChanged/)
  const next = await look()
  await assert.rejects(
    arrange(next.revision, [
      { kind: 'label', id: cards[0].id, title: '不应写入' },
      { kind: 'hide', id: 'file-已移走.md' }
    ]),
    /deskSticker/
  )
  assert.equal(await disk(), layout)
  await c.locator('#grid-board').focus()
  await page.keyboard.press('Meta+z')
  await waitUntil(async () => !(await disk()).includes('tucked'))
  const undone = await look()
  assert.deepEqual(undone.canvas_layout, first.canvas_layout)
  const id = cards[1].id
  await c.locator('article.sticker[data-id="' + id + '"]').click()
  await begin('selected-at-send', true)
  const selected = await look()
  assert.equal(selected.selected, id)
  await arrange(selected.revision, [{ kind: 'hide', id }])
  const summary = await look()
  assert.equal(summary.totalHidden, 1)
  await assert.rejects(arrange(summary.revision, [{ kind: 'restore', id }]), /deskSticker/)
  const listing = await look('')
  assert.ok(listing.entries.some(e => e.source === id))
  const originalLayout = await disk()
  await assert.rejects(arrange(listing.revision, [
    {kind:'portal',source:id,title:'不要顺带改名',col:0,row:2,w:4,h:2}
  ]), /deskPlan|deskSticker/)
  assert.equal(await disk(), originalLayout)
  const hidden = await withHidden()
  assert.deepEqual(hidden.hidden, [id])
  assert.equal(hidden.selected, undefined)
  await arrange(hidden.revision, [{ kind: 'restore', id }])
  const restored = await look()
  assert.equal(restored.canvas_layout.length, 45)
  assert.equal(restored.selected, id)
  // "Tidy up" can mean keeping every original visible. One page is still a single edit.
  const full = restored.canvas_layout.map(({ id }) => ({ id })).reverse()
  const placed = await arrange(restored.revision, [{ kind: 'curate', cards: full }])
  assert.equal(placed.status, 'saved')
  const reordered = await look()
  assert.equal(reordered.totalHidden, 0)
  assert.deepEqual(
    reordered.canvas_layout.sort((a, b) => a.row - b.row || a.col - b.col).map(({ id }) => ({ id })),
    full
  )
  const prior = await disk()
  await assert.rejects(
    arrange(reordered.revision, [{ kind: 'curate', cards: [...full, full[0]], hideOthers: true }]),
    /deskCard/
  )
  assert.equal(await disk(), prior)
  await c.locator('#grid-board').focus()
  await page.keyboard.press('Meta+z')
  await waitUntil(async () => (await disk()) !== prior)
  const reset = await look()
  assert.deepEqual(reset.canvas_layout, restored.canvas_layout)
  // A deliberate arrangement is the baseline for undo, including a hidden item and a title.
  const previousId = cards.at(-1).id
  await arrange(reset.revision, [
    { kind: 'label', id, title: '作者的名字' },
    { kind: 'move', id, col: 0, row: 5 },
    { kind: 'hide', id: previousId }
  ])
  const custom = await withHidden()
  assert.deepEqual(custom.hidden, [previousId])
  assert.equal(custom.canvas_layout.find((tile) => tile.id === id).title, '作者的名字')
  const changed = await arrange(custom.revision, [op])
  assert.equal(changed.status, 'saved')
  assert.equal((await look()).totalHidden, 36)
  await c.locator('#grid-board').focus()
  await page.keyboard.press('Meta+z')
  await waitUntil(async () => (await disk()).includes('作者的名字'))
  const recovered = await withHidden()
  assert.deepEqual(recovered.canvas_layout, custom.canvas_layout)
  assert.deepEqual(recovered.hidden, custom.hidden)
  assert.equal(await readFile(join(root, '甲', '海风.md'), 'utf8'), '甲')
  console.log('单页整理 45 → 9、45 张全量调序、拒绝重复、手动撤销、失效请求、收起与恢复、沿用自定义排版通过')
}

// The broker can dispatch a write before the browser receives its read acknowledgement.
async function submitBeforeConfirmation(page, read, arrange, partial, label) {
  const host = page.frameLocator('iframe').locator('body')
  await host.evaluate(() => {
    const original = window.fetch
    const hold = Promise.withResolvers()
    window.releaseRead = () => { window.fetch = original; hold.resolve() }
    window.fetch = async (...args) => {
      const result = await original(...args)
      if (result.url.endsWith('/hand') && JSON.parse(args[1].body).op === 'reply') {
        window.fetch = original
        window.holdingRead = true
        await hold.promise
      }
      return result
    }
  })
  try {
    const complete = await read({ offset: partial.nextOffset })
    assert.equal(complete.revision, partial.revision)
    const taken = page.waitForResponse(async response =>
      response.url().endsWith('/hand') && response.request().postDataJSON().op === 'take' &&
      (await response.json()).request?.action === 'arrange')
    const saving = arrange(complete.revision, [label])
    const [result] = await Promise.all([saving, taken.then(async () => {
      await host.evaluate(() => window.releaseRead())
    })])
    assert.equal(await host.evaluate(() => window.holdingRead), true)
    assert.equal(result.status, 'saved')
  } finally {
    await host.evaluate(() => {
      window.releaseRead()
      delete window.releaseRead
      delete window.holdingRead
    })
  }
  console.log('补读结果已被接收，确认稍晚到达时，紧接着的合法改名仍成功。')
}

/** The continuation must cover the unread tail before an action may reflow all stickers. */
export async function checkPaged({ begin, look, arrange, call, disk, page, cancelLastRead, c, root, waitUntil }) {
  await begin('project-paged', false)
  const head = await look()
  assert.equal(head.totalStickers, 181)
  assert.equal(head.canvas_layout.length, 180)
  assert.ok(head.nextOffset)
  const first = head.canvas_layout[0].id
  const read = (args) => call('noven_canvas_get_state', args)
  const missing = (await read({ offset: head.nextOffset })).canvas_layout[0]
  const theme = await read({ theme: true })
  assert.equal(theme.pages[0].stickers.length, 181)
  assert.equal(theme.truncated, false)
  assert.ok(!('nextOffset' in theme))
  const mixed = await read({ theme: true, folder: '' })
  assert.deepEqual(mixed.pages, theme.pages)
  assert.equal(mixed.entries.length, 180)
  assert.equal(mixed.nextOffset, 180)
  const rest = await read({ theme: true, folder: '', offset: mixed.nextOffset })
  assert.equal(rest.revision, mixed.revision)
  assert.equal(rest.entries.length, 1)
  assert.equal(rest.truncated, false)
  assert.ok(!('pages' in rest) && !('nextOffset' in rest))

  await begin('project-folder', true)
  const external = await read({ theme: true, folder: '甲' })
  assert.equal(external.totalEntries, 181)
  const file = external.entries[0].path
  const folder = c.locator('article[data-id="dir-甲"]')
  await waitUntil(async () => (await folder.textContent()).includes('181'))
  await rename(join(root, file), join(root, '乙', '移出的原件.md'))
  await page.frameLocator('iframe').locator('body').evaluate(() => window.dispatchEvent(new Event('focus')))
  await waitUntil(async () => (await folder.textContent()).includes('180'))
  await assert.rejects(read({ theme: true, folder: '甲', offset: external.nextOffset }), /deskChanged/)
  const refreshed = await read({ theme: true, folder: '甲' })
  assert.equal(refreshed.entries.length, 180)
  assert.equal(refreshed.truncated, false)
  assert.ok(refreshed.entries.some(row => !external.entries.some(old => old.source === row.source)))
  console.log('目录前项移出，拒绝沿用旧的续读位置，重看能找到之前的末项。')

  // Knowing a valid ID from another scope or a prior read does not grant access on a new page receipt.
  const id = missing.id
  const label = { kind: 'label', id, title: '最后一张' }
  const face = { kind: 'face', id, art: 'studio', caption: '海边的来信' }
  const neighbor = { kind: 'move', id: first, col: missing.col, row: missing.row }
  const stored = () => disk().catch((e) => {
    if (e.code !== 'ENOENT') throw e
    return null
  })
  const before = await stored()
  await begin('project-access', false)
  await look()
  await assert.rejects(read({ theme: true, folder: '', offset: mixed.nextOffset }), /deskChanged/)
  for (const ops of [
    [label], [face], [{ kind: 'resize', id, w: 3, h: 2 }], [{ kind: 'move', id, col: 0, row: 0 }],
    [{ kind: 'place', id, col: 0, row: 0, w: 3, h: 2 }], [{ kind: 'hide', id }],
    [{ ...label, id: first }, label], [{ kind: 'hide', id: first }, label]
  ]) {
    const page = await look()
    assert.notEqual(page.revision, theme.revision)
    assert.ok(!page.canvas_layout.some(t => t.id === id))
    await assert.rejects(arrange(page.revision, ops), /deskSticker/)
  }
  const preview = await look()
  await assert.rejects(call('noven_canvas_arrange', { revision: preview.revision, preview: true, ops: [face] }), /deskSticker/)
  await assert.rejects(arrange((await look()).revision, [neighbor]), /deskIncomplete/)
  assert.equal(await stored(), before)
  const prefix = await look()
  const isReply = req => req.url().endsWith('/hand') && req.postDataJSON()?.op === 'reply'
  const intercept = async route => {
    if (isReply(route.request())) await cancelLastRead()
    return route.continue()
  }
  await page.route('**/api/noven-spatial/hand', intercept)
  try {
    const late = page.waitForResponse(r => isReply(r.request()))
    await assert.rejects(read({ offset: prefix.nextOffset }), /停止/)
    assert.equal((await (await late).json()).ok, false)
  } finally {
    await page.unroute('**/api/noven-spatial/hand', intercept)
  }
  await assert.rejects(arrange(prefix.revision, [label]), /deskSticker/)
  assert.equal(await stored(), before)
  console.log('最后一批回信送达前被取消，原凭据没有取得该批修改权。')
  const seen = await look()
  const firstLabel = { ...label, id: first, title: '先读到的那张' }
  assert.equal((await arrange(seen.revision, [firstLabel])).status, 'saved')
  const partial = await look()
  assert.equal(partial.canvas_layout.find(t => t.id === first)?.title, firstLabel.title)
  await submitBeforeConfirmation(page, read, arrange, partial, label)
  const check = await look()
  const checked = await read({ offset: check.nextOffset })
  assert.equal([...check.canvas_layout, ...checked.canvas_layout].find(t => t.id === id)?.title, label.title)
  console.log('整主题一次读完，目录单独续读。拒绝猜编号、试放、混改和挤动未读贴纸，补读后改名成功。')
  await begin('project-paged-reorder', false)
  const curate = { kind: 'curate', cards: [{ id: first }], hideOthers: true }
  const compose = { kind: 'compose' }
  for (const ops of [[compose], [curate], [{ kind: 'hide', id: first }, compose]]) {
    const page = await look()
    await assert.rejects(arrange(page.revision, ops), /deskIncomplete/)
  }
  const latest = await look()
  assert.deepEqual(latest.canvas_layout, check.canvas_layout)
  const tail = await call('noven_canvas_get_state', { offset: latest.nextOffset })
  assert.equal(tail.revision, latest.revision)
  assert.equal(tail.canvas_layout.length, 1)
  const result = await arrange(tail.revision, [curate])
  assert.equal(result.status, 'saved')
  assert.equal(result.pages[0].hidden, 180)
  const saved = await look()
  assert.equal(saved.canvas_layout.length, 1)
  assert.equal(saved.totalHidden, 180)
  assert.equal(saved.truncated, false)
  await arrange(saved.revision, [{ kind: 'hide', id: first }])
  const empty = await look()
  assert.equal(empty.totalHidden, 181)
  assert.deepEqual(empty.canvas_layout, [])
  assert.equal(empty.truncated, false)
  assert.ok(!('nextOffset' in empty) && !('hidden' in empty) && !('entries' in empty))
  const callHidden = (offset = 0) => call('noven_canvas_get_state', { hidden: true, offset })
  const tucked = await callHidden()
  assert.equal(tucked.hidden.length, 180)
  assert.equal(tucked.nextOffset, 180)
  const last = await callHidden(tucked.nextOffset)
  assert.equal(last.hidden.length, 1)
  assert.equal(last.truncated, false)
  assert.equal(last.revision, tucked.revision)
  const entries = await look('')
  assert.equal(entries.totalEntries, 181)
  assert.equal(entries.nextOffset, 180)
  const end = await call('noven_canvas_get_state', { folder: '', offset: entries.nextOffset })
  assert.equal(end.entries.length, 1)
  assert.equal(end.truncated, false)
  assert.equal(end.revision, last.revision)
  await arrange(end.revision, [{ kind: 'restore', id: last.hidden[0] }])
  assert.equal((await look()).canvas_layout[0].id, last.hidden[0])
  console.log('分批读满 181 张才可重排。收起后默认一次看完，按需分页查原件及收起项，可恢复末项。')
}
