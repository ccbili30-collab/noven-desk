/**
 * Adapted from stablyai/orca 6c21a7f1, src/main/runtime/orchestration (MIT, licenses/Orca.txt).
 * coordinator/coordinator-dag-convergence.ts, db/tasks/{task-store,task-status-queries}.ts and
 * db/dispatch-context/dispatch-circuit-breaker.ts. One conversation owns the rows in memory.
 * There are no manual gates here. A blocked dependency needs an explicit retry by the caller.
 */
import type { TeamTask } from './orchestration.ts'

const DISPATCH_CIRCUIT_BREAK_FAILURES = 3
type TaskStatus = 'pending' | 'ready' | 'dispatched' | 'completed' | 'failed' | 'blocked' | 'stopped'

/** Public receipts never carry worker prompts, credentials, or an external thread id. */
export interface TaskReport {
  id: string
  agent: string
  status: TaskStatus
  attempt: number
  dispatchId?: string
  result?: string
  error?: string
  saved?: readonly string[]
}

/**
 * Check the portable spelling of requested outputs and stored receipts. The host also
 * verifies real directory entries, file identity and authority before committing.
 * @param paths Untrusted output names.
 * @returns Distinct relative names, without silently changing a requested path.
 */
export function outputNames(paths: unknown): string[] {
  if (!Array.isArray(paths) || paths.length === 0 || paths.length > 32) throw new Error('请指定 1 到 32 个项目文件。')
  const seen = new Set<string>()
  return paths.map(path => {
    if (typeof path !== 'string' || path.length > 1024 || /[\\:*?"<>|\p{Cc}\p{Cf}]/u.test(path)
      || path.split('/').some(name => !name || name.startsWith('.') || name.endsWith('.') || name.trim() !== name)) {
      throw new Error('请填写项目内普通文件的相对路径。')
    }
    const key = path.normalize().toLowerCase()
    if (seen.has(key)) throw new Error('同一文件不能重复指定。')
    seen.add(key)
    return path
  })
}

/** One claimed task and the ordered results of its prerequisites. */
export interface WorkItem extends TeamTask {
  readonly dispatchId: string
  readonly previous?: readonly string[]
  readonly inputs: readonly { id: string; result: string }[]
}
type TaskStatusCounts = Record<TaskStatus, number>

function totalTaskCount(counts: TaskStatusCounts): number {
  return (
    counts.pending +
    counts.ready +
    counts.dispatched +
    counts.completed +
    counts.failed +
    counts.blocked +
    counts.stopped
  )
}

function evaluateDagConvergence(counts: TaskStatusCounts): 'empty' | 'all-done' | 'active' | 'blocked' {
  if (totalTaskCount(counts) === 0) {
    return 'empty'
  }

  const active = counts.ready + counts.dispatched + counts.pending
  if (active === 0 && counts.blocked === 0) {
    return 'all-done'
  }

  // With no active task, blocked dependencies can never be satisfied.
  if (active === 0 && counts.blocked > 0) {
    return 'blocked'
  }
  return 'active'
}

/** A dispatch owns its row only until the first matching result or cancellation. */
export class TaskGraph {
  /** The original validated order and instructions used by every attempt. */
  readonly plan: readonly TeamTask[]
  private readonly retained = new Map<string, readonly string[]>()
  private readonly rows: Map<string, TaskReport>

  constructor(plan: readonly TeamTask[]) {
    this.plan = plan
    this.rows = new Map(plan.map(task => [task.id, {
      id: task.id, agent: task.agent, attempt: 0, status: task.dependsOn.length ? 'pending' : 'ready',
    }]))
  }

  /**
   * Load receipts without starting a process or restoring a grant.
   * @param plan Validated task definitions, in submission order.
   * @param saved Durable receipts. A cold host must never resume an outstanding dispatch.
   * @returns A quiescent graph or an error before any worker can start.
   */
  static restore(plan: readonly TeamTask[], saved: unknown): TaskGraph {
    const graph = new TaskGraph(plan)
    const invalid = () => new Error('调度记录损坏，未重新派发。')
    if (!Array.isArray(saved) || saved.length !== plan.length) throw invalid()
    const attempts = new Set<string>()
    for (const [i, item] of plan.entries()) {
      const value: unknown = saved[i]
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid()
      const { id, agent, attempt, status, dispatchId, result, error, saved: files } = value as Record<string, unknown>
      if (id !== item.id || agent !== item.agent || typeof attempt !== 'number' || !Number.isInteger(attempt)
        || attempt < 0 || attempt > DISPATCH_CIRCUIT_BREAK_FAILURES
        || (status !== 'completed' && status !== 'failed' && status !== 'pending' && status !== 'ready'
          && status !== 'blocked' && status !== 'dispatched' && status !== 'stopped')) throw invalid()
      const row: TaskReport = { id, agent, attempt, status }
      if (attempt) {
        if (typeof dispatchId !== 'string' || !dispatchId || attempts.has(dispatchId)) throw invalid()
        attempts.add(dispatchId)
        row.dispatchId = dispatchId
      } else if (dispatchId !== undefined || status === 'completed' || status === 'failed' || status === 'dispatched') throw invalid()
      if (files !== undefined) {
        if (!attempt || item.access === 'read-only') throw invalid()
        row.saved = outputNames(files)
        if (item.outputs && row.saved.some(path => !item.outputs!.includes(path))) throw invalid()
      }
      if (status === 'completed') {
        if (item.outputs?.some(path => !row.saved?.includes(path))) throw invalid()
        if (typeof result !== 'string' || !result.trim()) throw invalid()
        row.result = result
      } else if (status === 'failed') {
        if (typeof error !== 'string' || !error) throw invalid()
        row.error = error
      }
      graph.rows.set(id, row)
    }
    for (const item of plan) {
      const row = graph.rows.get(item.id)!
      if (row.attempt && !item.dependsOn.every(id => graph.rows.get(id)?.status === 'completed')) throw invalid()
      if (row.status === 'blocked' && !item.dependsOn.some(id => ['failed', 'blocked'].includes(graph.rows.get(id)!.status))) throw invalid()
    }
    if (graph.status === 'running') graph.stop()
    return graph
  }

  /** Detached snapshots in the order chosen by the primary. */
  get reports(): TaskReport[] {
    return Array.from(this.rows.values(), row => ({ ...row }))
  }

  /** An outstanding independent branch keeps the group active after a failure. */
  get status(): 'running' | 'completed' | 'failed' | 'stopped' {
    const counts: TaskStatusCounts = { pending: 0, ready: 0, dispatched: 0, completed: 0, failed: 0, blocked: 0, stopped: 0 }
    for (const row of this.rows.values()) counts[row.status]++
    const state = evaluateDagConvergence(counts)
    if (state === 'active') return 'running'
    if (counts.stopped) return 'stopped'
    return state === 'all-done' && !counts.failed ? 'completed' : 'failed'
  }

  private promoteReadyTasks(completedTaskId: string): void {
    const candidates = this.plan.filter(task => this.rows.get(task.id)?.status === 'pending')
    for (const task of candidates) {
      const deps = task.dependsOn
      if (!deps.includes(completedTaskId)) {
        continue
      }

      const allDepsCompleted = deps.every((depId) => {
        const dep = this.rows.get(depId)
        return dep?.status === 'completed'
      })
      if (allDepsCompleted) {
        this.rows.get(task.id)!.status = 'ready'
      }
    }
  }

  private blockDependents(): void {
    for (const task of this.plan) {
      const row = this.rows.get(task.id)!
      if (row.status !== 'pending') continue
      if (task.dependsOn.some(id => ['failed', 'blocked'].includes(this.rows.get(id)!.status))) {
        row.status = 'blocked'
        this.blockDependents()
      }
    }
  }

  /**
   * Claim one ready row before starting its worker.
   * @param dispatchId Unique attempt id minted by the session host.
   * @returns A single ready task with only its declared inputs, if available.
   */
  claim(dispatchId: string): WorkItem | undefined {
    const task = this.plan.find(item => this.rows.get(item.id)?.status === 'ready')
    if (!task) return
    const row = this.rows.get(task.id)!
    row.status = 'dispatched'
    row.dispatchId = dispatchId
    row.attempt++
    const inputs = task.dependsOn.map(id => ({ id, result: this.rows.get(id)!.result! }))
    const previous = this.retained.get(task.id)
    return { ...task, dispatchId, inputs, ...(previous && { previous }) }
  }

  /**
   * Check again while holding the project write queue, including undeclared output collisions.
   * @param id Task owning the write.
   * @param dispatchId Current attempt.
   * @param path Project-relative file.
   */
  checkSave(id: string, dispatchId: string, path: string): void {
    const row = this.rows.get(id)
    const task = this.plan.find(item => item.id === id)
    if (!task || row?.status !== 'dispatched' || row.dispatchId !== dispatchId || task.access === 'read-only'
      || (task.outputs && !task.outputs.includes(path))) throw new Error('当前派发无权保存这个文件。')
    if (this.retained.get(id)?.includes(path)) throw new Error('上次已保存的原件不重复写入。')
    if (!row.saved?.includes(path)) outputNames([...(row.saved ?? []), path])
    const before = new Set([id])
    for (const item of before) for (const dep of this.plan.find(t => t.id === item)!.dependsOn) before.add(dep)
    const key = path.normalize().toLowerCase()
    for (const other of this.rows.values()) {
      if (before.has(other.id)) continue
      if (other.saved?.some(name => name.normalize().toLowerCase() === key)) throw new Error('同一文件已由其他子助手保存，请明确修改顺序。')
    }
  }

  /**
   * Only a host-confirmed commit can satisfy an output, even if its worker is then stopped.
   * @param id Task owning the write.
   * @param dispatchId Current attempt.
   * @param path Committed project-relative file.
   */
  recordSave(id: string, dispatchId: string, path: string): void {
    this.checkSave(id, dispatchId, path)
    const row = this.rows.get(id)!
    if (!row.saved?.includes(path)) row.saved = [...(row.saved ?? []), path]
  }

  /**
   * Settle the current dispatch and update its dependents.
   * @param id Task id.
   * @param dispatchId Attempt that produced the report.
   * @param outcome Final answer or a sanitized failure, never partial output.
   * @returns False for an obsolete or duplicate report.
   */
  settle(id: string, dispatchId: string, outcome: { result: string } | { error: string }): boolean {
    const row = this.rows.get(id)
    if (row?.status !== 'dispatched' || row.dispatchId !== dispatchId) return false
    const missing = this.plan.find(task => task.id === id)?.outputs?.filter(path => !row.saved?.includes(path))
    if ('result' in outcome && missing?.length) outcome = { error: '未收到以下文件的保存回执：' + missing.join('、') }
    if ('result' in outcome) {
      row.status = 'completed'
      row.result = outcome.result
      this.promoteReadyTasks(id)
    } else {
      row.status = 'failed'
      row.error = outcome.error
      this.blockDependents()
    }
    return true
  }

  /**
   * Reopen a failed branch while preserving completed results.
   * @param id One failed task in a quiescent group.
   * @param dispatchId The observed failure. An old retry cannot consume another attempt.
   * @param verified Prior files whose identity and content the host has just checked.
   */
  retry(id: string, dispatchId: string, verified: readonly string[] = []): void {
    const row = this.rows.get(id)
    if (this.status !== 'failed' || row?.status !== 'failed' || row.dispatchId !== dispatchId) throw new Error('该次失败已失效或不能重试。')
    if (row.attempt >= DISPATCH_CIRCUIT_BREAK_FAILURES) throw new Error('连续三次失败，已停止重试。')
    if (row.saved?.length) {
      if (row.saved.some(path => !verified.includes(path))) throw new Error('无法核对上次保存的原件，请检查现有文件后再派发。')
      this.retained.set(id, row.saved)
    }
    delete row.error
    row.status = 'ready'
    for (const item of this.rows.values()) if (item.status === 'blocked') item.status = 'pending'
    this.blockDependents()
  }

  /** Stop every unfinished task without changing accepted results. */
  stop(): void {
    for (const row of this.rows.values()) {
      if (row.status !== 'completed' && row.status !== 'failed') row.status = 'stopped'
    }
  }
}
