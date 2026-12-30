/** Ported from stablyai/orca 6c21a7f1, src/main/pty/process-retirement/pty-descendant-fresh-table.ts. MIT, licenses/Orca.txt. */
import { execFile } from 'node:child_process'
import { parseProcessTable, type ProcessTableRow } from './pty-process-table-parser.ts'

export const DESCENDANT_SNAPSHOT_TIMEOUT_MS = 1_000
// Busy hosts can exceed execFile’s 1MB default; truncated output would omit descendants.
const PS_MAX_BUFFER_BYTES = 32 * 1024 * 1024

export type ProcessTableCapture = {
  rows: ProcessTableRow[]
  /** Start boundary of the scan that produced rows, never a later consumer's time. */
  capturedAtMs: number
}

export type ProcessTableReader = {
  (timeoutMs?: number): Promise<ProcessTableCapture>
  /** Time the reader may spend in process before giving ps its whole timeout; outer deadlines add it. Absent: none. */
  deadlineAllowanceMs?: (timeoutMs: number) => number
}

const DESCENDANT_PS_ARGS = ['-x', '-U', String(process.getuid?.()), '-o', 'pid=,ppid=,pgid=,tpgid=,stat=,lstart=']

export async function readProcessTable(
  timeoutMs = DESCENDANT_SNAPSHOT_TIMEOUT_MS
): Promise<ProcessTableCapture> {
  // Stamp before ps starts so a capture-second PID cannot appear older after a clock rollover.
  const capturedAtMs = Date.now()
  // Pin lstart’s locale so delayed identity checks parse it consistently.
  const env = { ...process.env, LANG: 'C', LC_ALL: 'C' }
  const options = { maxBuffer: PS_MAX_BUFFER_BYTES, timeout: timeoutMs, env }
  return new Promise((resolve, reject) => {
    execFile('/bin/ps', DESCENDANT_PS_ARGS, { ...options, killSignal: 'SIGKILL' }, (error, stdout) => {
      try {
        if (error) {
          throw error
        }
        resolve({ rows: parseProcessTable(stdout, { stat: true }), capturedAtMs })
      } catch (failure) {
        reject(failure)
      }
    })
  })
}
