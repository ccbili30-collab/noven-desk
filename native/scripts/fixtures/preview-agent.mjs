/** Drives the real studio endpoint from a throwaway conversation. Only local preview actions are accepted. */
import { writeFileSync, renameSync, readFileSync, existsSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

export async function runPreview(config, notify, turnId) {
  const url = config['mcp_servers.noven.url']
  const authorization = config['mcp_servers.noven.http_headers']?.authorization
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/api\/noven-spatial-internal\/mcp$/)
  assert(authorization)
  const file = (k) => new URL('./preview-' + k, import.meta.url)
  for (let id = 1; id < 90; id++) {
    const next = file('ask-' + id)
    const until = Date.now() + 60000
    while (!existsSync(next)) {
      if (Date.now() > until) throw Error('window test timed out')
      await delay(50)
    }
    const input = JSON.parse(readFileSync(next, 'utf8'))
    if (input.done) return input.done
    if (input.action === 'reference') {
      const cwd = readFileSync(file('check'), 'utf8')
      const [program, ...args] = input.task === 'read' ? ['/bin/cat', '校对.md']
        : input.task === 'verify' ? [process.execPath, '--test', '画面.test.cjs'] : ['/bin/ls']
      const item = { id: 'reference-' + id, type: 'commandExecution', cwd,
        command: [program.split('/').at(-1), ...args].join(' '), commandActions: [] }
      notify('item/started', { turnId, item: { ...item, status: 'inProgress' } })
      const aggregatedOutput = execFileSync(program, args, { cwd, encoding: 'utf8' })
      await delay(320)
      notify('item/completed', { turnId, item: { ...item, status: 'completed', exitCode: 0, durationMs: 320, aggregatedOutput } })
      writeFileSync(file('answer-' + id), JSON.stringify({ reference: input.task }))
      continue
    }
    const name = 'noven_preview'
    const item = {
      id: 'preview-' + id,
      type: 'mcpToolCall',
      server: 'noven',
      tool: name,
      arguments: input
    }
    notify('item/started', { turnId, item: { ...item, status: 'inProgress' } })
    const response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers: { authorization, 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id,
        method: 'tools/call',
        params: { name, arguments: input }
      })
    })
    assert.equal(response.status, 200)
    const { result, error } = await response.json()
    assert(result, error?.message)
    notify('item/completed', {
      turnId,
      item: { ...item, status: result.isError ? 'failed' : 'completed', result }
    })
    const tmp = file('answer')
    writeFileSync(tmp, JSON.stringify(result))
    renameSync(tmp, file('answer-' + id))
  }
  throw Error('too many preview actions')
}
