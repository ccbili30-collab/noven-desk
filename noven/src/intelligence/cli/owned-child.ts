/** Own a process group only for a supervised executor. Cancellation must not affect other conversations. */
import { spawn, type ChildProcess } from 'node:child_process'
import { setTimeout as pause } from 'node:timers/promises'

/** A separate process group lets us stop the tool's own children even when the wrapper exits first. */
export const separateGroup = process.platform !== 'win32'

function signalGroup(child: ChildProcess, signal: NodeJS.Signals): boolean {
  if (!child.pid) return false
  try {
    if (separateGroup) return process.kill(-child.pid, signal)
    if (child.exitCode !== null || child.signalCode !== null) return false
    return child.kill(signal)
  } catch {
    return false
  }
}

/**
 * [设计意图] 停止外部助手时，启动器可能先退出，实际工作仍在子进程里。
 * 先请求结束，再逐步强制停止本轮独立进程组。等待退出，避免同一份作品有两个写入者。
 * @param child The executor spawned with separateGroup.
 * @param closed Resolves only after process stdio has closed.
 * @param graceful Optional allowance for an in-protocol cancellation or EOF.
 * @returns When the group has stopped or the final stop has been sent and the child has closed.
 */
export async function stopOwnedChild(child: ChildProcess, closed: Promise<void>, graceful = 0): Promise<void> {
  if (!child.pid) return closed
  if (graceful) await Promise.race([closed, pause(graceful, undefined, { ref: false })])
  if (!separateGroup) {
    if (child.exitCode === null && child.signalCode === null) {
      const stop = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
      stop.once('error', () => signalGroup(child, 'SIGTERM'))
      stop.once('close', code => { if (code !== 0) signalGroup(child, 'SIGKILL') })
    }
    return closed
  }
  if (!signalGroup(child, 'SIGINT')) return closed
  for (const [delay, signal] of [[1500, 'SIGTERM'], [700, 'SIGKILL']] as const) {
    const until = Date.now() + delay
    while (Date.now() < until) {
      try { process.kill(-child.pid, 0) } catch { return closed }
      await pause(35)
    }
    if (!signalGroup(child, signal)) break
  }
  await closed
}
