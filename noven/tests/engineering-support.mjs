import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { mkdir, readFile, writeFile, realpath } from 'node:fs/promises'
import { profile } from './support.mjs'

function git(cwd, ...args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
    },
  }).trim()
}

export function engineeringClient({ root, origin, cookie, windowKey }) {
  const raw = (params, key = windowKey) =>
    fetch(origin + '/api/engineering', {
      method: 'POST',
      headers: { origin, cookie, 'X-Noven-Engineering': key ?? '', 'Content-Type': 'application/json' },
      body: JSON.stringify({ root, ...params }),
    })
  const act = async (params) => {
    const response = await raw(params)
    const value = await response.json()
    assert.equal(response.status, 200, JSON.stringify(value))
    return value
  }
  return { raw, act }
}

async function fixture(t, env) {
  const data = await profile(env)
  t.after(() => data.dispose())
  const root = join(await realpath(data.home), '桌面 project')
  await mkdir(root)
  git(root, 'init', '-q', '-b', 'main')
  await writeFile(join(root, 'title.txt'), 'first')
  git(root, 'add', 'title.txt')
  git(root, '-c', 'user.email=test@example.invalid', '-c', 'user.name=Test', 'commit', '-qm', 'start')
  const head = git(root, 'rev-parse', 'HEAD')
  const connect = async () => {
    const { origin, cookie, windowKey, request, call, poll } = await data.start()
    const { raw, act } = engineeringClient({ origin, cookie, windowKey, root })
    return { origin, cookie, raw, act, request, windowKey, call, poll }
  }
  const client = await connect()
  return { data, root, head, connect, ...client }
}

async function mounted(t, env) {
  const f = await fixture(t, env)
  assert.ok((await f.request('noven-projects', { op: 'register', root: f.root })).ok)
  return f
}

async function waitFor(act, id, done, timeoutMs = 8000) {
  const until = Date.now() + timeoutMs
  while (Date.now() < until) {
    const state = await act({ op: 'runs', id })
    const row = state.runs.find((item) => item.id === id)
    if (done(row, state.output)) return { row, ...state }
    await new Promise((resolve) => setTimeout(resolve, 30))
  }
  throw new Error('Terminal timeout')
}

export { git, fixture, mounted, waitFor }
