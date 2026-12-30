/** Local test helper. Captures the selected Noven renderer only, including its embedded desk.
 * @param {import('playwright').Page} page The isolated desktop test window.
 * @param {string} output An unused local .mp4 path. No screen, microphone or system audio permission.
 * @returns {Promise<()=>Promise<void>>} Stop recording and encode the frames at their original times.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

export async function recordWindow(page, output) {
  const file = resolve(output)
  if (!file.endsWith('.mp4') || existsSync(file)) throw new Error('请指定一个未使用的 .mp4 文件名')
  if (
    !page.url().startsWith('file:') ||
    !(await page.locator('iframe[data-noven-studio]').count())
  ) {
    throw new Error('只可录制本地诺文测试窗口')
  }
  execFileSync('ffmpeg', ['-version'], { stdio: 'ignore', timeout: 5000 })
  const session = await page.context().newCDPSession(page)
  const tmp = mkdtempSync(join(tmpdir(), 'noven-window-'))
  const interactive = process.argv.includes('--by-sight')
  const motion = process.env.NOVEN_RECORD_MOTION === '1'
  const rate = motion ? 60 : 25
  const gap = motion ? 8 : interactive ? 64 : 32
  const limit = interactive ? 240000 : 120000
  const times = []
  let bytes = 0
  let failure
  const frame = ({ sessionId, metadata, data }) => {
    void session.send('Page.screencastFrameAck', { sessionId }).catch(() => undefined)
    const time = metadata.timestamp * 1000
    if (
      failure ||
      !Number.isFinite(time) ||
      (times.length && time - times.at(-1) < gap)
    )
      return
    try {
      const image = Buffer.from(data, 'base64')
      bytes += image.byteLength
      if (bytes > 512 * 1024 * 1024) throw new Error('录制临时图片超过 512 兆字节')
      if (times.length && time - times[0] > limit)
        throw new Error('录制超过时限')
      writeFileSync(join(tmp, times.length + '.jpg'), image)
      times.push(time)
    } catch (error) {
      failure = error
    }
  }
  const cleanup = async () => {
    session.off('Page.screencastFrame', frame)
    try {
      await session.detach()
    } catch (error) {
      if (!page.isClosed()) throw error
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }
  session.on('Page.screencastFrame', frame)
  try {
    await session.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 91,
      maxWidth: 1600,
      maxHeight: 1000,
      everyNthFrame: 1
    })
  } catch (error) {
    await cleanup()
    throw error
  }
  return async () => {
    try {
      await session.send('Page.stopScreencast')
      session.off('Page.screencastFrame', frame)
      if (failure) throw failure
      if (!times.length) throw new Error('没有录到诺文窗口')
      const list = captureTimeline(times, Math.min(Date.now(), times[0] + limit), rate)
      writeFileSync(join(tmp, 'frames.txt'), list)
      execFileSync(
        'ffmpeg',
        [
          '-nostdin',
          '-n',
          '-loglevel',
          'error',
          '-f',
          'concat',
          '-safe',
          '1',
          '-r',
          String(rate),
          '-i',
          join(tmp, 'frames.txt'),
          '-vf',
          'pad=ceil(iw/2)*2:ceil(ih/2)*2',
          '-pix_fmt',
          'yuv420p',
          '-c:v',
          'libx264',
          '-crf',
          '16',
          '-movflags',
          '+faststart',
          '-an',
          file
        ],
        { timeout: 90000 }
      )
      console.log('诺文窗口录像', file, times.length, '帧', '首帧毫秒', times[0])
    } finally {
      await cleanup()
    }
  }
}

/**
 * Map output ticks to the latest picture already received. The image demuxer otherwise rounds
 * durations to 40 ms and can hold the last picture for a second copy of the final pause.
 * @param {number[]} times Nonempty, increasing window timestamps in milliseconds.
 * @param {number} stop Stop time in the same clock as the window.
 * @param {number} rate Frames per second in the saved clip.
 * @returns {string} Ordered list of local numeric image names.
 */
export function captureTimeline(times, stop, rate) {
  const start = times[0]
  const tick = (time) => Math.ceil(((time - start) * rate) / 1000)
  const count = Math.max(tick(stop), tick(times.at(-1)) + 1)
  let current = 0
  let list = ''
  for (let frame = 0; frame < count; frame++) {
    while (current + 1 < times.length && tick(times[current + 1]) <= frame) current++
    list += "file '" + current + ".jpg'\n"
  }
  return list
}

/** Wait for the newly visible frame to reach the compositor before sampling or interacting.
 * @param {import('playwright').Page} page Owner of the desktop view.
 * @returns {Promise<boolean>} The next rendering opportunity following that paint.
 */
export function nextWindowPaint(page) {
  return page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))))
}

/** Chromium's screenshot command temporarily resizes embedded guests to the outer window.
 * Read the compositor of the actual desktop window, including parked and active guests.
 * @param {import('playwright').ElectronApplication} app Isolated desktop instance.
 * @param {import('playwright').Page} page Owner of the surface under inspection.
 * @param {string} path PNG destination.
 */
export async function saveWindow(app,page,path){
  // The native compositor can still hold the previous frame just after a portal closes.
  await nextWindowPaint(page)
  const owner=await app.browserWindow(page)
  try {
    const png=await owner.evaluate(async win=>{
      const image=await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true})
      if(image.isEmpty())throw new Error('测试窗口没有交回画面')
      return image.toPNG({scaleFactor:Math.max(1,...image.getScaleFactors())}).toString('base64')
    })
    writeFileSync(path,Buffer.from(png,'base64'))
  }finally{await owner.dispose()}
}
