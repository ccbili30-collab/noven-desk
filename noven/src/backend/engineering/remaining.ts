/**
 * [设计意图] 主命令退出前可能再启动后台任务。先等正常收尾，再复查目录是否仍由新子进程占用。
 * 沿用 Orca 的进程表、出生时刻核对和二次退出验证。脱离原进程组后，额外要求同目录和本次随机标记。
 * 同目录进程可能属于作者，绝不按目录、名字或界面传来的号码杀进程。跨目录且脱离控制的守护程序
 * 不属于终端的可靠控制范围，需要系统级任务容器才能把它们也纳入保证。
 */
import { execFile } from 'node:child_process'
import { readFile, readlink } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import { windowsLinks } from './windows-processes.ts'
import { insideDirectory } from 'noven-ledger'
import { readProcessTable } from './orca/pty-descendant-fresh-table.ts'
import { collectDescendantRows } from './orca/pty-descendant-termination.ts'
import { terminateDescendantSnapshotAndWait } from './orca/pty-descendant-exit-verification.ts'

const exec = promisify(execFile)
const mac = process.platform === 'darwin'
type Owner = { cwd: string; pid: number; marker: string; started: number }
const options = { timeout: 600, maxBuffer: 512 * 1024, env: { LC_ALL: 'en_US.UTF-8' } }

async function folders(pids: number[]) {
  const locations = new Map<number, string>()
  if (!pids.length) return locations
  if (mac) {
    const args = ['-nP', '-a', '-p', pids.join(','), '-d', 'cwd', '-F0pn']
    const { stdout } = await exec('/usr/sbin/lsof', args, options).catch(error => {
      if (error.code === 1) return { stdout: String(error.stdout) }
      throw error
    })
    let pid = 0
    for (const raw of stdout.split('\0')) {
      const field = raw.replace(/^\n/, '')
      if (field.startsWith('p')) pid = Number(field.slice(1))
      if (pid && field.startsWith('n')) locations.set(pid, field.slice(1))
    }
  } else {
    for (const pid of pids) {
      const path = await readlink('/proc/' + pid + '/cwd').catch(() => undefined)
      if (path) locations.set(pid, path)
    }
  }
  return locations
}

// Inspect only newly reparented processes in this checkout. Never log or return environment data.
async function marked(pid: number, marker: string) {
  const key = 'NOVEN_TERMINAL_OWNER=' + marker
  if (mac) {
    const result = await exec('/bin/ps', ['eww', '-p', String(pid), '-o', 'command='], options).catch(() => undefined)
    return !!result && (' ' + result.stdout.trim() + ' ').includes(' ' + key + ' ')
  }
  const bytes = await readFile('/proc/' + pid + '/environ').catch(() => undefined)
  return !!bytes && bytes.toString().split('\0').includes(key)
}

async function residual(owner: Owner) {
  const { rows, capturedAtMs } = await readProcessTable(600)
  const possible = rows.filter(row => !row.zombie && row.ppid === 1 && Date.parse(row.startedAt) >= owner.started)
  const foldersByPid = await folders(possible.map(row => row.pid))
  const live = new Map<number, typeof rows[number]>()
  for (const row of possible) {
    const cwd = foldersByPid.get(row.pid)
    if (!cwd || !insideDirectory(owner.cwd, cwd, true)) continue
    const originalGroup = row.pgid === owner.pid && !rows.some(item => item.pid === owner.pid && !item.zombie)
    if (!originalGroup && !await marked(row.pid, owner.marker)) continue
    live.set(row.pid, row)
    for (const child of collectDescendantRows(row.pid, rows, capturedAtMs).descendants) live.set(child.pid, child)
  }
  return { rootPgid: null, capturedAtMs, descendants: [...live.values()] }
}

export async function finishBackground(owner: Owner) {
  if (process.platform === 'win32') {
    // An exited terminal is not proof that its children exited. Never signal an unproven PID.
    const absent = async () => {
      const rows = await windowsLinks()
      return rows.some(row => row.pid === process.pid) &&
        !rows.some(row => row.pid === owner.pid || row.ppid === owner.pid)
    }
    return { verified: await absent() && await absent(), cleaned: false }
  }
  let cleaned = false
  // Recheck after each retirement: shutdown handlers can spawn one last detached process.
  for (let pass = 0; pass < 3; ++pass) {
    const tree = await residual(owner)
    if (!tree.descendants.length) {
      await delay(50)
      if (!(await residual(owner)).descendants.length) return { verified: true, cleaned }
      continue
    }
    if (tree.descendants.some(row => Date.parse(row.startedAt) >= Math.floor(tree.capturedAtMs / 1000) * 1000)) {
      await delay(1010 - Date.now() % 1000)
      continue
    }
    cleaned = true
    const verified = await terminateDescendantSnapshotAndWait(tree, {
      requireIdentityBeforeSignal: true, keepAlive: true, timeoutMs: 450, graceMs: 600, verifyMs: 1800,
    })
    if (!verified) break
  }
  return { verified: false, cleaned }
}
