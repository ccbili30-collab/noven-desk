/**
 * [设计意图] 主会话交回一次工具结果。每次派发前保存领取记录，执行完毕才发布回执。
 * 会话停止需等所有子任务退出。恢复只读旧结果，不重放未结束的请求。
 */
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { readProjectText, replaceProjectText, withStorageQueue } from 'noven-ledger'
import { parseTeamCommand, parseWorkspaceReference, TaskGraph, TEAM_LIMITS, type TeamCommand, type WorkItem, type WorkspaceReference } from 'noven-protocol'

interface Owner {
  readonly sessionId: string
  readonly createdAt: number
  readonly cwd: string
  readonly refs?: readonly WorkspaceReference[]
}

export interface TaskFiles {
  check(path: string): void
  saved(path: string, revision: string): Promise<void>
}

export interface Workers {
  readonly agents: readonly string[]
  readonly loginUnchecked?: readonly string[]
  readonly readOnly?: boolean
  matches?(path: string, revision: string): Promise<boolean>
  report?(runId: string, message: string): void
  verify(): Promise<void>
  dispatch(task: WorkItem, signal: AbortSignal, files: TaskFiles): Promise<string | { error: string }>
}

type Plan = Extract<TeamCommand, { action: 'run' | 'start' }>
type Command = Exclude<TeamCommand, { action: 'list' }>
type Receipt = ReturnType<typeof receipt>

interface Running {
  readonly file: string
  readonly graph: TaskGraph
  readonly refs: readonly WorkspaceReference[]
  readonly published: Receipt
  readonly stop: AbortController
  readonly done: Promise<Receipt>
}

function receipt(runId: string, graph: TaskGraph) {
  return { runId, status: graph.status, tasks: graph.reports }
}

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex')
}

function groupReport(result: Receipt) {
  const label = { completed: '已完成', failed: '有任务失败', stopped: '已停止', running: '进行中' }[result.status]
  const paths = [...new Set(result.tasks.flatMap(task => task.saved ?? []))]
  const saved = paths.length ? '已保存「' + paths.slice(0, 5).join('」「') + '」' + (paths.length > 5 ? '等 ' + paths.length + ' 份文件' : '') + '。' : ''
  return '任务组 ' + result.runId + ' ' + label + '。' + saved + '可按编号查询结果。'
}

function present(result: Receipt, taskId?: string) {
  if (taskId) {
    const task = result.tasks.find(row => row.id === taskId)
    if (!task) throw new Error('该组没有这个任务。')
    return { ...result, taskId, tasks: [task] }
  }
  if (result.tasks.reduce((sum, task) => sum + (task.result?.length ?? 0), 0) <= TEAM_LIMITS.result) return result
  return {
    ...result, tasks: result.tasks.map(({ result, ...row }) => ({ ...row, length: result?.length ?? 0 })),
    retrieve: '结果较长，请用 status 指定 runId 和 taskId 逐项读取完整答复。',
  }
}

function openGraph(command: Command, raw: string | null, refs: readonly WorkspaceReference[]) {
  if (raw === null) {
    if (!('tasks' in command)) throw new Error('本会话当前项目中没有这组任务。')
    return { graph: new TaskGraph(command.tasks), refs, versions: {} as Record<string, string>, readOnly: false }
  }
  const saved = JSON.parse(raw)
  if (saved?.version !== 1) throw new Error('无法读取调度记录，未重新派发。')
  const plan = parseTeamCommand(saved.plan)
  if (plan.action !== 'run' || plan.runId !== command.runId) throw new Error('调度记录与任务不符。')
  if (!Array.isArray(saved.refs)) throw new Error('缺少任务原始选区，已停止。')
  const originals: WorkspaceReference[] = saved.refs.map((value: Record<string, unknown>) => {
    const ref = parseWorkspaceReference(value)
    if (!ref) throw new Error('无法确认原始选区，已停止。')
    return ref
  })
  // Runs written before delegated edits existed were unconditionally read-only.
  const versions: Record<string, string> = saved.versions ?? {}
  return { graph: TaskGraph.restore(plan.tasks, saved.tasks), refs: originals, versions, readOnly: saved.readOnly !== false }
}

function samePlan(command: Command, graph: TaskGraph): void {
  if ('tasks' in command && JSON.stringify(command.tasks) !== JSON.stringify(graph.plan)) {
    throw new Error('该编号已经用于不同任务，请使用新编号。')
  }
}

