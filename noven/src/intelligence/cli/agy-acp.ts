/** Antigravity ACP transport with one-shot host approval and per-server MCP credentials. */
import { spawn } from 'node:child_process'
import { separateGroup, stopOwnedChild } from './owned-child.ts'
import { createInterface } from 'node:readline'
import type { ExternalCliEvent, ExternalSandboxMode } from './cli-runner.ts'

interface AcpPermissionOption { optionId: string; kind?: string }
export interface AcpPermissionRequest { readonly toolName: string; readonly title: string; readonly options: readonly AcpPermissionOption[] }
export type AcpPermissionDecision = 'allow-once' | 'reject' | 'cancel'

/** @returns Position-independent ACP launch arguments honoring the session's permission mode. */
export function buildAgyAcpArgs(autoApprove = false): string[] {
  return ['acp', '--stdio', `--dangerously-skip-permissions=${autoApprove ? 'true' : 'false'}`]
}

/** @param mode - Current Noven file policy. @returns The matching ACP execution mode. */
export function acpModeForSandbox(mode: ExternalSandboxMode): 'plan' | 'default' | 'auto' {
  if (mode === 'read-only') return 'plan'
  if (mode === 'danger-full-access') return 'auto'
  return 'default'
}

/** @param options - Offered by ACP. @param decision - The host's decision. @returns One ACP outcome, never a standing grant. */
export function selectAcpPermissionResponse(options: readonly AcpPermissionOption[], decision: AcpPermissionDecision) {
  const option = decision === 'cancel' ? undefined : options.find(o => decision === 'allow-once' && o.kind === 'allow_once')
    ?? options.find(o => o.kind === 'reject_once')
  return { outcome: option ? { outcome: 'selected', optionId: option.optionId } : { outcome: 'cancelled' } }
}

/** @param askHost - Authorized host approval callback. @returns An affirmative decision only on an explicit one-time approval. */
export async function decideAcpPermission(askHost: () => Promise<string | undefined>): Promise<AcpPermissionDecision> {
  try {
    const result = await askHost()
    return result === 'allowed-once' ? 'allow-once' : result === 'cancelled' ? 'cancel' : 'reject'
  } catch { return 'reject' }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}
function text(value: unknown): string { return typeof value === 'string' ? value : '' }

/** @param value - ACP session update payload. @returns Normalized stream events. */
export function mapAcpSessionUpdate(value: unknown): ExternalCliEvent[] {
  const u = record(value)
  const kind = u.sessionUpdate ?? u.session_update
  const delta = text(record(u.content).text)
  if (kind === 'agent_message_chunk' && delta) return [{ type: 'text_delta', delta }]
  if (kind === 'agent_thought_chunk' && delta) return [{ type: 'thinking_delta', delta }]
  const toolCallId = text(u.toolCallId ?? u.tool_call_id)
  if (!toolCallId) return []
  const toolName = text(u.title)
  if (kind === 'tool_call') return [{ type: 'tool_start', toolCallId, toolName: toolName || 'Antigravity tool', args: u.rawInput ?? u.raw_input }]
  if (kind === 'tool_call_update' && (u.status === 'completed' || u.status === 'failed')) {
    const output = text(u.rawOutput ?? u.raw_output)
    return [{ type: 'tool_end', toolCallId, toolName, isError: u.status === 'failed', ...(output && { output }) }]
  }
  return []
}

interface AcpTurn {
  binaryPath: string
  cwd: string
  prompt: string
  fallbackPrompt?: string
  modelId?: string
  externalThreadId?: string
  sandboxMode: ExternalSandboxMode
  autoApprove?: boolean
  mcpServer?: { name: string; command: string; args: string[]; env: Record<string, string> }
  childEnv: NodeJS.ProcessEnv
  signal?: AbortSignal
  onEvent: (event: ExternalCliEvent) => void
  onPermissionRequest?: (request: AcpPermissionRequest, signal: AbortSignal) => Promise<AcpPermissionDecision>
}

