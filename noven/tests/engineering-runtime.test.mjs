import test from 'node:test'
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { cp, mkdir, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { profile } from './support.mjs'

test('the native terminal runs with only staged runtime files outside the checkout', { timeout: 15000 }, async t => {
  const data = await profile()
  t.after(() => data.dispose())
  const { stageTerminal } = await import('../scripts/stage-terminal.mjs')
  const dist = join(data.home, 'dist')
  await cp(join(import.meta.dirname, '../dist'), dist, { recursive: true })
  await stageTerminal(data.home)
  const files = await readdir(join(data.home, 'node_modules'), { recursive: true })
  assert.ok(files.every(name => !/\.test\.|\.(map|pdb)$/.test(name)))
  assert.ok(files.some(name => name.endsWith('pty.node')))
  let command = 'echo native-terminal'
  if (process.platform === 'darwin') {
    const bin = join(data.home, '.local/bin')
    await mkdir(bin, { recursive: true })
    await writeFile(join(bin, 'noven-test-helper'), '#!/bin/sh\necho native-terminal\n', { mode: 0o700 })
    Object.assign(data.env, { HOME: data.home, PATH: '/usr/bin:/bin:/usr/sbin:/sbin' })
    command = 'noven-test-helper'
  }
  const child = fork(join(dist, 'terminal-host.mjs'), [], { cwd: data.home, env: data.env, execArgv: [], silent: true })
  t.after(() => { if (child.connected) child.disconnect() })
  let output = ''
  let finished
  child.on('message', message => {
    if (message.op === 'data') output += message.text
    if (message.op === 'exit') finished = message
  })
  const closed = once(child, 'close')
  child.send({ op: 'start', cwd: data.home, command, cols: 80, rows: 24, dataRoot: data.home })
  const [code] = await closed
  assert.equal(code, 0)
  assert.match(output, /native-terminal/)
  assert.equal(finished.exitCode, 0)
  assert.ok(finished.verified)
})
