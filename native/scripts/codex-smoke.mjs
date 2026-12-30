/** Exercise the installed Codex executable in a fresh home, with a loopback-only model. */
import { execFileSync } from 'node:child_process'
import { revisit, answerAgain, revision, sourceQuery } from './fixtures/local-review.mjs'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, isAbsolute } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { recordWindow } from './record-window.mjs'
import { crewQuestion, crewSummary } from './fixtures/local-crew.mjs'
import { serveModel, question, answer, lookQuestions } from './fixtures/local-model.mjs'

const quote = (s) => "'" + s.replaceAll("'", "'\\''") + "'"
export async function prepareLocalCodex(home, env) {
  const bin = process.env.NOVEN_TEST_CODEX,
    root = process.env.NOVEN_TEST_PROFILES ?? join(homedir(), 'Library', 'Caches')
  const pages = process.argv.includes('--local-pages')
  const live = process.argv.includes('--preview-check')
  assert(bin && root && isAbsolute(bin) && isAbsolute(root) && (process.argv.includes('--reading')||live))
  const session = mkdtempSync(join(root, 'noven-verify-'))
  const preview=live?(await import('./fixtures/preview-model.mjs')).previewModel():null
  const viewing = process.argv.find(arg => arg.startsWith('--viewing='))?.split('=')[1]
  const observer = viewing && (await import('./fixtures/viewing.mjs')).observeTurn(home, session, viewing)
  const model = await serveModel(preview, observer?.receive)
  function close() {
    preview?.close()
    model.stop()
    rmSync(session, { recursive: true, force: true })
  }
  try {
    writeFileSync(
      join(session, 'config.toml'),
      `model_provider = "testdesk"
model = "gpt-5.5"
check_for_update_on_startup = false
web_search = "disabled"
cli_auth_credentials_store = "file"
[analytics]
enabled = false
[model_providers.testdesk]
name = "本地验收"
base_url = "${model.address}"
wire_api = "responses"
requires_openai_auth = false
[projects."${join(home, live?'诺文开发':'潮汐镇')}"]
trust_level = "trusted"
`,
      { mode: 0o600, flag: 'wx' }
    )
    const local = join(home, 'bin')
    mkdirSync(local)
    Object.assign(env, { CODEX_HOME: session, PATH: local + ':' + env.PATH })
    if (pages) {
      env.PATH = join(process.execPath,'..') + ':' + env.PATH
      env.PLAYWRIGHT_BROWSERS_PATH = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(),'Library','Caches','ms-playwright')
    }
    writeFileSync(
      join(local, 'codex'),
      `#!/bin/sh
export HOME=${quote(home)}
export CODEX_HOME=${quote(session)}
export NO_PROXY=127.0.0.1,localhost
export HTTP_PROXY=http://127.0.0.1:1 HTTPS_PROXY=http://127.0.0.1:1
export OPENAI_BASE_URL=${quote(model.address)}
exec ${quote(bin)} "$@"
`,
      { mode: 0o700, flag: 'wx' }
    )
    if(!process.argv.includes('--self-run'))writeFileSync(join(home, '.zshenv'), 'export PATH=' + quote(env.PATH) + '\n')
    return {
      close,
      preview,
      check: (args) => {
        if (process.argv.includes('--local-review')) prepareHistory(home, args.first)
        if (observer) return observer.compare(args, model)
        return exercise(args, model)
      }
    }
  } catch (error) {
    close()
    throw error
  }
}

