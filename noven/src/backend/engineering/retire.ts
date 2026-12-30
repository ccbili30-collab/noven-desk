import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import type { IPty } from 'node-pty'
import { readProcessTable } from './orca/pty-descendant-fresh-table.ts'
import { collectDescendantRows, hasUnambiguousStartIdentity } from './orca/pty-descendant-termination.ts'
import { terminateDescendantSnapshotAndWait } from './orca/pty-descendant-exit-verification.ts'
import { system, windowsLinks, windowsFamily } from './windows-processes.ts'
import { classifyWindowsTreeKillTarget } from './orca/windows-pty-root-identity.ts'

// The dedicated host only owns this PTY. Exclude ps itself and never accept a PID from a caller.
async function snapshot(pid: number) {
  const { rows, capturedAtMs } = await readProcessTable(600)
  const owned = rows.filter(row => row.ppid !== process.pid || row.pid === pid)
  const result = collectDescendantRows(process.pid, owned, capturedAtMs)
  if (result.descendants[0]?.pid !== pid) return
  return result
}

async function stopUnix(pid: number, alive: () => boolean, interactive: boolean) {
  let tree = await snapshot(pid)
  if (!tree || !alive()) return false
  // ps rounds birth times to seconds. A child may be reparented when its shell accepts SIGTERM.
  // Take a second provable snapshot before such a child can lose its ancestry.
  if (tree.descendants.slice(1).some(row => !hasUnambiguousStartIdentity(row, tree!.capturedAtMs))) {
    await delay(1010 - Date.now() % 1000)
    tree = await snapshot(pid)
    if (!tree || !alive()) return false
  }
  return terminateDescendantSnapshotAndWait(tree, {
    requireIdentityBeforeSignal: true, keepAlive: true, ...(interactive && { shellPid: pid }),
    timeoutMs: 500, graceMs: 1350, verifyMs: 3100,
  })
}

const exec = promisify(execFile)

async function stopWindows(pid: number, alive: () => boolean) {
  const rows = await windowsLinks()
  if (classifyWindowsTreeKillTarget(pid, rows, process.pid, new Set()) !== 'own' || !alive()) return false
  const pids = windowsFamily(pid, rows)
  if (!pids.size) return false
  await exec(join(system, 'taskkill.exe'), ['/T', '/F', '/PID', String(pid)], { timeout: 1100, windowsHide: true })
  const remaining = await windowsLinks()
  return remaining.length > 0 && !remaining.some(row => pids.has(row.pid))
}

export async function retire(terminal: IPty, alive: () => boolean, interactive: boolean) {
  const stop = process.platform === 'win32' ? stopWindows : stopUnix
  const proved = await stop(terminal.pid, alive, interactive).catch(() => false)
  if (!proved && alive()) {
    // Signal the owned terminal, never an unverified external process group.
    try { terminal.kill() } catch {}
  }
  return proved
}
