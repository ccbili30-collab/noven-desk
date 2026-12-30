/** Commands accepted from the current conversation. Callers never choose a project or a session. */
import { outputNames } from './orca-graph.ts'
export { TaskGraph, type TaskReport, type WorkItem } from './orca-graph.ts'

/** The whole plan must fit one tool exchange. */
export const TEAM_LIMITS = { tasks: 16, prompt: 12_000, result: 8_000 } as const

/** An independent prompt and the named results it consumes. */
export interface TeamTask {
  readonly id: string
  readonly agent: string
  readonly prompt: string
  readonly dependsOn: readonly string[]
  readonly access?: 'inherit' | 'read-only'
  /** Exact files this task must save. Omission keeps the parent project scope. */
  readonly outputs?: readonly string[]
}

/** Operations available to a primary in the current conversation. */
export type TeamCommand =
  | { action: 'list' }
  | { action: 'run' | 'start'; runId: string; tasks: TeamTask[] }
  | { action: 'status'; runId: string; taskId?: string }
  | { action: 'stop' | 'wait'; runId: string }
  | { action: 'retry'; runId: string; taskId: string; dispatchId: string }

function fields(value: unknown, allowed: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !allowed.includes(key))) {
    throw new Error('调度参数不正确，不能指定额外的权限、目录或会话。')
  }
  return value as Record<string, unknown>
}

function identifier(value: unknown): string {
  if (typeof value !== 'string' || !/^[\p{L}\p{N}][\p{L}\p{N}_.-]{0,63}$/u.test(value)) throw new Error('调度编号不正确。')
  return value
}

function parseTask(value: unknown): TeamTask {
  const { id, agent, prompt, dependsOn = [], access, outputs } = fields(value, ['id', 'agent', 'prompt', 'dependsOn', 'access', 'outputs'])
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > TEAM_LIMITS.prompt) throw new Error('请填写有效的子任务说明。')
  if (!Array.isArray(dependsOn) || new Set(dependsOn).size !== dependsOn.length) throw new Error('前置任务列表无效。')
  if (access !== undefined && access !== 'inherit' && access !== 'read-only') throw new Error('只支持继承授权或只读。')
  if (access === 'read-only' && outputs !== undefined) throw new Error('只读任务不能要求写入文件。')
  return {
    id: identifier(id), agent: identifier(agent), prompt, dependsOn: dependsOn.map(identifier),
    ...(access && { access }), ...(outputs !== undefined && { outputs: outputNames(outputs) }),
  }
}

function validateDependencies(tasks: TeamTask[]): void {
  const byId = new Map(tasks.map(task => [task.id, task]))
  if (byId.size !== tasks.length) throw new Error('子任务编号重复。')
  const visiting = new Set<string>()
  const done = new Set<string>()
  const priorWriter = new Map<string, string>()
  const ancestors = new Map<string, Set<string>>()
  function visit(id: string): void {
    if (done.has(id)) return
    const task = byId.get(id)
    if (!task) throw new Error('引用了不存在的前置任务。')
    if (visiting.has(id)) throw new Error('任务之间存在循环依赖。')
    visiting.add(id)
    task.dependsOn.forEach(visit)
    const before = new Set(task.dependsOn.flatMap(dep => [dep, ...ancestors.get(dep)!]))
    ancestors.set(id, before)
    for (const path of task.outputs ?? []) {
      const key = path.normalize().toLowerCase()
      const prior = priorWriter.get(key)
      if (prior && !before.has(prior)) throw new Error('多个子助手写同一文件时，请明确前后顺序：' + path)
      priorWriter.set(key, id)
    }
    visiting.delete(id)
    done.add(id)
  }
  tasks.forEach(task => visit(task.id))
}

/**
 * Reject malformed commands and dependency cycles before dispatch.
 * @param input Untrusted tool arguments or the saved plan.
 * @returns A complete acyclic plan or an explicit operation on one prior run.
 */
export function parseTeamCommand(input: unknown): TeamCommand {
  const { action } = fields(input, ['action', 'runId', 'taskId', 'dispatchId', 'tasks'])
  switch (action) {
    case 'list':
      fields(input, ['action'])
      return { action }
    case 'start':
    case 'run': {
      const { runId, tasks } = fields(input, ['action', 'runId', 'tasks'])
      if (!Array.isArray(tasks) || !tasks.length || tasks.length > TEAM_LIMITS.tasks) throw new Error('子任务数量不正确。')
      const plan = tasks.map(parseTask)
      validateDependencies(plan)
      return { action, runId: identifier(runId), tasks: plan }
    }
    case 'status': {
      const { runId, taskId } = fields(input, ['action', 'runId', 'taskId'])
      return { action, runId: identifier(runId), ...(taskId === undefined ? {} : { taskId: identifier(taskId) }) }
    }
    case 'wait':
    case 'stop':
      return { action, runId: identifier(fields(input, ['action', 'runId']).runId) }
    case 'retry': {
      const { runId, taskId, dispatchId } = fields(input, ['action', 'runId', 'taskId', 'dispatchId'])
      return { action, runId: identifier(runId), taskId: identifier(taskId), dispatchId: identifier(dispatchId) }
    }
    default: throw new Error('请选择有效的调度操作。')
  }
}