async function exercise({ instance, page, studio, editor, file, first, second, save }, model) {
  const before = readFileSync(file, 'utf8')
  const movie = process.env.NOVEN_RECORD_WINDOW
  const finish = movie ? await recordWindow(page, movie) : null
  const status = page.locator('[data-studio-status]:visible')
  try {
    if (process.argv.includes('--local-image')) {
      await editor.click()
      await page.keyboard.insertText('请直接查看项目里的海风图。')
      await page.locator('[data-studio-key]:visible').last().click()
      try {
        const picture = page.locator('.stage-observed img[alt="海风.png"]:visible').first()
        await picture.waitFor({timeout:16000})
        await picture.evaluate((img) => img.decode())
        assert.doesNotMatch(await page.locator('body').innerText(), /Viewed image|未收到结果内容/)
        await page.waitForFunction(() => {
          const img = document.querySelector('.stage-observed img[alt="海风.png"]')
          const box = img?.getBoundingClientRect()
          return box?.width && Array.from(document.querySelectorAll('.nv-assistant-cursor')).some((tip) => {
            const rect = tip.getBoundingClientRect()
            return rect.width && rect.left >= box.left && rect.left < box.right &&
              rect.top >= box.top - 4 && rect.top < box.bottom
          })
        }, undefined, {timeout:5000})
        await save('01-实际看图')
        await page.getByText('助手收到了海风图。',{exact:true}).first().waitFor()
        assert(model.seen.has('call_nv1'))
        await save('02-已返回图片')
        console.log('本地编程助手收到图片，工作视窗打开了对应图片。')
      } catch (error) {
        await save('看图未通过')
        throw error
      }
      return
    }
    if (process.argv.includes('--local-pages')) {
      await editor.click()
      await page.keyboard.insertText('试一下两页的点亮按钮，看看各点亮了几次。')
      await page.locator('[data-studio-key]:visible').last().click()
      const display = page.locator('.run-screen:visible')
      try {
        const consent = page.getByRole('button', {name: /^允许/}).first()
        await consent.waitFor({timeout:20000})
        assert.match(await page.locator('body').innerText(), /本机网页试用|node 试用\.mjs --twelve/)
        await save('00-仅本次网页试用')
        await consent.click()
        await display.nth(1).waitFor({timeout:16500})
        await page.locator('.run-contact').first().waitFor({timeout:6000})
        await save('01-本机助手两页实况')
        await display.first().locator('[aria-label="单看这扇窗口"]').click()
        await display.first().locator('[aria-label="返回并排"]').waitFor()
        await save('02-单看')
        await display.first().locator('[aria-label="返回并排"]').click()
        await display.nth(1).waitFor()
        await page.getByText('两页各点亮了六次。',{exact:true}).filter({visible:true}).first().waitFor({timeout:18000})
        assert.equal(model.seen.size,1)
        assert.equal(model.seen.get('call_nv1')?.match(/已点亮 6/g)?.length,2)
        await save('03-本机两页回复')
      } finally {
        console.log('本机试用结果',model.seen.get('call_nv1')?.slice(0,500))
      }
      return
    }
    if (model.crew) return await team({ page, studio, editor, save, status }, model.crew)
    if (process.argv.includes('--local-window')) {
      await look({ instance, page, editor, save, status, model })
      return
    }
    await editor.click()
    await page.keyboard.insertText(question)
    await delay(540)
    await page.locator('[data-studio-key]:visible').last().click()
    await delay(470)
    const startLabel = await status.innerText()
    console.log('发出后工作条', startLabel)
    await save('00-发送后')
    if (await page.getByText(/正在发送给/).isVisible()) assert(!startLabel.includes('助手就绪'))
    const stage = page.locator('[data-work-stage]')
    const search = stage.locator('.stage-return').filter({ hasText: '雪白的电灯' })
    await search.waitFor({ timeout: 45000 })
    await delay(600)
    await save('01-两处灯光')
    const read = studio
      .locator(`[data-walk-file="${first}"] [data-passage]`)
      .filter({ hasText: '橘红色的煤油灯' })
    await read.waitFor({ timeout: 8500 })
    await delay(480)
    await save('02-定位到第五行')
    const ask = page.getByText('应用文件更改？', { exact: true })
    await ask.waitFor({ timeout: 9000 })
    const description = await ask.evaluate((el) => {
      let host = el
      while (host.parentElement && !host.innerText.includes('在本次会话中允许'))
        host = host.parentElement
      return host.innerText.replaceAll('\u200b', '')
    })
    assert(description.includes(file) && description.includes('update'), description.slice(0, 470))
    const proposal = studio.locator(`[data-walk-file="${second}"] .nv-editing-document`)
    await proposal
      .getByText('桥头挂着一盏雪白的电灯。', { exact: true })
      .first()
      .waitFor({ timeout: 4800 })
    const asker = page.locator('i[data-chat-contact="ask"]:visible')
    await asker.waitFor({ timeout: 3500 })
    const card = page.locator('[data-native-chat-approval-card]:visible').first()
    const area = await card.boundingBox()
    const tip = await asker.boundingBox()
    assert(tip && area && tip.x+tip.width<=area.x+1 && area.x-tip.x<30 && Math.abs(tip.y-area.y)<24)
    assert.equal(await studio.locator('.nv-assistant-cursor[data-pose="ask"]:visible').count(),0)
    assert.equal(await asker.locator('svg').evaluate(n=>getComputedStyle(n).backgroundColor),'rgba(0, 0, 0, 0)')
    console.log('请求在对话里，单个指针靠在当前授权卡的左上缘',tip,area)
    await delay(1050)
    assert(!(await proposal.innerText()).includes('橘红色'))
    assert.equal(readFileSync(file, 'utf8'), before)
    assert.equal(model.seen.size, 2)
    await save('03-等待单次授权')
    await status.getByRole('button', { name: '查看这次操作的各个步骤' }).click({ timeout: 1800 })
    const menu = page.locator('.studio-records')
    await menu
      .getByRole('button', { name: /查看这一步的记录.*末班船/ })
      .last()
      .click({ timeout: 2000 })
    const record = menu.locator('.record-content')
    await record.getByText('拟议修改 · 尚未确认写入', { exact: true }).waitFor({ timeout: 2100 })
    assert(!(await record.innerText()).includes('运行结果'))
    assert.equal(readFileSync(file, 'utf8'), before)
    await delay(760)
    await save('03-未写入的提案')
    await page.keyboard.press('Escape')
    await menu.waitFor({ state: 'hidden', timeout: 1700 })
    await page.getByRole('button', { name: /^允许/ }).click({ timeout: 2800 })
    for (const phase of ['select', 'erase', 'type', 'changed']) {
      const shown = studio.locator(
        `[data-walk-file="${second}"][data-phase="${phase}"] .nv-editing-document`
      )
      await shown.waitFor({ timeout: 8400 })
      if (phase === 'type') await delay(190)
      if (phase === 'changed') await delay(330)
      assert.equal(await studio.locator('.nv-assistant-cursor:visible').count(), 1)
      await save('编辑-' + phase)
    }
    await stage
      .locator('.stage-return')
      .filter({ hasText: '9:桥头挂着一盏橘红色的煤油灯。' })
      .waitFor({ timeout: 8400 })
    await delay(680)
    await save('03-实查第九行')
    const speaking = page.locator('i[data-chat-contact="answer"]:visible')
    await speaking.waitFor({ timeout: 11000 })
    assert.equal(await studio.locator('.nv-assistant-cursor:visible').count(), 0)
    await save('04-答复正在写入')
    await page.getByText(answer, { exact: true }).last().waitFor({ timeout: 12000 })
    await speaking.waitFor({state:'hidden',timeout:4500})
    await stage.waitFor({ state: 'detached', timeout: 8500 })
    await delay(680)
    assert.equal(readFileSync(file, 'utf8'), before.replace('雪白的电灯', '橘红色的煤油灯'))
    assert.equal(model.seen.size, 4)
    assert.match(model.seen.get('call_nv1'), /雪白的电灯/)
    assert.match(model.seen.get('call_nv2'), /桥头挂着一盏橘红色的煤油灯。/)
    assert.match(model.seen.get('call_nv4'), /9:桥头挂着一盏橘红色的煤油灯。/)
    assert.match(await status.innerText(), /完成|已修改/)
    await save('04-真实操作结束')
    if (process.argv.includes('--local-review'))
      await askAgain({ page, editor, stage, save }, model)
  } catch (error) {
    await save('现场')
    console.log(
      '窗口状态',
      await status.innerText({ timeout: 1300 }).catch(() => ''),
      '收到的操作数',
      model.seen.size
    )
    throw error
  } finally {
    if (finish) await finish()
  }
}