async function collect(workers: Workers, item: WorkItem, signal: AbortSignal, files: TaskFiles) {
  await workers.verify()
  signal.throwIfAborted()
  try {
    const response = await workers.dispatch(item, signal, files)
    if (typeof response !== 'string') return response
    const answer = response.trim()
    if (!answer) return { error: '子助手没有返回有效答复。' }
    if (answer.length > TEAM_LIMITS.result) return { error: '子助手答复超过单项上限，请缩小任务范围。' }
    return { result: answer }
  } catch {
    // A provider failure may contain secrets or a private prompt. Only report the selected agent.
    return { error: '子助手未完成任务，请检查该助手的安装和登录状态。' }
  }
}

/** One group per parent at a time. Different conversations never share a queue or cancellation. */
export class TeamScheduler {
  private readonly active = new Map<string, Running>()
  private readonly home: string
  private readonly concurrency: number
  private readonly shutdown = new AbortController()

  constructor(home: string, concurrency: number) {
    this.home = join(home, 'teams')
    this.concurrency = concurrency
  }

  get busy(): boolean { return this.active.size > 0 }

  /**
   * Read the selection pinned by the original group, even after a later user selection.
   * @param sessionId Calling primary.
   * @returns References for fresh authorization, or no authority outside an active group.
   */
  references(sessionId: string) {
    return this.active.get(join(this.home, digest(sessionId)))?.refs
  }

  /**
   * @param owner Identity captured from the authenticated parent.
   * @param input Arguments from either model tool channel.
   * @param workers Available one-shot executors and the live project check.
   * @param signal Lifetime of the invoking turn.
   * @returns One snapshot for the original conversation.
   */
  async execute(owner: Owner, input: unknown, workers: Workers, signal: AbortSignal) {
    const command = parseTeamCommand(input)
    await workers.verify()
    signal.throwIfAborted()
    this.shutdown.signal.throwIfAborted()
    if (command.action === 'list') return {
      agents: workers.agents, loginUnchecked: workers.loginUnchecked ?? [], concurrency: this.concurrency,
    }
    const dir = join(this.home, digest(owner.sessionId))
    const file = join(dir, digest(JSON.stringify([owner.createdAt, owner.cwd, command.runId])) + '.json')
    // Release the admission queue before awaiting any worker. A stop must pass a running group.
    const operation = await withStorageQueue(dir, async () => {
      signal.throwIfAborted()
      this.shutdown.signal.throwIfAborted()
      const live = this.active.get(dir)
      if (live?.file === file) {
        samePlan(command, live.graph)
        if (command.action === 'stop') {
          live.stop.abort()
          return { reply: live.done }
        }
        if (command.action === 'retry') throw new Error('请等待任务组结束后再重试。')
        return { reply: command.action === 'wait' ? live.done : live.published }
      }
      const raw = await readProjectText(file)
      const { graph, refs, versions, readOnly } = openGraph(command, raw, owner.refs ?? [])
      samePlan(command, graph)
      if (command.action === 'status' || command.action === 'stop' || command.action === 'wait' || ('tasks' in command && raw !== null)) {
        return { reply: receipt(command.runId, graph) }
      }
      if (live) throw new Error('本会话已有任务组正在执行。')
      if (command.action === 'retry') {
        const previous = graph.reports.find(t => t.id === command.taskId && t.dispatchId === command.dispatchId)?.saved ?? []
        for (const path of previous) {
          const version = versions[JSON.stringify([command.taskId, path])]
          if (!version || !await workers.matches?.(path, version)) {
            throw new Error('上次保存的「' + path + '」已更换或修改，请核对后再派发。')
          }
        }
        graph.retry(command.taskId, command.dispatchId, previous)
      }
      for (const task of graph.reports) {
        if ((task.status === 'ready' || task.status === 'pending') && !workers.agents.includes(task.agent)) {
          throw new Error('未接入所选子助手 ' + task.agent)
        }
      }
      await mkdir(dir, { recursive: true, mode: 0o700 })
      const stop = new AbortController()
      const lifetime = AbortSignal.any([signal, stop.signal, this.shutdown.signal])
      lifetime.throwIfAborted()
      const plan: Plan = { action: 'run', runId: command.runId, tasks: [...graph.plan] }
      let published = receipt(plan.runId, graph)
      // Window identifiers are valid only during the submitting turn.
      const snapshot = { version: 1, plan, versions, readOnly: readOnly || workers.readOnly === true, refs: refs.map(({ viewId: _view, ...ref }) => ref) }
      const initial = JSON.stringify({ ...snapshot, tasks: published.tasks })
      await replaceProjectText(file, raw, initial)
      const done = this.drive(snapshot, graph, file, initial, workers, lifetime, saved => { published = saved })
        .then(result => {
          workers.report?.(plan.runId, groupReport(result))
          return result
        })
        .finally(() => this.active.delete(dir))
      this.active.set(dir, { graph, stop, file, done, refs, get published() { return published } })
      if (command.action === 'start') {
        // The next tool call may arrive after a worker has already failed.
        void done.catch(() => workers.report?.(plan.runId, '任务组 ' + plan.runId + ' 中断，无法确认全部结果。'))
        return { reply: published }
      }
      return { reply: done }
    })
    return present(await operation.reply, command.action === 'status' ? command.taskId : undefined)
  }

