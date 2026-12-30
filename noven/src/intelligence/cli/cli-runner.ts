/**
 * Audit-Hardened External CLI Streaming Runner for Noven PC (`pc/main`):
 * - Spawns official headless CLIs (claude, codex, agy) inside the active session workspace
 * - Auto-mounts the zero-dependency Noven workspace MCP server for claude, codex & agy
 *   (shipped as `assets/novex-card-mcp/src/server.mjs`; one server, one name for all three)
 * - Strict flag validation + `--` positional guards + clean exitCode-based SIGINT->SIGTERM escalation
 * @module noven-shell/external-agents/cli-runner
 */
import { spawn } from 'node:child_process'
import { workspaceChangeTitle } from './actions.ts'
import { codexItem } from './codex-items.ts'
import { validCliOption, commandEnvironment, resolveCliBinary } from './binaries.ts'
import { separateGroup, stopOwnedChild } from './owned-child.ts'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isSupportedExternalAgent, type ExternalAgentId } from './catalog.ts'
import { buildAgyAcpArgs, runAgyAcpTurn, type AcpPermissionRequest, type AcpPermissionDecision } from './agy-acp.ts'
import { decisionSeconds, issueSpatialBridgeCreds, type SpatialBridgeGrantOptions } from '../spatial-grants.ts'

const __dirname = dirname(fileURLToPath(import.meta.url))
/** The one MCP server name every external agent sees for Noven workspace tools. */
const WORKSPACE_MCP_NAME = 'noven-workspace'
const workspacePrefix = 'mcp__' + WORKSPACE_MCP_NAME + '__'
const claudeToolName = (name: string) => name.startsWith(workspacePrefix) ? name.slice(workspacePrefix.length) : name

export type ExternalSandboxMode = 'read-only' | 'workspace-write' | 'danger-full-access'

export type ExternalCliEvent =
  | { type: 'session'; threadId?: string; tools?: string[]; skills?: string[]; slashCommands?: string[]; model?: string }
  | { type: 'thinking_delta'; delta: string }
  | { type: 'text_delta'; delta: string }
  | { type: 'tool_start'; toolCallId: string; toolName: string; paths?: string[]; args?: unknown }
  | { type: 'tool_end'; toolCallId: string; toolName: string; paths?: string[]; output?: string; isError?: boolean }
  | { type: 'result'; threadId?: string; text?: string; isError?: boolean; error?: string; success?: boolean }
  | { type: 'mcp_attached'; name: string; path: string }
  | { type: 'error'; message: string }
  | { type: 'aborted' }
  | { type: 'done' }

interface ActiveRun {
  readonly controller: AbortController
  readonly done: Promise<void>
  readonly sessionId: string | undefined
}

function assertSafeCliOption(name: string, value: string | undefined): string | undefined {
  if (value === undefined || value === '') return undefined
  const s = value.trim()
  if (!validCliOption(s)) {
    throw new Error(`Invalid ${name}: disallowed characters or leading dash`)
  }
  return s
}

function isUsableExternalScript(filePath: string): boolean {
  // External Node processes (claude/codex/agy) cannot execute scripts inside Electron `.asar` archives.
  return !filePath.includes('.asar/') && !filePath.includes('.asar\\') && existsSync(filePath)
}

export function resolveNovexCardMcpPath(): string | null {
  const file = resolve(__dirname, '../assets/novex-card-mcp/src/server.mjs')
  return isUsableExternalScript(file) ? file : null
}

export async function resolveNodeBinary(): Promise<{ bin: string; needsElectronRunAsNode: boolean }> {
  const systemNode = await resolveCliBinary('node')
  if (systemNode) return { bin: systemNode, needsElectronRunAsNode: false }
  return { bin: process.execPath || 'node', needsElectronRunAsNode: true }
}