function prepareHistory(home, first) {
  const project = join(home, '潮汐镇')
  // Require a fresh, private test repository, with no inherited configuration or hooks.
  mkdirSync(join(project, '.git'))
  const git = (...args) =>
    execFileSync('/usr/bin/git', args, {
      cwd: project,
      env: {
        HOME: home,
        PATH: '/usr/bin:/bin',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null'
      }
    })
  git('init', '-q')
  git('add', '--', first)
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', revision)
}
async function askAgain({ page, editor, stage, save }, model) {
  model.revisit()
  await editor.click()
  await page.keyboard.insertText(revisit)
  await delay(660)
  await page.locator('[data-studio-key]:visible').last().click()
  for (const [tag, verb, txt] of [
    ['05-版本记录', 'history', revision],
    ['06-网页检索', 'web', sourceQuery],
    ['07-打开网页', 'browse', 'tides.example'],
    ['08-对照正文', 'search', '9:桥头挂着一盏橘红色的煤油灯。']
  ]) {
    const active = page
      .locator(
        '[data-work-stage][data-act="result"][data-action="' + verb + '"][data-outcome="completed"]'
      )
      .filter({ hasText: txt })
    await active.locator('.stage-return').waitFor({ timeout: 13000 })
    await delay(380)
    const text = await active.innerText({ timeout: 1800 })
    console.log('追问过程中', tag, text.slice(0, 190))
    if (verb === 'history') {
      assert.equal(
        await active.locator('.stage-sites strong').first().innerText({ timeout: 1200 }),
        revision
      )
      assert(!text.includes('xcrun_db-'))
    }
    if (verb === 'web' || verb === 'browse') assert.match(text, /记录中没有网页正文|只记录了来源/)
    await save(tag)
  }
  await page.getByText(answerAgain, { exact: true }).last().waitFor({ timeout: 8500 })
  await stage.waitFor({ state: 'detached', timeout: 6700 })
  assert.equal(model.receipts.size, 2)
  await delay(1200)
  await save('09-真实两轮')
}

