/**
 * [设计意图] 不假设对方有自己的对话库。标准输入交给进程，标准输出是本轮答复。
 * 普通文字程序只拿到对话文字。主动接入诺文协议的程序另获一个临时、可撤销的工具凭据。
 */
import { spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { resolveAppHome } from 'noven-ledger'
import type { SpatialBridgeGrantOptions } from 'noven-protocol'
import { launchOptions, type Provider } from '../providers.ts'
import { issueSpatialBridgeCreds } from '../spatial-grants.ts'
import { commandEnvironment } from './binaries.ts'
import { resolveNodeBinary, resolveNovexCardMcpPath } from './cli-runner.ts'
import { separateGroup, stopOwnedChild } from './owned-child.ts'

interface Request {
  host: object
  cwd: string
  prompt: string
  signal: AbortSignal
  publish?(text: string): void
  grant: SpatialBridgeGrantOptions
}

export async function runText(provider: Provider, turn: Request): Promise<string> {
  const { signal, prompt, cwd } = turn
  const work = join(resolveAppHome(), 'runtime', provider.id)
  await mkdir(work, { recursive: true, mode: 0o700 })
  signal.throwIfAborted()
  const grant = provider.kind === 'noven' ? await issueSpatialBridgeCreds(turn.host, cwd, turn.grant) : undefined
  try {
    const env = commandEnvironment(provider.env)
    const { args, variables, workspaceTools } = launchOptions(provider)
    if (grant) {
      // The stdio adapter passes this location explicitly to the Noven server only.
      // Its launcher strips credential-shaped names from unrelated child processes.
      if (workspaceTools === 'stdio') env.NOVEN_TOOL_SECRET_FILE = grant.path
      else env.NOVEN_BRIDGE_CRED_FILE = grant.path
      env.NOVEN_SANDBOX_MODE = grant.canWrite() ? 'workspace-write' : 'read-only'
    }
    Object.assign(env, variables)
    if (workspaceTools === 'stdio') {
      const server = resolveNovexCardMcpPath()
      if (!grant || !server) throw new Error('本轮无法接入诺文作品工具。')
      const runtime = await resolveNodeBinary()
      env.NOVEN_TOOL_COMMAND = runtime.bin
      env.NOVEN_TOOL_SERVER = server
      env.NOVEN_TOOL_NODE_MODE = runtime.needsElectronRunAsNode ? '1' : ''
    }
    const input = grant && !workspaceTools ? JSON.stringify({ version: 1, prompt, role: grant.team ? 'primary' : 'worker' }) : prompt
    signal.throwIfAborted()
    // Windows package managers install command shims. Only the local recipe and executable
    // path enter the command line. The entire author request stays on stdin on every platform.
    const shim = !!workspaceTools && process.platform === 'win32' && /\.(cmd|bat)$/i.test(provider.command)
    const argv = [provider.command, ...args]
    if (shim && argv.some(arg => /["%\r\n]/.test(arg))) throw new Error('请选用路径不含引号或百分号的助手程序。')
    const child = spawn(shim ? env.COMSPEC || 'cmd.exe' : provider.command,
      shim ? ['/d', '/v:off', '/s', '/c', '"' + argv.map(arg => '"' + arg + '"').join(' ') + '"'] : args, {
        cwd: work, env, stdio: 'pipe', detached: separateGroup, windowsHide: true, windowsVerbatimArguments: shim,
      })
    let problem: Error | undefined
    let output = ''
    let diagnostic = ''
    const closed = new Promise<void>(resolve => {
      child.on('error', error => { problem = error })
      child.once('close', () => resolve())
    })
    let stopping: Promise<void> | undefined
    const cancel = () => {
      grant?.revoke()
      stopping ??= stopOwnedChild(child, closed)
    }
    signal.addEventListener('abort', cancel, { once: true })
    child.stderr.setEncoding('utf8').on('data', text => { diagnostic = (diagnostic + text).slice(-4096) })
    child.stdout.setEncoding('utf8').on('data', text => {
      if (stopping) return
      if (output.length + text.length > 2_000_000) {
        problem = new Error('助手输出过长，已停止')
        cancel()
        return
      }
      output += text
      if (!signal.aborted) turn.publish?.(output)
    })
    child.stdin.on('error', error => { problem ??= error })
    child.stdin.end(input + '\n')
    try {
      await closed
      await stopping
      signal.throwIfAborted()
      if (problem) throw problem
      if (child.exitCode !== 0 || !output.trim()) {
        const login = /401|unauthorized|api[_ -]?key|no models|log ?in|credential/i.test(diagnostic)
        throw new Error(login ? '请先在该助手中登录或配置模型。' : '程序没有正常交回答案，请检查该助手的本机配置。')
      }
      await grant?.team?.join()
      signal.throwIfAborted()
      return output.trimEnd()
    } finally {
      signal.removeEventListener('abort', cancel)
    }
  } finally {
    await grant?.close()
  }
}
