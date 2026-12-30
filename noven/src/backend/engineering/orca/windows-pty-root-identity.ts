/** Ported from stablyai/orca 6c21a7f1, src/main/pty/process-retirement/windows-pty-root-identity.ts. MIT, licenses/Orca.txt. */
/** `own` proves ancestry, not PTY identity: a recycled PID under another Orca child still qualifies. */
export type WindowsTreeKillTarget = 'own' | 'absent' | 'foreign' | 'unknown'

export const WINDOWS_ROOT_IDENTITY_TIMEOUT_MS = 3_000

// Allow the extra winpty-agent hop used below Windows build 18309.
const MAX_ANCESTOR_HOPS = 4

type ProcessLink = { pid: number; ppid: number }

export type WindowsProcessLinkReader = () => Promise<readonly ProcessLink[] | null>

export function classifyWindowsTreeKillTarget(
  rootPid: number,
  rows: readonly ProcessLink[],
  ownerPid: number,
  ownChromiumPids: ReadonlySet<number> | null
): WindowsTreeKillTarget {
  // Never let a corrupt root PID authorize killing Orca itself.
  if (!Number.isInteger(rootPid) || rootPid <= 0 || rootPid === ownerPid) {
    return 'foreign'
  }
  if (ownChromiumPids === null) {
    return 'unknown'
  }
  // Chromium children also reach ownerPid, but must never qualify for PTY teardown.
  if (ownChromiumPids.has(rootPid)) {
    return 'foreign'
  }
  const parentByPid = new Map<number, number | null>()
  for (const row of rows) {
    // Duplicate PID rows make ancestry ambiguous, so they never prove ownership.
    parentByPid.set(row.pid, parentByPid.has(row.pid) ? null : row.ppid)
  }
  if (!parentByPid.has(rootPid)) {
    return 'absent'
  }

  const visited = new Set<number>([rootPid])
  let current = rootPid
  for (let hop = 0; hop < MAX_ANCESTOR_HOPS; hop += 1) {
    const parent = parentByPid.get(current)
    if (parent === null) {
      return 'unknown'
    }
    // A chain ending elsewhere does not belong to this live owner.
    if (parent === undefined) {
      return 'foreign'
    }
    if (parent === ownerPid) {
      return 'own'
    }
    if (visited.has(parent)) {
      // Cycles in a changing process table cannot prove ownership.
      return 'unknown'
    }
    visited.add(parent)
    current = parent
  }
  return 'foreign'
}