async function team({ page, studio, editor, save, status }, crew) {
  const canvas = studio.frameLocator('iframe.nv-sp-frame')
  const pointer = page.locator('[data-studio-cursor=agent]')
  const read = async () =>
    pointer.evaluateAll((nodes) =>
      nodes.map((node) => ({
        label: node.textContent,
        ink: node.dataset.ink,
        color: getComputedStyle(node).color,
        pos: node.style.transform,
        motion: node.dataset.motion
      }))
    )
  await editor.click()
  await canvas.locator('body').evaluate((node) => {
    const states = []
    const observer = new MutationObserver(() => {
      const next = Array.from(
        node.querySelectorAll('article[data-work]'),
        (item) => item.dataset.id + ':' + item.dataset.work
      ).join(',')
      if (states.at(-1) !== next) states.push(next)
    })
    observer.observe(node, {
      attributes: true,
      attributeFilter: ['data-work'],
      childList: true,
      subtree: true
    })
    node.collectReads = () => {
      observer.disconnect()
      return states
    }
  })
  await page.keyboard.insertText(crewQuestion)
  await delay(440)
  await page.locator('[data-studio-key]:visible').last().click()
  await pointer.nth(1).waitFor({ timeout: 18000 })
  await delay(530)
  const rows = await read()
  console.log('两位助手', rows)
  await save('01-实际两位助手')
  assert.equal(crew.workers.length, 2)
  assert.equal(new Set(crew.workers.map((w) => w.agent_id)).size, 2)
  assert.equal(new Set(rows.map((p) => p.color)).size, 2)
  await delay(3450)
  for (const [seat, path] of ['潮汐.md','航线.md'].entries()) {
    const name = crew.workers[seat].nickname
    const view = page.locator('[data-work-pane]').filter({hasText:name})
    assert((await view.innerText()).includes(crew.results.get(seat)))
    const line = await view.locator('pre [data-aim="result"]').boundingBox()
    const tip = await pointer.filter({ hasText: name }).boundingBox()
    assert(line && tip && Math.abs(tip.x - line.x - line.width) <= 23 &&
      tip.y >= line.y - 8 && tip.y <= line.y + line.height + 4,
      JSON.stringify({name, path, tip, line}))
  }
  await save('02-两扇原文')
  await page.getByRole('button',{name:'收起小窗',exact:true}).click({timeout:1300})
  await page.locator('[data-work-pane]').first().waitFor({state:'hidden'})
  await delay(580)
  const locations = []
  for (const [seat, path] of ['潮汐.md', '航线.md'].entries()) {
    const name = crew.workers[seat].nickname
    const paper = canvas.locator('article[data-id="file-' + path + '"]').first()
    const spot = await paper.boundingBox({ timeout: 1300 })
    const arrow = pointer.filter({ hasText: name })
    const tip = (await arrow.count()) ? await arrow.boundingBox() : null
    locations.push({ name, path, spot, tip })
  }
  console.log('当前指针与原件', locations)
  console.log(
    '读过的对象',
    await read(),
    await status.innerText(),
    await canvas
      .locator('article[data-work]')
      .evaluateAll((nodes) => nodes.map((n) => n.dataset.id))
  )
  await save('02-读取')
  await page.getByRole('button',{name:'展开小窗',exact:true}).click({timeout:1300})
  const first = pointer.nth(1)
  await first.waitFor({ state: 'detached', timeout: 9800 })
  const last = await read()
  console.log('先完成一位', last)
  await save('03-第一位归来')
  assert.equal(last.length, 1)
  const survivor = rows.find((row) => row.color === last[0].color)
  await pointer.first().waitFor({ state: 'detached', timeout: 6900 })
  await page.getByText(crewSummary, { exact: true }).last().waitFor({ timeout: 6000 })
  await delay(1800)
  await save('04-两位都已回复')
  const track = status.getByRole('button', { name: '查看这次操作的各个步骤' })
  await track.click({ timeout: 5900 })
  const records = page.locator('.studio-records')
  await records.getByRole('menuitem').filter({ hasText: '航线.md' }).waitFor({timeout:3850})
  console.log('按分工回看', await records.innerText())
  await delay(700)
  await save('05-按助手回看')
  for (const [seat, file] of ['潮汐.md', '航线.md'].entries()) {
    const label = crew.workers[seat].nickname
    const row = records.locator('.record-row').filter({ hasText: label }).filter({ hasText: file })
    await row.getByRole('button').click({ timeout: 2400 })
    const result = crew.results.get(seat)
    await records.getByText(result, { exact: false }).first().waitFor({ timeout: 2000 })
    const text = await records.innerText()
    assert(text.includes(result) && text.includes(file))
    await delay(1250)
    await save('06-核对' + file)
    await records.getByRole('button', { name: '返回步骤' }).click({ timeout: 1300 })
  }
  await page.keyboard.press('Escape')
  await delay(530)
  const visits = await canvas.locator('body').evaluate((node) => node.collectReads())
  console.log('画布上实际到达的文件', visits)
  assert.equal(crew.results.size, 2)
  assert.deepEqual(crew.done, [0, 1])
  for (const w of crew.workers) assert(rows.some((row) => row.label.includes(w.nickname)))
  assert(survivor.label.includes(crew.workers[1].nickname))
  assert(last[0].label.includes(crew.workers[1].nickname))
  for (const { name, path, tip, spot } of locations) {
    assert(
      tip &&
        spot &&
        tip.x >= spot.x - 24 &&
        tip.x <= spot.x + spot.width + 24 &&
        tip.y >= spot.y - 24 &&
        tip.y <= spot.y + spot.height + 24,
      JSON.stringify({ name, path, tip, spot })
    )
    assert(visits.some((state) => state.includes('file-' + path + ':seen')))
  }
}

