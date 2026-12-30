/** Observe the signed desktop and its real canvas without acknowledgements from the viewer. */
import assert from 'node:assert/strict'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { recordWindow } from './record-window.mjs'
import { inspectTree } from './studio-navigation-smoke.mjs'
import { checkMode } from './mode-smoke.mjs'

export async function exerciseActions({
  home,
  page,
  studio,
  editor,
  save,
  instance,
  project,
  first,
  second,
  file
}) {
  const observe = process.argv.includes('--observe-look')
  const tools = process.argv.includes('--tools-look')
  const background = process.argv.includes('--background-look')
  const late = process.argv.includes('--late-look')
  const burst = process.argv.includes('--burst-look')
  const long = process.argv.includes('--long-look')
  const off = process.argv.includes('--detached')
  const check = process.argv.includes('--switch-look')
  const folded = process.argv.includes('--fold-look')
  const original = readFileSync(file, 'utf8')
  const expected = original.replace('雪白的电灯', '橘红色的煤油灯')
  const copy = (name) =>
    copyFileSync(new URL('./fixtures/' + name, import.meta.url), join(home, name))
  copy('window-agent.mjs')
  copy('action-agent.mjs')
  writeFileSync(join(home, 'action-check'), '')
  if (observe) writeFileSync(join(home, 'observe-look'), '')
  if (tools) writeFileSync(join(home, 'tools-look'), '')
  if (background) writeFileSync(join(home, 'background-look'), '')
  if (late) writeFileSync(join(home, 'late-look'), '')
  if (burst) writeFileSync(join(home, 'burst-look'), '')
  if (long) writeFileSync(join(home, 'long-look'), '')
  mkdirSync(join(home, 'bin'), { recursive: true })
  if (!existsSync(join(home, 'bin/node'))) symlinkSync(process.execPath, join(home, 'bin/node'))
  writeFileSync(
    join(project, '校对.test.mjs'),
    `import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
test('正文和渡口设定的灯光一致',()=>{
  const light=readFileSync('${first}','utf8').split('\\n').find(row=>row.startsWith('桥头'))
  assert.ok(light && readFileSync('${second}','utf8').includes(light))
})
`
  )
  const dir = process.env.NOVEN_CAPTURE_DIR
  const stop = process.env.NOVEN_RECORD_WINDOW
    ? await recordWindow(page, process.env.NOVEN_RECORD_WINDOW)
    : null
  const status = page.locator('[data-studio-status] .watch-controls')
  const stage = page.locator('[data-work-stage]')
  const hand = studio.locator('.nv-assistant-cursor:visible')
  const saved = async (label) => {
    await save(label)
    const positions = (nodes) =>
      nodes.map((el) => {
        const b = el.getBoundingClientRect()
        return [el.dataset.pose, Math.round(b.x), Math.round(b.y), getComputedStyle(el).opacity]
      })
    console.log(
      label,
      JSON.stringify({
        bar: await status.innerText(),
        canvas: await hand.evaluateAll(positions),
        stage: await stage.locator('.nv-assistant-cursor').evaluateAll(positions)
      })
    )
  }
  const wait = async (action, label, pause = 1220, state = 'completed') => {
    const scene = page.locator(
      `[data-work-stage][data-action="${action}"][data-outcome="${state}"]`
    )
    await scene.waitFor({ timeout: 9500 })
    if (action === 'capture' && state === 'completed') {
      const box = scene.locator('[data-stage-frame]')
      const x = Number(label.slice(0, 2))
      await scene
        .getByText(x === 11 ? '截取区域' : x === 13 ? '整个窗口' : '取样点', { exact: true })
        .waitFor({ state: 'attached', timeout: 5000 })
      const area = await box.boundingBox()
      assert(area, '必须有实际的取景框')
      const size =
        x === 11 ? [266, 120, 624, 370] : x === 13 ? [0, 0, 1390, 864] : [425, 155, 201, 201]
      assert.deepEqual([area.x, area.y, area.width, area.height].map(Math.round), size)
      await scene.locator('[data-stage-photo]').waitFor({ state: 'attached', timeout: 1800 })
    }
    await delay(pause)
    await saved(label)
    assert(await scene.isVisible(), label)
    return scene
  }
  const checkReplacement = async (reading) => {
    const selector = `.nv-stree-scroll [data-entry-path="${second}"]`
    const prior = await studio
      .locator(selector)
      .first()
      .getAttribute('data-entry-id', { timeout: 2700 })
    assert(prior)
    if (reading) {
      await status.getByRole('button', { name: '退出跟随' }).click({ timeout: 2500 })
    }
    const moved = file + '.原稿'
    renameSync(file, moved)
    const next = '# 另一个故事\n\n同名新稿，不属于旧记录。'
    writeFileSync(file, next, { flag: 'wx' })
    const changed = studio.locator(`${selector}:not([data-entry-id="${prior}"])`).first()
    await status.getByRole('button', { name: /回看/ }).waitFor({ timeout: 6800 })
    await inspectTree(studio, '潮汐镇')
    for (const name of ['正文', '正文/上卷']) {
      const folder = studio.locator(`.nv-stree-scroll [data-entry-path="${name}"] .nv-stree-main`)
      await folder.click({ timeout: 4000 })
    }
    await changed.waitFor({ timeout: 4000 })
    assert(await changed.getAttribute('data-entry-id'))
    await delay(260)
    await saved('23-同名替换')
    await status.getByRole('button', { name: /回看/ }).click()
    await status.getByRole('button', { name: '查看这次操作的各个步骤' }).click()
    const review = page.locator('.studio-records')
    const wrong = studio.locator(`${selector}.is-active, [data-walk-file="${second}"]`).first()
    assert(!(await wrong.isVisible()), '原稿已换，不能保留旧的选择')
    const wrongSelection = wrong.waitFor({ timeout: 4600 }).then(
      () => true,
      (error) => {
        if (error.name !== 'TimeoutError') throw error
        return false
      }
    )
    await review
      .getByRole('menuitem')
      .filter({ hasText: reading ? /读.*末班船/ : /编辑.*末班船/ })
      .first()
      .click({ timeout: 2600 })
    const receipt = page.locator(
      reading ? '.watch-page[data-action=read]' : '.watch-page[data-action=write]'
    )
    await receipt.waitFor({ timeout: 4000 })
    await delay(780)
    await saved('24-仅查到旧操作')
    const notice = receipt.getByText(/未能核对原件/)
    const visible = await notice.evaluate((label) => {
      const { left, right, top, bottom } = label.getBoundingClientRect()
      const inside = (x, y) => label.contains(document.elementFromPoint(x, y))
      return (
        left >= 0 &&
        right <= window.innerWidth &&
        top >= 0 &&
        bottom <= window.innerHeight &&
        inside(left + 6, top + 4) &&
        inside((left + right) / 2, (top + bottom) / 2) &&
        inside(right - 6, bottom - 4)
      )
    })
    assert(visible, '滚到旧句时必须看得见原件未核实的提醒')
    if (reading) assert.match(await receipt.innerText(), /雨在傍晚停了/)
    assert(!(await receipt.innerText()).includes('同名新稿'))
    assert(!(await wrongSelection), '回看期间不能选中同名替代品')
    assert.equal(readFileSync(moved, 'utf8'), reading ? original : expected)
    assert.equal(readFileSync(file, 'utf8'), next)
  }
  const mode = async (flag, label) => checkMode({ page, studio, editor, save }, flag, label)
  try {
    await editor.click()
    await page.keyboard.insertText(
      background
        ? '先读《末班船》，再读渡口设定。留一条运行中的命令，你先回复我。'
        : observe
          ? '录下窗口的一部分，再给我看一个点的颜色和全窗截图。'
          : tools
            ? '先找一句不存在的话，再运行多行命令，查看目录里有哪些新文件。'
            : late
              ? '先跑一条慢命令，再跑一条快命令。'
              : burst
                ? '跑一组快慢不同的命令，截两张图。'
                : '核对渡口设定，把《末班船》里写错的灯光改过来。跑一次校对，再截张图。'
    )
    await delay(650)
    await page.locator('[data-studio-key]:visible').last().click()
    if (observe) {
      await wait('startRecording', '01-开始录制', 600)
      const review = page.locator('.studio-records')
      await status.getByRole('button', { name: '查看这次操作的各个步骤' }).click({ timeout: 1500 })
      await review
        .getByRole('button', { name: /查看这一步的记录 运行命令/ })
        .click({ timeout: 1500 })
      await delay(360)
      await save('02-录制中查阅')
      for (
        let i = 0;
        i < 105 &&
        !existsSync(join(home, 'watch.webm')) &&
        !existsSync(join(home, 'check-failure'));
        i++
      )
        await delay(80)
      assert(await review.isVisible(), '查记录不能被录制打断')
      await save('03-仍在查阅')
      assert(existsSync(join(home, 'watch.webm')), '打开记录时截图和录制都应照常完成')
      assert(readFileSync(join(home, 'watch.webm')).length > 1000)
      const before = readFileSync(join(home, 'observed.ndjson'), 'utf8')
      assert.doesNotMatch(before, /"status":"failed"/)
      await page.keyboard.press('Escape')
      await page
        .getByText(/查看记录期间仍能/)
        .last()
        .waitFor({ timeout: 4500 })
      await stage.waitFor({ state: 'detached', timeout: 14800 })
      writeFileSync(join(home, 'second-look'), '')
      await editor.click()
      await page.keyboard.insertText('上轮的两张图有没有另存？')
      await page.locator('[data-studio-key]:visible').last().click()
      await page
        .getByText(/上一轮的截图没有另存/)
        .last()
        .waitFor({ timeout: 9000 })
      await stage.waitFor({ state: 'detached', timeout: 6500 })
      const original = readFileSync(join(home, 'observed.ndjson'), 'utf8')
      await status.getByRole('button', { name: '查看这次操作的各个步骤' }).click()
      await review.getByRole('button', { name: '较早的操作与助手分工' }).click()
      for (const [label, kind, tag] of [
        ['取样点', 'point', '04-旧取色'],
        ['整个窗口', 'entire', '05-旧整窗']
      ]) {
        await review.getByRole('menuitem').filter({ hasText: label }).click({ timeout: 3000 })
        const image = review.locator('.record-preview')
        await image.waitFor({ timeout: 2800 })
        const expected = await instance.evaluate(
          ({ nativeImage }, file) => {
            const source = nativeImage.createFromPath(file)
            const { width, height } = source.getSize()
            const k = Math.min(1, 680 / width, 420 / height)
            return (
              k >= 1
                ? source
                : source.resize({
                    width: Math.round(width * k),
                    height: Math.round(height * k),
                    quality: 'good'
                  })
            )
              .toJPEG(86)
              .toString('base64')
          },
          join(home, kind + '.png')
        )
        assert((await image.getAttribute('src')).endsWith(expected), '只可使用这次截图的缩略图')
        if (kind === 'point')
          assert(
            (await review.innerText()).includes(
              '#' + readFileSync(join(home, 'point-color'), 'utf8')
            )
          )
        await save(tag)
        if (stop) await delay(2250)
        await review.getByRole('button', { name: '返回步骤' }).click()
      }
      await page.keyboard.press('Escape')
      assert.equal(readFileSync(join(home, 'observed.ndjson'), 'utf8'), original)
      return
    }
    if (tools) {
      const empty = await wait('search', '01-确实没找到', 1580)
      assert.match(await empty.innerText(), /没有找到匹配结果/)
      assert.doesNotMatch(
        (await page.locator('[data-native-chat-tool-run-state]').allInnerTexts()).join(' '),
        /失败/
      )
      assert.match(await empty.innerText(), /退出码\s*1/)
      const scene = await wait('execute', '02-多行命令结果', 1770)
      const result = scene.locator('[data-aim=result]').first()
      assert.match(await result.innerText(), /一共14行/)
      const row = await result.boundingBox()
      const body = await scene.locator('.stage-body').boundingBox()
      const arrow = await scene.locator('.nv-assistant-cursor').boundingBox()
      assert(
        row &&
          body &&
          arrow &&
          row.y >= body.y - 1 &&
          row.y + row.height <= body.y + body.height + 1,
        '必须能看全返回的第一行'
      )
      assert(Math.abs(row.y - arrow.y) < 32, '指针应落在结果这一行')
      const names = await wait('review', '03-目录改动', 1580)
      assert.match(await names.innerText(), /尚未跟踪/)
      assert.match(await names.innerText(), /校对.test.mjs|末班船.md/)
      await page
        .getByText(/检索结束，已检查当前目录/)
        .last()
        .waitFor({ timeout: 6800 })
      await stage.waitFor({ state: 'detached', timeout: 6000 })
      await delay(650)
      await saved('04-完成没有误报')
      assert.doesNotMatch(await status.innerText(), /失败|故障/)
      assert.equal(readFileSync(file, 'utf8'), original)
      return
    }
    if (background) {
      for (const [filePath, label] of [
        [second, '01-读故事'],
        [first, '02-读设定']
      ]) {
        await studio
          .locator(`[data-walk-file="${filePath}"] [data-passage]`)
          .first()
          .waitFor({ timeout: 7000 })
        await saved(label)
      }
      await page
        .getByText(/两份都看过了，命令还在后台执行/)
        .last()
        .waitFor({ timeout: 8500 })
      await delay(1100)
      await saved('03-回复后仍在执行')
      assert.match(await status.innerText(), /后台/)
      assert.equal(await stage.getAttribute('data-outcome', { timeout: 1000 }), 'running')
      assert(!existsSync(join(home, 'background-done')))
      const record = page.locator('[data-act="result"][data-outcome=completed] .stage-return')
      await record.filter({ hasText: '后台工作已结束' }).waitFor({ timeout: 6800 })
      await delay(480)
      await saved('04-命令真正结束')
      assert.equal(readFileSync(join(home, 'background-done'), 'utf8').trim(), '后台工作已结束')
      await stage.waitFor({ state: 'detached', timeout: 5800 })
      await checkReplacement(true)
      return
    }
    if (late) {
      const record = page.locator('[data-act="result"][data-outcome=completed] .stage-return')
      const scene = await wait('execute', '01-两个任务在执行', 1340, 'running')
      assert.match(await scene.innerText(), /最晚收到的结果/)
      for (const [n, text] of ['最先收到的结果', '最晚收到的结果'].entries()) {
        const report = record.filter({ hasText: text })
        await report.waitFor({ timeout: 6200 })
        await delay(700)
        assert(await report.isVisible(), '错开返回不应跳过 ' + text)
        await saved('0' + (n + 2) + '-' + text)
      }
      await stage.waitFor({ state: 'detached', timeout: 4800 })
      return
    }
    if (burst) {
      await wait('execute', '01-慢任务执行中', 1350, 'running')
      const record = page.locator('[data-act="result"][data-outcome=completed] .stage-return')
      for (const [n, text] of ['慢任务已完成', '先开始后完成', '先收到的结果'].entries()) {
        const report = record.filter({ hasText: text })
        await report.waitFor({ timeout: 8500 })
        await delay(380)
        assert(await report.isVisible(), '结果被跳过 ' + text)
        await saved('0' + (n + 2) + '-' + text)
      }
      const actual = []
      for (const tag of ['a', 'b']) {
        const frame = page.locator(
          '[data-work-stage][data-action=capture][data-act=result] [data-stage-photo]'
        )
        const expectedPreview = await instance.evaluate(
          ({ nativeImage }, file) => nativeImage.createFromPath(file).toJPEG(86).toString('base64'),
          join(home, 'burst-' + tag + '.png')
        )
        await frame.waitFor({ timeout: 6400 })
        const src = await frame.getAttribute('src')
        actual.push(src)
        assert(
          src === 'data:image/jpeg;base64,' + expectedPreview,
          '每步取景与相应的原始图片吻合 ' + tag
        )
        await saved('05-未保存' + tag)
        await frame.waitFor({ state: 'detached', timeout: 4800 })
      }
      assert.notEqual(actual[0] === actual[1], true, '图像样本需要互相可区分')
      await wait('capture', '06-无效区域', 900, 'failed')
      assert.equal(await stage.locator('img').count(), 0)
      await record.filter({ hasText: '全部结束' }).waitFor({ timeout: 5500 })
      await saved('07-最后返回')
      await stage.waitFor({ state: 'detached', timeout: 4800 })
      assert(existsSync(join(home, 'burst-done')))
      assert.equal(readFileSync(file, 'utf8'), original)
      return
    }
    const thoughtCursor = studio.locator('.nv-assistant-cursor[data-pose=thinking]')
    await thoughtCursor.waitFor({ state: 'visible', timeout: 8000 })
    await delay(540)
    assert.match(await status.innerText(), /正在思考/)
    await saved('01-思考')
    if (check) {
      await mode(true, '01b-换到智能体')
      const point = await thoughtCursor.boundingBox({ timeout: 500 })
      const layout = await studio.locator('.nv-workspace').boundingBox()
      assert(
        point &&
          layout &&
          point.x >= layout.x &&
          point.x + point.width <= layout.x + layout.width + 10,
        '思考圆环需要随模式换位'
      )
    }
    if (folded) await page.getByRole('button', { name: '收起对话', exact: true }).click()
    const search = await wait('search', '02-搜到两处', 1250)
    assert.match(await search.innerText(), /橘红色/)
    if (off) {
      if (process.argv.includes('--touch-look')) {
        const canvas = studio.frameLocator('iframe.nv-sp-frame')
        const card = canvas.locator('article[data-id="file-校对.test.mjs"]')
        await card.click({ timeout: 2200, position: { x: 35, y: 18 } })
        await canvas
          .locator('article.is-selected[data-id="file-校对.test.mjs"]')
          .waitFor({ timeout: 1800 })
      } else await status.getByRole('button', { name: '退出跟随' }).click()
      await stage.waitFor({ state: 'detached' })
      await delay(9000)
      await saved('03-自行阅读')
      assert.match(await status.innerText(), /已修改.*末班船/)
      assert.equal(await studio.locator('[data-walk-file]').count(), 0)
      await status.getByRole('button', { name: '操作记录', exact: true }).click({ timeout: 2500 })
      const review = page.locator('.studio-records')
      await review
        .getByRole('menuitem')
        .filter({ hasText: '读取 README.md' })
        .click({ timeout: 3000 })
      assert.match(await review.innerText(), /桥头挂着一盏橘红色的煤油灯/)
      assert.equal(await stage.count(), 0)
      assert.equal(await studio.locator('[data-walk-file]').count(), 0)
      await save('04-离开跟随仍能翻记录')
      await page.keyboard.press('Escape')
    } else {
      const row = studio
        .locator(`[data-walk-file="${first}"] .nv-editing-document [data-passage]`)
        .filter({ hasText: '橘红色的煤油灯' })
      await row.waitFor({ timeout: 9500 })
      await delay(400)
      await saved('03-读到原句')
      if (check) {
        for (const [flag, label] of [
          [false, '03b-回手作'],
          [true, '03c-切换智能体'],
          [false, '03d-继续在手作']
        ]) {
          await mode(flag, label)
          const rect = await row.boundingBox()
          const tip = await hand.boundingBox()
          assert(
            rect &&
              tip &&
              tip.x >= rect.x - 30 &&
              tip.x <= rect.x + rect.width + 24 &&
              tip.y >= rect.y - 30 &&
              tip.y <= rect.y + rect.height + 22,
            JSON.stringify({ label, rect, tip })
          )
        }
      }
      for (const [phase, label] of [
        ['select', '04-选中'],
        ['erase', '05-删字'],
        ['type', '06-填入'],
        ['changed', '07-改好']
      ]) {
        const area = studio.locator(
          `[data-walk-file="${second}"][data-phase="${phase}"] .nv-editing-document .bn-editor`
        )
        await area.waitFor({ timeout: 11300 })
        await delay(phase === 'type' ? 225 : phase === 'changed' ? 540 : 45)
        if (phase === 'type' || phase === 'erase')
          assert.equal(await hand.getAttribute('data-pose'), 'edit')
        if (phase === 'changed') {
          const icon = await hand.locator('.nv-tip-tool').boundingBox({ timeout: 1250 })
          const mark = await area.locator('[data-passage]').first().boundingBox()
          assert(
            icon &&
              mark &&
              (icon.x >= mark.x + mark.width || icon.x + icon.width <= mark.x) &&
              Math.abs(icon.y - mark.y) < 26,
            '停留时指针应与改动同一行，并让开改过的字'
          )
        }
        await saved(label)
        if (phase === 'changed')
          assert.equal(
            (await area.innerText()).replace(/\s/g, ''),
            expected.slice(2).replace(/\s/g, '')
          )
      }
      const pending = await wait('list', '08-统计行数', 640, 'running')
      assert.match(await pending.innerText(), /统计行数/)
      const lines = await wait('list', '09-行数结果', 650)
      assert.match(await lines.locator('.stage-return').innerText(), /13\s+正文\/上卷\/末班船\.md/)
      await wait('test', '10-校对', 1150)
      await wait('capture', '11-截取区域', 460)
      await delay(930)
      await saved('12-收到区域')
      if (long) {
        await wait('capture', '13-整窗取图', 1360)
        await wait('capture', '14-坐标取图', 1360)
        const past = await wait('history', '15-翻记录', 1030)
        assert.match(await past.innerText(), /2026-12-27 13:15:43 手记/)
        await wait('web', '16-查资料', 1080)
        await wait('browse', '17-打开来源', 1200)
        await wait('tool', '18-查到的内容', 550)
        await wait('read', '19-未找到', 880, 'failed')
        await wait('startRecording', '20-录制', 1130)
        await wait('finishRecording', '21-停止录制', 1130)
      }
    }
    for (
      let n = 0;
      n < 350 && !existsSync(join(home, 'done-look')) && !existsSync(join(home, 'check-failure'));
      n++
    )
      await delay(120)
    assert.equal(readFileSync(join(home, 'done-look'), 'utf8'), expected)
    assert.equal(readFileSync(file, 'utf8'), expected)
    if (!folded)
      await page
        .getByText(/已按渡口的设定/)
        .last()
        .waitFor({ timeout: 6000 })
    else await status.getByRole('button', { name: '从头看' }).waitFor({ timeout: 5500 })
    await stage.waitFor({ state: 'detached', timeout: 6800 })
    await delay(700)
    await saved('22-收工')
    await status.waitFor({ timeout: 3000 })
    assert.equal(await stage.count(), 0)
    if (process.argv.includes('--replace-original')) {
      await checkReplacement(false)
      return
    }
    if (process.argv.includes('--review-look')) {
      const before = readFileSync(join(home, 'observed.ndjson'), 'utf8')
      await status.getByRole('button', { name: '查看这次操作的各个步骤' }).click()
      const review = page.locator('.studio-records')
      await review.getByRole('menuitem').filter({ hasText: '读取 README.md' }).waitFor()
      await delay(310)
      await save('23-工作记录')
      if (stop) await delay(1850)
      await review.getByRole('button', { name: /查看这一步的记录 读取 README/ }).click()
      const text = await review.innerText()
      assert.match(text, /sed -n '5p' 设定\/渡口\/README.md/)
      assert.match(text, /桥头挂着一盏橘红色的煤油灯/)
      await save('24-读到的内容')
      if (stop) await delay(2150)
      await review.getByRole('button', { name: '返回步骤' }).click()
      if (long) {
        await review.getByRole('button', { name: /查看这一步的记录 搜索网页/ }).click()
        const web = await review.innerText()
        assert.match(web, /渡口灯光与夜航/)
        assert.match(web, /tides.example\/harbour/)
        await save('25-来源与结果')
        if (stop) await delay(2650)
        await review.getByRole('button', { name: '返回步骤' }).click()
      }
      await review.getByRole('menuitem').filter({ hasText: '截取画面' }).first().click()
      await stage.locator('[data-stage-photo]').waitFor({ timeout: 2200 })
      assert.equal(await stage.locator('[data-stage-frame]').count(), 0)
      await delay(415)
      await saved('26-回看取图')
      if (stop) await delay(1120)
      assert.match(await status.innerText(), /截取画面.*624/)
      await status.getByRole('button', { name: '退出跟随' }).click()
      await stage.waitFor({ state: 'detached' })
      assert.equal(readFileSync(join(home, 'observed.ndjson'), 'utf8'), before)
      assert.equal(readFileSync(file, 'utf8'), expected)
    }
    if (process.argv.includes('--second-look')) {
      writeFileSync(join(home, 'second-look'), '')
      await editor.click()
      await page.keyboard.insertText('复盘一下刚才从设定里读到了哪句话，再对照现在的稿子。')
      await page.locator('[data-studio-key]:visible').last().click()
      const record = await wait('history', '27-第二次发话后回查', 1310)
      assert.match(await record.innerText(), /桥头挂着一盏橘红色的煤油灯/)
      const check = await wait('search', '28-对照现在的稿子', 1250)
      assert.match(await check.innerText(), /橘红色的煤油灯/)
      await page
        .getByText(/上次读到的是/)
        .last()
        .waitFor({ timeout: 8800 })
      await stage.waitFor({ state: 'detached', timeout: 6800 })
      const before = readFileSync(join(home, 'observed.ndjson'), 'utf8')
      await status.getByRole('button', { name: '查看这次操作的各个步骤' }).click()
      const review = page.locator('.studio-records')
      await review.getByRole('button', { name: '较早的操作与助手分工' }).click({ timeout: 3300 })
      await delay(330)
      await save('29-上一轮操作')
      if (stop) await delay(2100)
      await review
        .getByRole('menuitem')
        .filter({ hasText: '读取 README.md' })
        .click({ timeout: 3000 })
      await delay(480)
      assert.match(await review.innerText(), /sed -n '5p' 设定\/渡口\/README.md/)
      assert.match(await review.innerText(), /桥头挂着一盏橘红色的煤油灯/)
      await save('30-上次读到的原句')
      if (stop) await delay(2100)
      await review.getByRole('button', { name: '返回步骤' }).click()
      await review
        .getByRole('menuitem')
        .filter({ hasText: /截取画面.*624/ })
        .first()
        .click()
      await review.getByRole('button', { name: '打开文件', exact: true }).click({ timeout: 2800 })
      await page.waitForFunction(
        () => document.querySelector('.studio-media img')?.naturalWidth > 0,
        null,
        { timeout: 3600 }
      )
      await delay(500)
      await save('31-从记录打开原截图')
      if (stop) await delay(2150)
      assert.equal(readFileSync(join(home, 'observed.ndjson'), 'utf8'), before)
      assert.equal(readFileSync(file, 'utf8'), expected)
      await page.keyboard.press('Escape')
    }
    if (off) assert.equal(await studio.locator('[data-walk-file]').count(), 0)
  } catch (error) {
    await save('未通过')
    console.log('当前显示', await stage.allInnerTexts(), await status.allInnerTexts())
    if (existsSync(join(home, 'check-failure')))
      console.log(readFileSync(join(home, 'check-failure'), 'utf8').slice(0, 300))
    throw error
  } finally {
    if (dir)
      for (const filename of [
        'observed.ndjson',
        'burst-a.png',
        'burst-b.png',
        'look.png',
        'entire.png',
        'point.png',
        'watch.webm',
        'point-color',
        'done-look',
        'checks.txt'
      ]) {
        if (existsSync(join(home, filename)))
          copyFileSync(join(home, filename), join(dir, filename))
      }
    if (stop) await stop()
  }
}
