/**
 * [设计意图] 一次委托只进入发起它的诺文和项目。同一目录也可能同时在另一个实例打开。
 * 由当前窗口所属的服务签发和核销凭据，不把后来启动的实例当成前一个实例的授权人。
 * 断线或停工应立即撤下未决询问。已经开始的落盘操作仍由交接方等待完成。
 * @module noven-shell/spatial-grants
 */
import type { WorkHost } from 'noven-host'
import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import type { ServerResponse } from 'node:http'
import { join } from 'node:path'
import { isAuthorizedProjectRoot, resolveAppHome } from 'noven-ledger'

/** Allow time for a human decision before the calling process abandons its request. */
export const decisionSeconds = 300

import { engineeringTool } from './engineering-tool.ts'
import type { BridgeGrant, SpatialBridgeGrantOptions } from 'noven-protocol'
export type { BridgeGrant, SpatialBridgeGrantOptions } from 'noven-protocol'

type Issue = (root: string, options?: SpatialBridgeGrantOptions) => Promise<BridgeGrant>
const issuers = new WeakMap<object, Issue>()

/** Issue a project-bound credential through the host running this conversation. */
export function issueSpatialBridgeCreds(host: object, root: string, options?: SpatialBridgeGrantOptions): Promise<BridgeGrant> {
  const issue = issuers.get(host)
  if (!issue) throw new Error('Noven spatial host is unavailable')
  return issue(root, options)
}

/** Withdraw the question on disconnect even while the underlying conversation stays open. */
export async function confirmChange(grant: BridgeGrant, res: ServerResponse, name: string, body: Record<string, unknown>): Promise<boolean> {
  if (res.destroyed || grant.signal.aborted) return false
  if (!grant.requestWrite) return true
  const request = new AbortController()
  const signal = AbortSignal.any([grant.signal, request.signal])
  const cancel = () => request.abort()
  res.once('close', cancel)
  try {
    return await grant.requestWrite(name, body, signal) && !signal.aborted
  } catch {
    return false
  } finally {
    res.off('close', cancel)
  }
}

/** Bind the issuer and its live handles to one loopback server for the lifetime of its registration. */
export function installGrants(ctx: WorkHost, activeTokens: Map<string, BridgeGrant>, resolvePort: () => number | undefined,
  tools: readonly unknown[], revokeCapture: (grant: BridgeGrant) => void): () => void {
  let live = true
  const appHome = resolveAppHome()
  const issue = async (candidate: string, options?: SpatialBridgeGrantOptions): Promise<BridgeGrant> => {
    const port = resolvePort()
    const root = await isAuthorizedProjectRoot(ctx, candidate)
    if (!root || !port || !live) throw new Error('Noven workspace bridge unavailable')
    const token = randomBytes(32).toString('hex')
    await mkdir(appHome, { recursive: true, mode: 0o700 })
    const dir = await mkdtemp(join(appHome, 'run-bridge-'))
    const path = join(dir, 'grant.json')
    // [设计意图] 立即关闭入口，但已进入的动作可能正在写盘。等它们交还控制权才让下一个人接手。
    // 只跟踪通过校验的本轮请求，别的会话和只连上却未交请求的客户端不能拖住切换。
    const lifetime = new AbortController()
    const pending = new Set<Promise<void>>()
    let cleanup: Promise<void> | undefined
    const revoke = (): void => {
      if (cleanup) return
      activeTokens.delete(token)
      cleanup = rm(dir, { recursive: true, force: true }).catch(() => undefined)
      lifetime.abort()
      revokeCapture(grant)
    }
    const grant: BridgeGrant = {
      ...options, root, path, revoke, signal: lifetime.signal, canWrite: options?.canWrite ?? (() => false),
      enter() {
        let finish!: () => void
        const done = new Promise<void>(resolve => { finish = resolve })
        pending.add(done)
        return () => { pending.delete(done); finish() }
      },
      async close() {
        revoke()
        await Promise.all([cleanup, ...pending, grant.team?.close()])
      },
    }
    try {
      await writeFile(path, JSON.stringify({ hostUrl: `http://127.0.0.1:${port}`, token, projectDir: root,
        tools: [...tools, ...(options?.team && options.sessionId && options.requestWrite && options.canWrite?.() ? [engineeringTool] : []),
          ...(options?.team ? [options.team.definition] : []), ...(options?.document ? [options.document.definition] : [])],
        timeoutSeconds: options?.requestWrite || options?.document ? decisionSeconds : 15,
        ...(options?.team && { teamTimeoutSeconds: decisionSeconds }) }), { flag: 'wx', mode: 0o600 })
      if (!live) throw new Error('Workspace bridge stopped')
      activeTokens.set(token, grant)
      return grant
    } catch (error) { revoke(); throw error }
  }
  issuers.set(ctx.root, issue)
  return () => {
    live = false
    if (issuers.get(ctx.root) === issue) issuers.delete(ctx.root)
    for (const grant of activeTokens.values()) grant.revoke()
  }
}
