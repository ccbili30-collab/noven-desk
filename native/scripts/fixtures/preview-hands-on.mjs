/** Interactive acceptance. Each next action comes from the reviewer after inspecting the last actual receipt. */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'

export async function tryBySight({ call, save, page, home, self }) {
  assert(
    process.stdin.isTTY && process.env.NOVEN_CAPTURE_DIR && process.argv.includes('--local-codex')
  )
  assert(!process.argv.includes('--repair'))
  const entries = []
  const windows = []
  const input = createInterface({ input: process.stdin, terminal: false })
  let step = 0
  try {
    console.log('等待操作')
    for await (const line of input) {
      if (!line.trim()) continue
      const { window, summary, ...args } = JSON.parse(line)
      if (typeof args.done === 'string') {
        if (self) {
          const docs = readdirSync(home, { recursive: true }).filter(
            (p) => p.includes('window-tests/') && p.endsWith('/角色档案.html')
          )
          assert.equal(docs.length, 1, '试用项目中已有角色档案')
          const file = readFileSync(join(home, docs[0]), 'utf8')
          const saved = entries.filter((text) => file.includes(text))
          assert(new Set(saved).size >= 2, '档案应包含两项实际输入的不同内容')
          console.log('档案已写入试用项目', JSON.stringify([...new Set(saved)]))
        }
        await call({ done: args.done })
        await delay(1120)
        await save('结束')
        return
      }
      assert.equal(typeof args.action, 'string')
      assert(!args.change && !args.read && !args.done && !args.id)
      if (args.action === 'open') {
        if (self) assert.deepEqual(args, { action: 'open', build: true })
        else assert(!args.build && ['风筝邮局.html', '飞往湖心岛.mp4'].includes(args.file))
      } else if (args.action !== 'list') {
        assert(Number.isInteger(window) && windows[window])
        args.id = windows[window]
      }
      const pending = call(args, false, summary)
      if (self && args.action === 'open') {
        const approve = page.locator('[data-preview-allow]')
        await Promise.race([
          approve.waitFor({ timeout: 15000 }),
          pending.then(() => assert.fail('需要先确认编译'))
        ])
        await delay(900)
        await save('试用确认')
        await approve.click()
        await delay(1200)
        await save('正在编译')
      }
      const { image, ...seen } = await pending
      if (args.action === 'type' && args.text) entries.push(args.text)
      if (args.action === 'open') windows.push(seen.id)
      await save('操作-' + ++step)
      console.log('已返回', step, !!image, JSON.stringify(seen))
    }
    throw new Error('试用未结束')
  } finally {
    input.close()
  }
}
