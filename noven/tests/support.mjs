import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { mkdtemp, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'

const base = resolve(import.meta.dirname, '..')
export async function profile(extra = {}) {
  const home = await mkdtemp(join(tmpdir(), 'noven-test-'))
  const env = { ...process.env }
  for (const key of Object.keys(env)) if (/^(?:DSH_|NOVEN_|NODE_PATH|NODE_OPTIONS|ELECTRON_|DEEPSEEK_|PI_)/.test(key)) delete env[key]
  Object.assign(env, { NOVEN_DATA_ROOT: home }, extra)
  const main = join(base, 'dist/main.mjs')
  const agent = (...args) => execFileSync(process.execPath, [main, 'agent', ...args], { env, cwd: home, encoding: 'utf8' })
  let child
  async function close() {
    if (child?.exitCode == null && child?.pid && !child.signalCode) {
      const ended = once(child, 'exit')
      child.kill('SIGTERM')
      const kill = setTimeout(() => child.kill('SIGKILL'), 5000)
      const [code] = await ended
      clearTimeout(kill)
      assert.equal(code, 0)
    }
    child = undefined
  }
  async function start() {
    await close()
    child = spawn(process.execPath, [main, '--no-open'], { env, cwd: home, stdio: ['ignore', 'pipe', 'inherit'] })
    const [info] = await Promise.race([once(child.stdout, 'data'), once(child, 'exit').then(([code]) => {
      throw new Error('Premature exit ' + code)
    })])
    const url = new URL(String(info).trim().split(' ').at(-1))
    const origin = url.origin
    const auth = await fetch(origin + '/api/open', {
      method: 'POST', headers: { origin, 'X-Noven-Access': url.hash.split('=')[1] },
    })
    assert.equal(auth.status, 204)
    const cookie = auth.headers.get('set-cookie').split(';')[0]
    const windowKey = auth.headers.get("x-noven-engineering")
    const request = (api, body) => fetch(origin + '/api/' + api, {
      method: body === undefined ? 'GET' : 'POST', headers: { cookie, origin, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    const projects = async () => (await (await request('noven-projects')).json()).projects
    const root = (await projects()).find(p => p.misc).root
    const call = async (op, opts = {}) => {
      const response = await request('assistants', { op, root, ...opts })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Operation failed')
      return result
    }
    const poll = async (sessionId, test = state => !state.running && state.current, timeout = 20000, project = root) => {
      const limit = Date.now() + timeout
      while (Date.now() < limit) {
        const item = await call('read', { sessionId, root: project })
        if (item.problem) throw new Error(item.problem)
        if (test(item)) return item
        await wait(50)
      }
      throw new Error('Assistant timeout')
    }
    return { request, windowKey, call, root, origin, poll, projects, cookie, url: url.href }
  }
  async function crash() {
    const ended = once(child, 'exit')
    assert.ok(child.kill('SIGKILL'))
    await ended
    child = undefined
  }
  return { home, env, agent, start, close, crash, async dispose() { await close(); await rm(home, { recursive: true, force: true }) } }
}
