import type { Listener } from './orca/listeners.ts'

const loopback = new Set(['*', '::', '::1', '127.0.0.1', '0.0.0.0'])

export function isPrivateListener(rows: Listener[], port: number, family: Set<number>) {
  const listeners = rows.filter((row) => row.port === port)
  return listeners.some((row) => loopback.has(row.host)) && listeners.every((row) => row.pid > 0 && family.has(row.pid))
}