export function buildCliCommand(
  agentId: ExternalAgentId,
  opts: {
    prompt?: string
    modelId?: string
    externalThreadId?: string
    cwd?: string
    sandboxMode?: ExternalSandboxMode
    mcpPath?: string | null
    hostApproval?: boolean
    mcpEnv?: Record<string, string>
    nodeBin?: string
    needsElectronRunAsNode?: boolean
  },
): { command: ExternalAgentId; args: string[]; mcpMounted: boolean } {
  if (!isSupportedExternalAgent(agentId)) {
    throw new Error(`Unsupported external agent: ${String(agentId)}`)
  }
  const safeModel = assertSafeCliOption('modelId', opts.modelId)
  const safeThread = assertSafeCliOption('externalThreadId', opts.externalThreadId)
  const effectiveNode = opts.nodeBin || process.execPath || 'node'
  const mergedMcpEnv: Record<string, string> = {
    ...(opts.mcpEnv ?? {}),
    ...(opts.needsElectronRunAsNode ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
  }
  const hasMcpEnv = Object.keys(mergedMcpEnv).length > 0
  // [设计意图] 无交互的外接程序没有可点击的确认窗口。只有本轮授权且由诺文
  // 交付的服务才让当前对话接管确认。实际读写仍由宿主判定，拒绝和撤销立即生效。
  // 自选服务和执行者原有工具遵守它们自己的许可，不能借用诺文的授权。
  const hostApproval = opts.hostApproval && opts.mcpPath && mergedMcpEnv.NOVEN_BRIDGE_CRED_FILE && opts.mcpPath === resolveNovexCardMcpPath()

  if (agentId === 'claude') {
    const args = ['-p', '--permission-mode', opts.sandboxMode === 'read-only' ? 'plan' : 'acceptEdits', '--output-format', 'stream-json', '--verbose', '--include-partial-messages']
    if (safeModel) args.push('--model', safeModel)
    if (safeThread) args.push('--resume', safeThread)
    if (opts.mcpPath) {
      const serverEntry = {
        command: effectiveNode,
        args: [opts.mcpPath],
        ...(hasMcpEnv ? { env: mergedMcpEnv } : {}),
      }
      args.push('--mcp-config', JSON.stringify({ mcpServers: { [WORKSPACE_MCP_NAME]: serverEntry } }))
      if (hostApproval) args.push('--allowedTools', 'mcp__' + WORKSPACE_MCP_NAME)
    }
    if (opts.prompt !== undefined) args.push('--', opts.prompt)
    return { command: 'claude', args, mcpMounted: Boolean(opts.mcpPath) }
  }

  if (agentId === 'codex') {
    const args = ['exec', '--json', '--skip-git-repo-check', '-s', opts.sandboxMode === 'read-only' ? 'read-only' : 'workspace-write', '-c', 'approval_policy="never"']
    if (!safeThread && opts.cwd) args.push('-C', opts.cwd)
    if (safeModel) args.push('-m', safeModel)
    if (opts.mcpPath) {
      args.push(
        '-c',
        `mcp_servers.${WORKSPACE_MCP_NAME}.command=${JSON.stringify(effectiveNode)}`,
        '-c',
        `mcp_servers.${WORKSPACE_MCP_NAME}.args=${JSON.stringify([opts.mcpPath])}`,
      )
      if (hostApproval) {
        args.push('-c', `mcp_servers.${WORKSPACE_MCP_NAME}.default_tools_approval_mode="approve"`)
        args.push('-c', `mcp_servers.${WORKSPACE_MCP_NAME}.tool_timeout_sec=${decisionSeconds}`)
      }
      for (const [k, v] of Object.entries(mergedMcpEnv)) {
        args.push('-c', `mcp_servers.${WORKSPACE_MCP_NAME}.env.${k}=${JSON.stringify(v)}`)
      }
    }
    if (safeThread) {
      args.push('resume', '--', safeThread, opts.prompt ?? '-')
    } else {
      args.push('--', opts.prompt ?? '-')
    }
    return { command: 'codex', args, mcpMounted: Boolean(opts.mcpPath) }
  }

  return { command: 'agy', args: buildAgyAcpArgs(opts.sandboxMode === 'danger-full-access'), mcpMounted: Boolean(opts.mcpPath) }
}

export function parseExternalCliEvent(agentId: ExternalAgentId, rawLine: string): ExternalCliEvent[] {
  const line = String(rawLine ?? '').trim()
  if (!line || !line.startsWith('{')) return []
  let obj: Record<string, unknown>
  try {
    obj = JSON.parse(line) as Record<string, unknown>
  } catch {
    return []
  }

  const events: ExternalCliEvent[] = []

  if (agentId === 'claude') {
    if (obj.type === 'system' && obj.subtype === 'init') {
      events.push({
        type: 'session',
        ...(typeof obj.session_id === 'string' && { threadId: obj.session_id }),
        ...(Array.isArray(obj.tools) && { tools: obj.tools.filter((v): v is string => typeof v === 'string') }),
        ...(Array.isArray(obj.skills) && { skills: obj.skills.filter((v): v is string => typeof v === 'string') }),
        ...(Array.isArray(obj.slash_commands) && { slashCommands: obj.slash_commands.filter((v): v is string => typeof v === 'string') }),
        ...(typeof obj.model === 'string' && { model: obj.model }),
      })
    } else if (obj.type === 'stream_event') {
      const ev = obj.event as {
        type?: string
        content_block?: { type?: string; id?: string; name?: string }
        delta?: { type?: string; text?: string; thinking?: string }
      } | undefined
      if (ev?.type === 'content_block_start' && ev.content_block?.type === 'tool_use') {
        events.push({
          type: 'tool_start',
          toolCallId: String(ev.content_block.id ?? ''),
          toolName: claudeToolName(String(ev.content_block.name ?? 'tool')),
        })
      } else if (ev?.type === 'content_block_delta') {
        if (ev.delta?.type === 'text_delta' && typeof ev.delta.text === 'string') {
          events.push({ type: 'text_delta', delta: ev.delta.text })
        } else if (ev.delta?.type === 'thinking_delta' && typeof ev.delta.thinking === 'string') {
          events.push({ type: 'thinking_delta', delta: ev.delta.thinking })
        }
      }
    } else if (obj.type === 'assistant' && obj.message && typeof obj.message === 'object') {
      const msg = obj.message as { content?: Array<{ type?: string; id?: string; name?: string; input?: unknown }> }
      if (Array.isArray(msg.content)) {
        for (const block of msg.content) {
          if (block?.type === 'tool_use' && block.name) {
            events.push({
              type: 'tool_start',
              toolCallId: String(block.id ?? ''),
              toolName: claudeToolName(String(block.name)),
              args: block.input,
            })
          }
        }
      }
    } else if (obj.type === 'user' && obj.message && typeof obj.message === 'object') {
      const msg = obj.message as { content?: Array<{ type?: string; tool_use_id?: string; is_error?: boolean }> }
      if (Array.isArray(msg.content)) {
        for (const block of msg.content) {
          if (block?.type === 'tool_result') {
            events.push({
              type: 'tool_end',
              toolCallId: String(block.tool_use_id ?? ''),
              toolName: '',
              isError: Boolean(block.is_error),
            })
          }
        }
      }
    } else if (obj.type === 'result') {
      events.push({
        type: 'result',
        ...(typeof obj.session_id === 'string' && { threadId: obj.session_id }),
        ...(typeof obj.result === 'string' && { text: obj.result }),
        isError: Boolean(obj.is_error),
        success: obj.subtype === 'success' && obj.is_error === false,
        ...(obj.is_error ? { error: String(obj.result ?? 'Claude Code error') } : {}),
      })
    }
    return events
  }

  if (agentId === 'codex') {
    if (obj.type === 'thread.started' && typeof obj.thread_id === 'string') {
      events.push({ type: 'session', threadId: obj.thread_id })
    } else if (typeof obj.type === 'string' && obj.type.startsWith('item.')) {
      return codexItem(obj.type, obj.item)
    } else if (obj.type === 'turn.completed') {
      events.push({ type: 'result', isError: false })
    } else if (obj.type === 'error' || obj.type === 'turn.failed') {
      const errObj = obj.error as { message?: string } | undefined
      events.push({
        type: 'result',
        isError: true,
        error: String(obj.message ?? errObj?.message ?? 'Codex turn failed'),
      })
    }
    return events
  }

  const evName = obj.event
  if (evName === 'init') {
    const initObj = obj.init as { conversation_id?: string; tools?: string[]; model?: string } | undefined
    const convId =
      typeof obj.conversation_id === 'string'
        ? obj.conversation_id
        : typeof initObj?.conversation_id === 'string'
          ? initObj.conversation_id
          : undefined
    events.push({
      type: 'session',
      ...(convId && { threadId: convId }),
      ...(Array.isArray(initObj?.tools) && { tools: initObj.tools }),
      ...(typeof initObj?.model === 'string' && { model: initObj.model }),
    })
  } else if (evName === 'step_update' && obj.step_update && typeof obj.step_update === 'object') {
    const st = obj.step_update as {
      conversation_id?: string
      step_index?: number
      state?: string
      step_type?: string
      tool_name?: string
      tool_info?: {
        name?: string
        parameters?: Record<string, unknown>
        output?: string
        error?: string
      }
      thinking?: string
      text_delta?: string
      delta?: string
    }
    if (typeof st.conversation_id === 'string' && st.conversation_id) {
      events.push({ type: 'session', threadId: st.conversation_id })
    }
    if (st.step_type === 'tool') {
      const toolName = st.tool_name || st.tool_info?.name || 'tool'
      const toolCallId = `agy_step_${String(st.step_index ?? '0')}_${toolName}`
      if (st.state === 'ACTIVE') {
        events.push({
          type: 'tool_start',
          toolCallId,
          toolName,
          args: st.tool_info?.parameters,
        })
      } else if (st.state === 'DONE' || st.state === 'ERROR') {
        events.push({
          type: 'tool_end',
          toolCallId,
          toolName,
          ...(typeof st.tool_info?.output === 'string' && { output: st.tool_info.output }),
          isError: st.state === 'ERROR' || Boolean(st.tool_info?.error),
        })
      }
    }
    if (typeof st.thinking === 'string' && st.thinking) {
      events.push({ type: 'thinking_delta', delta: st.thinking })
    }
    const textChunk =
      typeof st.text_delta === 'string' ? st.text_delta : typeof st.delta === 'string' ? st.delta : ''
    if (textChunk) {
      events.push({ type: 'text_delta', delta: textChunk })
    }
  } else if (evName === 'result' && obj.result && typeof obj.result === 'object') {
    const r = obj.result as { conversation_id?: string; status?: string; response?: string; error?: string }
    const isErr = r.status === 'ERROR' || Boolean(r.error)
    events.push({
      type: 'result',
      ...(typeof r.conversation_id === 'string' && r.conversation_id && { threadId: r.conversation_id }),
      ...(typeof r.response === 'string' && { text: r.response }),
      isError: isErr,
      ...(isErr && { error: String(r.error ?? 'Antigravity error') }),
    })
  }
  return events
}

export interface TurnOptions {
  binary: string
  runId: string
  sessionId?: string
  agentId: ExternalAgentId
  prompt: string
  fallbackPrompt?: string
  modelId?: string
  externalThreadId?: string
  cwd: string
  signal?: AbortSignal
  sandboxMode?: ExternalSandboxMode
  autoApprove?: boolean
  delegated?: boolean
  team?: SpatialBridgeGrantOptions['team']
  document?: SpatialBridgeGrantOptions['document']
  refs?: SpatialBridgeGrantOptions['refs']
  saved?: SpatialBridgeGrantOptions['saved']
  failed?: SpatialBridgeGrantOptions['failed']
  canWrite?: () => boolean
  authorizeTool?: SpatialBridgeGrantOptions['requestWrite']
  onPermissionRequest?: (req: AcpPermissionRequest, signal: AbortSignal) => Promise<AcpPermissionDecision>
  onEvent: (ev: ExternalCliEvent) => void
}

type WorkerOptions = Pick<TurnOptions, 'binary' | 'runId' | 'sessionId' | 'agentId' | 'cwd' | 'prompt' | 'signal' | 'refs' | 'document'>

interface ExternalTurns {
  start(params: TurnOptions): Promise<void>
  abort(runId: string): boolean
  stop(): void
  drain(sessionId: string): Promise<void>
  worker(request: WorkerOptions): Promise<string>
}

/**
 * Keep cancellation, drain and duplicate checks with the instance that started the task.
 * @param host Application that issues the revocable project grants.
 * @returns One process registry for primary and delegated requests.
 */
export function createExternalTurns(host: object): ExternalTurns {
  const activeRuns = new Map<string, ActiveRun>()

  function abort(runId: string): boolean {
    const entry = activeRuns.get(runId)
    if (!entry) return false
    entry.controller.abort()
    return true
  }

  /** Stop and await only this conversation, including runs still resolving their tools or finishing a write. */
  async function drain(sessionId: string): Promise<void> {
    const runs = [...activeRuns.values()].filter(run => run.sessionId === sessionId)
    for (const run of runs) run.controller.abort()
    await Promise.all(runs.map(run => run.done))
  }

  function stop(): void {
    for (const run of activeRuns.values()) run.controller.abort()
  }

  /**
   * [设计意图] 从用户交代任务起就能停止，包括找到外部程序和取得本地授权的时间。
   * 同一轮只有一个结束点。未退出的进程、未完成的写入都不能让位给下一轮。
   * @param params A session-bound turn, including the caller's lifetime and event sink.
   * @returns Only after the executor and its spatial grant have released the conversation.
   */
  async function start(params: TurnOptions): Promise<void> {
    const { runId, sessionId, agentId, onEvent } = params
    if (!isSupportedExternalAgent(agentId) || !runId || activeRuns.has(runId)) {
      onEvent({ type: 'error', message: '无法启动重复或无效的执行任务。' })
      return
    }
    const controller = new AbortController()
    const signal = params.signal ? AbortSignal.any([params.signal, controller.signal]) : controller.signal
    const task = Promise.resolve().then(() => runTurn(host, params, signal))
    activeRuns.set(runId, { controller, done: task, sessionId })
    try {
      await task
    } finally {
      activeRuns.delete(runId)
    }
  }

  // Only the host may publish documents. The process itself never gets broad filesystem writes.
  async function worker(request: WorkerOptions) {
    let answer = ''
    let failed = false
    let finished = false
    const { runId, sessionId, cwd, refs, prompt, signal, agentId } = request
    await start({
      binary: request.binary, runId, cwd, prompt, agentId, ...(sessionId && { sessionId }), ...(signal && { signal }), ...(refs && { refs }),
      delegated: true, sandboxMode: 'read-only', autoApprove: false,
      ...(request.document && {
        document: request.document,
        // Permission here only invokes our narrowly scoped tool. The host checks every actual edit.
        onPermissionRequest: async ({ toolName }) => toolName === 'MCP Tool noven_document' ? 'allow-once' : 'reject',
      }),
      onEvent(event) {
        if (event.type === 'error' || event.type === 'aborted') failed = true
        // Codex emits complete messages. Claude supplies the authoritative text in its result.
        if (event.type === 'text_delta') {
          if (agentId === 'codex') answer = event.delta
          if (agentId === 'agy') answer += event.delta
        }
        if (event.type === 'result') {
          if (finished || event.isError !== false) failed = true
          if (agentId === 'claude') answer = event.success ? event.text ?? '' : ''
          finished = true
        }
      },
    })
    if (failed || !finished || !answer.trim()) throw new Error('外接子助手未交回结果。')
    return answer
  }

  return { start, abort, stop, drain, worker }
}

// Start with the shared subprocess policy. Credentials are specific to the named provider.
function workerEnvironment(agent: ExternalAgentId) {
  const credentials = {
    codex: ['CODEX_HOME', 'OPENAI_API_KEY', 'CODEX_API_KEY'],
    claude: ['CLAUDE_CONFIG_DIR', 'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN'],
    agy: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
  }
  return commandEnvironment(credentials[agent])
}

async function runTurn(host: object, params: TurnOptions, signal: AbortSignal) {
  const { agentId, cwd, prompt, modelId, externalThreadId, sessionId } = params
  let failed = false
  const onEvent = (event: ExternalCliEvent) => {
    if (event.type === 'error' || event.type === 'aborted' || (event.type === 'result' && event.isError)) failed = true
    params.onEvent(event)
  }
  let grant: Awaited<ReturnType<typeof issueSpatialBridgeCreds>> | undefined
  try {
    signal.throwIfAborted()
    const binaryPath = params.binary
    signal.throwIfAborted()
    if (!binaryPath) throw new Error('找不到所选执行者的本地程序，未切换到其他模型。')
    const mcpPath = resolveNovexCardMcpPath()
    const nodeInfo = mcpPath ? await resolveNodeBinary() : { bin: undefined, needsElectronRunAsNode: false }
    signal.throwIfAborted()
    const sandboxMode = params.sandboxMode ?? 'read-only'
    const ask = agentId === 'agy' ? undefined : params.onPermissionRequest
    if (mcpPath) {
      grant = await issueSpatialBridgeCreds(host, cwd, {
        ...(params.team && { team: params.team }),
        ...(params.document && { document: params.document }),
        ...(sessionId && { sessionId }), ...(params.refs && { refs: params.refs }), ...(params.saved && { saved: params.saved }),
        ...(params.failed && { failed: params.failed }),
        ...(ask && {
          requestWrite: async (toolName: string, input: Record<string, unknown>, decision: AbortSignal) => {
            const title = workspaceChangeTitle(cwd, toolName, input, params.refs)
            return await ask({ toolName, title, options: [] }, decision) === 'allow-once'
          },
        }),
        ...(params.authorizeTool && { requestWrite: params.authorizeTool }),
        canWrite: () => !signal.aborted && !!params.canWrite?.(),
      })
      signal.throwIfAborted()
      signal.addEventListener('abort', grant.revoke, { once: true })
    }
    const mcpEnv = grant ? {
      NOVEN_BRIDGE_CRED_FILE: grant.path,
      ...(!grant.canWrite() ? { NOVEN_SANDBOX_MODE: 'read-only' } : {}),
      ...(nodeInfo.needsElectronRunAsNode ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
    } : undefined
    const selection = { ...(modelId && { modelId }), ...(externalThreadId && { externalThreadId }) }
    const spec = buildCliCommand(agentId, {
      ...selection, cwd, mcpPath, hostApproval: !!ask, sandboxMode, ...(mcpEnv && { mcpEnv }), ...(nodeInfo.bin && { nodeBin: nodeInfo.bin }),
    })
    const childEnv = workerEnvironment(agentId)
    if (agentId === 'agy') {
      await runAgyAcpTurn({
        binaryPath, cwd, prompt, ...selection, signal, onEvent, childEnv,
        ...(params.fallbackPrompt && { fallbackPrompt: params.fallbackPrompt }),
        sandboxMode, autoApprove: params.autoApprove ?? sandboxMode === 'danger-full-access',
        ...(params.onPermissionRequest && { onPermissionRequest: params.onPermissionRequest }),
        ...(mcpPath && mcpEnv && nodeInfo.bin && {
          mcpServer: { name: WORKSPACE_MCP_NAME, command: nodeInfo.bin, args: [mcpPath], env: mcpEnv },
        }),
      })
      return
    }
    if (spec.mcpMounted && mcpPath) onEvent({ type: 'mcp_attached', name: WORKSPACE_MCP_NAME, path: mcpPath })
    signal.throwIfAborted()
    await streamProcess({ ...params, onEvent }, signal, binaryPath, spec.args, childEnv)
  } catch (error) {
    onEvent(signal.aborted ? { type: 'aborted' } : { type: 'error', message: error instanceof Error ? error.message : String(error) })
  } finally {
    if (grant) {
      try {
        // A failed primary cannot collect new work. Closing its grant cancels pending workers.
        if (!failed && !signal.aborted) await grant.team?.join()
      } finally {
        signal.removeEventListener('abort', grant.revoke)
        await grant.close()
      }
    }
  }
}

// The transcript goes through stdin. It must never become a flag, a shell token or an oversized command argument.
async function streamProcess(
  { agentId, cwd, prompt, onEvent }: TurnOptions, signal: AbortSignal, binary: string, args: string[], env: NodeJS.ProcessEnv,
) {
  const child = spawn(binary, args, {
    cwd, env, detached: separateGroup, stdio: ['pipe', 'pipe', 'pipe'],
    ...(process.platform === 'win32' && /\.(cmd|bat)$/i.test(binary) ? { shell: true } : {}),
  })
  let error: Error | undefined
  let stdout = '', stderr = ''
  let result = false
  const receive = (line: string) => {
    for (const event of parseExternalCliEvent(agentId, line)) {
      // Drain in-flight tool receipts during cancellation. Never publish a late answer.
      if (signal.aborted && event.type !== 'tool_start' && event.type !== 'tool_end') continue
      if (event.type === 'result') result = true
      onEvent(event)
    }
  }
  const closed = new Promise<void>(resolve => child.once('close', () => resolve()))
  let stopped: Promise<void> | undefined
  const stop = () => { stopped ??= stopOwnedChild(child, closed) }
  signal.addEventListener('abort', stop, { once: true })
  child.on('error', err => { error = err })
  child.stdin.on('error', err => { error ??= err })
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    const lines = (stdout + chunk).split('\n')
    stdout = lines.pop() ?? ''
    for (const line of lines) receive(line)
  })
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    stderr = (stderr + chunk).slice(-8000)
  })
  child.stdin.end(prompt)
  await closed
  signal.removeEventListener('abort', stop)
  await stopped
  if (stdout.trim()) receive(stdout)
  if (signal.aborted) onEvent({ type: 'aborted' })
  else if (error || child.exitCode !== 0 || !result) {
    onEvent({ type: 'error', message: stderr.trim() || error?.message || '外部执行者未正常交回结果，请检查已完成的工作。' })
  } else onEvent({ type: 'done' })
}
