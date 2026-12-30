import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

// Delay only delivery. Both calls go through the production server and the real file writer.
async function delayReceipts(studio, both = false) {
  await studio.evaluate((_, both) => {
    const request = window.fetch.bind(window)
    window.delayed = {}
    window.fetch = async (...args) => {
      const response = await request(...args)
      if (args[1]?.method !== 'POST') return response
      const key =
        response.url.includes('/api/noven-doc') && JSON.parse(args[1].body).placement
          ? 'save'
          : both && response.url.endsWith('/hand') && JSON.parse(args[1].body).op === 'handoff'
            ? 'check'
            : null
      if (key) {
        if (key === 'check' || !both) window.fetch = request
        await new Promise((resolve) => {
          window.delayed[key] = resolve
        })
      }
      return response
    }
  }, both)
}

export async function checkHandoff({ page, s, c, begin, look, arrange, disk, waitUntil, root }) {
  // In headless Chrome the outer file page can receive clicks near the bottom of
  // a cross-origin frame. Keep the studio at its original size inside a taller host.
  const viewport = page.viewportSize()
  await page.locator('iframe').evaluate(frame => { frame.style.height = frame.offsetHeight + 'px' })
  await page.setViewportSize({ ...viewport, height: viewport.height + 120 })
  const id = 'file-灯塔.md'
  const card = c.locator('article[data-id="' + id + '"]')
  const studio = s.locator('body')
  const original = await card.locator('.st-title').first().textContent()
  const labelOnDisk = async () => JSON.parse(await disk())['noven.sp3.faces']?.[id]?.label
  const title = '延迟回执'
  const label = async () => arrange((await look()).revision, [{ kind: 'label', id, title }])
  const ready = (key) => waitUntil(() => studio.evaluate((_, key) => !!window.delayed[key], key))
  const release = (key) => studio.evaluate((_, key) => window.delayed[key](), key)
  const shown = (name) => card.getByText(name, { exact: true }).first().waitFor({ timeout: 3000 })
  const undo = async () => {
    await c.locator('#grid-board').evaluate((el) => el.focus({ preventScroll: true }))
    await page.keyboard.press('Meta+z')
  }
  const grab = async () => {
    const box = await card.boundingBox()
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    return { x, y }
  }
  const clearSelection = async () => {
    const stage = c.locator('#stage-wrap')
    const free = await stage.evaluate((el) => {
      const box = el.getBoundingClientRect()
      for (let y = box.height - 35; y > 0; y -= 30) {
        const x = 40
        const node = el.ownerDocument.elementFromPoint(box.left + x, box.top + y)
        if (node && el.contains(node) && !node.closest('article,button,input')) return { x, y }
      }
    })
    assert.ok(free)
    await stage.click({ position: free })
    assert.equal(await s.locator('.nv-sp-focus-panel').count(), 0)
    // The next scenario presses the same sticker. Start outside its 380 ms double-click window.
    await delay(400)
  }
  const writes = []
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes('/api/noven-doc') && r.postDataJSON().placement)
      writes.push(r.postDataJSON().placement)
  })
  await begin('after-write', true)
  await delayReceipts(studio)
  const result = label().catch((error) => error.message)
  await ready('save')
  assert.equal(await labelOnDisk(), title)
  await grab()
  await page.mouse.up()
  const accepted = await result
  assert.equal(accepted.status, 'saved')
  assert.equal(accepted.handedOff, true)
  assert.equal(accepted.items.find((tile) => tile.id === id)?.title, title)
  await shown(title)
  await undo()
  await waitUntil(async () => (await labelOnDisk()) === undefined)
  await shown(original)
  await release('save')
  assert.equal(writes.length, 1)
  console.log('已写入时接手，无须等待原回信，助手如实返回、一次撤销恢复原名')

  await clearSelection()
  await begin('before-write', true)
  const before = await disk()
  const carried = c.locator('article.sticker[data-hand]').first()
  // Use the network request as the start signal. Polling for a transient animation
  // can skip the entire pre-write interval on a slow render.
  const onWrite = () =>
    page.waitForRequest(
      (r) =>
        r.method() === 'POST' && r.url().includes('/api/noven-doc') && !!r.postDataJSON().placement
    )
  const saving = onWrite()
  const stop = label().catch((error) => error.message)
  await saving
  assert.equal(await disk(), before)
  assert.equal(await carried.count(), 1)
  await grab()
  try {
    await carried.waitFor({ state: 'detached' })
    assert.match(await stop, /接手|停止/u)
  } finally {
    await page.mouse.up()
  }
  assert.equal(await disk(), before)
  await shown(original)
  console.log('落笔前按下，松手之前已经停止，不留改名')

  await clearSelection()
  await begin('manual-move', true)
  await delayReceipts(studio, true)
  const saved = label().catch((error) => error.message)
  await ready('save')
  // A short unarranged folder is centered. Dropping fixes the absolute position
  // on the full grid, even if the first write is still awaiting acknowledgement.
  const firstDrop = await card.evaluate((tile) => {
    const board = tile.parentElement
    const offset = board.getBoundingClientRect().top - board.parentElement.getBoundingClientRect().top - 10
    const step = (board.clientWidth + 12) / 12
    return Math.round((offset + 245) / step)
  })
  const start = await grab()
  try {
    await ready('check')
    await page.mouse.move(start.x, start.y + 245, { steps: 12 })
  } finally {
    await page.mouse.up()
  }
  // Two separate human moves while even the handoff acknowledgement is still held.
  await waitUntil(async () => (await card.boundingBox()).y > start.y + 160)
  const again = await grab()
  try {
    await page.mouse.move(again.x, again.y + 193, { steps: 10 })
  } finally {
    await page.mouse.up()
  }
  await release('check')
  assert.equal((await saved).status, 'saved')
  await shown(title)
  const geometry = async () =>
    (JSON.parse(await disk())['noven.sp3:ws:' + root]?.layout['workspace-board'] ?? [])
      .map(({ id, col, row, w, h }) => ({ id, col, row, w, h }))
      .sort((a, b) => a.id.localeCompare(b.id))
  const row = async () => (await geometry()).find((tile) => tile.id === id)?.row
  await waitUntil(async () => (await row()) === firstDrop + 2)
  await undo()
  await waitUntil(async () => (await row()) === firstDrop)
  await undo()
  await waitUntil(async () => (await row()) === 0)
  assert.equal(await labelOnDisk(), title, '两次撤销只还原接手后的两次拖动')
  await release('save')
  await undo()
  await waitUntil(async () => (await labelOnDisk()) === undefined)
  await shown(original)
  console.log('接手后连续拖动两次，两次手动撤销后才撤助手改名')

  // One request, two timings. Check what the assistant claims separately from the author's final position.
  for (const earlyDrop of [false, true]) {
    await clearSelection()
    await begin(earlyDrop ? 'drop-first' : 'reply-first', true)
    await delayReceipts(studio, earlyDrop)
    const initial = await geometry()
    const op = earlyDrop
      ? { kind: 'move', id, col: 4, row: 2 }
      : { kind: 'place', id, col: 4, row: 2, w: 3, h: 3 }
    const plan = arrange((await look()).revision, [op]).catch((error) => error.message)
    await ready('save')
    assert.equal(await row(), 2)
    const placed = await geometry()
    const point = await grab()
    const check = async () => {
      const result = await plan
      assert.equal(result.status, 'saved')
      assert.equal(result.handedOff, true)
      assert.equal(result.items.find((tile) => tile.id === id)?.row, 2, '助手只报告自己写入的落点')
    }
    try {
      if (earlyDrop) await ready('check')
      else {
        await check()
        await release('save')
        // Hold through the refresh. The live position must stay underneath the pointer.
        await card.evaluate(
          (el) =>
            new Promise((resolve) => {
              const win = el.ownerDocument.defaultView
              win.requestAnimationFrame(() =>
                win.requestAnimationFrame(() => win.requestAnimationFrame(() => resolve()))
              )
            })
        )
        const box = await card.boundingBox()
        assert.ok(point.y >= box.y && point.y <= box.y + box.height, '刷新不能把贴纸从手中抽走')
      }
      await page.mouse.move(point.x, point.y + 386, { steps: 12 })
    } finally {
      await page.mouse.up()
    }
    if (earlyDrop) {
      await release('check')
      await check()
    }
    await waitUntil(async () => (await row()) === 4)
    const manual = await geometry()
    assert.deepEqual(
      manual.find((tile) => tile.id === id),
      { ...placed.find((tile) => tile.id === id), row: 4 }
    )
    for (const tile of manual)
      for (const other of manual)
        if (tile.id !== other.id) {
          assert.ok(
            tile.col + tile.w <= other.col ||
              other.col + other.w <= tile.col ||
              tile.row + tile.h <= other.row ||
              other.row + other.h <= tile.row,
            '作者落点与让位贴纸不得重叠'
          )
        }
    await undo()
    await waitUntil(async () => (await row()) === 2)
    assert.deepEqual(await geometry(), placed, '先还原助手落点、尺寸与邻居')
    if (earlyDrop) await release('save')
    await undo()
    await waitUntil(async () => (await row()) === 0)
    assert.deepEqual(await geometry(), initial, '再还原原始位置、尺寸与邻居')
    console.log(
      earlyDrop ? '先松手再收到确认' : '按住直到确认',
      '同一张贴纸先后移动，两次撤销依次回到助手位置、初始位置'
    )
  }
  // Force a real drag before the initial grace period expires. This movement belongs to the human.
  await clearSelection()
  await begin('before-move', true)
  const requested = onWrite()
  const early = label().catch((error) => error.message)
  await requested
  assert.equal(await labelOnDisk(), undefined)
  const earlyPoint = await grab()
  try {
    await page.mouse.move(earlyPoint.x, earlyPoint.y + 386, { steps: 10 })
    assert.match(await early, /接手|停止/u)
    assert.equal(await labelOnDisk(), undefined)
  } finally {
    await page.mouse.up()
  }
  await waitUntil(async () => (await row()) === 4)
  await undo()
  await waitUntil(async () => (await row()) === 0)
  assert.equal(await labelOnDisk(), undefined)
  console.log('助手落笔前拖走，手动移动生效，一次撤销回原位')
  await clearSelection()
  await begin('lost-check', true)
  await studio.evaluate(() => {
    const request = window.fetch.bind(window)
    window.fetch = async (...args) => {
      const reply = await request(...args)
      if (reply.url.endsWith('/hand') && JSON.parse(args[1].body).op === 'handoff') {
        window.fetch = request
        throw new TypeError('lost handoff response')
      }
      return reply
    }
  })
  await delayReceipts(studio)
  const recovered = label().catch((error) => error.message)
  await ready('save')
  await grab()
  await page.mouse.up()
  assert.equal((await recovered).status, 'saved')
  await release('save')
  await shown(title)
  await undo()
  await waitUntil(async () => (await labelOnDisk()) === undefined)
  await shown(original)
  console.log('接手核对回信丢失一次，重新核对同一笔写入，一次撤销恢复原名')
  await clearSelection()
  await begin('lost-save', true)
  await studio.evaluate(() => {
    const request = window.fetch.bind(window)
    window.fetch = async (...args) => {
      const reply = await request(...args)
      if (
        reply.url.includes('/api/noven-doc') &&
        args[1]?.method === 'POST' &&
        JSON.parse(args[1].body).placement
      ) {
        window.fetch = request
        throw new TypeError('lost save response')
      }
      return reply
    }
  })
  const lost = await label().catch((error) => error.message)
  assert.equal(await labelOnDisk(), title)
  assert.equal(lost.status, 'saved', String(lost))
  assert.equal(lost.handedOff, undefined)
  await shown(title)
  await undo()
  await waitUntil(async () => (await labelOnDisk()) === undefined)
  await shown(original)
  console.log('原保存回信丢失也能确认真实结果，保留撤销')

  // Arrange two independent papers on a known grid. The preceding undo must stay untouched.
  await clearSelection()
  await begin('setup', true)
  const second = 'file-出海.command'
  const neighbor = c.locator('article[data-id="' + second + '"]')
  const fixed = await arrange((await look()).revision, [
    { kind: 'place', id, col: 0, row: 0, w: 4, h: 2 },
    { kind: 'place', id: second, col: 4, row: 0, w: 4, h: 2 },
    { kind: 'place', id: 'dir-甲', col: 8, row: 0, w: 4, h: 2 },
    { kind: 'place', id: 'dir-乙', col: 8, row: 2, w: 4, h: 2 }
  ])
  assert.equal(fixed.status, 'saved')
  const layout = await geometry()
  assert.equal(await row(), 0)
  const left = await card.boundingBox()
  const right = await neighbor.boundingBox()
  assert.ok(right.x > left.x && Math.abs(left.y - right.y) < 2)

  await begin('author-undo', true)
  await delayReceipts(studio, true)
  const late = label().catch((error) => error.message)
  await ready('save')
  const from = await grab()
  try {
    await ready('check')
    await page.mouse.move(from.x, from.y + 291, { steps: 10 })
  } finally {
    await page.mouse.up()
  }
  await waitUntil(async () => (await card.boundingBox()).y > left.y + 200)
  await undo()
  await release('check')
  const named = await late
  await release('save')
  assert.equal(named.status, 'saved', String(named))
  await shown(title)
  await page.mouse.move(15, 15)
  await waitUntil(() => card.evaluate((el) => parseFloat(el.style.top) === 0))
  await waitUntil(async () => Math.abs((await card.boundingBox()).y - left.y) < 3)
  assert.deepEqual(await geometry(), layout, '松手立即撤销只能撤自己的拖动')
  await undo()
  await waitUntil(async () => (await labelOnDisk()) === undefined)
  await shown(original)
  assert.deepEqual(await geometry(), layout)
  console.log('松手立即撤销，不误撤先前的排版，下一次撤销助手改名')

  await clearSelection()
  await begin('neighbor-move', true)
  await delayReceipts(studio, true)
  const moved = arrange((await look()).revision, [{ kind: 'move', id, col: 0, row: 4 }]).catch(
    (error) => error.message
  )
  await ready('save')
  const landed = await geometry()
  assert.equal(await row(), 4)
  assert.deepEqual(
    landed.find((t) => t.id === second),
    layout.find((t) => t.id === second)
  )
  // The sticky heading can cover the first row after a drag near the bottom edge.
  const handle = await neighbor.boundingBox()
  const x = handle.x + 40,
    y = handle.y + handle.height * 0.65
  await page.mouse.move(x, y)
  await page.mouse.down()
  try {
    await page.mouse.move(left.x + 40, y, { steps: 12 })
  } finally {
    await page.mouse.up()
  }
  await ready('check')
  await release('save')
  await release('check')
  const movedResult = await moved
  assert.equal(movedResult.status, 'saved', String(movedResult))
  const expected = landed.map((t) => (t.id === second ? { ...t, col: 0 } : t))
  await waitUntil(async () => (await geometry()).find((t) => t.id === second).col === 0)
  assert.deepEqual(await geometry(), expected)
  await undo()
  await waitUntil(async () => (await geometry()).find((t) => t.id === second).col === 4)
  assert.deepEqual(await geometry(), landed)
  await undo()
  await waitUntil(async () => (await row()) === 0)
  assert.deepEqual(await geometry(), layout)
  console.log('作者把另一张拖进助手刚让出的空位，两次撤销原样复位')
  await clearSelection()
  await begin('undo-before-response', true)
  await delayReceipts(studio, true)
  const unconfirmed = arrange((await look()).revision, [
    { kind: 'move', id, col: 0, row: 3 }
  ]).catch((error) => error.message)
  await ready('save')
  assert.equal(await row(), 3)
  await grab()
  await page.mouse.up()
  await ready('check')
  await undo()
  await release('check')
  const acknowledged = await unconfirmed
  await release('save')
  assert.equal(acknowledged.status, 'saved')
  assert.equal(acknowledged.handedOff, true)
  await waitUntil(async () => (await row()) === 0)
  assert.deepEqual(await geometry(), layout)
  console.log('只点击就撤销，两份回信都迟到也只撤刚写入的这笔')
  const reopen = async () => {
    await page.evaluate(() => {
      window.room.close()
      delete window.room
      delete window.project
    })
    await studio.evaluate(() => location.reload())
    await page.waitForFunction(() => !!window.room && !!window.project?.directoryId, null, {
      timeout: 5000
    })
    assert.equal(await page.evaluate(() => window.project.root), root)
    await card.waitFor()
  }
  // A completed handoff must not leave a stale recovery draft.
  await reopen()
  const notice = s.locator('.nv-layout-notice')
  assert.equal(await notice.count(), 0)
  assert.deepEqual(await geometry(), layout)

  await begin('reload-while-waiting', true)
  await delayReceipts(studio, true)
  const interrupted = arrange((await look()).revision, [
    { kind: 'move', id, col: 0, row: 2 }
  ]).catch((error) => error.message)
  await ready('save')
  assert.equal(await row(), 2)
  // Both responses are held. Target the sticker after the reopened frame can receive the press.
  // The earlier cases take it in flight. Here we need the same destination before and after reload.
  await card.evaluate((el) => Promise.allSettled(el.getAnimations()
    .filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime))
    .map((animation) => animation.finished)))
  await card.hover()
  const board = await c.locator('#grid-board').boundingBox()
  const box = await card.boundingBox()
  const targetY = board.y + 3 * ((board.width + 12) / 12) + box.height / 2
  await page.mouse.down()
  try {
    await ready('check')
    await page.mouse.move(box.x + box.width / 2, targetY, { steps: 10 })
  } finally {
    await page.mouse.up()
  }
  await waitUntil(() => card.evaluate((el) => parseFloat(el.style.top) > 260))
  await reopen()
  await notice.waitFor()
  assert.equal(await row(), 2, '重开只恢复草稿，不自动发送')
  await notice.getByRole('button', { name: '重试保存排版' }).click()
  await notice.waitFor({ state: 'hidden' })
  await waitUntil(async () => (await row()) === 3)
  await begin('after-reload', true)
  assert.equal((await interrupted).status, 'saved')
  await reopen()
  assert.equal(await notice.count(), 0)
  assert.equal(await row(), 3)
  console.log('两份回信均未到时刷新，手动落点可恢复，确认保存再打开没有多余草稿')
  assert.equal(writes.length, 13)
  assert.equal(new Set(writes).size, writes.length, '接手不得重复发送排版')
  assert.equal(await readFile(join(root, '灯塔.md'), 'utf8'), '灯火')
}
