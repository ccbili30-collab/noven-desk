/**
 * A desktop window and a browser can share one project library. Elect one service before
 * opening projects or creating a conversation queue. The OS releases the lock on a crash.
 * The guard listener never accepts data or discloses the private window URL.
 */
import { createServer } from 'node:net'
import { once } from 'node:events'
import { mkdir, unlink } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { readProjectText, replaceProjectText, resolveAppHome } from 'noven-ledger'

interface Studio {
  origin: string
  url: string
  port: number
  close(): Promise<void>
}

export async function runningStudio(file: string, expectedRun?: string): Promise<Studio | undefined> {
  const url = await readProjectText(file)
  if (!url) return
  const match = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/#open=([A-Za-z0-9_-]{43})$/.exec(url)
  if (!match || Number(match[1]) > 65535) return
  const origin = new URL(url).origin
  // Do not send the key to an unrelated service occupying a port after a crash.
  const response = await fetch(origin, {
    method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(700),
  }).catch(() => undefined)
  if (expectedRun && response?.headers.get('x-noven-run') !== expectedRun) return
  if (response?.headers.get('x-noven-window') === createHash('sha256').update(match[2]!).digest('hex')) {
    return { url, origin, port: Number(match[1]), async close() {} }
  }
}

async function claim(file: string) {
  const prior = await readProjectText(file)
  const port = Number(prior)
  if (prior !== null && (!Number.isInteger(port) || port < 1024 || port > 65535)) throw new Error('资料库的运行记录无效。')
  const guard = createServer(client => client.destroy())
  try {
    guard.listen(port, '127.0.0.1')
    await once(guard, 'listening')
    const address = guard.address()
    if (!address || typeof address === 'string') throw new Error('无法打开资料库。')
    if (!prior) await replaceProjectText(file, null, String(address.port))
    return () => guard.close()
  } catch (error) {
    guard.close()
    if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE' || (!prior && await readProjectText(file))) return
    throw error
  }
}

/** Only the owner closes the shared workspace when it exits. */
export async function shareStudio(launch: () => Promise<Studio>): Promise<Studio> {
  const home = resolveAppHome()
  await mkdir(home, { recursive: true, mode: 0o700 })
  const ticket = join(home, 'preview-window')
  const lock = join(home, 'studio-guard')
  const deadline = Date.now() + 6000
  do {
    const release = await claim(lock)
    if (!release) {
      const existing = await runningStudio(ticket)
      if (existing) return existing
      await delay(80)
      continue
    }
    const unlock = release
    let app: Studio | undefined
    try {
      const before = await readProjectText(ticket)
      app = await launch()
      await replaceProjectText(ticket, before, app.url)
      const service = app
      let closing: Promise<void> | undefined
      async function close() {
        await unlink(ticket).catch(() => undefined)
        try { await service.close() } finally { unlock() }
      }
      return { ...service, close: () => closing ??= close() }
    } catch (error) {
      try { await app?.close() } finally { unlock() }
      throw error
    }
  } while (Date.now() < deadline)
  throw new Error('资料库正在被占用。请稍后重新打开诺文。')
}
