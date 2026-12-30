import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'

const exec = promisify(execFile)
export const system = join(process.env.SystemRoot || 'C:\\Windows', 'System32')
export async function windowsLinks() {
  const { stdout } = await exec(
    join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId | ConvertTo-Json -Compress',
    ],
    { timeout: 1800, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
  )
  const rows: { ProcessId: number; ParentProcessId: number }[] = JSON.parse(stdout)
  return rows.map((row) => ({ pid: row.ProcessId, ppid: row.ParentProcessId }))
}

export function windowsFamily(pid: number, rows: { pid: number; ppid: number }[]) {
  const pids = new Set<number>()
  const seen = new Set<number>()
  if (!rows.some((row) => row.pid === pid)) return pids
  const children = new Map<number, number[]>()
  for (const row of rows) {
    if (seen.has(row.pid) || !Number.isSafeInteger(row.pid) || row.pid < 0) return pids
    seen.add(row.pid)
    const list = children.get(row.ppid) ?? []
    list.push(row.pid)
    children.set(row.ppid, list)
  }
  pids.add(pid)
  for (const parent of pids)
    for (const child of children.get(parent) ?? []) {
      if (pids.has(child)) return new Set<number>()
      pids.add(child)
    }
  return pids
}
