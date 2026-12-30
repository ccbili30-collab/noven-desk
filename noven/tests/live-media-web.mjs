/** Native video controls and the desk's running list must describe one player. */
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { launchTestBrowser } from './test-browser.mjs'
import { profile } from './support.mjs'

async function clip(page) {
  // Generate the fixture in this browser so its own decoder is supported.
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 400
    canvas.height = 240
    const context = canvas.getContext('2d')
    const stream = canvas.captureStream(15)
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' })
    const chunks = []
    recorder.ondataavailable = (e) => chunks.push(e.data)
    const finished = new Promise((resolve) => (recorder.onstop = resolve))
    recorder.start()
    for (let n = 0; n < 36; n++) {
      context.fillStyle = 'hsl(186 40% 33%)'
      context.fillRect(0, 0, 400, 240)
      context.fillStyle = 'hsl(48 85% 87%)'
      context.beginPath()
      context.arc(155 + n * 2, 101, 32, 0, Math.PI * 2)
      context.fill()
      await new Promise((resolve) => setTimeout(resolve, 70))
    }
    recorder.stop()
    await finished
    stream.getTracks().forEach((track) => track.stop())
    return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()))
  })
  return Buffer.from(bytes)
}

// Silent, seekable PCM to exercise simultaneous playback without using system sound.
function silence(seconds) {
  const size = seconds * 8000
  const wave = Buffer.alloc(44 + size, 128)
  wave.write('RIFF')
  wave.writeUInt32LE(size + 36, 4)
  wave.write('WAVEfmt ', 8)
  wave.writeUInt32LE(16, 16)
  wave.writeUInt16LE(1, 20)
  wave.writeUInt16LE(1, 22)
  wave.writeUInt32LE(8000, 24)
  wave.writeUInt32LE(8000, 28)
  wave.writeUInt16LE(1, 32)
  wave.writeUInt16LE(8, 34)
  wave.write('data', 36)
  wave.writeUInt32LE(size, 40)
  return wave
}

const data = await profile()
let browser
try {
  const { url, projects } = await data.start()
  browser = await launchTestBrowser()
  const page = await browser.newPage({ viewport: { width: 1120, height: 750 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.setDefaultTimeout(5000)
  await page.goto(url)
  await page.locator('.sq-create').click()
  await page.locator('[data-make=create]').click()
  const input = page.locator('.nv-found-name input[name=title]')
  const name = '潮汐影片'
  await input.fill(name)
  await input.press('Enter')
  const frame = page.frameLocator('.nv-sp-frame')
  await frame.locator('#hall-starter').getByRole('heading', { name }).waitFor()
  const { root } = (await projects()).find((p) => p.root.endsWith('/' + name))
  await writeFile(join(root, '日落.webm'), await clip(page))
  await writeFile(join(root, '未完整下载.webm'), 'incomplete')
  await writeFile(join(root, '海上.wav'), silence(8))
  await page.reload()
  const tile = (title) => frame.locator('.sticker[data-id="file-' + title + '.webm"]')
  const sunset = tile('日落')
  const video = sunset.locator('video')
  const live = frame.locator('.sticker.is-live[data-run-id]')
  const badge = frame.locator('#spoke .nv-live-count')
  const evidence = async (name) => {
    if (process.env.NOVEN_EVIDENCE)
      await page.screenshot({ path: join(process.env.NOVEN_EVIDENCE, name + '.png') })
  }
  await video.waitFor()
  await page.waitForTimeout(470)
  await sunset.hover()
  const audio = frame.locator('.sticker audio')
  assert.equal(await badge.count(), 0)
  assert.equal(await sunset.locator('.st-live-btn').count(), 0)
  const box = await video.boundingBox()
  await video.focus()
  await page.keyboard.press('Space')
  await live.waitFor({ timeout: 1500 })
  await badge.waitFor()
  assert.equal(await badge.innerText(), '1')
  assert.deepEqual(await video.boundingBox(), box)
  await audio.evaluate((el) => el.play())
  await badge.filter({ hasText: '2' }).waitFor()
  await page.mouse.move(505, 435)
  await page.waitForTimeout(335)
  await evidence('视频贴纸')
  await audio.evaluate((el) => el.pause())
  await badge.filter({ hasText: '1' }).waitFor()
  await video.evaluate((el) => el.pause())
  await live.waitFor({ state: 'detached' })
  await badge.waitFor({ state: 'detached' })
  await video.evaluate((el) => el.play())
  await badge.waitFor()
  await frame.locator('#spoke [data-action=more]').click()
  await page.getByRole('menuitem', { name: '运行中的贴纸 (1)' }).click()
  await page.getByRole('button', { name: '停止 日落', exact: true }).last().click()
  await badge.waitFor({ state: 'detached' })
  assert.equal(await video.evaluate((el) => el.paused), true)
  await video.evaluate((el) => el.play())
  await live.waitFor()
  await live.waitFor({ state: 'detached' })
  assert.ok(await video.evaluate((el) => el.ended))
  await badge.waitFor({ state: 'detached' })
  const broken = tile('未完整下载')
  await broken.hover()
  const media = broken.locator('video')
  await broken.locator('[data-action=retryMedia]').click()
  await media.evaluate(
    (el) =>
      el.error || new Promise((resolve) => el.addEventListener('error', () => resolve(true), { once: true })),
  )
  await broken.getByRole('button', { name: /无法播放.*重试/ }).waitFor()
  assert.equal(await badge.count(), 0)
  await writeFile(join(root, '未完整下载.webm'), await clip(page))
  await broken.getByRole('button', { name: /无法播放.*重试/ }).click()
  await badge.waitFor()
  await media.waitFor()
  assert.equal(await media.evaluate((el) => el.paused || !!el.error), false)
  await media.evaluate((el) => el.pause())
  await badge.waitFor({ state: 'detached' })
  assert.deepEqual(errors, [])
  console.log('视频的播放、暂停、从运行列表停止、自然结束和异常均与实际播放器一致')
} finally {
  await browser?.close()
  await data.dispose()
}