async function look({ instance, page, editor, save, status, model }) {
  const stage = page.locator('[data-work-stage][data-action="capture"][data-outcome="completed"]')
  const frames = []
  for (const [n, ask] of lookQuestions.entries()) {
    await editor.click()
    await page.keyboard.insertText(ask)
    await delay(500)
    await page.locator('[data-studio-key]:visible').last().click()
    const photo = stage.locator('[data-stage-photo]')
    await photo.waitFor({ timeout: 45000 })
    const box = await stage.locator('[data-stage-frame]').boundingBox()
    assert(box)
    await delay(690)
    const shot = model.receipts.get(n)
    assert(shot?.image, '必须有通过本机编程助手收到的原图')
    assert.deepEqual([box.x, box.y, box.width, box.height].map(Math.round), [
      shot.region.x,
      shot.region.y,
      shot.region.width,
      shot.region.height
    ])
    const expected = await instance.evaluate(({ nativeImage }, url) => {
      const source = nativeImage.createFromDataURL(url)
      const { width, height } = source.getSize()
      const k = Math.min(1, 680 / width, 420 / height)
      return {
        width,
        height,
        jpeg: (k >= 1
          ? source
          : source.resize({
              width: Math.round(width * k),
              height: Math.round(height * k),
              quality: 'good'
            })
        )
          .toJPEG(86)
          .toString('base64')
      }
    }, shot.image)
    assert.deepEqual([expected.width, expected.height], [shot.region.width, shot.region.height])
    assert(
      (await photo.getAttribute('src')).endsWith(expected.jpeg),
      '现场必须是返回给助手的同一张图'
    )
    frames.push(expected.jpeg)
    if (n) {
      assert.deepEqual([shot.point.x, shot.point.y], [305, 89])
      assert((await stage.innerText()).includes(shot.color))
    } else {
      assert.deepEqual(shot.region, { x: 230, y: 12, width: 699, height: 338 })
    }
    await save(n ? '02-取色位置' : '01-取景位置')
    await page.getByText(shot.text, { exact: true }).last().waitFor({ timeout: 12000 })
    await stage.waitFor({ state: 'detached', timeout: 12000 })
    await delay(840)
    if (!n) model.nextScreen()
  }
  const review = page.locator('.studio-records')
  await status.getByRole('button', { name: '查看这次操作的各个步骤' }).click({ timeout: 2500 })
  await review.getByRole('button', { name: '较早的操作与助手分工' }).click({ timeout: 2500 })
  await review.getByRole('menuitem').filter({ hasText: '699 × 338' }).click({ timeout: 2500 })
  const image = review.locator('.record-preview')
  assert(
    (await image.getAttribute('src', { timeout: 2800 })).endsWith(frames[0]),
    '回看必须仍是第一轮的图'
  )
  await save('03-翻回最初的图')
  await delay(1600)
  await page.keyboard.press('Escape')
  assert.equal(model.receipts.size, 2)
}
