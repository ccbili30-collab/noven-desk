/** Ported from stablyai/orca 6c21a7f1, src/main/pty/process-retirement/pty-descendant-termination.ts. MIT, licenses/Orca.txt. */
import type { ProcessTableRow } from './pty-process-table-parser.ts'
import {
  DESCENDANT_SNAPSHOT_TIMEOUT_MS,

  type ProcessTableCapture,
  type ProcessTableReader
} from './pty-descendant-fresh-table.ts'

export const DESCENDANT_KILL_GRACE_MS = 2_000

export type PosixProcessIdentity = Pick<ProcessTableRow, 'pid' | 'startedAt'>

export type DescendantSnapshot = {
  root?: PosixProcessIdentity
  rootPgid: number | null
  descendants: ProcessTableRow[]
  /** Wall-clock boundary for an unmerged snapshot (or legacy callers). */
  capturedAtMs: number
  /** Per-PID identity boundaries for merged captures. */
  capturedAtMsByPid?: Readonly<Record<string, number>>
  /** Fresh ancestry proves ownership despite lstart’s second-resolution timestamps; retained merge rows do not. */
  reDerivedPids?: ReadonlySet<number>
}

export type SignalSender = (pid: number, signal: NodeJS.Signals) => void

export function readProcessTableBeforeDeadline(
  readTable: ProcessTableReader,
  timeoutMs: number
): Promise<ProcessTableCapture | null> {
  return new Promise((resolve) => {
    let settled = false
    const finish = (capture: ProcessTableCapture | null): void => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      resolve(capture)
    }
    const timer = setTimeout(
      () => finish(null),
      timeoutMs + (readTable.deadlineAllowanceMs?.(timeoutMs) ?? 0)
    )
    timer.unref?.()
    try {
      void readTable(timeoutMs).then(
        (rows) => finish(rows),
        () => finish(null)
      )
    } catch {
      finish(null)
    }
  })
}

export function collectDescendantRows(
  rootPid: number,
  table: ProcessTableRow[],
  capturedAtMs = Date.now()
): DescendantSnapshot {
  const childrenByPpid = new Map<number, ProcessTableRow[]>()
  let rootRow: ProcessTableRow | null = null
  let duplicateRoot = false
  for (const row of table) {
    if (row.pid === rootPid) {
      // Duplicate root rows from a non-atomic read leave its identity ambiguous.
      duplicateRoot = rootRow !== null
      rootRow ??= row
      continue
    }
    const siblings = childrenByPpid.get(row.ppid)
    if (siblings) {
      siblings.push(row)
    } else {
      childrenByPpid.set(row.ppid, [row])
    }
  }
  // After root exit, descendants reparent; remaining rows with its old PID as parent may reflect PID reuse.
  if (!rootRow || duplicateRoot) {
    return { rootPgid: null, descendants: [], capturedAtMs }
  }
  if (rootRow.zombie) {
    // Its PID still reserves the group, but an exited root cannot authorize ancestry.
    return { rootPgid: rootRow.pgid, descendants: [], capturedAtMs }
  }
  const descendants: ProcessTableRow[] = []
  const queue = [rootPid]
  const visited = new Set(queue)
  for (let nextIndex = 0; nextIndex < queue.length; nextIndex += 1) {
    const pid = queue[nextIndex]!
    for (const child of childrenByPpid.get(pid) ?? []) {
      // Non-atomic ps output can contain duplicate or cyclic rows; never loop on them.
      if (visited.has(child.pid)) {
        continue
      }
      visited.add(child.pid)
      descendants.push(child)
      queue.push(child.pid)
    }
  }
  return {
    root: { pid: rootRow.pid, startedAt: rootRow.startedAt },
    rootPgid: rootRow.pgid,
    descendants,
    capturedAtMs,
    reDerivedPids: new Set(descendants.map((row) => row.pid))
  }
}

export function sendDescendantSignal(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(pid, signal)
  } catch {}
}

export type TerminateDeps = {
  readTable?: ProcessTableReader
  sendSignal?: SignalSender
  graceMs?: number
  timeoutMs?: number
}

export function hasUnambiguousStartIdentity(row: ProcessTableRow, capturedAtMs: number): boolean {
  return hasUnambiguousStartTime(row.startedAt, capturedAtMs)
}

export function hasUnambiguousStartTime(startedAt: string, capturedAtMs: number): boolean {
  const startedAtMs = Date.parse(startedAt)
  if (!Number.isFinite(startedAtMs)) {
    return false
  }
  // lstart cannot distinguish PID reuse within the capture second.
  return startedAtMs < Math.floor(capturedAtMs / 1_000) * 1_000
}
