/** File-effect authority shared by native tools and external executors. */
import { resolve } from 'node:path'

interface SessionAgent {
  readonly ctx?: { get(name: string): unknown }
  readonly session: { readonly id?: string; readonly header: { readonly cwd?: string } }
}

interface Execution {
  readonly agent?: SessionAgent
  readonly signal?: AbortSignal
}

interface PolicyService {
  resolve(input: { session: SessionAgent['session'] }): { mode?: string; workspaceRoot?: string }
}

/**
 * [设计意图] 管家换执行者不改变这一段会话的写入范围。只从当前会话的宿主权限服务读取，
 * 不信任模型传来的项目名或权限字段。工作区可写仅限本项目，其他项目还须由操作入口核对授权范围。
 * 缺少会话、服务或有效项目时只读。排队期间可收回授权，已写入的结果保留。
 * @param agent Current session owner, never an agent id supplied by a model.
 * @param target Registered project for this operation.
 * @returns The current execution policy for that target.
 */
export function workspaceMode(agent?: SessionAgent, target = agent?.session.header.cwd): 'workspace-write' | 'danger-full-access' | 'read-only' {
  const cwd = agent?.session.header.cwd
  if (!agent || !target || !cwd) return 'read-only'
  const policy = (agent.ctx?.get('sandboxPolicy') as PolicyService | undefined)?.resolve({ session: agent.session })
  if (policy?.mode === 'danger-full-access') return policy.mode
  if (policy?.mode !== 'workspace-write' || !policy.workspaceRoot) return 'read-only'
  const root = resolve(policy.workspaceRoot)
  return root === resolve(cwd) && root === resolve(target) ? policy.mode : 'read-only'
}

/**
 * Refuse a write when the current session grants only read access.
 * @param exec Current tool invocation with a live abort signal.
 * @param root Already-resolved target project.
 * @returns A live check for the project queue. The first check runs before starting work.
 */
export function requireAgentWrite(exec: Execution, root: string): () => boolean {
  const check = () => {
    exec.signal?.throwIfAborted()
    if (workspaceMode(exec.agent, root) === 'read-only') {
      throw Object.assign(new Error('当前会话对这个项目只读，未写入。'), { code: 'EACCES' })
    }
    return true
  }
  check()
  return check
}
