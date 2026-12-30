/** Private messages to a single-use host. The host receives no window credentials. */
export type TerminalInput =
  | { op: 'start'; cwd: string; command: string | null; cols: number; rows: number; dataRoot: string; preview?: string }
  | { op: 'write'; text: string }
  | { op: 'resize'; cols: number; rows: number }
  | { op: 'stop' }
export type TerminalOutput =
  | { op: 'ready'; pid: number }
  | { op: 'data'; text: string }
  | { op: 'exit'; exitCode: number; signal?: number; verified: boolean; cleaned: boolean }
  | { op: 'error' }
