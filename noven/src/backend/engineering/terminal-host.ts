/**
 * [设计意图] 本机终端可跨页面存在，不能随关闭面板丢掉，也不能把原生扩展故障带进创作服务。
 * 每个终端一个独立宿主，控制通道断开即清理。工作目录是起点，并非操作系统沙箱。
 * 只有主动开启的本机工程可以执行；不继承工作室密钥，不把输入当成工具回执。
 */
import { randomUUID } from 'node:crypto'
import { finishBackground } from './remaining.ts'
import { localEnvironment } from './native.ts'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import { retire } from './retire.ts'
import type { IPty } from 'node-pty'
import { resolveUnixShellPath, spawnPtyExecutable } from './orca/pty-spawn.ts'
import type { TerminalInput, TerminalOutput } from './terminal-messages.ts'

let terminal: IPty | undefined
let finished = false
let exited = false
let interactive = false
let stopping: Promise<boolean> | undefined
const windows = process.platform === 'win32'
function send(message: TerminalOutput) {
  if (!process.connected) return
  const ok = process.send!(message, (error: Error | null) => {
    if (error) stop()
    else if (message.op === 'data' && !finished) terminal?.resume()
  })
  if (!ok && !finished) terminal?.pause()
}
function stop() {
  if (!terminal || exited || finished) return
  stopping ??= retire(terminal, () => !exited, interactive)
}
function done(message: TerminalOutput) {
  finished = true
  if (!process.connected) return process.exit(0)
  process.send!(message, () => process.exit(0))
}

function start(input: Extract<TerminalInput, { op: 'start' }>) {
  const env = localEnvironment()
  interactive = input.command === null
  const shell = windows ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe')
    : resolveUnixShellPath(userInfo().shell || '/bin/sh')
  const args = windows ? (input.command ? ['/d', '/s', '/c', input.command] : ['/d'])
    : input.command ? ['-c', input.command] : ['-i']
  const marker = randomUUID()
  const started = Math.floor(Date.now() / 1000) * 1000
  env.NOVEN_TERMINAL_OWNER = marker
  env.SHELL = shell
  env.TERM = 'xterm-256color'
  env.NOVEN_DATA_ROOT = input.dataRoot
  if (input.preview) env.NOVEN_PREVIEW_RUN = input.preview
  terminal = spawnPtyExecutable(shell, args, { cwd: input.cwd, env, cols: input.cols, rows: input.rows })
  terminal.onData(text => send({ op: 'data', text }))
  terminal.onExit(async event => {
    exited = true
    const verified = stopping ? await stopping : true
    const result = await finishBackground({ cwd: input.cwd, pid: terminal!.pid, marker, started })
      .catch(() => ({ verified: false, cleaned: false }))
    done({ op: 'exit', ...event, verified: verified && result.verified, cleaned: result.cleaned })
  })
  send({ op: 'ready', pid: terminal.pid })
}
process.on('disconnect', stop)
process.on('message', (message: TerminalInput) => {
  try {
    if (message.op === 'start' && !terminal) start(message)
    else if (message.op === 'stop') stop()
    else if (message.op === 'write') terminal?.write(message.text)
    else if (message.op === 'resize') terminal?.resize(message.cols, message.rows)
  } catch {
    if (!terminal) done({ op: 'error' })
    else stop()
  }
})
