/** Adapted from stablyai/orca 6c21a7f1, src/main/ports/local-workspace-platform-port-scanner.ts and
 * local-workspace-port-address.ts. MIT, licenses/Orca.txt.
 * Keep one record per socket and do not discard unknown owners or merge address families. */
export type Listener = { host: string; port: number; pid: number }

function parseAddressWithPort(value: string) {
  const trimmed = value.trim().replace(/\s+\(LISTEN\)$/i, '')
  const match = trimmed.match(/^\[([^\]]+)\]:(\d+)$/) ?? trimmed.match(/^(.+):(\d+)$/)
  if (!match) return
  const port = Number(match[2])
  if (port > 0 && port <= 65535) return { host: match[1]!, port }
}

export function parseLsofListeningOutput(output: string): Listener[] {
  const ports: Listener[] = []
  let pid = 0
  for (const line of output.split('\n')) {
    const tag = line[0]
    const value = line.slice(1)
    if (tag === 'p') pid = Number(value)
    else if (tag === 'n') {
      const parsed = parseAddressWithPort(value)
      if (parsed) ports.push({ pid, ...parsed })
    }
  }
  return ports
}

// The state column is localized. Only TCP listeners have a wildcard foreign address.
const wildcard = new Set(['0.0.0.0:0', '[::]:0'])
export function parseNetstatListeningOutput(output: string): Listener[] {
  const ports: Listener[] = []
  for (const line of output.split('\n')) {
    if (!line.includes(':0 ')) continue
    const fields = line.trim().split(/\s+/, 8)
    if (fields.length < 5 || fields[0]!.toUpperCase() !== 'TCP' || !wildcard.has(fields[2]!)) continue
    const parsed = parseAddressWithPort(fields[1]!)
    if (parsed) ports.push({ pid: Number(fields.at(-1)), ...parsed })
  }
  return ports
}
