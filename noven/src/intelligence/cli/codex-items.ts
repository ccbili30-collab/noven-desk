/** Convert one external item into a statement about the operation, not the surrounding turn. */
import type { ExternalCliEvent } from './cli-runner.ts'

type Fields = Record<string, unknown>
function fields(value: unknown): Fields {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Fields : {}
}

/** Three states. A finished transport does not prove the tool succeeded. */
function failed(item: Fields) {
  const result = fields(item.result)
  const content = fields(result.structuredContent ?? result.structured_content)
  const status = String(item.status ?? '')
  if (item.error || item.isError || item.is_error || result.error || result.isError || result.is_error ||
    content.ok === false || content.isError || content.is_error || ['failed', 'error', 'declined', 'denied', 'cancelled', 'canceled'].includes(status)) return true
  if (typeof item.exit_code === 'number') return item.exit_code !== 0
  if (item.type === 'command_execution') return
  if (status === 'completed' || status === 'success' || (!status && (result.isError === false || result.is_error === false))) return false
}

/**
 * @param phase Stream envelope.
 * @param payload Untrusted item data. Never forward diffs, command output or reasoning as work receipts.
 * @returns One event when this item has a representation in the workspace.
 */
export function codexItem(phase: string, payload: unknown): ExternalCliEvent[] {
  const item = fields(payload)
  const completed = phase === 'item.completed'
  if (completed && typeof item.text === 'string') {
    if (item.type === 'agent_message') return [{ type: 'text_delta', delta: item.text }]
    if (item.type === 'reasoning') return [{ type: 'thinking_delta', delta: item.text }]
  }
  const command = item.type === 'command_execution'
  const file = item.type === 'file_change'
  if (!command && !file && item.type !== 'mcp_tool_call') return []
  const toolName = command ? 'Bash' : file ? 'file_change' : typeof item.tool === 'string' ? item.tool : 'MCP'
  const toolCallId = typeof item.id === 'string' ? item.id : ''
  const paths = file && Array.isArray(item.changes) ? item.changes.flatMap(change => {
    const path = fields(change).path
    return typeof path === 'string' ? [path] : []
  }) : []
  const identity = { toolName, toolCallId, ...(paths.length ? { paths } : {}) }
  if (completed || phase === 'item.failed') {
    const isError = phase === 'item.failed' || failed(item)
    return [{ type: 'tool_end', ...identity, ...(isError !== undefined && { isError }) }]
  }
  if (phase === 'item.started' || phase === 'item.updated') {
    const args = command && typeof item.command === 'string' ? { command: item.command } : item.arguments
    return [{ type: 'tool_start', ...identity, ...(args ? { args } : {}) }]
  }
  return []
}