  private async drive(saved: {
    version: number; plan: Plan; refs: readonly WorkspaceReference[]; versions: Record<string, string>; readOnly: boolean
  }, graph: TaskGraph,
    file: string, prior: string, workers: Workers, lifetime: AbortSignal,
    publish: (snapshot: Receipt) => void) {
    const { plan } = saved
    const running = new Map<string, Promise<{ task: WorkItem; outcome: Awaited<ReturnType<typeof collect>> }>>()
    const failure = new AbortController()
    const signal = AbortSignal.any([lifetime, failure.signal])
    // Files and terminal results can arrive independently. Serialize the private receipt only.
    const save = () => withStorageQueue(file, async () => {
      const snapshot = receipt(plan.runId, graph)
      const next = JSON.stringify({ ...saved, tasks: snapshot.tasks })
      await replaceProjectText(file, prior, next)
      prior = next
      publish(snapshot)
    })
    try {
      while (!signal.aborted && graph.status === 'running') {
        const ready: WorkItem[] = []
        while (running.size + ready.length < this.concurrency) {
          const item = graph.claim(randomUUID())
          if (!item) break
          ready.push(saved.readOnly ? { ...item, access: 'read-only' } : item)
        }
        await save()
        if (signal.aborted) break
        for (const task of ready) {
          const worker = collect(workers, task, signal, {
            check(path) {
              signal.throwIfAborted()
              graph.checkSave(task.id, task.dispatchId, path)
            },
            async saved(path, revision) {
              graph.recordSave(task.id, task.dispatchId, path)
              saved.versions[JSON.stringify([task.id, path])] = revision
              await save().catch(error => { failure.abort(error); throw error })
              workers.report?.(plan.runId, '子助手 ' + task.id + ' 已保存「' + path + '」。')
            },
          }).then(outcome => ({ task, outcome }))
          // An ownership failure while saving a sibling must cancel all children immediately.
          worker.catch(error => failure.abort(error))
          running.set(task.id, worker)
        }
        if (!running.size) throw new Error('任务没有可执行的前置条件。')
        const { task, outcome } = await Promise.race(running.values())
        running.delete(task.id)
        if (signal.aborted) break
        await workers.verify()
        let final = outcome
        for (const path of task.previous ?? []) {
          if (!await workers.matches?.(path, saved.versions[JSON.stringify([task.id, path])]!)) {
            final = { error: '重试期间上次保存的「' + path + '」发生变化。' }
            break
          }
        }
        if (!signal.aborted) graph.settle(task.id, task.dispatchId, final)
      }
      await Promise.allSettled(running.values())
      if (signal.aborted) graph.stop()
      await save()
      failure.signal.throwIfAborted()
      return receipt(plan.runId, graph)
    } finally {
      failure.abort()
      await Promise.allSettled(running.values())
    }
  }

  /**
   * Keep the parent's grant alive until its last group has returned.
   * @param sessionId Calling parent.
   * @returns Once the outstanding workers have settled.
   */
  async join(sessionId: string): Promise<void> {
    const active = this.active.get(join(this.home, digest(sessionId)))
    if (active) await Promise.allSettled([active.done])
  }

  /**
   * @param sessionId Parent whose current turn is ending.
   * @returns Only after any still-running group has stopped.
   */
  async finishTurn(sessionId: string): Promise<void> {
    const active = this.active.get(join(this.home, digest(sessionId)))
    if (!active) return
    active.stop.abort()
    await Promise.allSettled([active.done])
  }

  /**
   * @param sessionId Deleted parent whose private receipts should be removed.
   * @returns After all writers have released the directory.
   */
  async forget(sessionId: string): Promise<void> {
    const dir = join(this.home, digest(sessionId))
    await withStorageQueue(dir, async () => {
      const active = this.active.get(dir)
      active?.stop.abort()
      if (active) await Promise.allSettled([active.done])
      await rm(dir, { recursive: true, force: true })
    })
  }

  /** @returns Once all supervised workers have released their resources. */
  async close(): Promise<void> {
    this.shutdown.abort()
    await Promise.allSettled(Array.from(this.active.values(), run => run.done))
  }
}
