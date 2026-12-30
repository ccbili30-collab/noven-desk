import { randomUUID } from 'node:crypto'
import { projectParts } from 'noven-ledger'
import type { EngineeringEvent, EngineeringOperation, EngineeringScope, TerminalRun } from 'noven-protocol'
import { EngineeringError } from './native.ts'

const actions: ReadonlySet<string> = new Set<EngineeringOperation>([
  'inspect',
  'copy',
  'list',
  'search',
  'read',
  'save',
  'create',
  'replace',
  'rename',
  'delete',
  'commands',
  'launch',
  'stop',
  'changes',
  'review',
  'apply',
  'rollback',
  'reviewRollback',
])
const named = (path: unknown): path is string => {
  try {
    return typeof path === 'string' && path.length <= 1024 && !!projectParts(path).length
  } catch {
    return false
  }
}
type Observation = Omit<EngineeringEvent, 'at' | 'seq'>

/** Keep the last transitions in this project's live window, separate from conversation text and terminal output. */
export class EngineeringEvents {
  // [设计意图] 同项目中多个对话可同时工作。由授权会话在主机上标记归属，按需过滤。
  // 不从工具参数取归属，也不向界面返回其他对话的会话编号，任务结束仍沿用启动时的归属。
  private readonly rows: { event: EngineeringEvent; owner: string | undefined }[] = []
  private seq = 0
  constructor(private changed: () => void) {}

  get cursor() {
    return this.seq
  }

  private append(row: Observation, owner?: string) {
    this.rows.push({ event: { ...row, at: Date.now(), seq: ++this.seq }, owner })
    if (this.rows.length > 300) this.rows.shift()
    this.changed()
  }

  list(after: unknown = 0, sessionId?: unknown) {
    if (sessionId !== undefined && (typeof sessionId !== 'string' || !sessionId.length || sessionId.length > 512))
      throw new EngineeringError('invalid', 400)
    if (typeof after !== 'number' || !Number.isSafeInteger(after) || after < 0)
      throw new EngineeringError('invalid', 400)
    return {
      items: this.rows
        .filter(({ event, owner }) => event.seq > after && (sessionId === undefined || sessionId === owner))
        .map(({ event }) => event),
      cursor: this.seq,
      limited: after < this.seq - this.rows.length,
    }
  }

  run(run: TerminalRun, sessionId?: string) {
    if (!run.entry) return
    const { id, tree, state, exitCode, entry } = run
    const outcome = state === 'starting' || state === 'running' || state === 'stopping' ? 'started' : state
    const source = this.rows.findLast(({ event }) => event.run === id && event.state === 'started')?.event
    this.append(
      {
        id: source?.id ?? id,
        run: id,
        actor: sessionId ? 'assistant' : 'author',
        action: 'launch',
        tree,
        path: entry.path,
        state: outcome,
        ...(exitCode !== undefined && { exitCode }),
      },
      sessionId,
    )
  }

  async observe<T>(
    body: Record<string, unknown>,
    scope: EngineeringScope | undefined,
    perform: (access?: EngineeringScope) => Promise<T>,
  ) {
    const action = scope ? body.action : body.op === 'adopt' ? 'apply' : body.op === 'retract' ? 'rollback' : body.op
    if (typeof action !== 'string' || !actions.has(action)) return perform(scope)
    const { tree, path, to, line } = body
    const base = {
      id: randomUUID(),
      actor: scope ? ('assistant' as const) : ('author' as const),
      action: action as EngineeringOperation,
      ...(typeof tree === 'string' && /^[a-f0-9]{64}$/.test(tree) && { tree }),
      ...(named(path) && { path }),
      ...(action === 'rename' && named(to) && { to }),
      ...(action === 'read' && typeof line === 'number' && Number.isSafeInteger(line) && line > 0 && { line }),
    }
    const record = (state: Observation['state']) => this.append({ ...base, state }, scope?.sessionId)
    record('working')
    const access = scope && {
      ...scope,
      approve: async (title: string) => {
        record('waiting')
        const result = await scope.approve(title)
        if (result) record('working')
        return result
      },
    }
    try {
      const result = await perform(access)
      if (
        action === 'launch' &&
        result &&
        typeof result === 'object' &&
        'id' in result &&
        typeof result.id === 'string'
      )
        this.append({ ...base, state: 'started', run: result.id }, scope?.sessionId)
      else record('succeeded')
      return result
    } catch (error) {
      record(error instanceof EngineeringError && error.reason === 'denied' ? 'denied' : 'failed')
      throw error
    }
  }
}