/** @param p - One turn and its policy. @returns Once the ACP child has shut down. */
export async function runAgyAcpTurn(p: AcpTurn): Promise<void> {
  if (p.signal?.aborted) { p.onEvent({ type: 'aborted' }); return }
  const skipPermissions = p.autoApprove ?? p.sandboxMode === 'danger-full-access'
  const child = spawn(p.binaryPath, buildAgyAcpArgs(skipPermissions), { cwd: p.cwd, env: p.childEnv, detached: separateGroup, stdio: ['pipe', 'pipe', 'pipe'] })
  const lifetime = new AbortController()
  let sessionId = ''
  let promptActive = false
  let cancelled = false
  let nextId = 0
  let closing = false
  const pending = new Map<number, { resolve(value: Record<string, unknown>): void; reject(error: Error): void }>()
  const fail = (error: Error) => { for (const entry of pending.values()) entry.reject(error); pending.clear() }
  const done = new Promise<void>(resolve => child.once('close', () => {
    closing = true
    lifetime.abort()
    fail(new Error('Antigravity closed the ACP connection'))
    resolve()
  }))
  child.on('error', fail)
  child.stdin.on('error', fail)
  child.stderr.resume()
  const send = (obj: object) => {
    if (!closing && !child.stdin.destroyed && !child.stdin.writableEnded) child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...obj })}\n`)
  }
  const cancel = () => {
    if (cancelled || closing) return
    cancelled = true
    if (sessionId && promptActive) send({ method: 'session/cancel', params: { sessionId } })
    lifetime.abort()
    fail(new Error('Antigravity turn cancelled'))
  }
  p.signal?.addEventListener('abort', cancel, { once: true })
  const request = (method: string, params: object, timeout = 15_000): Promise<Record<string, unknown>> => {
    if (closing || cancelled) return Promise.reject(new Error('Antigravity ACP connection is closed'))
    const id = ++nextId
    let timer: NodeJS.Timeout | undefined
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      pending.set(id, { resolve, reject })
      if (timeout) timer = setTimeout(() => reject(new Error(`Antigravity ACP timed out: ${method}`)), timeout)
      send({ id, method, params })
    }).finally(() => { pending.delete(id); clearTimeout(timer) })
  }
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
  lines.on('line', (line) => {
    let msg: Record<string, unknown>
    try { msg = record(JSON.parse(line)) } catch { return }
    if (msg.jsonrpc !== '2.0') return
    const { id, method } = msg
    const params = record(msg.params)
    const sameSession = (params.sessionId ?? params.session_id) === sessionId && !!sessionId
    if (typeof method === 'string' && (typeof id === 'number' || typeof id === 'string')) {
      if (method !== 'session/request_permission') { send({ id, error: { code: -32601, message: 'Method not supported' } }); return }
      const call = record(params.toolCall ?? params.tool_call)
      const options = Array.isArray(params.options) ? params.options.flatMap(value => {
        const option = record(value), optionId = text(option.optionId ?? option.option_id)
        return optionId ? [{ optionId, kind: text(option.kind) }] : []
      }) : []
      if (!promptActive || !sameSession || lifetime.signal.aborted) { send({ id, result: selectAcpPermissionResponse(options, 'cancel') }); return }
      const title = text(call.title).slice(0, 400)
      void Promise.resolve().then(() => p.onPermissionRequest?.({ toolName: title || 'Antigravity tool', title, options }, lifetime.signal) ?? 'reject')
        .catch(() => 'reject' as const)
        .then(decision => send({ id, result: selectAcpPermissionResponse(options, lifetime.signal.aborted || !promptActive ? 'cancel' : decision) }))
    } else if (method === 'session/update' && promptActive && sameSession) {
      for (const event of mapAcpSessionUpdate(params.update)) p.onEvent(event)
    } else if (method === undefined && typeof id === 'number') {
      const entry = pending.get(id)
      if (msg.error) entry?.reject(new Error(text(record(msg.error).message) || 'Antigravity ACP request failed'))
      else entry?.resolve(record(msg.result))
    }
  })

  try {
    const initialized = await request('initialize', { protocolVersion: 1, clientCapabilities: {} })
    if (initialized.protocolVersion !== 1) throw new Error('Unsupported Antigravity ACP protocol version')
    const mcpServers = p.mcpServer ? [{ ...p.mcpServer, env: Object.entries(p.mcpServer.env).map(([name, value]) => ({ name, value })) }] : []
    const params = { cwd: p.cwd, mcpServers }
    if (p.externalThreadId) {
      for (const method of ['session/resume', 'session/load']) {
        try { await request(method, { ...params, sessionId: p.externalThreadId }); sessionId = p.externalThreadId; break } catch { if (cancelled || closing) throw new Error('Antigravity session interrupted') }
      }
    }
    let recreated = false
    if (!sessionId) {
      sessionId = text((await request('session/new', params)).sessionId)
      recreated = Boolean(p.externalThreadId)
    }
    if (!sessionId) throw new Error('Antigravity did not return an ACP session ID')
    p.onEvent({ type: 'session', threadId: sessionId })
    if (p.mcpServer) p.onEvent({ type: 'mcp_attached', name: p.mcpServer.name, path: p.mcpServer.args[0] ?? '' })
    if (p.modelId) await request('session/set_model', { sessionId, modelId: p.modelId })
    await request('session/set_mode', { sessionId, modeId: acpModeForSandbox(p.sandboxMode) })
    promptActive = true
    const promptText = recreated && p.fallbackPrompt ? p.fallbackPrompt : p.prompt
    const result = await request('session/prompt', { sessionId, prompt: [{ type: 'text', text: promptText }] }, 0)
    promptActive = false
    if (result.stopReason === 'cancelled') cancelled = true
    else if (result.stopReason === 'end_turn') p.onEvent({ type: 'result', threadId: sessionId, isError: false })
    else p.onEvent({ type: 'result', threadId: sessionId, isError: true, error: '助手未正常完成本轮答复。' })
  } catch (error) {
    if (!cancelled) p.onEvent({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  } finally {
    closing = true
    lifetime.abort()
    p.signal?.removeEventListener('abort', cancel)
    lines.close()
    child.stdin.end()
    await stopOwnedChild(child, done, 300)
    p.onEvent({ type: cancelled ? 'aborted' : 'done' })
  }
}
