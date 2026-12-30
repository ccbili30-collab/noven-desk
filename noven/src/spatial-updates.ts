/**
 * [设计意图] 每个窗口有自己的现场，多个窗口共享既有应用连接。通知只携带随机编号，
 * 内容仍经项目授权和会话核对。收到提示后立即取回漏掉的变化，不占住读取作品的连接。
 * 宿主重开或记录已过期时重取全貌，现场请求只交给实际被指到的窗口。
 * @module noven-shell/spatial-updates
 */
import { randomUUID } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import type { SpatialReloadScope } from 'noven-ledger/workspace'
import { activeOperation, settledOperation, type AiActiveOp, type WorkspaceChange, type WorkspaceUpdates, type CaptureEvent } from './spatial-activity.ts'

interface History {
  channel: string
  seq: number
  events: WorkspaceChange[]
  active: Set<AiActiveOp>
}

function canonical(path: string) {
  try { return realpathSync(path) }
  catch { return resolve(path) }
}

/**
 * @param invalidate Wake the relevant readers without broadcasting files or command arguments.
 * @returns A display history local to one host, partitioned by verified project.
 */
export function spatialUpdates(invalidate: (channel: string) => void) {
  const projects = new Map<string, History>()
  const history = (project: string): History => {
    const root = canonical(project)
    let log = projects.get(root)
    if (!log) {
      log = { channel: randomUUID(), seq: 0, events: [], active: new Set() }
      projects.set(root, log)
    }
    return log
  }
  const publish = (log: History, event: WorkspaceChange) => {
    log.seq++
    log.events.push(event)
    if (log.events.length > 32) log.events.shift()
    invalidate(log.channel)
  }
  let resultSeq = 0
  return {
    reload(project: string, scope?: SpatialReloadScope) {
      publish(history(project), scope === 'appearance' ? { kind: scope } : { kind: 'reload_layout' })
    },
    capture(project: string, request: CaptureEvent) {
      publish(history(project), request)
    },
    beginEdit(project: string, tool: string, input: unknown) {
      const log = history(project)
      const operation = activeOperation(randomUUID(), tool, input)
      const activity = () => publish(log, { kind: 'ai_active', ops: [...log.active] })
      log.active.add(operation)
      activity()
      return (details?: unknown) => {
        if (!log.active.delete(operation)) return
        activity()
        // Only a host-observed write can settle an edit. A final reply alone cannot.
        if (!details) return
        const result = settledOperation(operation, details, ++resultSeq)
        publish(log, result ? { kind: 'ai_result', result } : { kind: 'reload_layout' })
      }
    },
    read(project: string, channel: string | null, since: number, accepts: (id: string) => boolean): WorkspaceUpdates {
      const log = history(project)
      const visible = (event: WorkspaceChange) => event.kind !== 'capture' || accepts(event.requestId)
      const first = log.seq - log.events.length
      const events: WorkspaceChange[] = channel !== log.channel || since > log.seq || since < first
        ? [{ kind: 'reload_layout' }, { kind: 'ai_active', ops: [...log.active] },
          ...log.events.filter(event => event.kind === 'capture' && visible(event))]
        : log.events.slice(since - first).filter(visible)
      return { channel: log.channel, seq: log.seq, events }
    },
  }
}
